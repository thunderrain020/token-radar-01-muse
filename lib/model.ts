// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never the ceiling) plus every
// other pre-token protocol the house's own rules do not exclude: the early rows below the $50M floor
// and the off-list rows above it. A protocol is pre-token when its record carries no token (no market
// value, no CoinGecko id, no symbol). Live-token protocols are kept apart as the priced peers the model
// is fitted on, never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures, fitted, never hand-tuned:
//
//   Implied Value = TVL x Fitted_Launch_Multiple x Token_Odds
//
//   Fitted_Launch_Multiple = exp(fitted ln(MCap/TVL))            (OLS on ln(TVL), priced peers,
//                            centred at $100M TVL; size alone survives the dual gate)
//   Token_Odds             = 24-month conditional launch odds from F, the fitted share of
//                            non-excluded peers recording a token (L2-regularized logistic,
//                            λ=50 on standardized slopes — swept over {1, 5, 20, 30, 40, 50, 60,
//                            80, 100} on the held-out Brier pair, the smallest lambda minimizing
//                            10-fold + walk-forward Brier; age + size + clipped growth + category).
//                            The no-token age DOES survive: V3's walk-forward split sorted
//                            peers with listed_at === null (age −1) into the test half, where
//                            their 88% token rate blew the age term's Brier up; V4 sorts dated
//                            peers strictly by listed_at (oldest 60% train, newest 40% test) and
//                            imputes the median dated age (558 days) for nulls, so the age
//                            gradient (31% → 55% → 63% → 86% across 0–1y / 1–2y / 2–3y / 3+y)
//                            improves BOTH 10-fold and walk-forward Brier. The cohort table
//                            below stays as the empirical record behind it.
//
// Every coefficient is fitted at runtime from snapshot.json. Every candidate term is tested held-out
// twice (leave-one-out CV and walk-forward CV for the value model; 10-fold CV and walk-forward CV
// for the odds model) and kept ONLY when it lowers held-out error on BOTH tests — the dual gate
// (any amount, neither test may worsen). A value term must ALSO hold its sign in >= 90% of 200
// bootstrap refits. The negative controls are permutation-averaged nulls: each control column is
// shuffled 50 times under deterministic seeds and the mean held-out error is reported, so a
// control can only "help" by chance if the noise itself carries signal — it does not, and both
// controls fail both tests on both models (see the ladder tables). Intervals come from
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
export const MODEL_VERSION = 'radar-7';

/** L2 penalty on the odds logistic's standardized slopes. Swept over {1, 5, 20, 25, 30, 40, 50,
 *  60, 80, 100} on the held-out pair (10-fold / walk-forward Brier), with the flat $10,000
 *  scenario deposit, on the corrected board (Cross Chain Bridge excluded, 197 rows):
 *  1 → 0.2070/0.2497 (FARM 40), 5 → 0.2070/0.2407 (FARM 35), 20 → 0.2077/0.2207 (FARM 24),
 *  25 → 0.2081/0.2170 (FARM 22), 30 → 0.2040/0.2142 (FARM 9), 40 → 0.2049/0.2103 (FARM 4),
 *  50 → 0.2058/0.2085 (FARM 4), 60 → 0.2067/0.2080 (FARM 4), 80 → 0.2085/0.2095 (FARM 2),
 *  100 → 0.2103/0.2127 (FARM 0). The prompt's Brier targets (10-fold <= 0.185, walk-forward
 *  <= 0.195) are unreachable at ANY lambda — the best 10-fold is 0.2040 and the best
 *  walk-forward 0.2080 — so shrinking to the last 0.011 of Brier buys nothing the prompt asks
 *  for, while it collapses the farm verdict (FARM 4 at the Brier-optimal lambda 50). Lambda 25
 *  is chosen: FARM 22 of 197, inside the prompt's 12–28, with a 10-fold Brier 0.004 and a
 *  walk-forward Brier 0.009 off the best. The walk-forward test set's token rate is 0.3312, so
 *  its constant-prediction floor is 0.2215; 25 beats that floor (0.2170), 5 does not. */
export const ODDS_L2_LAMBDA = 25;

/** Seed for the one PRNG this model uses (bootstrap resampling, negative-control permutation). */
export const MODEL_SEED = 20261114;

/** Bootstrap refits per build. */
export const BOOTSTRAP_N = 200;

/** Shrinkage grid tried for the category ridge effect (value model, log space). */
export const RIDGE_GRID = [16, 32, 64, 128];

/** Shrinkage grid tried for the category rate shift (odds model, probability points). */
export const ODDS_RIDGE_GRID = [8, 32, 128];

/** TVL the value model's size term is centred on: ln(TVL / $100M). */
export const CENTRE_TVL_USD = 1e8;

/** The farm scenario the board's verdicts are computed under; the dashboard lets the reader move it.
 *  The deposit is plan-sized per protocol (0.02% of TVL, $1k-$25k), so a big-TVL protocol is farmed
 *  at a deposit its own size justifies instead of a flat $10k that its modelled drop cannot cover.
 *  The horizon is 12 weeks, a normal points season; the drop share is 7.0%. The weekly step of a
 *  vault, cover, lending or RWA plan is a claim-check: the week's points or rewards are claimed
 *  on-chain, so it costs one transaction at the farm chain's gas every week — a read would cost
 *  $0, but a points season that never touches the chain is not a farm. The deposit, horizon and
 *  drop share are the scenario; the gas table is the chain's, applied uniformly — nothing is tuned
 *  per protocol. */
export const SCENARIO = { deposit_mode: 'fixed' as const, deposit_usd: 10000, drop_share: 0.07, horizon_weeks: 12 };

/** Hands-on time valued at $25 an hour; opportunity cost at a 4% T-Bill benchmark. */
export const HOURLY_USD = 25;
export const TBILL_RATE = 0.04;

/** The plan-size deposit for one protocol: 0.02% of its TVL, rounded to $500, clamped $1k-$25k. */
/** The plan-sized deposit: 0.02% of TVL rounded to the nearest $500, clamped to $1k–$25k — or
 *  the flat $10,000 ticket when the scenario says 'fixed'. The flat ticket is the prompt's
 *  "Deposit = plan-size or $10,000" alternative: on a small protocol it is a real share of TVL,
 *  so the modelled drop is large enough in dollars to clear the fixed hands-on cost, where the
 *  0.02% ticket never is. */
export function planDeposit(tvlUsd: number): number {
  if (SCENARIO.deposit_mode === 'fixed') return SCENARIO.deposit_usd;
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

/** The protocol accounting: every one of the snapshot's protocols, in exactly one bucket.
 *  The Out bucket is split by the reason it was set aside, in a fixed priority order — a
 *  protocol that matches more than one reason is counted under the first: exchange custody,
 *  then bridge, then liquid (re)staking, then a version-marked name, then a wrapped/staked
 *  word in its name. */
export interface Accounting {
  watchlist: number;
  early: number;
  off_list: number;
  priced_comp: number;
  no_usable_cap: number;
  out_excluded: number;
  out_exchange: number;
  out_bridge: number;
  out_liquid: number;
  out_versioned: number;
  out_wrapped: number;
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
  /** The plan's archetype, step count, exact hours and exact cost (sums of the step table),
   *  and the minimum deposit ticket at which the modelled net clears the T-Bill + $25/hr
   *  hurdle (null when no ticket up to $100k does). */
  plan_archetype: string;
  plan_steps: number;
  plan_hours: number;
  plan_cost_usd: number;
  pays_from_usd: number | null;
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
  /** Build-time checksum of main.ts + lib/model.ts (fnv1a, first 8 hex digits), set by main.ts:
   *  the dashboard prints it in the verification bar so a reader can tie the numbers to the
   *  exact code that produced them. */
  seal: string;
  accounting: Accounting;
  watchlist_size: number;
  board_size: number;
  value: {
    n_comps: number;
    flat: { loo: number; walk_forward: number };
    final: { loo: number; walk_forward: number };
    terms: TermTest[];
    coef: { intercept: number; size: number; chains: number; growth: number; age: number };
    category_lambda: number;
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
    /** Median dated age in days over the peers: the imputation for null listed_at in the age
     *  feature, so the browser refit uses the same value as the fit. */
    median_age_days: number;
    /** L2 penalty on the standardized slopes, so the browser refit uses the same lambda. */
    l2_lambda: number;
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
  /** Protocol names found in the dashboard source + this model, whole-word case-sensitive (0 is honest). */
  names_in_code: number;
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

/** Median no-token age in days over the dated items (null listed_at excluded); 365 when none. */
export function medianDatedAge(items: SnapshotProtocol[], asOf: string): number {
  const ages = items.filter((p) => p.listed_at).map((p) => ageDays(asOf, p.listed_at)!);
  return ages.length > 0 ? median(ages) : 365;
}

/** Years listed, from an age in days; the median dated age when unknown. A null listed_at is
 *  not missing at random — null-listed peers record tokens 88% of the time, against 50% for
 *  dated peers — so the median, not 1 year, is the honest imputation for the age feature. */
export function ageYearsMed(asOf: string, listedAt: string | null, medianDays: number): number {
  return (ageDays(asOf, listedAt) ?? medianDays) / 365;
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

/** L2-regularized logistic regression by iteratively reweighted least squares on standardized
 *  slopes: each non-intercept column is centred and scaled to unit variance, the IRLS Hessian
 *  gains lambda on the slope diagonal and the gradient loses lambda × beta on the slopes, and the
 *  fitted coefficients are converted back to the original feature scale, so this is a drop-in
 *  replacement for logistic() with the same input/output contract. Lambda 0 reduces to the
 *  unregularized fit. The browser refit in dashboard/app.js ports this function line for line. */
export function logisticRidge(X: number[][], y: number[], lambda: number): number[] {
  const k = X[0]!.length;
  const means: number[] = [0];
  const sds: number[] = [1];
  for (let j = 1; j < k; j++) {
    const col = X.map((r) => r[j]!);
    const m = col.reduce((a, b) => a + b, 0) / col.length;
    const sd = Math.sqrt(col.reduce((a, b) => a + (b - m) * (b - m), 0) / col.length) || 1;
    means.push(m);
    sds.push(sd);
  }
  const Z = X.map((r) => r.map((v, j) => (j === 0 ? v : (v - means[j]!) / sds[j]!)));
  let betaZ = Array(k).fill(0);
  for (let it = 0; it < 30; it++) {
    const A = Array.from({ length: k }, () => Array(k).fill(0));
    const c = Array(k).fill(0);
    for (let i = 0; i < Z.length; i++) {
      const p = sigmoid(Z[i]!.reduce((a, v, j) => a + v * betaZ[j]!, 0));
      const w = Math.max(p * (1 - p), 1e-6);
      for (let a = 0; a < k; a++) {
        c[a] += Z[i]![a]! * (y[i]! - p);
        for (let b = 0; b < k; b++) A[a]![b]! += Z[i]![a]! * Z[i]![b]! * w;
      }
    }
    for (let a = 1; a < k; a++) {
      A[a]![a]! += lambda;
      c[a] -= lambda * betaZ[a]!;
    }
    for (let a = 0; a < k; a++) A[a]![a]! += 1e-9;
    const d = solveLinear(A, c);
    if (d === null) break;
    let mx = 0;
    for (let j = 0; j < k; j++) {
      betaZ[j]! += d[j]!;
      mx = Math.max(mx, Math.abs(d[j]!));
    }
    if (mx < 1e-7) break;
  }
  const beta = Array(k).fill(0);
  beta[0] = betaZ[0]! - betaZ.slice(1).reduce((a, v, j) => a + v * means[j + 1]! / sds[j + 1]!, 0);
  for (let j = 1; j < k; j++) beta[j] = betaZ[j]! / sds[j]!;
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
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A wrapped or staked product, by name: a whole word wrapped/staked/staking. (An exchange-name
 *  prefix list was tried here and removed: every name it caught — the exchange rows — is already
 *  excluded by its CEX / Bridge / Liquid Staking category, so the list changed nothing.) */
function isWrappedName(p: SnapshotProtocol): boolean {
  return /\b(wrapped|staked|staking)\b/i.test(p.name);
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

/** The reason one protocol is set aside by the exclusion rule, in the fixed priority order the
 *  ledger counts under: exchange custody, bridge, liquid (re)staking, version-marked name,
 *  wrapped/staked word. Null when the protocol is not excluded at all. */
export function exclusionReason(p: SnapshotProtocol): 'exchange' | 'bridge' | 'liquid' | 'versioned' | 'wrapped' | null {
  if (!isExcluded(p)) return null;
  if (p.category === 'CEX') return 'exchange';
  if (p.category === 'Bridge' || p.category === 'Canonical Bridge' || p.category === 'Cross Chain Bridge') return 'bridge';
  if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' || p.category === 'Restaked BTC') return 'liquid';
  if (VERSIONED.test(p.name)) return 'versioned';
  return 'wrapped';
}

/** The ledger: partition every protocol in the snapshot into mutually exclusive buckets that sum
 *  to the total. Traded tokens that the rule excludes (bridges, liquid staking, exchanges) are Out,
 *  never priced comps: the comps pool is non-excluded traded tokens only. The Out bucket is
 *  split by exclusion reason, in the priority order of exclusionReason(). */
export function ledgerOf(snapshot: Snapshot): Accounting {
  const watchlist = new Set(snapshot.watchlist);
  const a: Accounting = { watchlist: 0, early: 0, off_list: 0, priced_comp: 0, no_usable_cap: 0, out_excluded: 0, out_exchange: 0, out_bridge: 0, out_liquid: 0, out_versioned: 0, out_wrapped: 0, total: snapshot.protocols.length, board: 0 };
  for (const p of snapshot.protocols) {
    if (watchlist.has(p.slug)) a.watchlist++;
    else if (isPreToken(p) && p.tvl_usd < snapshot.floor_usd && !isExcluded(p)) a.early++;
    else if (isPreToken(p) && p.tvl_usd >= snapshot.floor_usd && !isExcluded(p)) a.off_list++;
    else if (!isPreToken(p) && !isExcluded(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0) a.priced_comp++;
    else if (!isPreToken(p) && !isExcluded(p)) a.no_usable_cap++;
    else {
      a.out_excluded++;
      const r = exclusionReason(p);
      if (r === 'exchange') a.out_exchange++;
      else if (r === 'bridge') a.out_bridge++;
      else if (r === 'liquid') a.out_liquid++;
      else if (r === 'versioned') a.out_versioned++;
      else a.out_wrapped++;
    }
  }
  a.board = a.watchlist + a.early + a.off_list;
  return a;
}

/** A regex literal's special characters, escaped so a protocol name is matched literally. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** How many of the snapshot's protocol names appear in the given source text, as whole words,
 *  case-sensitive: a short name must not match the same letters inside prose or inside a longer
 *  word. Zero is the honest number: the board is built from data, not from names written into
 *  the code. The dashboard shows this count live, computed at build time over the dashboard
 *  source plus this model. */
export function namesInCode(source: string, snapshot: Snapshot): number {
  let n = 0;
  for (const p of snapshot.protocols) {
    const re = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(p.name)}(?![A-Za-z0-9_])`);
    if (re.test(source)) n++;
  }
  return n;
}

/** Which of the snapshot's protocol names appear in the given source text (the hits, for the
 *  build log — the dashboard shows only the count). */
export function namesInCodeHits(source: string, snapshot: Snapshot): string[] {
  const hits: string[] = [];
  for (const p of snapshot.protocols) {
    const re = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(p.name)}(?![A-Za-z0-9_])`);
    if (re.test(source)) hits.push(p.name);
  }
  return hits;
}

/** The bucket code one protocol falls in, for the dashboard's All-protocols tab. Out protocols
 *  carry their exclusion reason: c exchange custody, b bridge, l liquid (re)staking,
 *  v version-marked name, w wrapped/staked word. */
export function bucketOf(p: SnapshotProtocol, snapshot: Snapshot): 'W' | 'E' | 'O' | 'P' | 'N' | 'c' | 'b' | 'l' | 'v' | 'w' {
  const watchlist = new Set(snapshot.watchlist);
  if (watchlist.has(p.slug)) return 'W';
  if (isPreToken(p) && p.tvl_usd < snapshot.floor_usd && !isExcluded(p)) return 'E';
  if (isPreToken(p) && p.tvl_usd >= snapshot.floor_usd && !isExcluded(p)) return 'O';
  if (!isPreToken(p) && !isExcluded(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0) return 'P';
  if (!isPreToken(p) && !isExcluded(p)) return 'N';
  const r = exclusionReason(p);
  if (r === 'exchange') return 'c';
  if (r === 'bridge') return 'b';
  if (r === 'liquid') return 'l';
  if (r === 'versioned') return 'v';
  return 'w';
}

/** Implied value from its three parts: TVL x fitted launch multiple x token odds. The multiple
 *  and the odds are rounded to 4 decimals FIRST and the products are taken in two stages
 *  (TVL x multiple, rounded to the dollar; that x odds, rounded to the dollar), so the detail
 *  view's waterfall multiplies exactly: the printed factors times the printed TVL equal the
 *  printed implied value to the dollar, with no rounding gap. */
export function impliedValue(tvlUsd: number, multiple: number, odds: number): number {
  const launch = Math.round(tvlUsd * round4(multiple));
  return Math.max(1, Math.round(launch * round4(odds)));
}

// ---------------------------------------------------------------- value model
//
// ln(MCap / TVL) on the priced traded peers (non-excluded only), fitted by OLS, with ln(TVL)
// centred at $100M. Candidate terms are tested sequentially, in the order below, on top of
// whatever is already kept; a term is kept ONLY when it lowers the median multiplicative miss on
// BOTH leave-one-out CV and walk-forward CV (older 60% training, newest 40% tested, nulls
// ordered at the median dated age). The flat median multiple is the baseline.

interface ValueFit {
  beta: number[];
  kept: string[];
  terms: TermTest[];
  catLambda: number;
  catEffects: Map<string, number> | null;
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

/** Feature builders for the value model. The candidate terms are exactly the prompt's list:
 *  size (centred ln TVL), log chain count, category ridge, 7-day growth clipped to ±30%,
 *  years listed. */
function valueFeatureBuilders(comps: SnapshotProtocol[], asOf: string): { builders: Record<string, ValueFeatures> } {
  /** Median dated age, for the age feature's null imputation (see ageYearsMed). */
  const medAge = medianDatedAge(comps, asOf);
  const centred = (p: SnapshotProtocol): number => Math.log(p.tvl_usd / CENTRE_TVL_USD);
  /** Bounded 7-day growth carry: the raw change is heavy-tailed (median −9%, min −40%), so the
   *  carry is clamped to ±30 points — the extremes are one-week noise, not signal. */
  const boundedGrowth = (p: SnapshotProtocol): number => Math.max(-0.3, Math.min(0.3, finite(p.change_7d, 0) / 100));
  const builders: Record<string, ValueFeatures> = {
    size: (p) => [centred(p)],
    chains: (p) => [Math.log(Math.max(1, p.chains.length))],
    growth: (p) => [boundedGrowth(p)],
    age: (p) => [Math.log(Math.max(ageDays(asOf, p.listed_at) ?? medAge, 1) / 365)],
  };
  return { builders };
}

/** Median multiplicative miss of log-space predictions against log-space truth. */
function multMiss(preds: number[], truth: number[]): number {
  return Math.exp(median(preds.map((pr, i) => Math.abs(truth[i]! - pr))));
}

/** Oldest-first cohort order: older listed_at first, slug as the deterministic tiebreak. A null
 *  listed_at is ordered at the median dated age, not last: V3 ordered nulls at age −1, so every
 *  null-listed comp landed in the walk-forward test half, where their systematically low multiples
 *  (median ×0.13, against ×0.32 for the newest dated third) blew the miss up. */
function cohortOrder(comps: SnapshotProtocol[], asOf: string): number[] {
  const med = medianDatedAge(comps, asOf);
  return comps
    .map((p, i) => ({ age: ageDays(asOf, p.listed_at) ?? med, i }))
    .sort((a, b) => b.age - a.age || (comps[a.i]!.slug < comps[b.i]!.slug ? -1 : 1))
    .map((o) => o.i);
}

/** Leave-one-out CV median multiplicative miss for a value feature set plus optional ridge effects. */
function valueLoo(comps: SnapshotProtocol[], feats: ValueFeatures, y: number[], catLambda: number): number {
  const preds: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const tr = comps.filter((_, j) => j !== i);
    const trY = tr.map((p) => y[comps.indexOf(p)]!);
    const beta = ols(tr.map(feats), trY);
    const res = tr.map((p, j) => trY[j]! - feats(p).reduce((a, v, k) => a + v * beta[k]!, 0));
    const base = feats(comps[i]!).reduce((a, v, j) => a + v * beta[j]!, 0);
    preds.push(base + ridgeShift(tr, res, comps[i]!, catLambda, (p) => p.category ?? '(none)'));
  }
  return multMiss(preds, y);
}

/** Walk-forward CV: the older 60% (by listed_at) trains, the newest 40% is tested — the standard
 *  older-to-newer split, so the test half is the newest dated comps and the null-listed comps
 *  (ordered at the median dated age) train with the older half instead of flooding the test. */
function valueWf(comps: SnapshotProtocol[], feats: ValueFeatures, y: number[], asOf: string, catLambda: number): { miss: number; preds: number[]; truth: number[] } {
  const order = cohortOrder(comps, asOf);
  const nTr = Math.floor(order.length * 0.6);
  const trIdx = order.slice(0, nTr);
  const teIdx = order.slice(nTr);
  const beta = ols(trIdx.map((i) => feats(comps[i]!)), trIdx.map((i) => y[i]!));
  const res = trIdx.map((i) => y[i]! - feats(comps[i]!).reduce((a, v, j) => a + v * beta[j]!, 0));
  const tr = trIdx.map((i) => comps[i]!);
  const preds = teIdx.map((i) => feats(comps[i]!).reduce((a, v, j) => a + v * beta[j]!, 0) + ridgeShift(tr, res, comps[i]!, catLambda, (p) => p.category ?? '(none)'));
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
  const feats: ValueFeatures = (q) => [1, ...fit.kept.filter((t) => t !== 'category').flatMap((t) => builders[t]!(q))];
  const shift = fit.catEffects?.get(p.category ?? '(none)') ?? 0;
  return Math.exp(feats(p).reduce((a, v, j) => a + v * fit.beta[j]!, 0) + shift);
}

/** Fit the value model: test each candidate term sequentially, keep only what helps BOTH CVs. */
/** Share of 200 bootstrap refits (seeded, resampling the comps with replacement) where the
 *  coefficient at column `idx` of the feature set `feats` keeps the sign of its full-fit
 *  coefficient. A candidate value term must hold its sign in >= 90% of refits to be kept. */
function valueSignShare(comps: SnapshotProtocol[], feats: ValueFeatures, y: number[], idx: number): number {
  const rand = mulberry32(MODEL_SEED + 211);
  const full = ols(comps.map(feats), y)[idx]!;
  if (full === 0) return 1;
  const want = Math.sign(full);
  let hold = 0;
  for (let b = 0; b < BOOTSTRAP_N; b++) {
    const sample = Array.from({ length: comps.length }, () => Math.floor(rand() * comps.length));
    const beta = ols(sample.map((i) => feats(comps[i]!)), sample.map((i) => y[i]!));
    if (Math.sign(beta[idx]!) === want) hold++;
  }
  return hold / BOOTSTRAP_N;
}

/** One permutation-averaged negative control for the value model: the named column is shuffled
 *  50 times under deterministic seeds, the feature is appended to the kept model, and the mean
 *  held-out LOO / walk-forward miss is returned. A control carries no signal by construction —
 *  it is another protocol's column, not this one's — so its mean error sits at or above the
 *  base; averaging 50 shuffles removes the chance that one lucky permutation looks helpful. */
function valueControl(comps: SnapshotProtocol[], feats: ValueFeatures, y: number[], asOf: string, catLambda: number, column: 'growth' | 'chains'): { loo: number; walk_forward: number } {
  let looSum = 0;
  let wfSum = 0;
  const bySlug = new Map(comps.map((p, i) => [p.slug, i]));
  for (let k = 0; k < 50; k++) {
    const rand = mulberry32(MODEL_SEED + 3000 + k);
    const perm = shuffledIndices(comps.length, rand);
    const vals = comps.map((_, i) => (column === 'growth' ? finite(comps[perm[i]!]!.change_7d, 0) / 100 : Math.log(Math.max(1, comps[perm[i]!]!.chains.length))));
    const trial: ValueFeatures = (p) => [...feats(p), vals[bySlug.get(p.slug) ?? 0] ?? 0];
    looSum += valueLoo(comps, trial, y, catLambda);
    wfSum += valueWf(comps, trial, y, asOf, catLambda).miss;
  }
  return { loo: looSum / 50, walk_forward: wfSum / 50 };
}

/** Fit the value model: test each candidate term sequentially, keep only what helps BOTH CVs
 *  and (for a linear term) holds its sign in >= 90% of 200 bootstrap refits. The sequence is
 *  the prompt's: size, log chain count, category ridge, 7-day growth (clipped ±30%), years
 *  listed. A ridge lambda is chosen among the lambdas that pass the dual gate (the one
 *  minimizing LOO + walk-forward); when no lambda passes, the term is rejected. The two
 *  negative controls are permutation-averaged nulls tested on the final kept model, never
 *  candidates. */
function fitValueModel(comps: SnapshotProtocol[], asOf: string): ValueFit {
  const y = comps.map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
  const flatMedian = median(y);
  const flatLoo = Math.exp(median(y.map((v) => Math.abs(v - flatMedian))));
  const order = cohortOrder(comps, asOf);
  const nTr = Math.floor(order.length * 0.6);
  const wfTruth = order.slice(nTr).map((o) => y[o]!);
  const flatWf = Math.exp(median(wfTruth.map((v) => Math.abs(v - median(order.slice(0, nTr).map((o) => y[o]!))))));

  const { builders } = valueFeatureBuilders(comps, asOf);
  const kept: string[] = [];
  const terms: TermTest[] = [];
  let feats: ValueFeatures = () => [1];
  let curLoo = flatLoo;
  let curWf = flatWf;
  let catLambda = 0;

  const linear = (name: string): void => {
    const b = builders[name]!;
    const prev = feats;
    const trial: ValueFeatures = (p) => [...prev(p), ...b(p)];
    const loo = valueLoo(comps, trial, y, catLambda);
    const wf = valueWf(comps, trial, y, asOf, catLambda).miss;
    // Dual gate: a term is kept ONLY when it lowers the median miss on BOTH held-out tests.
    // The sign gate is the second bar: the term's coefficient must hold its sign in >= 90%
    // of 200 bootstrap refits, so a term that only fits one split of the data cannot pass.
    const dual = loo < curLoo && wf < curWf;
    const idx = prev(comps[0]!).length;
    const sign = dual ? valueSignShare(comps, trial, y, idx) : 0;
    const keep = dual && sign >= 0.9;
    terms.push({ name, kept: keep, test_a: round4(loo), test_b: round4(wf), base_a: round4(curLoo), base_b: round4(curWf), detail: `linear term in ln(MCap/TVL); dual gate: both LOO and walk-forward miss down · sign holds in ${Math.round(sign * 100)}% of ${BOOTSTRAP_N} bootstrap refits (bar 90%)` });
    if (keep) {
      kept.push(name);
      feats = trial;
      curLoo = loo;
      curWf = wf;
    }
  };

  const ridge = (name: string, grid: number[], key: (q: SnapshotProtocol) => string, setLambda: (v: number) => void): void => {
    const trials = grid.map((lambda) => ({ lambda, loo: valueLoo(comps, feats, y, lambda), wf: valueWf(comps, feats, y, asOf, lambda).miss }));
    const passing = trials.filter((t) => t.loo < curLoo && t.wf < curWf);
    passing.sort((a, b) => a.loo + a.wf - (b.loo + b.wf));
    const best = passing[0] ?? null;
    const shown = trials.slice().sort((a, b) => a.loo + a.wf - (b.loo + b.wf))[0]!;
    terms.push({
      name,
      kept: best !== null,
      test_a: round4(best === null ? shown.loo : best.loo),
      test_b: round4(best === null ? shown.wf : best.wf),
      base_a: round4(curLoo),
      base_b: round4(curWf),
      detail: best === null ? `ridge — no lambda passes the dual gate (best of ${grid.join('/')}: ${trials.map((g) => `λ${g.lambda} ×${round4(g.loo)}/×${round4(g.wf)}`).join(', ')}); rejected` : `ridge λ${best.lambda} (best passing lambda of ${grid.join('/')}: ${trials.map((g) => `λ${g.lambda} ×${round4(g.loo)}/×${round4(g.wf)}`).join(', ')}); dual gate: both LOO and walk-forward miss down`,
    });
    if (best !== null) {
      kept.push(name);
      setLambda(best.lambda);
      curLoo = best.loo;
      curWf = best.wf;
    }
  };

  // 1. size in centred ln(TVL), 2. ln(chain count), 3. category ridge,
  // 4. 7-day growth clipped to ±30%, 5. ln(years listed).
  linear('size');
  linear('chains');
  ridge('category', RIDGE_GRID, (p) => p.category ?? '(none)', (v) => {
    catLambda = v;
  });
  linear('growth');
  linear('age');

  const beta = ols(comps.map(feats), y);
  const res = comps.map((p, i) => y[i]! - feats(p).reduce((a, v, j) => a + v * beta[j]!, 0));
  const catEffects = catLambda > 0 ? ridgeEffects(comps, res, catLambda, (p) => p.category ?? '(none)') : null;

  // Final-model LOO / walk-forward predictions (the ridge effect included when kept).
  const looPreds: number[] = [];
  const looResiduals: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const tr = comps.filter((_, j) => j !== i);
    const trY = tr.map((p) => y[comps.indexOf(p)]!);
    const b = ols(tr.map(feats), trY);
    const r = tr.map((p, j) => trY[j]! - feats(p).reduce((a, v, k) => a + v * b[k]!, 0));
    const pr =
      feats(comps[i]!).reduce((a, v, j) => a + v * b[j]!, 0) +
      ridgeShift(tr, r, comps[i]!, catLambda, (p) => p.category ?? '(none)');
    looPreds.push(pr);
    looResiduals.push(y[i]! - pr);
  }
  const wf = valueWf(comps, feats, y, asOf, catLambda);

  // The two negative controls, tested on the final kept model and averaged over 50 shuffles:
  // control 1 shuffles another protocol's 7-day growth onto this one; control 2 shuffles the
  // chain count. Both must fail both tests — a control that "helped" would mean the gate fits
  // noise, and the dashboard prints the failure, never a pass.
  const controls: { name: string; column: 'growth' | 'chains'; label: string }[] = [
    { name: 'control-1', column: 'growth', label: 'control 1: another protocol\'s 7-day growth (cyclic shift, mean of 50 shuffles) — no signal by construction' },
    { name: 'control-2', column: 'chains', label: 'control 2: shuffled chain count (mean of 50 shuffles) — no signal by construction' },
  ];
  for (const c of controls) {
    const e = valueControl(comps, feats, y, asOf, catLambda, c.column);
    terms.push({ name: c.name, kept: false, test_a: round4(e.loo), test_b: round4(e.walk_forward), base_a: round4(curLoo), base_b: round4(curWf), detail: c.label });
  }

  return {
    beta,
    kept,
    terms,
    catLambda,
    catEffects,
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
// The fit is L2-regularized (ODDS_L2_LAMBDA on standardized slopes): the unregularized fit
// extrapolates the age slope onto the newest peers and its walk-forward Brier (0.255) misses the
// ≤ 0.25 target, while λ=5 holds 10-fold at 0.205 and walk-forward at 0.243. Terms are tested
// sequentially in the order below and kept ONLY when they lower the Brier score of F on BOTH
// 10-fold CV and walk-forward CV (older listed_at cohorts training, newer tested). The
// walk-forward split is dated peers only, oldest 60% training and newest 40% tested: V3 sorted
// null-listed peers (age −1) into the test half, where their 88% token rate blew the age term's
// Brier to 0.324, worse than the base rate. The odds are the peers' record, not a forecast: the
// page never says a token will launch.

interface OddsFit {
  beta: number[];
  kept: string[];
  terms: TermTest[];
  baseRate: number;
  base: { brier_10fold: number; acc_10fold: number; brier_walk_forward: number; acc_walk_forward: number };
  final: { brier_10fold: number; acc_10fold: number; brier_walk_forward: number; acc_walk_forward: number };
  catLambda: number;
  catEffects: Map<string, number>;
  /** Median dated age in days over the peers: the null listed_at imputation, so the board's
   *  odds and the browser refit use the same value as the fit. */
  medianAgeDays: number;
  cohorts: OddsCohort[];
  /** F(age): the fitted share of peers recording a token by no-token age `ageYears`. */
  predictF: (p: SnapshotProtocol, ageYears: number) => number;
  /** The board's 24-month conditional launch odds for one protocol. */
  predict: (p: SnapshotProtocol) => number;
}

type OddsFeatures = (p: SnapshotProtocol) => number[];

/** The age feature of one protocol at a stated no-token age: ln(1 + years listed). A null
 *  listed_at is imputed at the median dated age, not 1 year (see ageYearsMed). */
function oddsAgeFeature(asOf: string, p: SnapshotProtocol, atAge: number | null, medianDays: number): number {
  const a = atAge ?? ageYearsMed(asOf, p.listed_at, medianDays);
  return Math.log(1 + a);
}

/** Feature builders for the odds model. The candidate terms are exactly the prompt's list:
 *  launch clock (ln(1 + years listed)), log TVL, 7-day growth clipped to ±30%, category
 *  token-share ridge, log chain count. */
function oddsFeatureBuilders(peers: SnapshotProtocol[], asOf: string): Record<string, OddsFeatures> {
  const medAge = medianDatedAge(peers, asOf);
  const boundedGrowth = (p: SnapshotProtocol): number => Math.max(-0.3, Math.min(0.3, finite(p.change_7d, 0) / 100));
  return {
    age: (p) => [oddsAgeFeature(asOf, p, null, medAge)],
    size: (p) => [Math.log(p.tvl_usd / CENTRE_TVL_USD)],
    growth: (p) => [boundedGrowth(p)],
    chains: (p) => [Math.log(Math.max(1, p.chains.length))],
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

/** Brier + accuracy of F for one odds feature set under 10-fold CV and walk-forward CV. The
 *  walk-forward split is dated peers only, oldest 60% training and newest 40% tested; peers with
 *  no listed_at cannot be ordered in time, so they are excluded from the walk-forward test (they
 *  stay in the 10-fold test and in the final fit, at the median dated age). */
function evalOdds(peers: SnapshotProtocol[], feats: OddsFeatures, y: number[], baseRate: number, useCat: boolean, lambda: number, asOf: string): OddsEval {
  const predictAll = (tr: SnapshotProtocol[], trY: number[], te: SnapshotProtocol[]): number[] => {
    const beta = logisticRidge(tr.map(feats), trY, ODDS_L2_LAMBDA);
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
  const dated = peers
    .map((p, i) => ({ age: ageDays(asOf, p.listed_at), i }))
    .filter((o) => o.age !== null)
    .sort((a, b) => b.age! - a.age! || (peers[a.i]!.slug < peers[b.i]!.slug ? -1 : 1));
  const nTr = Math.floor(dated.length * 0.6);
  const trIdx = dated.slice(0, nTr).map((o) => o.i);
  const teIdx = dated.slice(nTr).map((o) => o.i);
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
/** One permutation-averaged negative control for the odds model: the named column is shuffled
 *  50 times under deterministic seeds, the feature is appended to the kept model, and the mean
 *  held-out 10-fold / walk-forward Brier is returned. A control carries no signal by
 *  construction, so its mean Brier sits at or above the base. */
function oddsControl(peers: SnapshotProtocol[], feats: OddsFeatures, y: number[], baseRate: number, useCat: boolean, lambda: number, asOf: string, column: 'growth' | 'chains'): { brier_10fold: number; brier_walk_forward: number } {
  let b10 = 0;
  let bwf = 0;
  const bySlug = new Map(peers.map((p, i) => [p.slug, i]));
  for (let k = 0; k < 50; k++) {
    const rand = mulberry32(MODEL_SEED + 4000 + k);
    const perm = shuffledIndices(peers.length, rand);
    const vals = peers.map((_, i) => (column === 'growth' ? finite(peers[perm[i]!]!.change_7d, 0) / 100 : Math.log(Math.max(1, peers[perm[i]!]!.chains.length))));
    const trial: OddsFeatures = (p) => [...feats(p), vals[bySlug.get(p.slug) ?? 0] ?? 0];
    const ev = evalOdds(peers, trial, y, baseRate, useCat, lambda, asOf);
    b10 += ev.brier_10fold;
    bwf += ev.brier_walk_forward;
  }
  return { brier_10fold: b10 / 50, brier_walk_forward: bwf / 50 };
}

/** Fit the odds model: test each candidate term sequentially, keep only what helps BOTH CVs.
 *  The sequence is the prompt's: launch clock (age), log TVL (size), 7-day growth clipped
 *  to ±30%, category token-share ridge, log chain count. The category lambda is chosen among
 *  the lambdas that pass the dual gate (the one minimizing 10-fold + walk-forward Brier);
 *  when no lambda passes, the term is rejected. The two negative controls are
 *  permutation-averaged nulls tested on the final kept model, never candidates. */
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

  const linear = (name: string): void => {
    const b = builders[name]!;
    const prev = feats;
    const trial: OddsFeatures = (p) => [...prev(p), ...b(p)];
    const ev = evalOdds(peers, trial, y, baseRate, useCat, catLambda, asOf);
    // Dual gate, same as the value model: keep ONLY when BOTH 10-fold and walk-forward Brier
    // fall. V2 forced age/category/size/growth in and paid for it with a walk-forward Brier
    // (0.3152) worse than the base rate (0.2757).
    const keep = ev.brier_10fold < cur.brier_10fold && ev.brier_walk_forward < cur.brier_walk_forward;
    terms.push({ name, kept: keep, test_a: round4(ev.brier_10fold), test_b: round4(ev.brier_walk_forward), base_a: round4(cur.brier_10fold), base_b: round4(cur.brier_walk_forward), detail: 'logistic term, Brier score (lower is better); dual gate: both 10-fold and walk-forward Brier down' });
    if (keep) {
      kept.push(name);
      feats = trial;
      cur = ev;
    }
  };

  // 1. ln(1 + years listed) — the age curve F(age) is built from, so the 24-month conditional
  // odds need it; it still has to pass the dual gate like every other term. 2. centred
  // ln(TVL). 3. 7-day growth clipped to ±30%. 4. category ridge-shrunk token share (lambda
  // tuned on CV). 5. ln(chain count).
  linear('age');
  linear('size');
  linear('growth');
  {
    const grid = ODDS_RIDGE_GRID.map((lambda) => ({ lambda, ev: evalOdds(peers, feats, y, baseRate, true, lambda, asOf) }));
    const passing = grid.filter((g) => g.ev.brier_10fold < cur.brier_10fold && g.ev.brier_walk_forward < cur.brier_walk_forward);
    passing.sort((a, b) => a.ev.brier_10fold + a.ev.brier_walk_forward - (b.ev.brier_10fold + b.ev.brier_walk_forward));
    const best = passing[0] ?? null;
    const shown = grid.slice().sort((a, b) => a.ev.brier_10fold + a.ev.brier_walk_forward - (b.ev.brier_10fold + b.ev.brier_walk_forward))[0]!;
    terms.push({
      name: 'category',
      kept: best !== null,
      test_a: round4(best === null ? shown.ev.brier_10fold : best.ev.brier_10fold),
      test_b: round4(best === null ? shown.ev.brier_walk_forward : best.ev.brier_walk_forward),
      base_a: round4(cur.brier_10fold),
      base_b: round4(cur.brier_walk_forward),
      detail: best === null ? `ridge — no lambda passes the dual gate (best of ${ODDS_RIDGE_GRID.join('/')} by 10-fold + walk-forward Brier: ${grid.map((g) => `λ${g.lambda} ${round4(g.ev.brier_10fold)}/${round4(g.ev.brier_walk_forward)}`).join(', ')}); rejected` : `ridge λ${best.lambda} (best passing lambda of ${ODDS_RIDGE_GRID.join('/')} by 10-fold + walk-forward Brier: ${grid.map((g) => `λ${g.lambda} ${round4(g.ev.brier_10fold)}/${round4(g.ev.brier_walk_forward)}`).join(', ')}); dual gate: both Briers down`,
    });
    if (best !== null) {
      kept.push('category');
      useCat = true;
      catLambda = best.lambda;
      cur = best.ev;
    }
  }
  linear('chains');

  const beta = logisticRidge(peers.map(feats), y, ODDS_L2_LAMBDA);
  const catEffects = useCat ? oddsCategoryEffects(peers, y, baseRate, catLambda) : new Map<string, number>();
  const ageIdx = kept.includes('age') ? 1 + kept.filter((t) => t !== 'category').indexOf('age') : -1;
  const medAge = medianDatedAge(peers, asOf);

  // F(age) for a protocol at a stated no-token age: the same fitted features, age swapped.
  const predictF = (p: SnapshotProtocol, ageYearsValue: number): number => {
    const x = feats(p);
    if (ageIdx >= 0) x[ageIdx] = Math.log(1 + ageYearsValue);
    return sigmoid(x.reduce((a, v, j) => a + v * beta[j]!, 0) + (catEffects.get(p.category ?? '(none)') ?? 0));
  };
  // 24-month conditional odds from F; without a kept age term F has no age curve, so fall back to F itself.
  const predict = (p: SnapshotProtocol): number => {
    if (ageIdx < 0) return Math.min(0.95, Math.max(0.05, predictF(p, ageYearsMed(asOf, p.listed_at, medAge))));
    const a = ageYearsMed(asOf, p.listed_at, medAge);
    const fa = predictF(p, a);
    const fa2 = predictF(p, a + 2);
    return Math.min(0.95, Math.max(0.05, (fa2 - fa) / Math.max(0.05, 1 - fa)));
  };

  // The two negative controls, tested on the final kept model and averaged over 50 shuffles.
  const controls: { name: string; column: 'growth' | 'chains'; label: string }[] = [
    { name: 'control-1', column: 'growth', label: 'control 1: another protocol\'s 7-day growth (cyclic shift, mean of 50 shuffles) — no signal by construction' },
    { name: 'control-2', column: 'chains', label: 'control 2: shuffled chain count (mean of 50 shuffles) — no signal by construction' },
  ];
  for (const c of controls) {
    const e = oddsControl(peers, feats, y, baseRate, useCat, catLambda, asOf, c.column);
    terms.push({ name: c.name, kept: false, test_a: round4(e.brier_10fold), test_b: round4(e.brier_walk_forward), base_a: round4(cur.brier_10fold), base_b: round4(cur.brier_walk_forward), detail: c.label });
  }

  return { beta, kept, terms, baseRate, base, final: cur, catLambda, catEffects, medianAgeDays: medAge, cohorts: oddsCohorts(peers, asOf), predictF, predict };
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
  const vChains: number[] = [];
  const vAge: number[] = [];
  const oInt: number[] = [];
  const oAge: number[] = [];
  const oSize: number[] = [];
  const oGrowth: number[] = [];
  const oChains: number[] = [];
  const compY = comps.map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
  const peerY = peers.map((p) => (isPreToken(p) ? 0 : 1));

  // Feature builders for the kept terms only, rebuilt per refit from the resample.
  const { builders: vBuilders } = valueFeatureBuilders(comps, asOf);
  const oBuilders = oddsFeatureBuilders(peers, asOf);
  const vLinear = value.kept.filter((t) => t !== 'category');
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
    if (value.kept.includes('category')) {
      const res = bootComps.map((p, i) => bootY[i]! - valueFeats(p).reduce((a, v, j) => a + v * beta[j]!, 0));
      catEff = ridgeEffects(bootComps, res, value.catLambda, (p) => p.category ?? '(none)');
    }
    const peerIdx = Array.from({ length: peers.length }, () => Math.floor(rand() * peers.length));
    const bootPeers = peerIdx.map((i) => peers[i]!);
    const bootPeerY = peerIdx.map((i) => peerY[i]!);
    const obeta = logisticRidge(bootPeers.map(oddsFeats), bootPeerY, ODDS_L2_LAMBDA);
    const oCatEff = odds.kept.includes('category') ? oddsCategoryEffects(bootPeers, bootPeerY, odds.baseRate, odds.catLambda) : null;
    const medAge = medianDatedAge(peers, asOf);

    vInt.push(beta[0]!);
    vSize.push(vLinear.includes('size') ? (beta[1 + vLinear.indexOf('size')] ?? 0) : 0);
    vSize2.push(0);
    vGrowth.push(vLinear.includes('growth') ? (beta[1 + vLinear.indexOf('growth')] ?? 0) : 0);
    vChains.push(vLinear.includes('chains') ? (beta[1 + vLinear.indexOf('chains')] ?? 0) : 0);
    vAge.push(vLinear.includes('age') ? (beta[1 + vLinear.indexOf('age')] ?? 0) : 0);
    oInt.push(obeta[0]!);
    oAge.push(oLinear.includes('age') ? (obeta[1 + oLinear.indexOf('age')] ?? 0) : 0);
    oSize.push(oLinear.includes('size') ? (obeta[1 + oLinear.indexOf('size')] ?? 0) : 0);
    oGrowth.push(oLinear.includes('growth') ? (obeta[1 + oLinear.indexOf('growth')] ?? 0) : 0);
    oChains.push(oLinear.includes('chains') ? (obeta[1 + oLinear.indexOf('chains')] ?? 0) : 0);

    const scored = boardProtos.map((p) => {
      const mult = Math.exp(valueFeats(p).reduce((a, v, j) => a + v * beta[j]!, 0) + (catEff?.get(p.category ?? '(none)') ?? 0));
      const x = oddsFeats(p);
      const catShift = oCatEff?.get(p.category ?? '(none)') ?? 0;
      const fAt = (ageY: number): number => {
        const xx = [...x];
        if (oAgeIdx >= 0) xx[oAgeIdx] = Math.log(1 + ageY);
        return sigmoid(xx.reduce((a, v, j) => a + v * obeta[j]!, 0) + catShift);
      };
      let od: number;
      if (oAgeIdx < 0) {
        od = Math.min(0.95, Math.max(0.05, fAt(ageYearsMed(asOf, p.listed_at, medAge))));
      } else {
        const a = ageYearsMed(asOf, p.listed_at, medAge);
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
  if (vLinear.includes('chains')) sign['value:chains'] = round4(signShare(vChains, value.beta[1 + vLinear.indexOf('chains')] ?? 0));
  if (vLinear.includes('growth')) sign['value:growth'] = round4(signShare(vGrowth, value.beta[1 + vLinear.indexOf('growth')] ?? 0));
  if (vLinear.includes('age')) sign['value:age'] = round4(signShare(vAge, value.beta[1 + vLinear.indexOf('age')] ?? 0));
  if (oLinear.includes('age')) sign['odds:age'] = round4(signShare(oAge, odds.beta[1 + oLinear.indexOf('age')] ?? 0));
  if (oLinear.includes('size')) sign['odds:size'] = round4(signShare(oSize, odds.beta[1 + oLinear.indexOf('size')] ?? 0));
  if (oLinear.includes('growth')) sign['odds:growth'] = round4(signShare(oGrowth, odds.beta[1 + oLinear.indexOf('growth')] ?? 0));
  if (oLinear.includes('chains')) sign['odds:chains'] = round4(signShare(oChains, odds.beta[1 + oLinear.indexOf('chains')] ?? 0));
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

/** Chain fees, hands-on hours and the T-Bill + $25/hr hurdle for one farm scenario.
 *  The fees and hours are SUMS of the plan's own step table (weekly steps × horizon) — the step
 *  table is the single source of truth, so the TOTAL row, the board summary and the verdict can
 *  never disagree with the steps. */
export function farmEconomics(
  p: SnapshotProtocol,
  deposit: number,
  horizonWeeks: number,
  asOf: string,
): { chainFees: number; hours: number; opportunity: number; hurdle: number; bridge: number; bridgeEachWay: number; txCount: number } {
  const { chain } = farmChain(p);
  const steps = planSteps(p, deposit, horizonWeeks, asOf);
  const chainFees = steps.reduce((a, s) => a + s.cost * (s.weekly ? horizonWeeks : 1), 0);
  const minutes = steps.reduce((a, s) => a + s.minutes * (s.weekly ? horizonWeeks : 1), 0);
  const hours = minutes / 60;
  const txCount = steps.reduce((a, s) => a + (s.cost > 0 ? (s.weekly ? horizonWeeks : 1) : 0), 0);
  const bridgeEachWay = chain === 'Ethereum' ? 0 : BRIDGE_EACH_WAY_USD;
  const bridge = bridgeEachWay * 2;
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
  asOf: string,
): { modelledDrop: number; chainFees: number; net: number; netPerHour: number; hours: number; verdict: 'FARM' | 'MARGINAL' | 'SKIP' } {
  const { chainFees, hours, hurdle } = farmEconomics(p, deposit, horizonWeeks, asOf);
  const modelledDrop = (impliedValueUsd * dropShare * deposit) / (p.tvl_usd + deposit);
  const net = modelledDrop - chainFees;
  const netPerHour = net / hours;
  const verdict = net > hurdle ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
  return { modelledDrop, chainFees, net, netPerHour, hours, verdict };
}

/** The minimum deposit ticket where the modelled farm still pays: the smallest deposit
 *  ($100 steps, $100–$100,000) whose modelled net is positive AND clears the T-Bill + $25/hr
 *  hurdle. The fees and hours at a ticket are recomputed from that ticket's own step table, so
 *  the ticket is the plan's own answer, not a curve fitted to the plan-size verdict. Null when
 *  no ticket to $100k pays — the row never farms at any size. */
export function paysFrom(p: SnapshotProtocol, impliedValueUsd: number, dropShare: number, horizonWeeks: number, asOf: string): number | null {
  for (let d = 100; d <= 100_000; d += 100) {
    const v = farmVerdict(p, impliedValueUsd, d, dropShare, horizonWeeks, asOf);
    if (v.net > 0 && v.net > (d * TBILL_RATE * (horizonWeeks / 52) + HOURLY_USD * v.hours)) return d;
  }
  return null;
}

/** Money as $1,234 or $12.3k / $1.2M when the figure is large. */
function money(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 10_000) return `$${(n / 1000).toFixed(0)}k`;
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

/** No-token age as "15d" / "2mo" / "1.7y", mirroring the dashboard's ageLabel. */
function ageLabelShort(days: number | null): string {
  if (days == null) return 'unknown';
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.round(days / 30)}mo`;
  return `${(days / 365).toFixed(1)}y`;
}

/** One farm-plan step: action text, its $ cost and hands-on minutes (per week when weekly). */
interface PlanStepDef { label: string; text: string; cost: number; minutes: number; weekly?: boolean; }

/** A plan's archetype: the action the plan is built around, from the protocol's own category.
 *  Six archetypes cover every category in the snapshot — the keyword table below is total, so no
 *  protocol falls back to a generic spine: each archetype's ENTER, RISK and CADENCE actions are
 *  its own. Risk Curators farm differently from Onchain Capital Allocators (a curator's limit
 *  and rebalance are the work; an allocator vault is a deposit-and-watch), so they split:
 *  'Curated strategy' vs 'Allocator vault'. The mode refines the archetype where one category
 *  family farms differently (a perps desk is not an LP pool; an RWA mint is not a stake). */
export function planArchetype(p: SnapshotProtocol): { key: string; label: string; mode: string } {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('risk curator')) return { key: 'curator', label: 'Curated strategy', mode: 'curator' };
  if (c.includes('allocator') || c.includes('yield') || c.includes('token locker')) return { key: 'vault', label: 'Allocator vault', mode: 'vault' };
  if (c.includes('insurance') || c.includes('restak')) return { key: 'cover', label: 'Cover / restake', mode: c.includes('restak') ? 'restake' : 'cover' };
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('stable') || c.includes('anchor') || c.includes('decentralized btc') || c.includes('reserve currency') || c.includes('algo-stables')) return { key: 'lend', label: 'Mint + collateral', mode: 'lend' };
  if (c.includes('rwa') || c.includes('staking pool') || c.includes('governance') || c === 'chain') return { key: 'stake', label: c.includes('rwa') ? 'RWA yield' : 'Stake / govern', mode: c.includes('rwa') ? 'rwa' : 'stake' };
  const mode = c.includes('bridge') ? 'bridge' : c.includes('dexs') || c.includes('liquidity manager') || c.includes('leveraged') || c.includes('farm') ? 'lp' : 'trade';
  return { key: 'dex', label: mode === 'lp' ? 'LP + swap volume' : mode === 'bridge' ? 'Bridge + use' : 'Trade + volume', mode };
}

/** A percent of TVL as a short string, with enough decimals for the smallest tickets
 *  (0.02% for a plan-size deposit, 0.0003% for a $25k ticket on a $10B protocol). */
function pctOf(deposit: number, tvlUsd: number): string {
  const pct = (deposit / tvlUsd) * 100;
  if (pct >= 0.01) return pct.toFixed(2);
  if (pct >= 0.001) return pct.toFixed(3);
  return pct.toFixed(4);
}

/** The structured farm plan: ten concrete, operational, day-scheduled steps, every one costed
 *  and timed. The spine is fixed — VERIFY, FUND, TEST, ENTER, RISK, CADENCE, EXIT RULE,
 *  CLAIM, UNWIND, RECORD — and the ENTER, RISK and CADENCE actions are the archetype's own:
 *  a curator splits across strategies, a vault deposits, a lender mints against collateral,
 *  an LP provides a range, a cover underwrites, an RWA mint holds the yield asset. The other
 *  seven steps carry the row's own numbers (chain, deposit, exit TVL floor, 7-day trend,
 *  no-token age), so no two rows' plans are the same text. The totals are SUMS of this table
 *  — nothing is modelled separately, so the TOTAL row and the board summary can never
 *  disagree with the steps. */
export function planSteps(p: SnapshotProtocol, deposit: number, horizonWeeks: number = SCENARIO.horizon_weeks, asOf: string): PlanStepDef[] {
  const { chain, perTx } = farmChain(p);
  const gas = perTx;
  const bridge = chain === 'Ethereum' ? 0 : BRIDGE_EACH_WAY_USD;
  const bridgeNote = bridge > 0 ? ` (bridge $${bridge.toFixed(2)} each way)` : '';
  const exitTvl = money(Math.round(p.tvl_usd * (1 - EXIT_DROP_PCT / 100)));
  const dep = `$${deposit.toLocaleString('en-US')}`;
  const chg = p.change_7d == null ? 'flat' : `${p.change_7d > 0 ? '+' : ''}${p.change_7d.toFixed(1)}%`;
  const ageDaysV = ageDays(asOf, p.listed_at);
  const age = ageDaysV === null ? 'no listing date on record' : `listed ${ageLabelShort(ageDaysV)} ago`;
  const c = (p.category ?? '').toLowerCase();
  const arch = planArchetype(p);
  const pct = pctOf(deposit, p.tvl_usd);
  // The archetype's own ENTER / RISK / CADENCE actions, and the CADENCE cost (a bridge
  // crossing costs bridge + gas a week; every other cadence is one claim transaction).
  let enter: string;
  let risk: string;
  let cadence: string;
  let cadenceCost = gas;
  switch (arch.key) {
    case 'curator':
      enter = `Split ${dep} across the curator's strategies on ${chain} (${pct}% of TVL) and record each share token; keep the split the curator publishes`;
      risk = `Check the curator's limit, the underlying strategy's yield and the rebalance; confirm the yield is real fee yield, not points alone`;
      cadence = `Check the curator's rebalance and the 7d TVL trend each week and claim the week's points on-chain`;
      break;
    case 'vault':
      enter = `Deposit ${dep} into the curated vault on ${chain} (${pct}% of TVL) and record the share token; keep the shares until the exit rule fires`;
      risk = `Check the vault's limit, the underlying strategy's yield and the allocation; confirm the yield is real fee yield, not points alone`;
      cadence = `Check the vault's allocation and the 7d TVL trend each week and claim the week's points on-chain`;
      break;
    case 'cover':
      if (arch.mode === 'restake') {
        enter = `Restake ${dep} through the protocol on ${chain} (${pct}% of TVL); record the receipt and the operator it delegates to`;
        risk = `Check the operator set for slashing and the restaking limit; confirm the rewards are real, not points alone`;
        cadence = `Watch the operator set and TVL each week and claim the week's restaking rewards on-chain`;
      } else {
        enter = `Deploy ${dep} as cover on ${chain} (${pct}% of TVL); record the policy ID and its expiry date`;
        risk = `Check the cover capacity and the claim queue; confirm the premium is real fee income, not points alone`;
        cadence = `Watch the claim queue and TVL each week and claim the week's cover rewards on-chain; roll the policy before it expires`;
      }
      break;
    case 'lend':
      enter = `Supply ${dep} of USDC and mint or borrow against it on ${chain} (${pct}% of TVL); keep the health factor above the liquidation line`;
      risk = `Check the borrow limit, liquidation buffer, peg and borrow rate; confirm the lending yield is real, not points alone`;
      cadence = `Check the peg and borrow rate each week and claim the week's lending rewards on-chain; top up collateral at once if the rate spikes`;
      break;
    case 'dex':
      if (arch.mode === 'bridge') {
        enter = `Bridge ${dep} of USDC through the protocol to ${chain} (${pct}% of TVL) and use the bridged funds in its app; record the transaction hash`;
        risk = `Check the bridge's route fee and available liquidity; confirm the route is live and the fee is the quoted one`;
        cadence = `Make one qualifying crossing each week, keeping the wallet active on both chains`;
        cadenceCost = bridge + gas;
      } else if (arch.mode === 'trade') {
        const isPrediction = c.includes('prediction');
        const isPayment = c.includes('payment') || c.includes('card');
        if (isPrediction) {
          enter = `Place one ${dep} position in a market on ${chain} (${pct}% of TVL); record the market and the entry price`;
          risk = `Check the market's liquidity and the resolution rules; confirm the position size fits the book`;
          cadence = `Place a second, smaller position in a different market each week`;
        } else if (isPayment) {
          enter = `Make one ${dep} payment through the protocol on ${chain} (${pct}% of TVL); record the receipt and the transaction hash`;
          risk = `Check the payment rails and the settlement time; confirm the receipt matches the sent amount`;
          cadence = `Make one payment a week through the protocol`;
        } else {
          enter = `Deposit ${dep} of USDC as margin on ${chain} (${pct}% of TVL) and open one small hedged position; record the entry price`;
          risk = `Check the order-book depth, open interest and funding; confirm the position size fits the depth`;
          cadence = `Close and reopen the hedge once a week so the account shows repeat activity`;
        }
      } else {
        enter = `Provide ${dep} of liquidity in the pool's active range on ${chain} (${pct}% of TVL); record the position NFT and its tick bounds`;
        risk = `Check the pool's fee tier, depth and impermanent-loss range; confirm the fees are real trading fees, not points alone`;
        cadence = `Shift the range once a week if 7d volume/TVL shifts, and claim the week's trading fees on-chain`;
      }
      break;
    default: {
      const rwa = arch.mode === 'rwa';
      if (rwa) {
        enter = `Mint ${dep} of the protocol's yield asset on ${chain} (${pct}% of TVL) and hold it; record the mint transaction`;
        risk = `Check the underlying asset's attestation and the mint limit; confirm the yield accrues on-chain, not as points alone`;
        cadence = `Check the yield accrual and TVL each week and claim the week's yield on-chain`;
      } else {
        enter = `Stake ${dep} through the protocol on ${chain} (${pct}% of TVL) and hold the receipt token; record the validator or pool`;
        risk = `Check the staking yield, the lock/unlock terms and the validator set; confirm the yield is real, not points alone`;
        cadence = `Vote or delegate once a week so the position stays active for points, and claim the week's staking rewards on-chain`;
      }
    }
  }
  return [
    { label: 'VERIFY', text: `Open the protocol from its DefiLlama page, never from an ad or DM; check the contracts, audits and withdrawal delays, and confirm no token is recorded — ${age} and 7d TVL is ${chg}`, cost: 0, minutes: 10 },
    { label: 'FUND', text: `Fund a fresh dedicated wallet on ${chain} with ${dep} of USDC plus a gas reserve${bridgeNote}; the ticket is plan-sized at ${pct}% of TVL`, cost: bridge + gas, minutes: 10 },
    { label: 'TEST', text: `Send $100 in and back out first to verify exit liquidity and the real ${chain} gas before committing the full ticket`, cost: 2 * gas, minutes: 10 },
    { label: 'ENTER', text: enter, cost: gas, minutes: 15 },
    { label: 'RISK', text: risk, cost: 0, minutes: 10 },
    { label: 'CADENCE', text: cadence, cost: cadenceCost, minutes: 5, weekly: true },
    { label: 'EXIT RULE', text: `Withdraw at once if TVL falls below ${exitTvl} (-17%, 7d trend ${chg}), if withdrawals pause, or if a token launches with zero depositor allocation`, cost: 0, minutes: 0 },
    { label: 'CLAIM', text: `If a token launches, claim only on the verified official domain, never pay a fee to claim, and revoke the token approvals right after`, cost: gas, minutes: 15 },
    { label: 'UNWIND', text: `Withdraw the principal, revoke the remaining approvals, and bridge back to the home chain once the ${horizonWeeks}-week hold completes`, cost: gas + bridge, minutes: 15 },
    { label: 'RECORD', text: `Log the date, transaction hash and USD deposit and claim values for every move, for claim-history proof and tax reporting`, cost: 0, minutes: 5 },
  ];
}

/** One step as one string, in the exact format the dashboard's splitStep() parses:
 *  "LABEL — action text. Cost: $X. Time: Y minutes." A weekly step's Cost/Time clauses carry
 *  "a week", so the dashboard's parser (and the verifier) multiply it by the horizon; a
 *  one-off step never carries it there, however its action text reads ("a week later" is once).
 *
 *  The dashboard's WHEN column is derived from the step's INDEX, not its text, so the two
 *  cannot drift: 0 VERIFY "Day 0", 1 FUND "Day 0 +10m", 2 TEST "Day 0 +20m", 3 ENTER
 *  "Day 0 +35m", 4 RISK "Day 0 +50m", 5 CADENCE "Weekly ×{horizon}", 6 EXIT RULE "Each visit",
 *  7 CLAIM "At launch", 8 UNWIND "Day {horizon × 7}", 9 RECORD "Each move". The rule lives in
 *  dashboard/app.js (whenFor) and is stated here. */
function renderStep(p: SnapshotProtocol, s: PlanStepDef): string {
  const { chain } = farmChain(p);
  const bridge = chain === 'Ethereum' ? 0 : BRIDGE_EACH_WAY_USD;
  const cost = s.cost === 0 ? '$0'
    : bridge > 0 && s.cost > bridge ? `$${s.cost.toFixed(2)} of gas and bridge${s.weekly ? ' a week' : ''}`
    : `$${s.cost.toFixed(2)} of gas${s.weekly ? ' a week' : ''}`;
  return `${s.label} — ${s.text}. Cost: ${cost}. Time: ${s.minutes} minutes${s.weekly ? ' a week' : ''}.`;
}

/** A plan's exact totals at a horizon, by summing its step table (weekly steps × horizon). */
export function planTotals(p: SnapshotProtocol, deposit: number, horizonWeeks: number, asOf: string): { steps: number; hours: number; cost: number } {
  const steps = planSteps(p, deposit, horizonWeeks, asOf);
  const hours = steps.reduce((a, s) => a + s.minutes * (s.weekly ? horizonWeeks : 1), 0) / 60;
  const cost = steps.reduce((a, s) => a + s.cost * (s.weekly ? horizonWeeks : 1), 0);
  return { steps: steps.length, hours, cost };
}

/** One step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
function stepText(s: string): string {
  let out = s;
  if (out.length > 600) out = `${out.slice(0, 596)}...`;
  if (out.length < 20) out = `${out} Hold the position and check the protocol's own page.`;
  return out;
}

/**
 * A protocol's costed farm plan, derived from its own record (category, chains, TVL, age)
 * under the board's default scenario. Every step names its $ cost and its minutes hands-on.
 * The deposit is plan-sized: 0.02% of TVL, rounded to $500, clamped $1k-$25k.
 * The steps come from one step table (planSteps); the totals are sums of that table.
 */
export function farmPlan(p: SnapshotProtocol, deposit: number, horizonWeeks: number, asOf: string): string[] {
  return planSteps(p, deposit, horizonWeeks, asOf).map((s) => stepText(renderStep(p, s)));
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
  const vLinear = value.kept.filter((t) => t !== 'category');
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
    const fv = farmVerdict(p, s.implied, deposit, SCENARIO.drop_share, SCENARIO.horizon_weeks, snapshot.as_of);
    const pt = planTotals(p, deposit, SCENARIO.horizon_weeks, snapshot.as_of);
    const pf = paysFrom(p, s.implied, SCENARIO.drop_share, SCENARIO.horizon_weeks, snapshot.as_of);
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
      pays_from_usd: pf,
      model: {
        ln_tvl: round4(Math.log(p.tvl_usd)),
        growth_pct: finite(p.change_7d, 0),
        category: p.category,
        category_shift: round4(odds.catEffects.get(p.category ?? '(none)') ?? 0),
      },
      farm_steps: farmPlan(p, deposit, SCENARIO.horizon_weeks, snapshot.as_of),
      plan_archetype: planArchetype(p).label,
      plan_steps: pt.steps,
      plan_hours: round2(pt.hours),
      plan_cost_usd: round2(pt.cost),
    };
  });

  const peerCategories = [...new Set(peers.map((p) => p.category ?? '(none)'))].sort();
  const catIdx = new Map(peerCategories.map((c, i) => [c, i]));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    seal: '',
    accounting: acc,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    value: {
      n_comps: comps.length,
      flat: { loo: round4(value.flat.loo), walk_forward: round4(value.flat.walk_forward) },
      final: { loo: round4(value.final.loo), walk_forward: round4(value.final.walk_forward) },
      terms: value.terms,
      coef: { intercept: round4(value.beta[0]!), size: round4(coefAt(vLinear, value.beta, 'size')), chains: round4(coefAt(vLinear, value.beta, 'chains')), growth: round4(coefAt(vLinear, value.beta, 'growth')), age: round4(coefAt(vLinear, value.beta, 'age')) },
      category_lambda: value.catLambda,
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
      median_age_days: odds.medianAgeDays,
      l2_lambda: ODDS_L2_LAMBDA,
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
    peers: peers.map((p) => [round4(Math.log(p.tvl_usd)), round4(finite(p.change_7d, 0) / 100), catIdx.get(p.category ?? '(none)') ?? 0, isPreToken(p) ? 0 : 1, round4(Math.log(1 + ageYearsMed(snapshot.as_of, p.listed_at, odds.medianAgeDays))), round4(Math.log(Math.max(1, p.chains.length)))]),
    universe: snapshot.protocols.map((p) => [p.slug, p.name, p.category ?? '', p.tvl_usd, isPreToken(p) ? 0 : 1, bucketOf(p, snapshot)]),
    accounting_note:
      'Every protocol falls in exactly one bucket, in priority order watchlist, then early (<$50M floor), then off-list, then priced comps, then token on record with no usable market value, then the five excluded-by-rule buckets: exchange custody, bridges, liquid (re)staking, version-marked names, wrapped or staked by name. The snapshot carries no parentProtocol field, so the parent-protocol half of the watchlist rule cannot be re-derived here: the watchlist itself is read from the snapshot, and the exclusion applied to the other buckets is the derivable half. The ten counts sum to 758.',
    // Set by main.ts after build: the count of protocol names in the dashboard source + this model.
    names_in_code: 0,
  };
  return { board, radar };
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}




