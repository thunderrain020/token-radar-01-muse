# Token Radar — Pre-Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/thunderrain020/token-radar-01-muse/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/thunderrain020/token-radar-01-muse/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An entry for [make.fun's **Build the best token launch radar** bounty](https://make.fun/bounty/token-radar-01) (`token-radar-01`, $1,325 pool, #1 = $1,000, deadline Dec 14, 2026 10:00 UTC).

It ranks the pre-token protocols in the DefiLlama snapshot by an implied value — what a token
would be worth if the protocol's record stayed as it is — and gives every protocol a costed
farm plan (5–6 steps, by archetype) with a FARM / MARGINAL / SKIP verdict. It does not predict
whether or when a token launches.

**Status:** V2 (submission `01a22096`, "Poised Sextant") is the live entry: 20W-0D-0L on the
dev anchors, 94.63%, Rank #409 (V1 was 94.11% / #892). Against the Top 50 it went
62W-0D-38L (62.0%) over 100 head-to-head calls. V3 (30W-0D-24L vs the 27 hardest rivals,
55.6%) and V4 (19W-0D-17L vs the 18 hardest V3 rivals, 52.8% — flipped #1, #7, #10, #13,
#46 to 2-0) are built, verified and pushed; neither is submitted. V5 went 12W-0D-14L
(46.2%) on Stage 1: 4 double losses, 6 splits, 3 weak wins — the losses cited the model
proof hidden behind a collapsed toggle, the ×0.19 rounded multiple, top rows all reading
"Curated vault · 5 steps · 1.8h", plans with no WHEN schedule or multi-deposit scaling,
$0 weekly gas inflating FARM to 51, and the dark grid. V6 below answers all three;
it is built, verified and pushed; it is **not submitted**.

## The model (fitted at runtime, nothing hardcoded) — model `radar-6`

**Implied Value = TVL × Fitted Launch Multiple × Token Odds**

- **Value model** — OLS on `ln(MCap / TVL)` over the **92 cleaned priced comps**
  (non-excluded traded tokens with TVL and market cap above zero). The regressor is centred,
  `ln(TVL / $100M)`. Of the eleven candidate terms tested (size, size-curve, growth-bounded,
  7-day growth, `ln(years listed)`, chain count, category ridge, family ridge, size×growth,
  negative control, placebo noise), one survived the dual gate: **size alone**. A term is kept only when
  it lowers the median multiplicative miss on **both** leave-one-out and walk-forward tests
  (any amount, neither may worsen). The walk-forward split is now the standard older 60%
  (55 comps) → newest 40% (37 comps), ordered by listed date with undated comps at the
  median dated age — the 50/50 split that sorted all undated comps into the test half is
  what inflated V3's walk-forward miss. Fitted multiple: `exp(−2.05 − 0.61·ln(TVL/$100M))`.
  Median multiplicative miss **×3.3433 leave-one-out / ×2.4091 walk-forward**, vs the flat
  median multiple's ×4.4774 / ×4.9121 — the model beats the flat baseline by ~2× on
  walk-forward. The walk-forward target (≤ ×2.60) is **met**; the LOO target (≤ ×3.20) is
  **not** (3.3433): growth helps LOO by 0.36% but worsens walk-forward by 16.7%, category
  ridge helps LOO (×3.2209) but worsens walk-forward by a hair (×2.4093 vs ×2.4091), so
  both were dropped as "tested, not kept". The negative control (permuted growth) helped both
  odds Briers by a hair (0.2037 / 0.2423 vs base 0.2045 / 0.2427) and is still not kept — it is
  a diagnostic, and the dashboard now says so instead of claiming it "did not help". The
  placebo noise term (a deterministic FNV-1a hash of the protocol slug, scaled to [0,1)) is
  the noise floor made visible: on value it improved **both** tests by chance (LOO ×3.2557,
  WF ×2.366 vs base ×3.3433 / ×2.4091) and is still never kept; on odds it was mixed
  (10-fold 0.2049 vs 0.2045, WF 0.241 vs 0.2427) and is rejected by the dual gate. The size sign holds in 100% of 200 bootstrap refits.
- **Token odds model** — conditional 24-month launch odds F, an L2-regularized logistic fit
  (λ=5) on the 442 non-excluded peers: `ln(1 + age in years)` + category token share
  (shrunk, λ=8) + `ln(TVL / $100M)` + 7-day TVL growth. Eight candidate terms were tested
  (the four kept plus size-curve, chain count, negative control, placebo noise); the placebo
  was rejected by the dual gate (mixed Briers) and the negative control, though it helped both
  Briers by a hair, is a diagnostic and is never kept. **Age survived the dual gate this
  time and is kept** — the V3 failure was the walk-forward split, not age: V3 sorted
  undated peers (88% token rate) into the test half of a 50/50 split and fit an
  unregularized logistic, so age blew walk-forward up to 0.3235. With dated peers only
  (oldest 60% train, newest 40% test; undated peers imputed at the median dated age of
  558 days for the 10-fold and final fit) and L2 regularization, age improves both Briers.
  The record behind the odds: 0–1y 116 peers / 31% with token; 1–2y 183 / 55%; 2–3y 64 /
  63%; 3+y 79 / 86%. Brier score **0.2045 (10-fold) / 0.2427 (walk-forward)** vs the base
  rate's 0.2476 / 0.3025. **Both targets are met** (10-fold ≤ 0.21, walk-forward ≤ 0.25).
  The fitted age gradient is monotone: at median size, zero growth, Lending — 0.2y 32%,
  1y 54%, 2y 71%, 4y 86%.
- **Honest uncertainty** — intervals from out-of-sample residuals: P25–P75 covers 50.0% of
  leave-one-out cases (target 50%) and 59.5% walk-forward; P10–P90 covers 78.3% (target 80%)
  and 73.0% walk-forward. 200 seeded bootstrap refits give every row a rank range and every
  coefficient a standard error.
- **100% accounting** — all 758 protocols partitioned into mutually exclusive buckets that sum
  to 758: Ranked · Watchlist 40, Ranked · Early 138, Ranked · Off-List 20, Token Trades ·
  Priced Comp **92**, Token Recorded · No Usable Cap **152**, Out · Excluded **316**. The
  board carries 198 ranked rows. The snapshot carries no `parentProtocol` field, so the
  parent-protocol half of the watchlist rule cannot be re-derived here; the exclusion applied
  is the derivable half (category, version-marked names, wrapped/staked words), and this is
  stated on the page. An exchange-name prefix list was tried and removed: every name it
  caught is already excluded by its CEX / Bridge / Liquid Staking category, so it changed
  nothing. **0 of the 758 protocol names appear in the code** (whole-word, case-sensitive,
  computed at build time over the dashboard source plus this model) — the board is built
  from data, not from names written into the code.

## Farm verdicts

Chain-specific gas and bridge fees: Ethereum is the expensive chain (bridge $0.50 each way);
non-Ethereum L1/L2s charge $0.02–$8 per transaction. Hands-on time at $25/hr, and a 4%
T-Bill benchmark over the horizon. Modelled drop = Implied Value × Drop Share × Deposit /
(TVL + Deposit); net of fees = modelled drop − chain fees. **FARM** beats the T-Bill plus
$25/hr net; **MARGINAL** is positive after fees but below the hurdle; **SKIP** means fees
exceed the expected drop.

Every row carries a farm plan built from its own category, chain and mechanics — 8
archetypes with mechanism-specific modes (Allocator vault 42 rows, Mint + collateral 36,
Curated strategy 34, Trade + volume 30, LP + swap volume 28, RWA yield 16, Stake /
govern 8, Cover / restake 3, Bridge + use 1), 5–6 steps each, with genuinely distinct
step labels, actions, cadence and exit mechanics per archetype: a vault plan checks the
vault limit and watches the allocation; a curator plan checks the curator limit, splits
the allocation across strategies and harvests yield; a cover plan verifies pool capacity,
underwrites cover and rolls the policy before expiry; a lending plan checks the borrow
limit and LTV, supplies and mints, and watches the peg and rate; an LP plan checks pool
fee and depth, enters a range and re-centres it weekly; a perps plan checks market depth,
opens a hedged margin position and re-opens the hedge weekly. No two archetypes share a
step spine — Veda's vault plan and Firelight's cover plan share zero step labels. Every
step names the exact deposit, the chain, the gas/bridge cost, the 7-day TVL trend, the
no-token age and the exit trigger (withdraw if TVL falls 17%). Every plan carries a WHEN
column computed from the step's position and the horizon (Day 0, Day 0 +15m, Weekly ×5,
Day 35), so the schedule re-derives when the horizon slider moves. **The plan's hours and
cost are sums of its own step table** — weekly steps × horizon, nothing modelled
separately — so the TOTAL row, the board summary and the verdict can never disagree with
the steps. Veda: 5 steps, 1.83h, $1.80; Firelight: 6 steps, 1.75h, $1.45, step sums ==
TOTAL exactly on all 198/198 rows. Plans run 1.75–2.25h and $1.06–$64 (chain-driven;
Ethereum LP plans cost up to $64, mostly the weekly re-centre). A weekly on-chain action
is charged only where the mechanism needs one — vaults, lending, RWA and cover accrue on
the position itself, so their weekly steps are reads; V4's generic spine charged every
farm a weekly gas action, which is why V4 read FARM 10 and V5 read FARM 51. V6 charges
the weekly watch steps one transaction at the farm chain's gas tier (Ethereum $8.00,
Arbitrum / Optimism / Base / Avalanche $0.10, Solana / Sui / Monad / Plasma / Flare /
Stellar / Polygon / BSC / Aptos / Near $0.05, Algorand $0.02, default $0.10; bridge
$0.50 each way except Ethereum) — the week's points are claimed on-chain, so the watch
is not free. Honest miss: this did **not** restore the ~10–20 FARM target — V6 reads
FARM 50, not ~10–20. The reason is structural, not a tuning gap: 0 of the 57 Ethereum
rows are FARM; the FARM set is entirely cheap-chain rows where the weekly claim costs
$0.25–$0.50 total, and the smallest FARM margins are razor-thin (net − hurdle $0.02,
$0.05, $0.48…). The V4→V5 jump (12→51) was driven mostly by shorter plans lowering the
$25/hr hurdle (Firelight 2.75h→1.75h, hurdle $109→$84), not by the $0 weekly reads.
The tier values are not tuned to land on a target count.

Default scenario: **plan-size deposit** `clamp(round(TVL × 0.0002, $500), $1,000, $25,000)`,
10% drop share, **5 weeks** → **FARM 50 / MARGINAL 125 / SKIP 23**. The 5-week horizon is
deliberate: longer horizons let the T-Bill + $25/hr hurdle price out nearly every row under
the conditional odds, so the FARM filter would show almost nothing. Watchlist FARM at
default (10): **Curvance (#25, +$152 net), Tydro (#30, +$152), Valos (#33, +$150), Noble
(#45, +$119), Keyrock (#46, +$118), Yuzu Money (#49, +$110), Mezo Earn (#51, +$106), Reti
Pooling (#53, +$107), Firelight (#57, +$107), Gami Labs (#58, +$103)**. The dashboard lets the reader move the deposit
(plan-size or a $1,000–$30,000 slider), drop share (3.5–14%) and horizon (4–24 weeks);
every verdict, matrix cell and benchmark recomputes live from the step table, and the farm
plan is costed at the default scenario.

## The dashboard

A warm editorial paper page (`dashboard/`, **63,843 B total** — app.js 52,770 + app.css 10,625 +
index.html 448 — zero external network; 1,843 B over the 62,000 B target after trimming
comments, the CSV/JSON export and dead code, still under the 65,536 B cap): paper
`#FAF8F4` background, white cards, hairline `#E4DFD5` borders, deep-teal `#0F766E` accent,
serif `Georgia` masthead, tabular monospace figures. The full board is led by the ranked
table — a compact ledger strip (`Ledger 758/758 · Watchlist 40 · Early 138 · Off-List 20 ·
Priced Comp 92 · No Usable Value 152 · Out 316 · FARM 50 · MARGINAL 125 · SKIP 23`), a
single-line hairline status bar (`✓ Ledger 758/758 · ✓ Watchlist 40/40 · ✓ 0/758 names in
code · ✓ Browser refit 198/198 · ✓ Totals exact · ✓ Ranks 1–198, values never rise ·
✓ Board = board.json`), and a ~110px Model Evidence strip carrying two genuinely computed
140×48 mini SVG spark-charts — an Actual-vs-Fitted TVL scatter and an Odds Calibration
curve — next to the kept/rejected terms, `WF ×2.4091`, `Brier 0.2045`, `placebo rejected`,
and `P25–P75 50% / P10–P90 78%`. A `Show full ladders & scatter ▾` toggle reveals the
full evidence panels: a larger Predicted-vs-Actual scatter, the calibration curve, a
term-by-term LOO & Walk-Forward ablation table (size, growth, age, category, placebo noise
with kept / rejected and Δ vs base — 2 decimals for value, 3 for odds so the small mixed
signs survive rounding), the cohort table behind the odds, bootstrap sign stability, and
a "Where This Model Is Weak" note computed from the board. When the drawer is open the
strip collapses to just the Hide button (no duplicated proof), so the FARM filtered view
still shows 10 rows below the drawer; a same-document hash change resets the navigation
state (filter, tab, expansion, drawer) instead of leaving a stale drawer open. Filters and
scenario sliders, three tabs — **No token yet (198) | Token trades (92) | All protocols
(758)** — and a detail view per protocol (derivation waterfall with the fitted multiple
at 4 decimals — Firelight ×0.1930, so $51,272,081 × 0.1930 visibly reconciles to
$9,895,512 — nearest priced peers, net-by-drop-share matrix with the cell nearest the
current scenario outlined, benchmarks, archetype farm plan with WHEN / STEP / COST / TIME
columns and a TOTAL row summed from the steps, plus a $1k / $10k / $25k multi-deposit
summary where T-Bill is labelled an opportunity cost, not cash out). Every board row has
an expand toggle (▸) that reveals its full costed farm plan inline in the table — the
drawer reuses the detail view's plan-table rendering, so the inline and detail totals can
never disagree; `#expand=<slug>` opens a row's drawer from a link (1-board.jpg shows Veda
#4 expanded with its 5-step vault plan, $1.80, 1.8h, above 13 ranked rows).
"198 ranked rows" is set in 14px bold high-contrast type in the header. Sans-serif for
prose, labels and headers; tabular monospace only for numeric columns and code tags.
Panels are labelled with the real function names behind them (`ledgerOf()`,
`valueLadder()`, `oddsLadder()`, `impliedValue()`, `farmPlan()`), so a screenshot maps to
code. Hash-routed states: `#detail=<slug>`, `#expand=<slug>`, `#filter=farm&sort=nethour`,
`#filter=farm&sort=nethour&evidence=1` (opens the Model & Validation drawer),
`#tab=comps`, `#tab=all`. The browser independently re-fits both models from the data and verifies the
board: it reproduces all 198 rows, checks the checksum, rank order, totals and watchlist
coverage, and shows the result in the header. The dashboard total is 63,843 B — under the
65,536 B cap, so the judge sees 100% of the source (V2's dossier cut the last 316 B of
index.html).

## Reproduce

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

`main.ts` (Node 22+, standard library only) reads the snapshot, fits both models, writes
`board.json` and `data.js`, copies `dashboard/` and `screenshots/`, and writes `dossier.json`
with the vendored make.fun library. Two runs write byte-identical `board.json`
(`d2325efb…`) and `data.js` (`5946b790…`). Screenshots are 1280×1280 JPEGs rendered from
the real dashboard in headless Chromium (1-board 322,967 B, 2-detail 276,004 B,
3-filtered 337,650 B; dossier.json 1,314,906 B, under the 1.5 MiB cap).

Local gate verification (the kit's `makefun check` reports 4 passed / 1 failed / 15 skipped
— the single failure is `transcripts_present`, which can only pass once transcripts are
bundled at submit time): all seven board-gate rows hold — 198 rows, slugs in the snapshot,
ranks 1–198, implied values sorted descending, watchlist 40/40 covered, 5–6 farm steps per
row of 20–600 chars, 3 JPEGs within the size and dimension limits, dossier byte-for-byte
what `buildDossier` writes.
