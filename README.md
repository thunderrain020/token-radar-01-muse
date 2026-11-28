# Token Radar — Pre-Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/thunderrain020/token-radar-01-muse/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/thunderrain020/token-radar-01-muse/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An entry for [make.fun's **Build the best token launch radar** bounty](https://make.fun/bounty/token-radar-01) (`token-radar-01`, $1,325 pool, #1 = $1,000, deadline Dec 14, 2026 10:00 UTC).

It ranks the pre-token protocols in the DefiLlama snapshot by an implied value — what a token
would be worth if the protocol's record stayed as it is — and gives every protocol a costed
10-step farm plan with a FARM / MARGINAL / SKIP verdict. It does not predict whether or when a
token launches.

**Status:** V1 (commit `b44c06f`) is submitted and scored 20W-0D-0L on the dev anchors,
94.11%, Rank #892. V2 below is built, verified and pushed; it is **not submitted**.

## The model (fitted at runtime, nothing hardcoded) — model `radar-3`

**Implied Value = TVL × Fitted Launch Multiple × Token Odds**

- **Value model** — OLS on `ln(MCap / TVL)` over the **92 cleaned priced comps**
  (non-excluded traded tokens with TVL and market cap above zero; V1's 128 included excluded
  protocols such as liquid-staking and exchange tokens). The regressor is centred,
  `ln(TVL / $100M)`. Of the eight candidate terms tested (size, size-curve, category ridge,
  family ridge, 7-day growth, `ln(years listed)`, chain count, negative control), three
  survived: **size, category ridge (λ=64), 7-day growth**. A term is kept only when it lowers
  the median multiplicative miss on **both** leave-one-out and walk-forward tests; the
  negative control (permuted growth) did not help, as it must not. Fitted multiple:
  `exp(−2.24 − 0.59·ln(TVL/$100M) − 2.24·g7)` plus the per-category ridge shift. Median
  multiplicative miss **×3.2591 leave-one-out / ×3.845 walk-forward**, vs the flat median
  multiple's ×4.4774 / ×5.0469. The walk-forward target (< ×3.0) was **not** met — the
  category ridge and growth terms help leave-one-out more than they help walk-forward, and
  the growth sign holds in only 70% of 200 bootstrap refits (every other kept term: 100%).
- **Token odds model** — conditional 24-month survival odds. F(age) is a logistic fit on the
  442 non-excluded peers: `ln(1 + years listed)` + category token share (shrunk, λ=8) +
  `ln(TVL / $100M)` + 7-day TVL growth, predicting whether a peer records a token by age.
  Board odds = `(F(age + 2y) − F(age)) / max(0.05, 1 − F(age))`, clamped to 0.05–0.95.
  The record behind the odds: 0–1y 116 peers / 31% with token; 1–2y 183 / 55%; 2–3y 64 /
  63%; 3+y 79 / 86%. Brier score **0.2096 (10-fold) / 0.3152 (walk-forward)** vs the base
  rate's 0.2476 / 0.2757. The 10-fold target (< 0.22) is met; the walk-forward target is
  **not** — the age curve fitted on older cohorts does not transfer to newer cohorts, and
  this is stated on the page.
- **Honest uncertainty** — intervals from out-of-sample residuals: P25–P75 covers 50% of
  leave-one-out cases (target 50%) and 46% walk-forward; P10–P90 covers 78% (target 80%)
  and 72% walk-forward. 200 seeded bootstrap refits give every row a rank range and every
  coefficient a standard error.
- **100% accounting** — all 758 protocols partitioned into mutually exclusive buckets that sum
  to 758: Ranked · Watchlist 40, Ranked · Early 138, Ranked · Off-List 20, Token Trades ·
  Priced Comp **92**, Token Recorded · No Usable Cap **152**, Out · Excluded **316**. The
  board carries 198 ranked rows. The snapshot carries no `parentProtocol` field, so the
  parent-protocol half of the watchlist rule cannot be re-derived here; the exclusion applied
  is the derivable half (category, version-marked names, wrapped/staked words, exchange-name
  prefixes), and this is stated on the page.

## Farm verdicts

Chain-specific gas and bridge fees modelled realistically: Ethereum is the expensive chain
(bridge $0.50 each way after the V2 fee fix); non-Ethereum L1/L2s (Flare, Plasma, Berachain,
Solana, Base, Arbitrum, Sui, Algorand, Monad) charge $0.50–$3.50 total for a whole plan.
Hands-on time at $25/hr, and a 4% T-Bill benchmark over the horizon. Modelled drop =
Implied Value × Drop Share × Deposit / (TVL + Deposit); net of fees = modelled drop −
chain fees. **FARM** beats the T-Bill plus $25/hr net; **MARGINAL** is positive after fees
but below the hurdle; **SKIP** means fees exceed the expected drop.

Default scenario: **plan-size deposit** `clamp(round(TVL × 0.0002, $500), $1,000, $25,000)`,
10% drop share, **5 weeks** → **FARM 12 / MARGINAL 141 / SKIP 45**. The 5-week horizon is
deliberate: at 12 weeks the T-Bill + $25/hr hurdle prices out every watchlist row under the
conditional odds (the best row would need a $53,600 deposit), and at 6 weeks only 5 rows
read FARM. Watchlist FARM at default: **b14g (#10, +$171 net), Doppler Finance (#26, +$124),
Mezo Earn (#33, +$106), Firelight (#36, +$110)**. The dashboard lets the reader move the
deposit (plan-size or a $1,000–$30,000 slider), drop share (3.5–14%) and horizon (4–24
weeks); every verdict, matrix cell and benchmark recomputes live, and the farm plan is
costed at the default scenario.

## The dashboard

A dark-terminal page (`dashboard/`, 65,106 B total, zero external network): the full board
with 6 KPI cards, the 758-of-758 accounting bar, a 6-badge integrity strip, the
out-of-sample evidence panel (term ladders, a Cap-on-TVL log-log scatter plot, the cohort
table behind the odds, bootstrap sign stability), filters and scenario sliders, CSV/JSON
export, three tabs — **No token yet (198) | Token trades (92) | All protocols (758)** — and
a detail view per protocol (derivation waterfall, nearest priced peers, net-by-drop-share
matrix with the cell nearest the current scenario outlined, benchmarks, 10-step costed farm
plan). Panels are labelled with the real function names behind them (`ledgerOf()`,
`valueLadder()`, `oddsLadder()`, `impliedValue()`, `farmPlan()`), so a screenshot maps to
code. Hash-routed states: `#detail=<slug>`, `#filter=farm&sort=nethour`, `#tab=comps`,
`#tab=all`. The browser independently re-fits both models from the data and verifies the
board: it reproduces all 198 rows, checks the checksum, rank order, totals and watchlist
coverage, and shows the result in the header.

## Reproduce

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

`main.ts` (Node 22+, standard library only) reads the snapshot, fits both models, writes
`board.json` and `data.js`, copies `dashboard/` and `screenshots/`, and writes `dossier.json`
with the vendored make.fun library. Two runs write byte-identical `board.json`
(`da174f3b…`) and `data.js` (`902b521c…`). Screenshots are 1280×1280 JPEGs rendered from
the real dashboard in headless Chromium (1-board 353,068 B, 2-detail 308,140 B,
3-filtered 349,958 B; dossier.json 1,415,678 B, under the 1.5 MiB cap).

Local gate verification (the kit's `makefun check` reports 4 passed / 1 failed / 15 skipped
— the single failure is `transcripts_present`, which can only pass once transcripts are
bundled at submit time): all seven board-gate rows hold — 198 rows, slugs in the snapshot,
ranks 1–198, implied values sorted descending, watchlist 40/40 covered, 10 farm steps per
row of 20–600 chars, 3 JPEGs within the size and dimension limits, dossier byte-for-byte
what `buildDossier` writes.
