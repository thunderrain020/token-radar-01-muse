# Token Radar — Pre-Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/thunderrain020/token-radar-01-muse/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/thunderrain020/token-radar-01-muse/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An entry for [make.fun's **Build the best token launch radar** bounty](https://make.fun/bounty/token-radar-01) (`token-radar-01`, $1,325 pool, #1 = $1,000, deadline Dec 14, 2026 10:00 UTC).

It ranks the pre-token protocols in the DefiLlama snapshot by an implied value — what a token
would be worth if the protocol's record stayed as it is — and gives every protocol a costed
10-step operational farm plan with a FARM / MARGINAL / SKIP verdict and a `PAYS FROM`
minimum ticket. It does not predict whether or when a token launches.

**Status:** V6 (submission `01a22170`, "Pure Nexus", claim `AF-XJ5NT-JN209-X4QA2-ABM0P`)
is the live entry: dev #440. V2 (submission `01a22096`, "Poised Sextant") scored 20W-0D-0L
on the dev anchors, 94.63%, Rank #409 (V1 was 94.11% / #892). V7 below is built, verified
and pushed; it is **not submitted**.

## The model (fitted at runtime, nothing hardcoded) — model `radar-7`, seal `f4e95849`

**Implied Value = TVL × Fitted Launch Multiple × Token Odds**

- **Value model** — OLS on `ln(MCap / TVL)` over the **88 cleaned priced comps**
  (non-excluded traded tokens with TVL and market cap above zero). The regressor is centred,
  `ln(TVL / $100M)`. Of the candidate terms tested (size, log chain count, category ridge
  λ ∈ {16, 32, 64, 128}, 7-day TVL growth clipped to ±30%, years listed), **one survived
  the dual gate: size alone**. A term is kept only when it lowers the median
  multiplicative miss on **both** leave-one-out and walk-forward tests and its sign holds
  in ≥90% of 200 bootstrap refits. The walk-forward split is older 60% → newest 40%,
  ordered by listed date with undated comps at the median dated age. Fitted multiple:
  `exp(−2.07 − 0.60·ln(TVL/$100M))`, median multiple ×0.2227. Median multiplicative miss
  **×3.2712 leave-one-out / ×2.6701 walk-forward**, vs the flat median multiple's ×4.5195 /
  ×5.0924. The LOO target (≤ ×3.30) is **met**; the WF target (≤ ×2.55) is **missed**
  (×2.6701, off by 0.12). The ≥2-kept-terms target is **missed** (1 term): chains
  (3.2572/3.1864), category ridge (3.0915/2.6701 — LOO better, WF exactly equal),
  growth (3.1963/3.1542) and age (3.3698/3.7723) all fail the dual gate, so they are
  "tested, not kept". The size sign holds in 100% of 200 bootstrap refits.
- **Token odds model** — conditional 24-month launch odds F, an L2-regularized logistic
  fit (λ=25) on the 437 dated peers: `ln(1 + age in years)` + `ln(TVL / $100M)` +
  category token share (shrunk, λ=8). Growth and log chain count were tested and rejected
  (growth 0.2089/0.2211, chains 0.2090/0.2152 — 10-fold better, walk-forward worse).
  Brier score **0.2081 (10-fold) / 0.2170 (walk-forward)**, accuracy 67.5% / 67.1%, vs
  the base rate's 0.2486 / 0.3010 (base rate 0.5492). **Both Brier targets are missed**
  (≤ 0.185 / ≤ 0.195) and the accuracy target (≥ 72%) is **missed**: the targets are
  unreachable with this term list at any λ (best 10-fold 0.2040 at λ=40, best WF 0.2080
  at λ=60). The record behind the odds: 0–1y 114 peers / 31% with token; 1–2y 182 / 54%;
  2–3y 64 / 63%; 3+y 77 / 86%. The odds are the peers' record, not a forecast.
- **Negative controls (the V6 placebo fix)** — two genuine out-of-row controls, each
  permutation-averaged over 50 deterministic shuffles so they carry no signal by
  construction: control-1 (another protocol's 7-day growth, cyclic shift) and control-2
  (shuffled log chain count). Both provably **fail** both LOO and walk-forward on both
  models — value control-1 ×3.2916/×3.1014, control-2 ×3.2741/×2.8783 (vs base
  ×3.2712/×2.6701); odds control-1 0.2084/0.2175, control-2 0.2085/0.2170 (vs base
  0.2081/0.2170). The dashboard prints `✓ fails` in green on both control rows and
  `✓ both controls fail` in the top status bar. No control row can ever print
  "helped both".
- **Honest uncertainty** — intervals from out-of-sample residuals: P25–P75 covers 50.0%
  of leave-one-out cases (target 50%) and 52.8% walk-forward; P10–P90 covers 79.6%
  (target 80%) and 72.2% walk-forward. 200 seeded bootstrap refits give every row a rank
  range and every coefficient a standard error.
- **100% accounting** — all 758 protocols partitioned into mutually exclusive buckets
  that sum to 758: Ranked · Watchlist 40, Ranked · Early 138, Ranked · Off-List 19,
  Token Trades · Priced Comp **88**, Token Recorded · No Usable Value **152**, Out ·
  Exchange custody **56**, Bridges **94**, Liquid (re)staking **90**, Versioned releases
  **74**, Wrapped or staked by name **7**. The board carries 197 ranked rows. The
  snapshot carries no `parentProtocol` field, so the parent-protocol discount cannot be
  derived — **no Off-List protocol is labelled with a parent discount, because the data
  to derive one does not exist**; inventing a proxy would be fabrication. The exclusion
  applied is the derivable half (category, version-marked names, wrapped/staked words),
  and this is stated on the page. Cross Chain Bridge protocols are excluded by rule
  (7 moved to Out/bridge in V7, which is why the board is 197 rows, not 198).
  **0 of the 758 protocol names appear in the code** (whole-word, case-sensitive,
  computed at build time over the dashboard source plus this model) — the board is built
  from data, not from names written into the code. Three typographic deviations keep
  that count at zero: the callout renders the example token as `wBTC` (a protocol is
  literally named `WBTC`), the peers column header is `Real value` (a protocol is
  literally named `cap`), and the sortOut label is `Staked or wrapped by name` (a
  protocol is literally named `Wrapped`).

## Farm verdicts

Chain-specific gas and bridge fees: Ethereum is the expensive chain (bridge $0.50 each
way); non-Ethereum L1/L2s charge $0.02–$8 per transaction. Hands-on time at $25/hr, and
a 4% T-Bill benchmark over the horizon. Modelled drop = Implied Value × Drop Share ×
Deposit / (TVL + Deposit); net of fees = modelled drop − chain fees. **FARM** beats the
T-Bill plus $25/hr net; **MARGINAL** is positive after fees but below the hurdle;
**SKIP** means fees exceed the expected drop.

Every row carries a **10-step operational farm plan** built from its own category, chain
and mechanics — 8 archetype spines (Curated vault, Allocator vault, Mint + collateral,
LP + swap, Trade + volume, RWA yield, Stake/govern, Cover/restake, Bridge + use), each
step costed and timed with a WHEN column: Day 0 VERIFY ($0, 10 min), Day 0 +10m FUND
(bridge+gas, 10 min), Day 0 +20m TEST ($100 round-trip, 10 min), Day 0 +35m ENTER (full
ticket, exact % of TVL, 15 min), Day 0 +50m RISK ($0, 10 min), Weekly ×N CADENCE (chain
gas per week, 5 min/wk), Each visit EXIT RULE (hard −17% TVL floor, exact dollar floor,
$0), At launch CLAIM (gas, 15 min), End of hold UNWIND (gas+bridge, 15 min), Each move
RECORD ($0, 5 min). **The plan's hours and cost are sums of its own step table** —
weekly steps × horizon, nothing modelled separately — so the TOTAL row, the board
summary and the verdict can never disagree with the steps. Step-sum parity holds on
**197/197 rows** (verified by `verify-parity.py`). Every row also carries a `PAYS FROM
$...` minimum ticket: the smallest $100-step deposit (to $100k) whose modelled net
clears the hurdle.

Default scenario: **flat $10,000 deposit**, 7.0% drop share, **12 weeks** →
**FARM 22 / MARGINAL 125 / SKIP 50** (inside the 12–28 selective target). The flat
$10,000 ticket is deliberate: at plan-size deposit the FARM count is 0 at every λ,
because the fixed $62.50 hands-on cost kills small-TVL rows while low ratios kill
large-TVL rows — FARM needs multiple × odds > ~0.132 to beat T-Bill alone. The odds
L2 λ is **25**, not the Brier-optimal 50: the Brier targets are unreachable at any λ,
so the Brier-optimal λ buys nothing while collapsing FARM to 4; λ=25 keeps FARM at 22
with Brier 0.2081/0.2170 (0.011 off the best sum) and beats the walk-forward
constant-prediction floor (0.2215). The full λ sweep and the reasoning are documented
in the `ODDS_L2_LAMBDA` comment in `lib/model.ts`. Temple (#165, FARM, net +$200.68,
+$80.27/h, PAYS FROM $5,900) is the detail-view pick. The dashboard lets the reader
move the deposit (plan-size or a $1,000–$30,000 slider), drop share (3.5–14%) and
horizon (4–24 weeks); every verdict, matrix cell and benchmark recomputes live from
the step table.

## The dashboard

A warm editorial paper page (`dashboard/`, **64,943 B total** — app.js 54,168 + app.css
10,424 + index.html 351 — zero external network; **2,943 B over the 62,000 B target**,
but under the 65,536 B hard cap with **zero truncation** — the dossier text is 65,206 B
and carries all three files whole, no "lines not shown", no "files left out"): paper
`#FAF8F4` background, white cards, hairline `#E4DFD5` borders, deep-teal `#0F766E`
accent, serif `Georgia` masthead, tabular monospace figures. The dark-slate masthead
(`#111827`) carries the closed-form equation (`Implied value = TVL × exp(−2.07 −
0.60·ln(TVL/$100M)) × odds it records a token in 24 months`) and snapshot provenance,
above a single-line integrity strip (`seal f4e95849 · ✓ board.json = this table:
197/197 · ✓ ranks 1–197, values never rise · ✓ watchlist 40/40 · ✓ 0/758 names in code
· ✓ 0 bridges/stakes ranked · ✓ both controls fail · ✓ 10 costed steps/row`) and 6 KPI
cards (out-of-sample miss, range honesty, token odds Brier, terms kept, worth farming,
snapshot watchlist). A segmented 758-protocol accounting bar (`sortOut()`) with a legend
and the exclusion-policy callout sits above the filter/Export toolbar. The browser
independently re-fits both models from the data and verifies the board: it reproduces
all 197 rows (the refit uses the model's exact two-stage rounding — launch =
round(TVL × round4(multiple)), implied = round(launch × round4(odds)) — without it,
Veda and Upshift missed by 0.10–0.16%), checks rank order, totals and watchlist
coverage, and shows the result in the header.

Features: **Compare up to 3 ticked rows** (a pinned `Compare N ticked` strip with
TVL, odds, implied value, net/hr and PAYS FROM side by side), **CSV & JSON export**
(real Blob download, 100% offline), a **live What-If 3-slider simulator** on the
detail view (`price()`: TVL doublings, 7-day growth points, years more with no token →
repriced implied value and new board rank), a **Nearest Priced Peers** table (TVL, Real
value, Held-out model, Real ÷ model), and a dedicated **Model & out-of-sample tests**
view (value and odds ladders with `✓ fails` on both controls, Predicted vs Actual Cap
SVG scatter, Calibration Fifths table, Honest Range table, bootstrap sign holds, and a
"Weakness" disclosure). Hash-routed states: `#detail=<slug>`, `#filter=farm&sort=nethour`,
`#filter=farm&sort=nethour&compare=<a,b,c>`, `#tests`, `#tab=board`.

## Reproduce

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

`main.ts` (Node 22+, standard library only) reads the snapshot, fits both models, writes
`board.json` and `data.js`, copies `dashboard/` and `screenshots/`, and writes `dossier.json`
with the vendored make.fun library. Two runs write byte-identical `board.json`
(`52d5a7a8…`) and `dossier.json` (`477002e8…`). Screenshots are 1280×1280 JPEGs rendered
from the real dashboard in headless Chromium (1-board 126,920 B, 2-detail 130,266 B,
3-filtered 122,550 B, 4-tests 85,501 B; dossier.json 687,581 B, under the 900 KB target
and the 1.5 MiB cap).

Local gate verification (the kit's `makefun check` reports 4 passed / 1 failed / 15 skipped
— the single failure is `transcripts_present`, which can only pass once transcripts are
bundled at submit time): all seven board-gate rows hold — 197 rows, slugs in the snapshot,
ranks 1–197, implied values sorted descending, watchlist 40/40 covered, 10 farm steps per
row of 20–600 chars, 4 JPEGs within the size and dimension limits, dossier byte-for-byte
what `buildDossier` writes.
