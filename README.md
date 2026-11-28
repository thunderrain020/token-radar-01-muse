# Token Radar — Pre-Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/thunderrain020/token-radar-01-muse/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/thunderrain020/token-radar-01-muse/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An entry for [make.fun's **Build the best token launch radar** bounty](https://make.fun/bounty/token-radar-01) (`token-radar-01`, $1,325 pool, #1 = $1,000, deadline Dec 14, 2026 10:00 UTC).

It ranks the pre-token protocols in the DefiLlama snapshot by an implied value — what a token
would be worth if the protocol's record stayed as it is — and gives every protocol a costed
10-step farm plan with a FARM / MARGINAL / SKIP verdict. It does not predict whether or when a
token launches.

## The model (fitted at runtime, nothing hardcoded)

**Implied Value = TVL × Fitted Launch Multiple × Token Odds**

- **Value model** — OLS on `ln(MCap / TVL)` over the 128 priced traded peers:
  `ln(MCap/TVL) = 6.96 − 0.48 · ln(TVL)`. Median multiplicative miss **×3.40 leave-one-out /
  ×4.48 walk-forward**, vs the flat median multiple's ×4.74 / ×5.42. Of the six candidate terms
  tested (size, category ridge, 7-day growth, age, chain count, negative control), only the size
  curve survived: a term is kept only when it lowers held-out error on **both** CV tests.
- **Token odds model** — logistic fit on all 442 non-excluded peers, predicting whether a
  protocol records a token. Brier score **0.224 (10-fold) / 0.243 (walk-forward)** vs the base
  rate's 0.248 / 0.276; accuracy 65% / 52%. Three of five terms survived: category ridge
  (λ=8), size, 7-day growth. Age and chain count did not; the negative control (permuted growth)
  did not help, as it must not. The odds are the peers' record, not a forecast: the page never
  says a token will launch.
- **Honest uncertainty** — intervals from out-of-sample residuals: P25–P75 covers 50% of
  leave-one-out cases (target 50%) and 47% walk-forward; P10–P90 covers 80% (target 80%) and
  70% walk-forward. 200 seeded bootstrap refits give every row a rank range and every
  coefficient a standard error.
- **100% accounting** — all 758 protocols partitioned into mutually exclusive buckets that sum
  to 758: Ranked · Watchlist 40, Ranked · Early 138, Ranked · Off-List 20, Token Trades · Priced
  Comp 128, Token Recorded · No Usable Cap 288, Out · Bridge / Liquid Staking / Exchange /
  Versioned-Wrapped 144. The board carries 198 ranked rows. The snapshot carries no
  `parentProtocol` field, so the parent-protocol half of the watchlist rule cannot be
  re-derived here; the exclusion applied is the derivable half (category, version-marked names,
  wrapped/staked words, exchange-name prefixes), and this is stated on the page.

## Farm verdicts

Chain-specific gas and bridge fees (Ethereum highest; Arbitrum / Base / Optimism / Monad /
Plasma / Flare / Solana / Sui / Algorand lower), hands-on time at $25/hr, and a 4% T-Bill
benchmark over the horizon. Modelled drop = Implied Value × Drop Share × Deposit / (TVL +
Deposit); net of fees = modelled drop − chain fees. **FARM** beats the T-Bill plus $25/hr net;
**MARGINAL** is positive after fees but below the hurdle; **SKIP** means fees exceed the
expected drop. Default scenario: $10,000 deposit, 10% drop share, 12 weeks → **FARM 42 /
MARGINAL 113 / SKIP 43**. The dashboard lets the reader move the deposit ($1,000–$30,000),
drop share (3.5–14%) and horizon (4–24 weeks); every verdict, matrix cell and farm plan
recomputes live.

## The dashboard

A dark-terminal page (`dashboard/`, zero external network): the full board with 6 KPI cards,
the 758-of-758 accounting bar, a 6-badge integrity strip, the out-of-sample evidence panel,
filters and scenario sliders, CSV/JSON export, a detail view per protocol (derivation
waterfall, nearest priced peers, net-by-drop-share matrix, benchmarks, 10-step costed farm
plan) and hash-routed states (`#detail=<slug>`, `#filter=farm&sort=nethour`). The browser
independently re-fits both models from the data and verifies the board: it reproduces all 198
rows, checks the checksum, rank order, totals and watchlist coverage, and shows the result in
the header.

## Reproduce

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

`main.ts` (Node 22+, standard library only) reads the snapshot, fits both models, writes
`board.json` and `data.js`, copies `dashboard/` and `screenshots/`, and writes `dossier.json`
with the vendored make.fun library. Two runs write byte-identical `board.json` and `data.js`.
Screenshots are 1280×800 PNGs rendered from the real dashboard in headless Chromium.
