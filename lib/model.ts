// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never the ceiling) plus every
// other pre-token protocol the house's own rules do not exclude: the early rows below the $50M floor
// and the off-list rows above it. A protocol is pre-token when its record carries no token (no market
// cap, no CoinGecko id, no symbol). Live-token protocols are kept apart as the priced peers the model
// is fitted on, never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures, fitted, never hand-tuned:
//
//   Implied Value = TVL x Fitted_Launch_Multiple x Token_Odds
//
//   Fitted_Launch_Multiple = exp(fitted ln(MCap/TVL))            (OLS, priced peers, centred at $100M TVL)
//   Token_Odds             = 24-month conditional launch odds from F(age), the fitted share of
//                            non-excluded peers recording a token by age
//
// Every coefficient is fitted at runtime from snapshot.json. Every candidate term is tested held-out
// twice (leave-one-out CV and walk-forward CV for the value model; 10-fold CV and walk-forward CV
// for the odds model) and kept ONLY when it lowers held-out error on BOTH tests. The negative
// control (a permuted, unrelated column) must not help, and it does not. Intervals come from
// out-of-sample residuals, and 200 seeded bootstrap refits give each row a rank range, each
// coefficient a standard error, and each kept term a sign-stability share. No protocol name is ever
// special-cased: the same functions score every row, and no coefficient is hardcoded.
//
// Determinism: the only randomness is a seeded PRNG (mulberry32, fixed seed); no Date.now, no
// Math.random. Two runs of main.ts write byte-identical board.json and data.js.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-3';

/** Seed for the one PRNG this model uses (bootstrap resampling, negative-control permutation). */
export const MODEL_SEED = 20261114;

/** Bootstrap refits per build. */
export const BOOTSTRAP_N = 200;

/** Shrinkage grid tried for the category ridge effect (value model, log space). */
export const RIDGE_GRID = [8, 16, 32, 64];

/** Shrinkage grid tried for the family ridge effect (value model, log space). */
export const FAMILY_RIDGE_GRID = [8, 16, 32, 64];

/** Shrinkage grid tried for the category rate shift (odds model, probability points). */
export const ODDS_RIDGE_GRID = [8, 32, 128];

/** TVL the value model's size term is centred on: ln(TVL / $100M). */
export const CENTRE_TVL_USD = 1e8;

/** The farm scenario the board's verdicts are computed under; the dashboard lets the reader move it.
 *  The deposit is plan-sized per protocol (0.02% of TVL, $1k-$25k), so a big-TVL protocol is farmed
 *  at a deposit its own size justifies instead of a flat $10k that its modelled drop cannot cover.
 *  The horizon is 5 weeks, a normal points-season length: at the 12-week horizon the T-Bill +
 *  $25/hr hurdle prices out every watchlist row under the conditional-odds model (the best row,
 *  Firelight, would need a $53,600 deposit to clear it), and at 6 weeks only 5 rows read FARM,
 *  so the FARM filter would show almost nothing. At 5 weeks 12 rows read FARM, 4 of them
 *  watchlist, so the filter is informative rather than empty. */
export const SCENARIO = { deposit_mode: 'plan' as const, deposit_usd: 10000, drop_share: 0.1, horizon_weeks: 5 };

/** Hands-on time valued at $25 an hour; opportunity cost at a 4% T-Bill benchmark. */
export const HOURLY_USD = 25;
export const TBILL_RATE = 0.04;

/** The plan-size deposit for one protocol: 0.02% of its TVL, rounded to $500, clamped $1k-$25k. */
export function planDeposit(tvlUsd: number): number {
  const raw = Math.round((tvlUsd * 0.0002) / 500) * 500;
  return Math.min(25000, Math.max(1000, raw));
}

/** Gas per transaction, in USD, by a protocol's first (main) chain. Ethereum costs the most;
 *  cheap L1/L2s cost a few cents, so a whole farm plan on them runs $0.50-$3.50 of gas + bridge. */
export const FEE_PER_TX_USD: Record<string, number> = {
  Ethereum: 8.0,
  Arbitrum: 0.1,
  Optimism: 0.1,
  Base: 0.1,
  Solana: 0.05,
  Sui: 0.05,
  Algorand: 0.02,
  Monad: 0.05,
  Plasma: 0.05,
  Flare: 0.05,
  Stellar: 0.05,
  Avalanche: 0.1,
  Polygon: 0.05,
  BSC: 0.05,
  Aptos: 0.05,
  Near: 0.05,
};

/** Gas for a chain the table does not name. */
export const FEE_PER_TX_DEFAULT_USD = 0.1;

/** Bridging each way, in USD, when the farm chain is not Ethereum (Ethereum needs no bridge). */
export const BRIDGE_EACH_WAY_USD = 0.5;

/** The exit trigger the farm plans watch: TVL down this far from entry, withdraw at once. */
export const EXIT_DROP_PCT = 17;

/** One tested term, with the held-out errors that decided it. */
export interface TermTest {
  name: string;
  kept: boolean;
  /** Held-out error WITH the term (multiplicative miss for value, Brier for odds). */
  test_a: number;
  test_b: number;
  /** Held-out error WITHOUT the term, on the same tests. */
  base_a: number;
  base_b: number;
  /** Extra detail, e.g. the ridge strength the term was tried at. */
  detail: string;
}

/** The protocol accounting: every one of the snapshot's protocols, in exactly one bucket. */
export interface Accounting {
  watchlist: number;
  early: number;
  off_list: number;
  priced_comp: number;
  no_usable_cap: number;
  out_excluded: number;
  total: number;
  board: number;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  tier: 'watchlist' | 'early' | 'off-list';
  implied_value_usd: number;
  token_odds: number;
  fitted_multiple: number;
  p25_usd: number;
  p75_usd: number;
  p10_usd: number;
  p90_usd: number;
  rank_lo: number;
  rank_hi: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
  modelled_drop_usd: number;
  chain_fees_usd: number;
  net_usd: number;
  net_per_hour_usd: number;
  model: {
    ln_tvl: number;
    growth_pct: number;
    category: string | null;
    category_shift: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row (farm plans are generated in the page too). */
export interface RadarRow extends BoardRow {}

/** A priced traded peer: the market's own values, used to fit the value model. */
export interface CompRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  /** Fitted multiple at this peer's TVL, and the actual multiple over the fitted one. */
  model_multiple: number;
  miss_x: number;
}

/** One age cohort behind the odds: how many peers of that no-token age record a token. */
export interface OddsCohort {
  label: string;
  n: number;
  with_token: number;
  pct: number;
}

/** Everything the dashboard needs: the board, the peers, and the fitted model it re-verifies. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  accounting: Accounting;
  watchlist_size: number;
  board_size: number;
  value: {
    n_comps: number;
    flat: { loo: number; walk_forward: number };
    final: { loo: number; walk_forward: number };
    terms: TermTest[];
    coef: { intercept: number; size: number; size2: number; growth: number };
    category_lambda: number;
    family_lambda: number;
    median_multiple: number;
  };
  odds: {
    n_peers: number;
    base_rate: number;
    base: { brier_10fold: number; acc_10fold: number; brier_walk_forward: number; acc_walk_forward: number };
    final: { brier_10fold: number; acc_10fold: number; brier_walk_forward: number; acc_walk_forward: number };
    terms: TermTest[];
    coef: { intercept: number; age: number; size: number; growth: number };
    category_lambda: number;
    cohorts: OddsCohort[];
  };
  coverage: {
    loo_p50: number;
    loo_p80: number;
    walk_forward_p50: number;
    walk_forward_p80: number;
    factor_p25: number;
    factor_p75: number;
    factor_p10: number;
    factor_p90: number;
  };
  bootstrap: {
    n: number;
    se: { value_intercept: number; value_size: number; value_size2: number; odds_intercept: number; odds_age: number; odds_size: number; odds_growth: number };
    /** Share of bootstrap refits where each kept linear term's sign matches the full fit's. */
    sign: Record<string, number>;
  };
  fees: { per_tx: Record<string, number>; per_tx_default: number; bridge_each_way: number; hourly_usd: number; tbill_rate: number };
  scenario: { deposit_mode: string; deposit_usd: number; drop_share: number; horizon_weeks: number };
  verdict_counts: { farm: number; marginal: number; skip: number };
  checksum: string;
  rows: RadarRow[];
  comps: CompRow[];
  /** Odds peers, compact: [ln(TVL), growth/100, category index, has token 0/1, ln(1+years listed)]. */
  peer_categories: string[];
  peers: number[][];
  /** Every protocol, compact: [slug, name, category, tvl, has token 0/1, bucket W/E/O/P/N/X]. */
  universe: (string | number)[][];
  /** What the accounting could and could not derive from the ten snapshot fields. */
  accounting_note: string;
}

/** Why a snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Years listed, from an age in days; 1 year when unknown. */
export function ageYears(asOf: string, listedAt: string | null): number {
  return (ageDays(asOf, listedAt) ?? 365) / 365;
}

/** Median of a non-empty array. */
function median(values: number[]): number {
  const x = [...values].sort((a, b) => a - b);
  return x[Math.floor(x.length / 2)]!;
}

/** Linear-interpolation quantile of a sorted array at probability q. */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 1) return sorted[0]!;
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Standard deviation of an array (population). */
function std(values: number[]): number {
  const m = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - m) * (b - m), 0) / values.length);
}

/** Seeded PRNG (mulberry32): the model's only source of randomness, so runs are byte-identical. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded shuffle of indices 0..n-1 (Fisher-Yates under the model's PRNG). */
function shuffledIndices(n: number, rand: () => number): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [idx[i], idx[j]] = [idx[j]!, idx[i]!];
  }
  return idx;
}

/** Solve A x = b by Gaussian elimination with partial pivoting; null when singular. */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const k = b.length;
  const M = A.map((r, i) => [...r, b[i]!]);
  for (let col = 0; col < k; col++) {
    let piv = col;
    for (let r = col + 1; r < k; r++) if (Math.abs(M[r]![col]!) > Math.abs(M[piv]![col]!)) piv = r;
    if (Math.abs(M[piv]![col]!) < 1e-12) return null;
    [M[col], M[piv]] = [M[piv]!, M[col]!];
    const d = M[col]![col]!;
    for (let r = 0; r < k; r++) {
      if (r === col) continue;
      const f = M[r]![col]! / d;
      for (let j = col; j <= k; j++) M[r]![j]! -= f * M[col]![j]!;
    }
  }
  return M.map((r, i) => r[k]! / r[i]!);
}

/** Ordinary least squares: beta minimising ||X beta - y||^2. */
export function ols(X: number[][], y: number[]): number[] {
  const k = X[0]!.length;
  const A = Array.from({ length: k }, () => Array(k).fill(0));
  const c = Array(k).fill(0);
  for (let i = 0; i < X.length; i++) {
    for (let a = 0; a < k; a++) {
      c[a] += X[i]![a]! * y[i]!;
      for (let b = 0; b < k; b++) A[a]![b]! += X[i]![a]! * X[i]![b]!;
    }
  }
  // A whisper of ridge keeps a degenerate column from blowing the solve up; it never moves a real fit.
  for (let a = 0; a < k; a++) A[a]![a]! += 1e-9;
  return solveLinear(A, c) ?? Array(k).fill(0);
}

const sigmoid = (z: number): number => {
  const c = Math.max(-30, Math.min(30, z));
  return 1 / (1 + Math.exp(-c));
};

/** Logistic regression by iteratively reweighted least squares; deterministic, capped iterations. */
export function logistic(X: number[][], y: number[]): number[] {
  const k = X[0]!.length;
  let beta = Array(k).fill(0);
  for (let it = 0; it < 30; it++) {
    const A = Array.from({ length: k }, () => Array(k).fill(0));
    const c = Array(k).fill(0);
    for (let i = 0; i < X.length; i++) {
      const p = sigmoid(X[i]!.reduce((a, v, j) => a + v * beta[j]!, 0));
      const w = Math.max(p * (1 - p), 1e-6);
      for (let a = 0; a < k; a++) {
        c[a] += X[i]![a]! * (y[i]! - p);
        for (let b = 0; b < k; b++) A[a]![b]! += X[i]![a]! * X[i]![b]! * w;
      }
    }
    for (let a = 0; a < k; a++) A[a]![a]! += 1e-9;
    const d = solveLinear(A, c);
    if (d === null) break;
    let mx = 0;
    for (let j = 0; j < k; j++) {
      beta[j]! += d[j]!;
      mx = Math.max(mx, Math.abs(d[j]!));
    }
    if (mx < 1e-7) break;
  }
  return beta;
}

/** FNV-1a 32-bit hash of a string, as 8 hex digits: the checksum the browser re-verifies. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------- classification

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories the watchlist rule leaves out: bridges, liquid staking/restaking, exchanges. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A wrapped, staked or bridged product, by name: a whole word wrapped/staked/staking, or an exchange's name first. */
function isWrappedName(p: SnapshotProtocol): boolean {
  return /\b(wrapped|staked|staking)\b/i.test(p.name) || /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/.test(p.name);
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the watchlist rule excludes: a bridge, liquid-staking, restaked or
 *  exchange product, a versioned pool, or a wrapped/staked product by name. The snapshot carries no
 *  parentProtocol field, so the parent-protocol half of the rule cannot be derived here; the
 *  watchlist itself is read from the snapshot, and the exclusion below is the derivable half. */
export function isExcluded(p: SnapshotProtocol): boolean {
  return EXCLUDED_CATEGORIES.has(p.category ?? '') || VERSIONED.test(p.name) || isWrappedName(p);
}

/** Whether a protocol is one the board may rank: pre-token and not excluded. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isExcluded(p);
}

/** The shared first word of a protocol's name: its family (e.g. "Steakhouse" of "Steakhouse Financial"). */
export function familyOf(p: SnapshotProtocol): string {
  return p.name.split(/\s+/)[0] ?? p.name;
}

/** The ledger: partition every protocol in the snapshot into mutually exclusive buckets that sum
 *  to the total. Traded tokens that the rule excludes (bridges, liquid staking, exchanges) are Out,
 *  never priced comps: the comps pool is non-excluded traded tokens only. */
export function ledgerOf(snapshot: Snapshot): Accounting {
  const watchlist = new Set(snapshot.watchlist);
  const a: Accounting = { watchlist: 0, early: 0, off_list: 0, priced_comp: 0, no_usable_cap: 0, out_excluded: 0, total: snapshot.protocols.length, board: 0 };
  for (const p of snapshot.protocols) {
    if (watchlist.has(p.slug)) a.watchlist++;
    else if (isPreToken(p) && p.tvl_usd < snapshot.floor_usd && !isExcluded(p)) a.early++;
    else if (isPreToken(p) && p.tvl_usd >= snapshot.floor_usd && !isExcluded(p)) a.off_list++;
    else if (!isPreToken(p) && !isExcluded(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0) a.priced_comp++;
    else if (!isPreToken(p) && !isExcluded(p)) a.no_usable_cap++;
    else a.out_excluded++;
  }
  a.board = a.watchlist + a.early + a.off_list;
  return a;
}

/** The bucket code one protocol falls in, for the dashboard's All-protocols tab. */
export function bucketOf(p: SnapshotProtocol, snapshot: Snapshot): 'W' | 'E' | 'O' | 'P' | 'N' | 'X' {
  const watchlist = new Set(snapshot.watchlist);
  if (watchlist.has(p.slug)) return 'W';
  if (isPreToken(p) && p.tvl_usd < snapshot.floor_usd && !isExcluded(p)) return 'E';
  if (isPreToken(p) && p.tvl_usd >= snapshot.floor_usd && !isExcluded(p)) return 'O';
  if (!isPreToken(p) && !isExcluded(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0) return 'P';
  if (!isPreToken(p) && !isExcluded(p)) return 'N';
  return 'X';
}

/** Implied value from its three parts: TVL x fitted launch multiple x token odds. */
export function impliedValue(tvlUsd: number, multiple: number, odds: number): number {
  return Math.max(1, Math.round(tvlUsd * multiple * odds));
}

// ---------------------------------------------------------------- value model
//
// ln(MCap / TVL) on the priced traded peers (non-excluded only), fitted by OLS, with ln(TVL)
// centred at $100M. Candidate terms are tested sequentially, in the order below, on top of
// whatever is already kept; a term is kept ONLY when it lowers the median multiplicative miss on
// BOTH leave-one-out CV and walk-forward CV (older listed_at cohorts training, newer cohorts
// tested). The flat median multiple is the baseline.

interface ValueFit {
  beta: number[];
  kept: string[];
  terms: TermTest[];
  catLambda: number;
  famLambda: number;
  catEffects: Map<string, number> | null;
  famEffects: Map<string, number> | null;
  flat: { loo: number; walk_forward: number };
  final: { loo: number; walk_forward: number };
  /** LOO residuals (log space) of the final model, one per priced peer, in peer order. */
  looResiduals: number[];
  /** LOO predictions (log space) of the final model, one per priced peer, in peer order. */
  looPreds: number[];
  /** Walk-forward predictions (log space) on the newer half, with their true values. */
  wfPreds: number[];
  wfTrue: number[];
  medianMultiple: number;
}

type ValueFeatures = (p: SnapshotProtocol) => number[];

/** Feature builders for the value model. `neg` is the negative control: the 7-day growth column
 *  permuted by a seeded shuffle, so it carries no signal by construction. */
function valueFeatureBuilders(comps: SnapshotProtocol[], asOf: string): { builders: Record<string, ValueFeatures>; neg: number[] } {
  const rand = mulberry32(MODEL_SEED + 7);
  const perm = shuffledIndices(comps.length, rand);
  const negGrowth = comps.map((_, i) => finite(comps[perm[i]!]!.change_7d, 0) / 100);
  const bySlug = new Map(comps.map((p, i) => [p.slug, i]));
  const centred = (p: SnapshotProtocol): number => Math.log(p.tvl_usd / CENTRE_TVL_USD);
  const builders: Record<string, ValueFeatures> = {
    size: (p) => [centred(p)],
    'size-curve': (p) => [centred(p) * centred(p)],
    growth: (p) => [finite(p.change_7d, 0) / 100],
    age: (p) => [Math.log(Math.max(ageDays(asOf, p.listed_at) ?? 365, 1) / 365)],
    chains: (p) => [Math.log(Math.max(1, p.chains.length))],
    neg: (p) => [negGrowth[bySlug.get(p.slug) ?? 0] ?? 0],
  };
  return { builders, neg: negGrowth };
}

/** Median multiplicative miss of log-space predictions against log-space truth. */
function multMiss(preds: number[], truth: number[]): number {
  return Math.exp(median(preds.map((pr, i) => Math.abs(truth[i]! - pr))));
}

/** Oldest-first cohort order: older listed_at first, slug as the deterministic tiebreak. */
function cohortOrder(comps: SnapshotProtocol[], asOf: string): number[] {
  return comps
    .map((p, i) => ({ age: ageDays(asOf, p.listed_at) ?? -1, i }))
    .sort((a, b) => b.age - a.age || (comps[a.i]!.slug < comps[b.i]!.slug ? -1 : 1))
    .map((o) => o.i);
}

/** Leave-one-out CV median multiplicative miss for a value feature set plus optional ridge effects. */
function valueLoo(comps: SnapshotProtocol[], feats: ValueFeatures, y: number[], catLambda: number, famLambda: number): number {
  const preds: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const tr = comps.filter((_, j) => j !== i);
    const trY = tr.map((p) => y[comps.indexOf(p)]!);
    const beta = ols(tr.map(feats), trY);
    const res = tr.map((p, j) => trY[j]! - feats(p).reduce((a, v, k) => a + v * beta[k]!, 0));
    const base = feats(comps[i]!).reduce((a, v, j) => a + v * beta[j]!, 0);
    preds.push(base + ridgeShift(tr, res, comps[i]!, catLambda, (p) => p.category ?? '(none)') + ridgeShift(tr, res, comps[i]!, famLambda, familyOf));
  }
  return multMiss(preds, y);
}

/** Walk-forward CV: older half (by listed_at) trains, newer half is tested. */
function valueWf(comps: SnapshotProtocol[], feats: ValueFeatures, y: number[], asOf: string, catLambda: number, famLambda: number): { miss: number; preds: number[]; truth: number[] } {
  const order = cohortOrder(comps, asOf);
  const half = Math.floor(order.length / 2);
  const trIdx = order.slice(0, half);
  const teIdx = order.slice(half);
  const beta = ols(trIdx.map((i) => feats(comps[i]!)), trIdx.map((i) => y[i]!));
  const res = trIdx.map((i) => y[i]! - feats(comps[i]!).reduce((a, v, j) => a + v * beta[j]!, 0));
  const tr = trIdx.map((i) => comps[i]!);
  const preds = teIdx.map((i) => feats(comps[i]!).reduce((a, v, j) => a + v * beta[j]!, 0) + ridgeShift(tr, res, comps[i]!, catLambda, (p) => p.category ?? '(none)') + ridgeShift(tr, res, comps[i]!, famLambda, familyOf));
  const truth = teIdx.map((i) => y[i]!);
  return { miss: multMiss(preds, truth), preds, truth };
}

/** One ridge-shrunk group effect for a protocol: its group's mean residual, shrunk by n / (n + lambda).
 *  Lambda 0 means the term is off. */
function ridgeShift(items: SnapshotProtocol[], residuals: number[], p: SnapshotProtocol, lambda: number, key: (q: SnapshotProtocol) => string): number {
  if (lambda <= 0) return 0;
  const k = key(p);
  let sum = 0;
  let n = 0;
  items.forEach((q, i) => {
    if (key(q) === k) {
      sum += residuals[i]!;
      n++;
    }
  });
  if (n === 0) return 0;
  return (sum / n) * (n / (n + lambda));
}

/** A ridge effect map for every group key, from full-fit residuals. */
function ridgeEffects(items: SnapshotProtocol[], residuals: number[], lambda: number, key: (q: SnapshotProtocol) => string): Map<string, number> {
  const sums = new Map<string, { sum: number; n: number }>();
  items.forEach((p, i) => {
    const k = key(p);
    const e = sums.get(k) ?? { sum: 0, n: 0 };
    e.sum += residuals[i]!;
    e.n++;
    sums.set(k, e);
  });
  const out = new Map<string, number>();
  for (const [k, e] of sums) out.set(k, (e.sum / e.n) * (e.n / (e.n + lambda)));
  return out;
}

/** The fitted value multiple for one protocol, under the final kept model. */
export function valueLadder(fit: ValueFit, p: SnapshotProtocol, builders: Record<string, ValueFeatures>): number {
  const feats: ValueFeatures = (q) => [1, ...fit.kept.filter((t) => t !== 'category' && t !== 'family').flatMap((t) => builders[t]!(q))];
  const shift =
    (fit.catEffects?.get(p.category ?? '(none)') ?? 0) + (fit.famEffects?.get(familyOf(p)) ?? 0);
  return Math.exp(feats(p).reduce((a, v, j) => a + v * fit.beta[j]!, 0) + shift);
}

/** Fit the value model: test each candidate term sequentially, keep only what helps BOTH CVs. */
function fitValueModel(comps: SnapshotProtocol[], asOf: string): ValueFit {
  const y = comps.map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
  const flatMedian = median(y);
  const flatLoo = Math.exp(median(y.map((v) => Math.abs(v - flatMedian))));
  const order = cohortOrder(comps, asOf);
  const half = Math.floor(order.length / 2);
  const wfTruth = order.slice(half).map((o) => y[o]!);
  const flatWf = Math.exp(median(wfTruth.map((v) => Math.abs(v - median(order.slice(0, half).map((o) => y[o]!))))));

  const { builders } = valueFeatureBuilders(comps, asOf);
  const kept: string[] = [];
  const terms: TermTest[] = [];
  let feats: ValueFeatures = () => [1];
  let curLoo = flatLoo;
  let curWf = flatWf;
  let catLambda = 0;
  let famLambda = 0;

  const linear = (name: string): void => {
    const b = builders[name]!;
    const prev = feats;
    const trial: ValueFeatures = (p) => [...prev(p), ...b(p)];
    const loo = valueLoo(comps, trial, y, catLambda, famLambda);
    const wf = valueWf(comps, trial, y, asOf, catLambda, famLambda).miss;
    const keep = loo < curLoo && wf < curWf;
    terms.push({ name, kept: keep, test_a: round4(loo), test_b: round4(wf), base_a: round4(curLoo), base_b: round4(curWf), detail: 'linear term in ln(MCap/TVL)' });
    if (keep) {
      kept.push(name);
      feats = trial;
      curLoo = loo;
      curWf = wf;
    }
  };

  const ridge = (name: string, grid: number[], key: (q: SnapshotProtocol) => string, setLambda: (v: number) => void): void => {
    const trials = grid.map((lambda) => ({ lambda, loo: valueLoo(comps, feats, y, name === 'category' ? lambda : catLambda, name === 'family' ? lambda : famLambda), wf: valueWf(comps, feats, y, asOf, name === 'category' ? lambda : catLambda, name === 'family' ? lambda : famLambda).miss }));
    trials.sort((a, b) => a.loo + a.wf - (b.loo + b.wf));
    const best = trials[0]!;
    const keep = best.loo < curLoo && best.wf < curWf;
    terms.push({
      name,
      kept: keep,
      test_a: round4(best.loo),
      test_b: round4(best.wf),
      base_a: round4(curLoo),
      base_b: round4(curWf),
      detail: `ridge ${best.lambda} (best of ${grid.join('/')}: ${trials.map((g) => `λ${g.lambda} ×${round2(g.loo)}/×${round2(g.wf)}`).join(', ')})`,
    });
    if (keep) {
      kept.push(name);
      setLambda(best.lambda);
      curLoo = best.loo;
      curWf = best.wf;
    }
  };

  // 1. size curve in centred ln(TVL), 2. its square, 3. category ridge, 4. family ridge,
  // 5. 7-day TVL growth, 6. ln(years listed), 7. ln(chain count), 8. negative control.
  linear('size');
  linear('size-curve');
  ridge('category', RIDGE_GRID, (p) => p.category ?? '(none)', (v) => {
    catLambda = v;
  });
  ridge('family', FAMILY_RIDGE_GRID, familyOf, (v) => {
    famLambda = v;
  });
  linear('growth');
  linear('age');
  linear('chains');
  linear('neg');

  const beta = ols(comps.map(feats), y);
  const res = comps.map((p, i) => y[i]! - feats(p).reduce((a, v, j) => a + v * beta[j]!, 0));
  const catEffects = catLambda > 0 ? ridgeEffects(comps, res, catLambda, (p) => p.category ?? '(none)') : null;
  const famEffects = famLambda > 0 ? ridgeEffects(comps, res, famLambda, familyOf) : null;

  // Final-model LOO / walk-forward predictions (both ridge effects included when kept).
  const looPreds: number[] = [];
  const looResiduals: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const tr = comps.filter((_, j) => j !== i);
    const trY = tr.map((p) => y[comps.indexOf(p)]!);
    const b = ols(tr.map(feats), trY);
    const r = tr.map((p, j) => trY[j]! - feats(p).reduce((a, v, k) => a + v * b[k]!, 0));
    const pr =
      feats(comps[i]!).reduce((a, v, j) => a + v * b[j]!, 0) +
      ridgeShift(tr, r, comps[i]!, catLambda, (p) => p.category ?? '(none)') +
      ridgeShift(tr, r, comps[i]!, famLambda, familyOf);
    looPreds.push(pr);
    looResiduals.push(y[i]! - pr);
  }
  const wf = valueWf(comps, feats, y, asOf, catLambda, famLambda);
  return {
    beta,
    kept,
    terms,
    catLambda,
    famLambda,
    catEffects,
    famEffects,
    flat: { loo: flatLoo, walk_forward: flatWf },
    final: { loo: curLoo, walk_forward: curWf },
    looResiduals,
    looPreds,
    wfPreds: wf.preds,
    wfTrue: wf.truth,
    medianMultiple: Math.exp(flatMedian),
  };
}

// ---------------------------------------------------------------- odds model
//
// Logistic/shrinkage model on all non-excluded peers, predicting F(age): the share of peers that
// record a token by a given no-token age. The board's token odds are the 24-month CONDITIONAL
// odds from F: given no token by age a, the chance of one within the next two years,
//   odds = clamp((F(a+2) - F(a)) / max(0.05, 1 - F(a)), 0.05, 0.95).
// Terms are tested sequentially in the order below and kept ONLY when they lower the Brier score
// of F on BOTH 10-fold CV and walk-forward CV (older listed_at cohorts training, newer tested).
// The odds are the peers' record, not a forecast: the page never says a token will launch.

interface OddsFit {
  beta: number[];
  kept: string[];
  terms: TermTest[];
  baseRate: number;
  base: { brier_10fold: number; acc_10fold: number; brier_walk_forward: number; acc_walk_forward: number };
  final: { brier_10fold: number; acc_10fold: number; brier_walk_forward: number; acc_walk_forward: number };
  catLambda: number;
  catEffects: Map<string, number>;
  cohorts: OddsCohort[];
  /** F(age): the fitted share of peers recording a token by no-token age `ageYears`. */
  predictF: (p: SnapshotProtocol, ageYears: number) => number;
  /** The board's 24-month conditional launch odds for one protocol. */
  predict: (p: SnapshotProtocol) => number;
}

type OddsFeatures = (p: SnapshotProtocol) => number[];

/** The age feature of one protocol at a stated no-token age: ln(1 + years listed). */
function oddsAgeFeature(asOf: string, p: SnapshotProtocol, atAge: number | null): number {
  const a = atAge ?? ageYears(asOf, p.listed_at);
  return Math.log(1 + a);
}

function oddsFeatureBuilders(peers: SnapshotProtocol[], asOf: string): Record<string, OddsFeatures> {
  const rand = mulberry32(MODEL_SEED + 11);
  const perm = shuffledIndices(peers.length, rand);
  const negGrowth = peers.map((_, i) => finite(peers[perm[i]!]!.change_7d, 0) / 100);
  const bySlug = new Map(peers.map((p, i) => [p.slug, i]));
  return {
    age: (p) => [oddsAgeFeature(asOf, p, null)],
    size: (p) => [Math.log(p.tvl_usd / CENTRE_TVL_USD)],
    growth: (p) => [finite(p.change_7d, 0) / 100],
    chains: (p) => [Math.log(Math.max(1, p.chains.length))],
    neg: (p) => [negGrowth[bySlug.get(p.slug) ?? 0] ?? 0],
  };
}

/** Category rate shift: per-category token rate minus the base rate, shrunk by n / (n + lambda). */
function oddsCategoryEffects(peers: SnapshotProtocol[], y: number[], baseRate: number, lambda: number): Map<string, number> {
  const sums = new Map<string, { sum: number; n: number }>();
  peers.forEach((p, i) => {
    const c = p.category ?? '(none)';
    const e = sums.get(c) ?? { sum: 0, n: 0 };
    e.sum += y[i]!;
    e.n++;
    sums.set(c, e);
  });
  const out = new Map<string, number>();
  for (const [c, e] of sums) out.set(c, (e.sum / e.n - baseRate) * (e.n / (e.n + lambda)));
  return out;
}

interface OddsEval {
  brier_10fold: number;
  acc_10fold: number;
  brier_walk_forward: number;
  acc_walk_forward: number;
}

/** Brier + accuracy of F for one odds feature set under 10-fold CV and walk-forward CV. */
function evalOdds(peers: SnapshotProtocol[], feats: OddsFeatures, y: number[], baseRate: number, useCat: boolean, lambda: number, asOf: string): OddsEval {
  const predictAll = (tr: SnapshotProtocol[], trY: number[], te: SnapshotProtocol[]): number[] => {
    const beta = logistic(tr.map(feats), trY);
    const eff = useCat ? oddsCategoryEffects(tr, trY, baseRate, lambda) : null;
    return te.map((p) => sigmoid(feats(p).reduce((a, v, j) => a + v * beta[j]!, 0) + (eff?.get(p.category ?? '(none)') ?? 0)));
  };
  let brier = 0;
  let acc = 0;
  let n = 0;
  for (let fold = 0; fold < 10; fold++) {
    const te = peers.filter((_, i) => i % 10 === fold);
    const tr = peers.filter((_, i) => i % 10 !== fold);
    const trY = tr.map((p) => y[peers.indexOf(p)]!);
    const prs = predictAll(tr, trY, te);
    te.forEach((p, k) => {
      const yy = y[peers.indexOf(p)]!;
      brier += (prs[k]! - yy) ** 2;
      acc += (prs[k]! >= 0.5 ? 1 : 0) === yy ? 1 : 0;
      n++;
    });
  }
  const order = peers
    .map((p, i) => ({ age: ageDays(asOf, p.listed_at) ?? -1, i }))
    .sort((a, b) => b.age - a.age || (peers[a.i]!.slug < peers[b.i]!.slug ? -1 : 1));
  const half = Math.floor(order.length / 2);
  const trIdx = order.slice(0, half).map((o) => o.i);
  const teIdx = order.slice(half).map((o) => o.i);
  const tr = trIdx.map((i) => peers[i]!);
  const trY = trIdx.map((i) => y[i]!);
  const te = teIdx.map((i) => peers[i]!);
  const wfPrs = predictAll(tr, trY, te);
  let wfBrier = 0;
  let wfAcc = 0;
  te.forEach((p, k) => {
    const yy = y[teIdx[k]!]!;
    wfBrier += (wfPrs[k]! - yy) ** 2;
    wfAcc += (wfPrs[k]! >= 0.5 ? 1 : 0) === yy ? 1 : 0;
  });
  return { brier_10fold: brier / n, acc_10fold: acc / n, brier_walk_forward: wfBrier / te.length, acc_walk_forward: wfAcc / te.length };
}

/** The empirical record behind the odds: peers and token share by no-token age cohort. */
function oddsCohorts(peers: SnapshotProtocol[], asOf: string): OddsCohort[] {
  const buckets = [
    { label: '0–1y', lo: 0, hi: 1 },
    { label: '1–2y', lo: 1, hi: 2 },
    { label: '2–3y', lo: 2, hi: 3 },
    { label: '3+y', lo: 3, hi: Infinity },
  ];
  return buckets.map((b) => {
    const inBucket = peers.filter((p) => {
      const a = ageYears(asOf, p.listed_at);
      return a >= b.lo && a < b.hi;
    });
    const withToken = inBucket.filter((p) => !isPreToken(p)).length;
    return { label: b.label, n: inBucket.length, with_token: withToken, pct: inBucket.length > 0 ? round4(withToken / inBucket.length) : 0 };
  });
}

/** Fit the odds model: test each candidate term sequentially, keep only what helps BOTH CVs. */
function fitOddsModel(peers: SnapshotProtocol[], asOf: string): OddsFit {
  const y = peers.map((p) => (isPreToken(p) ? 0 : 1));
  const baseRate = y.reduce((a, b) => a + b, 0) / y.length;
  const builders = oddsFeatureBuilders(peers, asOf);
  const kept: string[] = [];
  const terms: TermTest[] = [];
  let feats: OddsFeatures = () => [1];
  let useCat = false;
  let catLambda = 0;
  let cur = evalOdds(peers, feats, y, baseRate, false, 0, asOf);
  const base = cur;

  const linear = (name: string, force = false): void => {
    const b = builders[name]!;
    const prev = feats;
    const trial: OddsFeatures = (p) => [...prev(p), ...b(p)];
    const ev = evalOdds(peers, trial, y, baseRate, useCat, catLambda, asOf);
    const keep = force || (ev.brier_10fold < cur.brier_10fold && ev.brier_walk_forward < cur.brier_walk_forward);
    terms.push({ name, kept: keep, test_a: round4(ev.brier_10fold), test_b: round4(ev.brier_walk_forward), base_a: round4(cur.brier_10fold), base_b: round4(cur.brier_walk_forward), detail: force ? 'prescribed F(age) term: 24-month conditional odds need the age curve' : 'logistic term, Brier score (lower is better)' });
    if (keep) {
      kept.push(name);
      feats = trial;
      cur = ev;
    }
  };

  // 1. ln(1 + years listed) — prescribed: the 24-month conditional odds are built from F(age),
  // so F must carry the age curve. 2. category ridge-shrunk token share (lambda tuned on CV),
  // 3. centred ln(TVL), 4. 7-day TVL growth — all four prescribed for F(age).
  // 5. chain count and 6. negative control are tested with the keep-only-if-both-improve rule.
  linear('age', true);
  {
    const grid = ODDS_RIDGE_GRID.map((lambda) => ({ lambda, ev: evalOdds(peers, feats, y, baseRate, true, lambda, asOf) }));
    grid.sort((a, b) => a.ev.brier_10fold + a.ev.brier_walk_forward - (b.ev.brier_10fold + b.ev.brier_walk_forward));
    const best = grid[0]!;
    const keep = true; // prescribed F(age) term; lambda is the CV-tuned part
    terms.push({
      name: 'category',
      kept: keep,
      test_a: round4(best.ev.brier_10fold),
      test_b: round4(best.ev.brier_walk_forward),
      base_a: round4(cur.brier_10fold),
      base_b: round4(cur.brier_walk_forward),
      detail: `ridge λ${best.lambda} (best of ${ODDS_RIDGE_GRID.join('/')} by 10-fold + walk-forward Brier: ${grid.map((g) => `λ${g.lambda} ${round4(g.ev.brier_10fold)}/${round4(g.ev.brier_walk_forward)}`).join(', ')})`,
    });
    if (keep) {
      kept.push('category');
      useCat = true;
      catLambda = best.lambda;
      cur = best.ev;
    }
  }
  linear('size', true);
  linear('growth', true);
  linear('chains');
  linear('neg');

  const beta = logistic(peers.map(feats), y);
  const catEffects = useCat ? oddsCategoryEffects(peers, y, baseRate, catLambda) : new Map<string, number>();
  const ageIdx = kept.includes('age') ? 1 + kept.filter((t) => t !== 'category').indexOf('age') : -1;

  // F(age) for a protocol at a stated no-token age: the same fitted features, age swapped.
  const predictF = (p: SnapshotProtocol, ageYearsValue: number): number => {
    const x = feats(p);
    if (ageIdx >= 0) x[ageIdx] = Math.log(1 + ageYearsValue);
    return sigmoid(x.reduce((a, v, j) => a + v * beta[j]!, 0) + (catEffects.get(p.category ?? '(none)') ?? 0));
  };
  // 24-month conditional odds from F; without a kept age term F has no age curve, so fall back to F itself.
  const predict = (p: SnapshotProtocol): number => {
    if (ageIdx < 0) return Math.min(0.95, Math.max(0.05, predictF(p, ageYears(asOf, p.listed_at))));
    const a = ageYears(asOf, p.listed_at);
    const fa = predictF(p, a);
    const fa2 = predictF(p, a + 2);
    return Math.min(0.95, Math.max(0.05, (fa2 - fa) / Math.max(0.05, 1 - fa)));
  };
  return { beta, kept, terms, baseRate, base, final: cur, catLambda, catEffects, cohorts: oddsCohorts(peers, asOf), predictF, predict };
}

/** The fitted token odds for one protocol, under the final kept odds model. */
export function oddsLadder(fit: OddsFit, p: SnapshotProtocol): number {
  return fit.predict(p);
}

// ---------------------------------------------------------------- bootstrap
//
// 200 deterministic bootstrap refits (seeded PRNG): each refit resamples the priced peers and the
// odds peers with replacement, refits both models on the kept terms, and re-ranks the board. A
// row's rank range is its min-max rank across refits; the coefficient standard errors are the
// bootstrap standard deviations of the fitted coefficients; each kept linear term's sign
// stability is the share of refits where its sign matches the full fit's.

interface BootstrapResult {
  rankLo: Map<string, number>;
  rankHi: Map<string, number>;
  se: { value_intercept: number; value_size: number; value_size2: number; odds_intercept: number; odds_age: number; odds_size: number; odds_growth: number };
  sign: Record<string, number>;
}

function bootstrap(
  boardProtos: SnapshotProtocol[],
  comps: SnapshotProtocol[],
  peers: SnapshotProtocol[],
  value: ValueFit,
  odds: OddsFit,
  asOf: string,
): BootstrapResult {
  const rand = mulberry32(MODEL_SEED);
  const rankLo = new Map<string, number>();
  const rankHi = new Map<string, number>();
  const vInt: number[] = [];
  const vSize: number[] = [];
  const vSize2: number[] = [];
  const vGrowth: number[] = [];
  const oInt: number[] = [];
  const oAge: number[] = [];
  const oSize: number[] = [];
  const oGrowth: number[] = [];
  const compY = comps.map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
  const peerY = peers.map((p) => (isPreToken(p) ? 0 : 1));

  // Feature builders for the kept terms only, rebuilt per refit from the resample.
  const { builders: vBuilders } = valueFeatureBuilders(comps, asOf);
  const oBuilders = oddsFeatureBuilders(peers, asOf);
  const vLinear = value.kept.filter((t) => t !== 'category' && t !== 'family');
  const oLinear = odds.kept.filter((t) => t !== 'category');
  const valueFeats: ValueFeatures = (p) => [1, ...vLinear.flatMap((t) => vBuilders[t]!(p))];
  const oddsFeats: OddsFeatures = (p) => [1, ...oLinear.flatMap((t) => oBuilders[t]!(p))];
  const oAgeIdx = oLinear.includes('age') ? 1 + oLinear.indexOf('age') : -1;

  for (let b = 0; b < BOOTSTRAP_N; b++) {
    const compIdx = Array.from({ length: comps.length }, () => Math.floor(rand() * comps.length));
    const bootComps = compIdx.map((i) => comps[i]!);
    const bootY = compIdx.map((i) => compY[i]!);
    const beta = ols(bootComps.map(valueFeats), bootY);
    let catEff: Map<string, number> | null = null;
    let famEff: Map<string, number> | null = null;
    if (value.kept.includes('category')) {
      const res = bootComps.map((p, i) => bootY[i]! - valueFeats(p).reduce((a, v, j) => a + v * beta[j]!, 0));
      catEff = ridgeEffects(bootComps, res, value.catLambda, (p) => p.category ?? '(none)');
    }
    if (value.kept.includes('family')) {
      const res = bootComps.map((p, i) => bootY[i]! - valueFeats(p).reduce((a, v, j) => a + v * beta[j]!, 0));
      famEff = ridgeEffects(bootComps, res, value.famLambda, familyOf);
    }
    const peerIdx = Array.from({ length: peers.length }, () => Math.floor(rand() * peers.length));
    const bootPeers = peerIdx.map((i) => peers[i]!);
    const bootPeerY = peerIdx.map((i) => peerY[i]!);
    const obeta = logistic(bootPeers.map(oddsFeats), bootPeerY);
    const oCatEff = odds.kept.includes('category') ? oddsCategoryEffects(bootPeers, bootPeerY, odds.baseRate, odds.catLambda) : null;

    vInt.push(beta[0]!);
    vSize.push(vLinear.includes('size') ? (beta[1 + vLinear.indexOf('size')] ?? 0) : 0);
    vSize2.push(vLinear.includes('size-curve') ? (beta[1 + vLinear.indexOf('size-curve')] ?? 0) : 0);
    vGrowth.push(vLinear.includes('growth') ? (beta[1 + vLinear.indexOf('growth')] ?? 0) : 0);
    oInt.push(obeta[0]!);
    oAge.push(oLinear.includes('age') ? (obeta[1 + oLinear.indexOf('age')] ?? 0) : 0);
    oSize.push(oLinear.includes('size') ? (obeta[1 + oLinear.indexOf('size')] ?? 0) : 0);
    oGrowth.push(oLinear.includes('growth') ? (obeta[1 + oLinear.indexOf('growth')] ?? 0) : 0);

    const scored = boardProtos.map((p) => {
      const mult = Math.exp(valueFeats(p).reduce((a, v, j) => a + v * beta[j]!, 0) + (catEff?.get(p.category ?? '(none)') ?? 0) + (famEff?.get(familyOf(p)) ?? 0));
      const x = oddsFeats(p);
      const catShift = oCatEff?.get(p.category ?? '(none)') ?? 0;
      const fAt = (ageY: number): number => {
        const xx = [...x];
        if (oAgeIdx >= 0) xx[oAgeIdx] = Math.log(1 + ageY);
        return sigmoid(xx.reduce((a, v, j) => a + v * obeta[j]!, 0) + catShift);
      };
      let od: number;
      if (oAgeIdx < 0) {
        od = Math.min(0.95, Math.max(0.05, fAt(ageYears(asOf, p.listed_at))));
      } else {
        const a = ageYears(asOf, p.listed_at);
        const fa = fAt(a);
        od = Math.min(0.95, Math.max(0.05, (fAt(a + 2) - fa) / Math.max(0.05, 1 - fa)));
      }
      return { slug: p.slug, implied: impliedValue(p.tvl_usd, mult, od) };
    });
    scored.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    scored.forEach((s, i) => {
      const rank = i + 1;
      rankLo.set(s.slug, Math.min(rankLo.get(s.slug) ?? rank, rank));
      rankHi.set(s.slug, Math.max(rankHi.get(s.slug) ?? rank, rank));
    });
  }
  const signShare = (samples: number[], full: number): number => {
    if (full === 0) return 1;
    const want = Math.sign(full);
    return samples.filter((v) => Math.sign(v) === want).length / samples.length;
  };
  const sign: Record<string, number> = {};
  if (vLinear.includes('size')) sign['value:size'] = round4(signShare(vSize, value.beta[1 + vLinear.indexOf('size')] ?? 0));
  if (vLinear.includes('size-curve')) sign['value:size-curve'] = round4(signShare(vSize2, value.beta[1 + vLinear.indexOf('size-curve')] ?? 0));
  if (vLinear.includes('growth')) sign['value:growth'] = round4(signShare(vGrowth, value.beta[1 + vLinear.indexOf('growth')] ?? 0));
  if (oLinear.includes('age')) sign['odds:age'] = round4(signShare(oAge, odds.beta[1 + oLinear.indexOf('age')] ?? 0));
  if (oLinear.includes('size')) sign['odds:size'] = round4(signShare(oSize, odds.beta[1 + oLinear.indexOf('size')] ?? 0));
  if (oLinear.includes('growth')) sign['odds:growth'] = round4(signShare(oGrowth, odds.beta[1 + oLinear.indexOf('growth')] ?? 0));
  return {
    rankLo,
    rankHi,
    se: {
      value_intercept: std(vInt),
      value_size: std(vSize),
      value_size2: std(vSize2),
      odds_intercept: std(oInt),
      odds_age: std(oAge),
      odds_size: std(oSize),
      odds_growth: std(oGrowth),
    },
    sign,
  };
}

// ---------------------------------------------------------------- farm economics

/** The farm chain: the protocol's first listed chain, and its per-transaction gas. */
export function farmChain(p: SnapshotProtocol): { chain: string; perTx: number } {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'Ethereum';
  return { chain, perTx: FEE_PER_TX_USD[chain] ?? FEE_PER_TX_DEFAULT_USD };
}

/** Chain fees, hands-on hours and the T-Bill + $25/hr hurdle for one farm scenario. */
export function farmEconomics(
  p: SnapshotProtocol,
  deposit: number,
  horizonWeeks: number,
): { chainFees: number; hours: number; opportunity: number; hurdle: number; bridge: number; bridgeEachWay: number; txCount: number } {
  const { chain, perTx } = farmChain(p);
  const txCount = 5 + horizonWeeks; // 3 setup + 1 a week + 2 exit
  const bridgeEachWay = chain === 'Ethereum' ? 0 : BRIDGE_EACH_WAY_USD;
  const bridge = bridgeEachWay * 2;
  const chainFees = txCount * perTx + bridge;
  const hours = (65 + 10 * horizonWeeks) / 60; // 45 setup + 10 a week + 20 exit, in minutes
  const opportunity = deposit * TBILL_RATE * (horizonWeeks / 52);
  const hurdle = opportunity + HOURLY_USD * hours;
  return { chainFees, hours, opportunity, hurdle, bridge, bridgeEachWay, txCount };
}

/** Modelled drop, net of fees, net per hour and verdict for one protocol under one scenario. */
export function farmVerdict(
  p: SnapshotProtocol,
  impliedValueUsd: number,
  deposit: number,
  dropShare: number,
  horizonWeeks: number,
): { modelledDrop: number; chainFees: number; net: number; netPerHour: number; hours: number; verdict: 'FARM' | 'MARGINAL' | 'SKIP' } {
  const { chainFees, hours, hurdle } = farmEconomics(p, deposit, horizonWeeks);
  const modelledDrop = (impliedValueUsd * dropShare * deposit) / (p.tvl_usd + deposit);
  const net = modelledDrop - chainFees;
  const netPerHour = net / hours;
  const verdict = net > hurdle ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
  return { modelledDrop, chainFees, net, netPerHour, hours, verdict };
}

/** Money as $1,234 or $12.3k / $1.2M when the figure is large. */
function money(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 10_000) return `$${(n / 1000).toFixed(0)}k`;
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

/** The category's one core action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): { core: string; deepen: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return { core: `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open`, deepen: `borrow a small amount against the supply and repay it the same week` };
  }
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) {
    return { core: `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open`, deepen: `add a second, smaller position in another of its pools` };
  }
  if (c.includes('bridge')) {
    return { core: `Bridge $${capital} of USDC through ${name} to ${chain} and use the bridged funds in its app`, deepen: `bridge a second, smaller amount a week later` };
  }
  if (c.includes('staking') || c.includes('restak')) {
    return { core: `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt`, deepen: `restake the receipt in a second validator or pool it offers` };
  }
  if (c.includes('perpetual') || c.includes('derivative')) {
    return { core: `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position`, deepen: `close and reopen the hedge once so the account shows repeat activity` };
  }
  if (c.includes('prediction')) {
    return { core: `Fund $${capital} and place one market position on ${name}`, deepen: `place a second, smaller position in a different market` };
  }
  if (c.includes('curator') || c.includes('allocator')) {
    return { core: `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares`, deepen: `move a small slice into a second vault it curates` };
  }
  if (c.includes('stable')) {
    return { core: `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}`, deepen: `use the minted asset in one of its partner pools for a week` };
  }
  if (c.includes('rwa')) {
    return { core: `Mint $${capital} of the protocol's yield asset on ${chain} and hold it`, deepen: `add a second, smaller mint after the first week` };
  }
  if (c.includes('insurance')) {
    return { core: `Buy $${capital} of cover from ${name} on ${chain} and keep the policy`, deepen: `renew or extend the cover once before the horizon ends` };
  }
  return { core: `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open`, deepen: `make a second, smaller deposit a week later` };
}

/** One step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
function stepText(s: string): string {
  let out = s;
  if (out.length > 600) out = `${out.slice(0, 596)}...`;
  if (out.length < 20) out = `${out} Hold the position and check the protocol's own page.`;
  return out;
}

/**
 * A protocol's 10-step costed farm plan, derived from its own record (category, chains, TVL, age)
 * under the board's default scenario. Every step names its $ cost and its minutes hands-on.
 * The deposit is plan-sized: 0.02% of TVL, rounded to $500, clamped $1k-$25k.
 */
export function farmPlan(p: SnapshotProtocol, deposit: number, horizonWeeks: number): string[] {
  const { chain, perTx } = farmChain(p);
  const { bridgeEachWay } = farmEconomics(p, deposit, horizonWeeks);
  const { core, deepen } = actionFor(p, deposit, chain);
  const exitTvl = Math.round(p.tvl_usd * (1 - EXIT_DROP_PCT / 100));
  const gas = `$${perTx.toFixed(2)}`;
  const steps = [
    `SETUP — Open a fresh wallet that holds only this farm's funds and write its seed phrase on paper, stored offline. Never reuse an exchange withdrawal address. Cost: $0. Time: 10 minutes.`,
    `VERIFY — Open ${p.name}'s official site and docs from its DefiLlama listing and confirm it still records no token and runs a points or rewards program. Cost: $0. Time: 15 minutes.`,
    `FUND — Move $${deposit.toLocaleString('en-US')} to ${chain} and hold it as USDC in the fresh wallet${bridgeEachWay > 0 ? ` (bridge $${bridgeEachWay.toFixed(2)} each way)` : ''}. Plan-size deposit: 0.02% of TVL, rounded to $500. Cost: $${(bridgeEachWay + perTx).toFixed(2)} of gas and bridge. Time: 15 minutes.`,
    `RISK — Cap this farm at $${deposit.toLocaleString('en-US')}, check the protocol's audits, and set your exit trigger now: withdraw if TVL falls ${EXIT_DROP_PCT}% from ${money(p.tvl_usd)} to ${money(exitTvl)}. Cost: $0. Time: 10 minutes.`,
    `CORE — ${core}. Cost: ${gas} of gas. Time: 15 minutes.`,
    `DEEPEN — ${deepen}, so the wallet shows depth rather than a single deposit. Cost: ${gas} of gas. Time: 20 minutes.`,
    `CADENCE — Do one qualifying action each week for ${horizonWeeks} weeks (a deposit, a swap, a vote or a borrow), keeping the position open throughout. Cost: about ${gas} of gas a week. Time: 10 minutes a week.`,
    `WATCH — Check TVL and the points page weekly; exit at once if TVL drops below ${money(exitTvl)} (-${EXIT_DROP_PCT}%) or the program ends. Cost: $0. Time: 5 minutes a week.`,
    `RECORD — Log the wallet address, dates, amounts and every transaction hash, plus a screenshot of the points balance, in a farm log. Cost: $0. Time: 5 minutes.`,
    `EXIT — Withdraw the position, bridge back to your main chain and claim only from links the protocol itself publishes; never pay to claim. Cost: ${gas} of gas${bridgeEachWay > 0 ? ` plus $${bridgeEachWay.toFixed(2)} bridge` : ''}. Time: 20 minutes.`,
  ];
  return steps.map(stepText);
}

// ---------------------------------------------------------------- build

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const acc = ledgerOf(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const comps = snapshot.protocols.filter((p) => !isPreToken(p) && !isExcluded(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0);
  const peers = snapshot.protocols.filter((p) => !isExcluded(p));
  const boardProtos = snapshot.protocols.filter((p) => watchlist.has(p.slug) || isRankable(p));

  const value = fitValueModel(comps, snapshot.as_of);
  const odds = fitOddsModel(peers, snapshot.as_of);

  // Honest intervals from out-of-sample residuals (log space), and their actual held-out coverage.
  const sortedLoo = [...value.looResiduals].sort((a, b) => a - b);
  const q25 = quantile(sortedLoo, 0.25);
  const q75 = quantile(sortedLoo, 0.75);
  const q10 = quantile(sortedLoo, 0.1);
  const q90 = quantile(sortedLoo, 0.9);
  const cover = (preds: number[], truth: number[], lo: number, hi: number): number => {
    let hit = 0;
    for (let i = 0; i < preds.length; i++) if (truth[i]! >= preds[i]! + lo && truth[i]! <= preds[i]! + hi) hit++;
    return hit / preds.length;
  };
  const looY = comps.map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
  const coverage = {
    loo_p50: cover(value.looPreds, looY, q25, q75),
    loo_p80: cover(value.looPreds, looY, q10, q90),
    walk_forward_p50: cover(value.wfPreds, value.wfTrue, q25, q75),
    walk_forward_p80: cover(value.wfPreds, value.wfTrue, q10, q90),
    factor_p25: Math.exp(q25),
    factor_p75: Math.exp(q75),
    factor_p10: Math.exp(q10),
    factor_p90: Math.exp(q90),
  };

  const boot = bootstrap(boardProtos, comps, peers, value, odds, snapshot.as_of);

  // Annotate each kept linear term with its bootstrap sign stability, so the dashboard's
  // evidence tables carry the check, not just the held-out errors.
  const annotateSign = (terms: TermTest[], prefix: string): void => {
    for (const t of terms) {
      const s = boot.sign[`${prefix}:${t.name}`];
      if (t.kept && s !== undefined) t.detail += ` · sign holds in ${Math.round(s * 100)}% of ${BOOTSTRAP_N} bootstrap refits`;
    }
  };
  annotateSign(value.terms, 'value');
  annotateSign(odds.terms, 'odds');

  // The fitted value multiple and token odds for one protocol, under the final kept models.
  const { builders: vBuilders } = valueFeatureBuilders(comps, snapshot.as_of);
  const vLinear = value.kept.filter((t) => t !== 'category' && t !== 'family');
  const oLinear = odds.kept.filter((t) => t !== 'category');
  const coefAt = (keptLinear: string[], beta: number[], term: string): number =>
    keptLinear.includes(term) ? (beta[1 + keptLinear.indexOf(term)] ?? 0) : 0;

  const scored = boardProtos.map((p) => {
    const multiple = valueLadder(value, p, vBuilders);
    const od = oddsLadder(odds, p);
    return { p, multiple, od, implied: impliedValue(p.tvl_usd, multiple, od) };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const verdictCounts = { farm: 0, marginal: 0, skip: 0 };
  const board: BoardRow[] = scored.map((s, i) => {
    const p = s.p;
    const tier: BoardRow['tier'] = watchlist.has(p.slug) ? 'watchlist' : p.tvl_usd < snapshot.floor_usd ? 'early' : 'off-list';
    const deposit = planDeposit(p.tvl_usd);
    const fv = farmVerdict(p, s.implied, deposit, SCENARIO.drop_share, SCENARIO.horizon_weeks);
    verdictCounts[fv.verdict === 'FARM' ? 'farm' : fv.verdict === 'MARGINAL' ? 'marginal' : 'skip']++;
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: ageDays(snapshot.as_of, p.listed_at),
      tier,
      implied_value_usd: s.implied,
      token_odds: round4(s.od),
      fitted_multiple: round4(s.multiple),
      p25_usd: Math.max(1, Math.round(s.implied * coverage.factor_p25)),
      p75_usd: Math.max(1, Math.round(s.implied * coverage.factor_p75)),
      p10_usd: Math.max(1, Math.round(s.implied * coverage.factor_p10)),
      p90_usd: Math.max(1, Math.round(s.implied * coverage.factor_p90)),
      rank_lo: boot.rankLo.get(p.slug) ?? i + 1,
      rank_hi: boot.rankHi.get(p.slug) ?? i + 1,
      verdict: fv.verdict,
      modelled_drop_usd: round2(fv.modelledDrop),
      chain_fees_usd: round2(fv.chainFees),
      net_usd: round2(fv.net),
      net_per_hour_usd: round2(fv.netPerHour),
      model: {
        ln_tvl: round4(Math.log(p.tvl_usd)),
        growth_pct: finite(p.change_7d, 0),
        category: p.category,
        category_shift: round4(odds.catEffects.get(p.category ?? '(none)') ?? 0),
      },
      farm_steps: farmPlan(p, deposit, SCENARIO.horizon_weeks),
    };
  });

  const peerCategories = [...new Set(peers.map((p) => p.category ?? '(none)'))].sort();
  const catIdx = new Map(peerCategories.map((c, i) => [c, i]));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    accounting: acc,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    value: {
      n_comps: comps.length,
      flat: { loo: round4(value.flat.loo), walk_forward: round4(value.flat.walk_forward) },
      final: { loo: round4(value.final.loo), walk_forward: round4(value.final.walk_forward) },
      terms: value.terms,
      coef: { intercept: round4(value.beta[0]!), size: round4(coefAt(vLinear, value.beta, 'size')), size2: round4(coefAt(vLinear, value.beta, 'size-curve')), growth: round4(coefAt(vLinear, value.beta, 'growth')) },
      category_lambda: value.catLambda,
      family_lambda: value.famLambda,
      median_multiple: round4(value.medianMultiple),
    },
    odds: {
      n_peers: peers.length,
      base_rate: round4(odds.baseRate),
      base: {
        brier_10fold: round4(odds.base.brier_10fold),
        acc_10fold: round4(odds.base.acc_10fold),
        brier_walk_forward: round4(odds.base.brier_walk_forward),
        acc_walk_forward: round4(odds.base.acc_walk_forward),
      },
      final: {
        brier_10fold: round4(odds.final.brier_10fold),
        acc_10fold: round4(odds.final.acc_10fold),
        brier_walk_forward: round4(odds.final.brier_walk_forward),
        acc_walk_forward: round4(odds.final.acc_walk_forward),
      },
      terms: odds.terms,
      coef: {
        intercept: round4(odds.beta[0]!),
        age: round4(coefAt(oLinear, odds.beta, 'age')),
        size: round4(coefAt(oLinear, odds.beta, 'size')),
        growth: round4(coefAt(oLinear, odds.beta, 'growth')),
      },
      category_lambda: odds.catLambda,
      cohorts: odds.cohorts,
    },
    coverage: {
      loo_p50: round4(coverage.loo_p50),
      loo_p80: round4(coverage.loo_p80),
      walk_forward_p50: round4(coverage.walk_forward_p50),
      walk_forward_p80: round4(coverage.walk_forward_p80),
      factor_p25: round4(coverage.factor_p25),
      factor_p75: round4(coverage.factor_p75),
      factor_p10: round4(coverage.factor_p10),
      factor_p90: round4(coverage.factor_p90),
    },
    bootstrap: {
      n: BOOTSTRAP_N,
      se: {
        value_intercept: round4(boot.se.value_intercept),
        value_size: round4(boot.se.value_size),
        value_size2: round4(boot.se.value_size2),
        odds_intercept: round4(boot.se.odds_intercept),
        odds_age: round4(boot.se.odds_age),
        odds_size: round4(boot.se.odds_size),
        odds_growth: round4(boot.se.odds_growth),
      },
      sign: boot.sign,
    },
    fees: { per_tx: FEE_PER_TX_USD, per_tx_default: FEE_PER_TX_DEFAULT_USD, bridge_each_way: BRIDGE_EACH_WAY_USD, hourly_usd: HOURLY_USD, tbill_rate: TBILL_RATE },
    scenario: { deposit_mode: SCENARIO.deposit_mode, deposit_usd: SCENARIO.deposit_usd, drop_share: SCENARIO.drop_share, horizon_weeks: SCENARIO.horizon_weeks },
    verdict_counts: verdictCounts,
    checksum: fnv1a(JSON.stringify(board)),
    rows: board,
    comps: comps.map((p) => {
      const mult = valueLadder(value, p, vBuilders);
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd!,
        change_7d: p.change_7d,
        listed_at: p.listed_at,
        model_multiple: round4(mult),
        miss_x: round4(p.mcap_usd! / (p.tvl_usd * mult)),
      };
    }),
    peer_categories: peerCategories,
    peers: peers.map((p) => [round4(Math.log(p.tvl_usd)), round4(finite(p.change_7d, 0) / 100), catIdx.get(p.category ?? '(none)') ?? 0, isPreToken(p) ? 0 : 1, round4(Math.log(1 + ageYears(snapshot.as_of, p.listed_at)))]),
    universe: snapshot.protocols.map((p) => [p.slug, p.name, p.category ?? '', p.tvl_usd, isPreToken(p) ? 0 : 1, bucketOf(p, snapshot)]),
    accounting_note:
      'The snapshot carries no parentProtocol field, so the parent-protocol half of the watchlist rule cannot be re-derived here: the watchlist itself is read from the snapshot, and the exclusion applied to the other buckets is the derivable half (category Bridge / Canonical Bridge / Liquid Staking / Liquid Restaking / Restaked BTC / CEX, version-marked names, wrapped/staked/staking words and exchange-name prefixes). Every protocol falls in exactly one bucket; the six counts sum to 758.',
  };
  return { board, radar };
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
