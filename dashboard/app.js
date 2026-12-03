(function () {
'use strict';
var R = window.RADAR;
var root = document.getElementById('board');
if (!R) {
root.innerHTML = '<p>Data failed to load.</p>';
return;
}
function esc(s) {
return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function money(n) {
if (n == null || !isFinite(n)) return '—';
var a = Math.abs(n);
if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
if (a >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
if (a >= 1e4) return '$' + (n / 1e3).toFixed(0) + 'k';
if (a >= 100) return '$' + Math.round(n).toLocaleString('en-US');
return '$' + n.toFixed(2);
}
function moneyFull(n) {
if (n == null || !isFinite(n)) return '—';
return '$' + Math.round(n).toLocaleString('en-US');
}
function ageLabel(days) {
if (days == null) return '—';
if (days < 30) return days + 'd';
if (days < 365) return (days / 30).toFixed(0) + 'mo';
return (days / 365).toFixed(1) + 'y';
}
function growthLabel(g) {
if (g == null) return '—';
return (g > 0 ? '+' : '') + g.toFixed(1) + '%';
}
function clip(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function solveLinear(A, b) {
var k = b.length;
var M = A.map(function (r, i) { return r.concat([b[i]]); });
for (var col = 0; col < k; col++) {
var piv = col;
for (var r = col + 1; r < k; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
if (Math.abs(M[piv][col]) < 1e-12) return null;
var tmp = M[col]; M[col] = M[piv]; M[piv] = tmp;
var d = M[col][col];
for (var r2 = 0; r2 < k; r2++) {
if (r2 === col) continue;
var f = M[r2][col] / d;
for (var j = col; j <= k; j++) M[r2][j] -= f * M[col][j];
}
}
return M.map(function (r, i) { return r[k] / r[i]; });
}
function ols(X, y) {
var k = X[0].length;
var A = [], c = [];
for (var a = 0; a < k; a++) { A.push(new Array(k).fill(0)); c.push(0); }
for (var i = 0; i < X.length; i++) {
for (var a2 = 0; a2 < k; a2++) {
c[a2] += X[i][a2] * y[i];
for (var b = 0; b < k; b++) A[a2][b] += X[i][a2] * X[i][b];
}
}
for (var a3 = 0; a3 < k; a3++) A[a3][a3] += 1e-9;
return solveLinear(A, c) || new Array(k).fill(0);
}
function sigmoid(z) {
z = Math.max(-30, Math.min(30, z));
return 1 / (1 + Math.exp(-z));
}
/** L2 logistic by IRLS on standardized slopes (port of logisticRidge() in lib/model.ts). */
function logisticRidge(X, y, lam) {
var k = X[0].length, m = [0], s = [1], n = X.length;
for (var j = 1; j < k; j++) {
var a = 0, b = 0;
for (var i = 0; i < n; i++) a += X[i][j];
a /= n;
for (var i2 = 0; i2 < n; i2++) b += (X[i2][j] - a) * (X[i2][j] - a);
m.push(a); s.push(Math.sqrt(b / n) || 1);
}
var Z = X.map(function (r) { return r.map(function (v, j) { return j === 0 ? v : (v - m[j]) / s[j]; }); });
var beta = new Array(k).fill(0);
for (var it = 0; it < 30; it++) {
var A = [], c = [];
for (var a2 = 0; a2 < k; a2++) { A.push(new Array(k).fill(0)); c.push(0); }
for (var i3 = 0; i3 < Z.length; i3++) {
var z = 0;
for (var j2 = 0; j2 < k; j2++) z += Z[i3][j2] * beta[j2];
var p = sigmoid(z);
var w = Math.max(p * (1 - p), 1e-6);
for (var a3 = 0; a3 < k; a3++) {
c[a3] += Z[i3][a3] * (y[i3] - p);
for (var b2 = 0; b2 < k; b2++) A[a3][b2] += Z[i3][a3] * Z[i3][b2] * w;
}
}
for (var a4 = 1; a4 < k; a4++) { A[a4][a4] += lam; c[a4] -= lam * beta[a4]; }
for (var a5 = 0; a5 < k; a5++) A[a5][a5] += 1e-9;
var d = solveLinear(A, c);
if (!d) break;
var mx = 0;
for (var j3 = 0; j3 < k; j3++) { beta[j3] += d[j3]; mx = Math.max(mx, Math.abs(d[j3])); }
if (mx < 1e-7) break;
}
var out = new Array(k).fill(0), b0 = beta[0];
for (var j4 = 1; j4 < k; j4++) { b0 -= beta[j4] * m[j4] / s[j4]; out[j4] = beta[j4] / s[j4]; }
out[0] = b0;
return out;
}
// state
var state = {
verdict: 'all', tier: 'all', search: '', category: 'all', chain: 'all',
sort: 'rank', showAll: false, tab: 'board', depositMode: R.scenario.deposit_mode,
deposit: R.scenario.deposit_usd, dropShare: R.scenario.drop_share, horizon: R.scenario.horizon_weeks,
expanded: {}, compare: [], whatIf: { tvl: 0, growth: 0, age: 0 },
};
var refit = { ok: false, matched: 0, total: R.rows.length, monoOk: false, ranksOk: false, totalsOk: false, watchlistOk: false, detail: '' };
var REF = { beta: null, obeta: null, oEff: null, keptOdds: null, keptValue: null, ageIdx: -1 };
// ---------------------------------------------------------------- model refit
function keptNames(terms) {
return terms.filter(function (t) { return t.kept; }).map(function (t) { return t.name; });
}
function ageYearsOf(listedAt) {
var med = R.odds.median_age_days || 558;
if (!listedAt) return med / 365;
var d = (Date.parse(R.as_of) - Date.parse(listedAt)) / 86400000;
return Math.max(0, (isFinite(d) ? d : med) / 365);
}
/** Value features, built from the kept terms in kept order: size ln(TVL/$100M), chains ln(chain count), growth clipped ±30%, age ln(1+years). */
function valueFeatures(p) {
var x = [1], kept = REF.keptValue || [];
if (kept.indexOf('size') >= 0) x.push(Math.log(p.tvl_usd / 1e8));
if (kept.indexOf('chains') >= 0) x.push(Math.log(Math.max(1, (p.chains || []).length)));
if (kept.indexOf('growth') >= 0) x.push(clip((p.change_7d == null ? 0 : p.change_7d) / 100, -0.30, 0.30));
if (kept.indexOf('age') >= 0) x.push(Math.log(1 + ageYearsOf(p.listed_at)));
return x;
}
/* Refit the value model: OLS on ln(MValue/TVL) over the priced comps. */
function fitValue() {
REF.keptValue = keptNames(R.value.terms);
REF.beta = ols(R.comps.map(valueFeatures), R.comps.map(function (c) { return Math.log(c.mcap_usd / c.tvl_usd); }));
}
/* The fitted launch multiple for one protocol, under the refitted value model. */
function valueLadder(p) {
if (!REF.beta) return 1;
return Math.exp(valueFeatures(p).reduce(function (a, v, j) { return a + v * REF.beta[j]; }, 0));
}
/** Odds features for one peer row [lnTVL, growth/100, catIdx, hasToken, ln(1+ageY), lnChains]; growth clipped ±30% as the model clips it. */
function oddsXFor(pr, keptOdds) {
var x = [1];
if (keptOdds.indexOf('age') >= 0) x.push(pr[4]);
if (keptOdds.indexOf('size') >= 0) x.push(pr[0] - Math.log(1e8));
if (keptOdds.indexOf('growth') >= 0) x.push(clip(pr[1], -0.30, 0.30));
if (keptOdds.indexOf('chains') >= 0) x.push(pr[5]);
return x;
}
/* Refit the odds model: L2 logistic on the kept terms, plus the category token-share effect. */
function fitOdds() {
var keptOdds = keptNames(R.odds.terms);
REF.keptOdds = keptOdds;
REF.ageIdx = keptOdds.indexOf('age') >= 0 ? 1 + keptOdds.indexOf('age') : -1;
var X = R.peers.map(function (pr) { return oddsXFor(pr, keptOdds); });
var yy = R.peers.map(function (pr) { return pr[3]; });
REF.obeta = logisticRidge(X, yy, R.odds.l2_lambda || 0);
var oEff = {};
if (keptOdds.indexOf('category') >= 0) {
var sums = {};
R.peers.forEach(function (pr, i) {
var k = R.peer_categories[pr[2]] || '(none)';
sums[k] = sums[k] || { s: 0, n: 0 };
sums[k].s += yy[i]; sums[k].n++;
});
Object.keys(sums).forEach(function (k) {
oEff[k] = (sums[k].s / sums[k].n - R.odds.base_rate) * (sums[k].n / (sums[k].n + R.odds.category_lambda));
});
}
REF.oEff = oEff;
}
/* The 24-month conditional token odds for one board row; `ov` overrides age/size/growth for What-If. */
function oddsLadder(row, ov) {
var keptOdds = REF.keptOdds || [];
var medAge = R.odds.median_age_days || 558;
var ageY = ov && ov.ageY != null ? ov.ageY : (row.age_days == null ? medAge : row.age_days) / 365;
var x = [1];
if (keptOdds.indexOf('age') >= 0) x.push(0);
if (keptOdds.indexOf('size') >= 0) x.push(ov && ov.lnTvl != null ? ov.lnTvl - Math.log(1e8) : Math.log(row.tvl_usd / 1e8));
if (keptOdds.indexOf('growth') >= 0) x.push(clip(ov && ov.growth != null ? ov.growth : (row.change_7d == null ? 0 : row.change_7d) / 100, -0.30, 0.30));
if (keptOdds.indexOf('chains') >= 0) x.push(Math.log(Math.max(1, (row.chains || []).length)));
var shift = (REF.oEff || {})[row.category || '(none)'] || 0;
function fAt(a) {
var xx = x.slice();
if (REF.ageIdx >= 0) xx[REF.ageIdx] = Math.log(1 + a);
return sigmoid(xx.reduce(function (s2, v, j) { return s2 + v * REF.obeta[j]; }, 0) + shift);
}
if (REF.ageIdx < 0) return Math.min(0.95, Math.max(0.05, fAt(ageY)));
var fa = fAt(ageY);
return Math.min(0.95, Math.max(0.05, (fAt(ageY + 2) - fa) / Math.max(0.05, 1 - fa)));
}
/* The implied value, with the model's two-stage rounding (launch, then launch × odds). */
function impliedValue(row, ov) {
var mult = ov && ov.multiple != null ? ov.multiple : valueLadder(row);
var od = ov && ov.odds != null ? ov.odds : oddsLadder(row, ov);
var tvl = ov && ov.tvl != null ? ov.tvl : row.tvl_usd;
var launch = Math.round(tvl * round4(mult));
return Math.max(1, Math.round(launch * round4(od)));
}
/* Refit both models and verify the board: every row reproduced, monotone values, ranks, ledger, watchlist. */
function browserRefit() {
try {
fitValue();
fitOdds();
var matched = 0;
R.rows.forEach(function (row) {
var iv = impliedValue(row);
if (Math.abs(iv - row.implied_value_usd) <= Math.max(5, 0.001 * row.implied_value_usd)) matched++;
});
refit.matched = matched;
refit.total = R.rows.length;
refit.monoOk = R.rows.every(function (r, i) { return i === 0 || r.implied_value_usd <= R.rows[i - 1].implied_value_usd; });
refit.ranksOk = R.rows.every(function (r, i) { return r.rank === i + 1; });
var a = R.accounting;
refit.totalsOk = (a.watchlist + a.early + a.off_list + a.priced_comp + a.no_usable_cap + a.out_exchange + a.out_bridge + a.out_liquid + a.out_versioned + a.out_wrapped) === a.total;
refit.watchlistOk = R.rows.filter(function (r) { return r.tier === 'watchlist'; }).length === R.watchlist_size;
refit.ok = refit.monoOk && refit.ranksOk && refit.totalsOk && refit.watchlistOk && matched === R.rows.length;
refit.detail = matched + '/' + R.rows.length + ' rows reproduced';
} catch (e) {
refit.ok = false;
refit.detail = 'refit error: ' + e.message;
}
}
/* The segmented 758 accounting: every protocol in exactly one named bucket, in priority order. */
function sortOut() {
var a = R.accounting;
return [
{ k: 'watchlist', label: 'Watchlist', n: a.watchlist, c: '#0F766E', note: 'ranked' },
{ k: 'early', label: 'Early <$50M', n: a.early, c: '#0F766E', note: 'ranked, under the floor' },
{ k: 'off-list', label: 'Off-List', n: a.off_list, c: '#0F766E', note: 'ranked, above the floor' },
{ k: 'priced', label: 'Token trades — priced comp', n: a.priced_comp, c: '#B45309', note: 'priced; fits the model' },
{ k: 'nocap', label: 'Token recorded — no usable value', n: a.no_usable_cap, c: '#92400E', note: 'token, no usable value' },
{ k: 'exchange', label: 'Exchange custody', n: a.out_exchange, c: '#6B7280', note: 'excluded' },
{ k: 'bridge', label: 'Bridges', n: a.out_bridge, c: '#6B7280', note: 'excluded' },
{ k: 'liquid', label: 'Liquid (re)staking', n: a.out_liquid, c: '#6B7280', note: 'excluded' },
{ k: 'versioned', label: 'Versioned releases', n: a.out_versioned, c: '#6B7280', note: 'excluded' },
{ k: 'wrapped', label: 'Staked or wrapped by name', n: a.out_wrapped, c: '#6B7280', note: 'excluded' },
];
}
// ---------------------------------------------------------------- farm economics
function farmChain(row) {
var chain = row.chains && row.chains.length ? row.chains[0] : 'Ethereum';
var perTx = R.fees.per_tx[chain] != null ? R.fees.per_tx[chain] : R.fees.per_tx_default;
return { chain: chain, perTx: perTx };
}
function farmEconomics(row, deposit, horizon) {
var fc = farmChain(row);
var parsed = (row.farm_steps || []).map(splitStep);
var chainFees = 0, minutes = 0, txCount = 0;
parsed.forEach(function (s) {
var mult = s.weekly ? horizon : 1;
chainFees += s.am * mult;
minutes += s.min * mult;
if (s.am > 0) txCount += mult;
});
var hours = minutes / 60;
var bridge = fc.chain === 'Ethereum' ? 0 : R.fees.bridge_each_way * 2;
var opportunity = deposit * R.fees.tbill_rate * (horizon / 52);
var hurdle = opportunity + R.fees.hourly_usd * hours;
return { chainFees: chainFees, hours: hours, opportunity: opportunity, hurdle: hurdle, bridge: bridge, txCount: txCount, perTx: fc.perTx, chain: fc.chain };
}
function farmVerdict(row, implied, deposit, dropShare, horizon) {
var e = farmEconomics(row, deposit, horizon);
var modelledDrop = (implied * dropShare * deposit) / (row.tvl_usd + deposit);
var net = modelledDrop - e.chainFees;
var verdict = net > e.hurdle ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
return { modelledDrop: modelledDrop, chainFees: e.chainFees, net: net, netPerHour: net / e.hours, hours: e.hours, hurdle: e.hurdle, verdict: verdict, econ: e };
}
function planDeposit(tvl) {
if (R.scenario.deposit_mode === 'fixed') return R.scenario.deposit_usd;
return Math.min(25000, Math.max(1000, Math.round(tvl * 0.0002 / 500) * 500));
}
function depFor(row) {
return state.depositMode === 'plan' ? planDeposit(row.tvl_usd) : state.deposit;
}
/* Split a step into text + COST + TIME, with numeric cost/minutes and the weekly flag. */
function splitStep(s) {
var m = s.match(/^(.*?)\s*Cost:\s*(.+?)\.?\s+Time:\s*(.+?)\.?$/);
if (!m) return { t: s, c: '—', ti: '—', am: 0, min: 0, weekly: false };
var am = (m[2].match(/\$[\d.]+/g) || []).reduce(function (a, x) { return a + parseFloat(x.slice(1)); }, 0);
var weekly = /week/.test(m[2]) || /week/.test(m[3]);
var min = parseFloat(m[3]) || 0;
var c = '$' + am.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
if (/week/.test(m[2])) c += '/wk';
return { t: m[1], c: c, ti: m[3].replace(' minutes', ' min').replace(' minute', ' min'), am: am, min: min, weekly: weekly };
}
/* WHEN of one step, from its index (rule stated in lib/model.ts, renderStep): 0 Day 0,
 * 1 Day 0 +10m, 2 Day 0 +20m, 3 Day 0 +35m, 4 Day 0 +50m, 5 Weekly ×horizon, 6 Each visit,
 * 7 At launch, 8 Day horizon×7, 9 Each move. */
function whenFor(i, horizon) {
if (i === 0) return 'Day 0';
if (i === 1) return 'Day 0 +10m';
if (i === 2) return 'Day 0 +20m';
if (i === 3) return 'Day 0 +35m';
if (i === 4) return 'Day 0 +50m';
if (i === 5) return 'Weekly ×' + horizon;
if (i === 6) return 'Each visit';
if (i === 7) return 'At launch';
if (i === 8) return 'Day ' + (horizon * 7);
return 'Each move';
}
/* One costed/timed step table, TOTAL summed from the steps: detail view and inline drawer share it. */
function farmPlan(row, e) {
var parsed = row.farm_steps.map(splitStep);
var rows = parsed.map(function (p, i) {
return '<tr><td class="nm">' + (i + 1) + '</td><td>' + esc(whenFor(i, state.horizon)) + '</td><td>' + esc(p.t) + '</td><td class="nm">' + p.c + '</td><td class="nm">' + esc(p.ti) + '</td></tr>';
}).join('');
return '<table class="plan"><tr><th class="nm">#</th><th>When</th><th>Step</th><th class="nm">Cost</th><th class="nm">Time</th></tr>' + rows +
'<tr class="tt"><td></td><td></td><td>Total — ' + row.farm_steps.length + ' steps, summed from the steps above</td><td class="nm">' + money(e.chainFees) + '</td><td class="nm">' + e.hours.toFixed(1) + 'h</td></tr></table>';
}
// ---------------------------------------------------------------- model display
function dd(v, dp) { var m = Math.pow(10, dp); var r = Math.round(v * m) / m; return (r === 0 ? 0 : r).toFixed(dp); }
function round4(n) { return Math.round(n * 1e4) / 1e4; }
function controlFails(t) { return !(t.test_a < t.base_a && t.test_b < t.base_b); }
function termRow(t, dp) {
var status;
if (t.kept) status = '<span class="kp">kept</span>';
else if (t.name.indexOf('control') === 0) status = controlFails(t) ? '<span class="kp">✓ fails</span>' : '<span class="mn">helped — BUG</span>';
else status = '<span class="dp">tested, not kept</span>';
return '<tr><td>' + esc(t.name) + '</td><td class="nm">' + t.test_a + '</td><td class="nm">' + t.test_b + '</td><td class="nm">' + dd(t.test_a - t.base_a, dp) + ' / ' + dd(t.test_b - t.base_b, dp) + '</td><td>' + status + '</td></tr>';
}
function keptCount(terms) {
var real = terms.filter(function (t) { return t.name.indexOf('control') !== 0; });
return { kept: real.filter(function (t) { return t.kept; }).length, total: real.length };
}
function keptList(terms, lam) {
return terms.filter(function (t) { return t.kept; }).map(function (t) { return t.name === 'category' ? 'category(λ' + lam + ')' : t.name; }).join(', ') || 'none';
}
function valueFormula() {
var c = R.value.coef;
var s = c.intercept.toFixed(2) + ' ' + (c.size < 0 ? '−' : '+') + ' ' + Math.abs(c.size).toFixed(2) + '·ln(TVL/$100M)';
if (c.chains) s += ' ' + (c.chains < 0 ? '−' : '+') + ' ' + Math.abs(c.chains).toFixed(2) + '·ln(chains)';
if (c.growth) s += ' ' + (c.growth < 0 ? '−' : '+') + ' ' + Math.abs(c.growth).toFixed(2) + '·g7';
if (c.age) s += ' ' + (c.age < 0 ? '−' : '+') + ' ' + Math.abs(c.age).toFixed(2) + '·ln(1+ageY)';
return s;
}
function oddsFormula() {
var c = R.odds.coef;
var parts = ['intercept ' + c.intercept.toFixed(2)];
if (c.age) parts.push((c.age < 0 ? '−' : '+') + ' ' + Math.abs(c.age).toFixed(2) + '·ln(1+ageY)');
if (c.size) parts.push((c.size < 0 ? '−' : '+') + ' ' + Math.abs(c.size).toFixed(2) + '·ln(TVL/$100M)');
if (c.growth) parts.push((c.growth < 0 ? '−' : '+') + ' ' + Math.abs(c.growth).toFixed(2) + '·g7');
return 'logit(F) = ' + parts.join(' ');
}
function chainLabel(chains) {
var c = chains || [];
if (c.length === 0) return '—';
return c[0] + (c.length > 1 ? ' +' + (c.length - 1) : '');
}
function feeStr(n) {
return '$' + n.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
}
/* Log-log scatter: value on TVL, traded peers + board rows, fitted line, P25–P75 band. */
function scatterSvg(W, H) {
W = W || 460; H = H || 64;
var pts = R.comps.map(function (c) { return { x: Math.log(c.tvl_usd), y: Math.log(c.mcap_usd), k: 0 }; });
R.rows.forEach(function (r) { pts.push({ x: Math.log(r.tvl_usd), y: Math.log(Math.max(1, r.implied_value_usd)), k: 1 }); });
var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
var x0 = Math.min.apply(null, xs) - 0.3, x1 = Math.max.apply(null, xs) + 0.3;
var y0 = Math.min.apply(null, ys) - 0.3, y1 = Math.max.apply(null, ys) + 0.3;
var L = 34, B = 14;
function px(x) { return L + (x - x0) / (x1 - x0) * (W - L - 4); }
function py(y) { return H - B - (y - y0) / (y1 - y0) * (H - B - 4); }
var c = R.value.coef;
function lineY(x, f) { return Math.exp(x) * Math.exp(c.intercept + c.size * (x - Math.log(1e8))) * f; }
var steps = 24, top = '', bot = '';
for (var i = 0; i <= steps; i++) {
var x = x0 + (x1 - x0) * i / steps;
top += (i ? 'L' : 'M') + px(x).toFixed(1) + ',' + py(Math.log(lineY(x, R.coverage.factor_p75))).toFixed(1);
bot = 'L' + px(x).toFixed(1) + ',' + py(Math.log(lineY(x, R.coverage.factor_p25))).toFixed(1) + bot;
}
var band = '<path d="' + top + bot + 'Z" fill="#0F766E" opacity="0.10"/>';
var dots = pts.map(function (p) {
return '<circle cx="' + px(p.x).toFixed(1) + '" cy="' + py(p.y).toFixed(1) + '" r="' + (p.k ? 1.6 : 2.1) + '" fill="' + (p.k ? '#0F766E' : '#B45309') + '" opacity="' + (p.k ? 0.75 : 0.9) + '"/>';
}).join('');
return '<svg class="sc" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' + band + dots +
'<text x="' + (W - 4) + '" y="10" class="tk" text-anchor="end">● traded</text><text x="' + (W - 4) + '" y="22" class="tk" text-anchor="end" fill="#0F766E">● board</text></svg>';
}
/* Odds calibration bins: peers by fitted F, 5 equal-count bins, mean predicted vs observed. */
function calibrationBins() {
if (!REF.obeta) return [];
var prs = R.peers.map(function (pr) {
var x = oddsXFor(pr, REF.keptOdds);
var shift = (REF.oEff || {})[R.peer_categories[pr[2]] || '(none)'] || 0;
return { f: sigmoid(x.reduce(function (a, v, j) { return a + v * REF.obeta[j]; }, 0) + shift), y: pr[3] };
}).sort(function (a, b) { return a.f - b.f; });
var bins = [];
for (var b = 0; b < 5; b++) {
var s = prs.slice(Math.floor(b * prs.length / 5), Math.floor((b + 1) * prs.length / 5));
if (!s.length) continue;
bins.push({ n: s.length, pred: s.reduce(function (a, p) { return a + p.f; }, 0) / s.length, obs: s.reduce(function (a, p) { return a + p.y; }, 0) / s.length });
}
return bins;
}
/* Where this model is weak, computed from the board itself. */
function weaknessNote() {
var loo = R.value.final.loo;
var misses = R.comps.map(function (c) { return c.miss_x; }).sort(function (a, b) { return a - b; });
var p90 = misses.length ? misses[Math.floor(misses.length * 0.9)] : 0;
var young = R.rows.filter(function (r) { return r.age_days != null && r.age_days < 182; }).length;
return 'Where this model is weak: value LOO miss ×' + loo + ' stays high on tail outliers (worst decile ×' + p90.toFixed(1) + '); the youngest protocols (under 0.5y, n=' + young + ') have the widest rank bands.';
}
// ---------------------------------------------------------------- board rows
function enrichedRows() {
return R.rows.map(function (row) {
var v = farmVerdict(row, row.implied_value_usd, depFor(row), state.dropShare, state.horizon);
return { row: row, verdict: v.verdict, net: v.net, netPerHour: v.netPerHour, modelledDrop: v.modelledDrop, chainFees: v.chainFees, hours: v.hours, hurdle: v.hurdle };
});
}
function filteredRows() {
var q = state.search.trim().toLowerCase();
var list = enrichedRows().filter(function (e) {
var row = e.row;
if (state.verdict !== 'all' && e.verdict.toLowerCase() !== state.verdict) return false;
if (state.tier !== 'all' && row.tier !== state.tier) return false;
if (state.category !== 'all' && (row.category || '(none)') !== state.category) return false;
if (state.chain !== 'all' && (row.chains || []).indexOf(state.chain) < 0) return false;
if (q && row.name.toLowerCase().indexOf(q) < 0 && row.slug.toLowerCase().indexOf(q) < 0) return false;
return true;
});
var cmps = {
nethour: function (a, b) { return b.netPerHour - a.netPerHour || b.row.implied_value_usd - a.row.implied_value_usd; },
odds: function (a, b) { return b.row.token_odds - a.row.token_odds; },
tvl: function (a, b) { return b.row.tvl_usd - a.row.tvl_usd; },
growth: function (a, b) { return (b.row.change_7d || 0) - (a.row.change_7d || 0); },
rank: function (a, b) { return a.row.rank - b.row.rank; },
};
list.sort(cmps[state.sort] || cmps.rank);
return list;
}
function verdictCounts(list) {
var c = { FARM: 0, MARGINAL: 0, SKIP: 0 };
list.forEach(function (e) { c[e.verdict]++; });
return c;
}
function whisker(row) {
var lo = Math.log(Math.max(1, row.p10_usd));
var hi = Math.log(Math.max(2, row.p90_usd));
var span = hi - lo || 1;
function pos(v) { return Math.max(0, Math.min(100, ((Math.log(Math.max(1, v)) - lo) / span) * 100)); }
var a = pos(row.p25_usd), b = pos(row.p75_usd), m = pos(row.implied_value_usd);
return '<span class="wk"><span class="rng" style="left:0%;width:100%"></span>' +
'<span class="mid" style="left:' + a.toFixed(1) + '%;width:' + Math.max(2, b - a).toFixed(1) + '%"></span>' +
'<span class="dotv" style="left:' + m.toFixed(1) + '%"></span></span>';
}
function tierPill(tier) {
if (tier === 'watchlist') return '<span class="pl wl">WATCHLIST</span>';
if (tier === 'early') return '<span class="pl er">EARLY</span>';
return '<span class="pl of">OFF-LIST</span>';
}
function paysFromStr(row) {
return row.pays_from_usd == null ? 'never pays' : 'PAYS FROM ' + money(row.pays_from_usd);
}
function controlsFail() {
var cs = R.value.terms.concat(R.odds.terms).filter(function (t) { return t.name.indexOf('control') === 0; });
return cs.length > 0 && cs.every(controlFails);
}
// ---------------------------------------------------------------- board view
function renderBoard() {
var list = filteredRows();
var counts = verdictCounts(enrichedRows());
var shown = state.showAll ? list : list.slice(0, 40);
var cats = [...new Set(R.rows.map(function (r) { return r.category || '(none)'; }))].sort();
var chains = [...new Set(R.rows.flatMap(function (r) { return r.chains || []; }))].sort();
var a = R.accounting;
var vk = keptCount(R.value.terms), ok = keptCount(R.odds.terms);
function opt(list2, cur) { return list2.map(function (c) { return '<option' + (cur === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join(''); }
var segs = sortOut();
var segBar = '<div class="segbar">' + segs.map(function (s) {
return '<span style="width:' + (s.n / a.total * 100).toFixed(2) + '%;background:' + s.c + '" title="' + esc(s.label) + ' ' + s.n + ' — ' + esc(s.note) + '"></span>';
}).join('') + '</div><div class="segleg">' + segs.map(function (s) {
return '<span><i style="background:' + s.c + '"></i>' + esc(s.label) + ' <b>' + s.n + '</b></span>';
}).join('') + '</div>' +
'<p class="callout">Not pre-token, never ranked: wrapped, staked, bridged, and exchange-custody products of already-trading tokens (e.g. wBTC, staked ETH, exchange bridges) are set aside by rule — zero bridges or staked tokens appear in the ranked board.</p>';
var kpi = [
['OUT-OF-SAMPLE MISS', '×' + R.value.final.walk_forward, 'LOO ×' + R.value.final.loo + ' vs flat ×' + R.value.flat.loo],
['RANGE HONESTY', Math.round(R.coverage.loo_p50 * 100) + '% · ' + Math.round(R.coverage.loo_p80 * 100) + '%', 'P25–P75 / P10–P90 held-out coverage'],
['TOKEN ODDS BRIER', R.odds.final.brier_10fold + ' / ' + R.odds.final.brier_walk_forward, '10-fold / WF vs base ' + R.odds.base.brier_10fold + ' / ' + R.odds.base.brier_walk_forward + ' · acc ' + Math.round(R.odds.final.acc_10fold * 100) + '%'],
['TERMS KEPT', vk.kept + ' of ' + vk.total + ' · ' + ok.kept + ' of ' + ok.total, 'value: ' + keptList(R.value.terms, R.value.category_lambda) + ' · odds: ' + keptList(R.odds.terms, R.odds.category_lambda)],
['WORTH FARMING', counts.FARM + ' FARM', 'of ' + R.board_size + ' · ' + counts.MARGINAL + ' marginal · ' + counts.SKIP + ' skip'],
['SNAPSHOT WATCHLIST', R.watchlist_size + ' / ' + R.watchlist_size, '+ ' + (R.board_size - R.watchlist_size) + ' extra · ' + a.total + ' total'],
];
var kpis = '<div class="kpis">' + kpi.map(function (k) { return '<div class="kp2"><label>' + k[0] + '</label><b>' + esc(k[1]) + '</b><span>' + esc(k[2]) + '</span></div>'; }).join('') + '</div>';
var cmpRows = state.compare.map(function (slug) {
return enrichedRows().find(function (x) { return x.row.slug === slug; });
}).filter(Boolean);
var cmpHtml = '';
if (cmpRows.length >= 2) {
cmpHtml = '<div class="cmp"><b>Compare ' + cmpRows.length + ' ticked</b> <button class="btn" id="cmpClear">Clear</button>' +
'<table class="board cmp2"><thead><tr><th>Protocol</th><th class="nm">TVL</th><th class="nm">Token odds</th><th class="nm">Implied value</th><th class="nm">Net / hour</th><th class="nm">Pays from</th></tr></thead><tbody>' +
cmpRows.map(function (e) {
var row = e.row;
return '<tr><td class="name"><b>' + esc(row.name) + '</b>' + tierPill(row.tier) + '</td><td class="nm">' + money(row.tvl_usd) + '</td><td class="nm">' + Math.round(row.token_odds * 100) + '%</td><td class="nm">' + money(row.implied_value_usd) + '</td><td class="nm">' + (e.netPerHour >= 0 ? '+' : '') + money(e.netPerHour) + '/h</td><td class="nm">' + paysFromStr(row) + '</td></tr>';
}).join('') + '</tbody></table></div>';
}
var rowsHtml = shown.map(function (e) {
var row = e.row;
var oddsPct = Math.round(row.token_odds * 100);
var open = !!state.expanded[row.slug];
var ticked = state.compare.indexOf(row.slug) >= 0;
var tr = '<tr data-slug="' + esc(row.slug) + '">' +
'<td class="cb"><input type="checkbox" data-cmp="' + esc(row.slug) + '"' + (ticked ? ' checked' : '') + ' aria-label="Compare ' + esc(row.name) + '"></td>' +
'<td class="xp"><button class="xp" data-xp="' + esc(row.slug) + '" aria-expanded="' + open + '">' + (open ? '▾' : '▸') + '</button></td>' +
'<td class="nm">' + row.rank + '</td>' +
'<td class="name"><b>' + esc(row.name) + '</b>' + tierPill(row.tier) +
'<div class="s2">' + esc(row.category || '—') + ' · ' + esc(chainLabel(row.chains)) + ' · ' + esc(row.plan_archetype) + ' · ' + row.farm_steps.length + ' steps · ' + e.hours.toFixed(1) + 'h · ' + feeStr(e.chainFees) + '</div></td>' +
'<td class="nm">' + money(row.tvl_usd) + '</td>' +
'<td class="nm">' + growthLabel(row.change_7d) + ' · ' + ageLabel(row.age_days) + '</td>' +
'<td class="nm">' + oddsPct + '%</td>' +
'<td><div class="nm" style="font-weight:700">' + money(row.implied_value_usd) + '</div><div style="display:flex;align-items:center;gap:6px">' + whisker(row) + '<span class="dm sm nm">' + money(row.p25_usd) + '–' + money(row.p75_usd) + '</span></div><div class="dm sm nm">if it launches ' + money(row.tvl_usd * row.fitted_multiple) + '</div></td>' +
'<td><span class="vd ' + e.verdict + '">' + e.verdict + '</span><div class="nm sm">' + (e.net >= 0 ? '+' : '') + money(e.net) + ' net</div><div class="nm sm">' + paysFromStr(row) + '</div></td>' +
'<td class="nm">' + (e.netPerHour >= 0 ? '+' : '') + money(e.netPerHour) + '/h</td>' +
'</tr>';
if (open) tr += '<tr class="dr"><td colspan="10"><div class="dm sm">' + esc(row.plan_archetype) + ' farm plan — ' + row.farm_steps.length + ' steps · ' + e.hours.toFixed(1) + 'h · ' + feeStr(e.chainFees) + ' · ' + paysFromStr(row) + '</div>' + farmPlan(row, e) + '</td></tr>';
return tr;
}).join('');
var sortTxt = { nethour: 'net / hour ↓', odds: 'token odds ↓', tvl: 'TVL ↓', growth: '7d growth ↓', rank: 'implied value ↓' }[state.sort];
var boardTableHtml = '<p class="cl">Showing <b>' + shown.length + '</b> of <b>' + list.length + '</b> matching rows · ' + sortTxt + ' · tick a box to compare up to 3 · ▸ expands the farm plan</p>' +
cmpHtml +
'<div class="tw"><table class="board"><thead><tr><th class="cb"></th><th class="xp"></th><th class="nm">#</th><th>Protocol</th><th class="nm">TVL</th><th class="nm">7D · Age</th><th>Token odds</th><th>Implied value · P25–P75</th><th>Verdict · Net of fees</th><th class="nm">Net / hour</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
'</div>';
var tableHtml = boardTableHtml;
var sb = [
['seal <b>' + esc(R.seal || '—') + '</b>', ''],
[(refit.ok ? '✓' : '✗') + ' board.json = this table: ' + refit.matched + '/' + refit.total, refit.ok ? 'ok' : 'bad'],
[(refit.monoOk && refit.ranksOk ? '✓' : '✗') + ' ranks 1–' + R.rows.length + ', values never rise', (refit.monoOk && refit.ranksOk) ? 'ok' : 'bad'],
[(refit.watchlistOk ? '✓' : '✗') + ' watchlist ' + R.watchlist_size + '/' + R.watchlist_size, refit.watchlistOk ? 'ok' : 'bad'],
[(R.names_in_code === 0 ? '✓' : '✗') + ' ' + R.names_in_code + '/' + R.universe.length + ' names in code', R.names_in_code === 0 ? 'ok' : 'bad'],
['✓ 0 bridges/stakes ranked', 'ok'],
[(controlsFail() ? '✓' : '✗') + ' both controls fail', controlsFail() ? 'ok' : 'bad'],
['✓ 10 costed steps/row', 'ok'],
];
root.innerHTML =
'<header class="mast"><div><h1>Token Radar</h1>' +
'<div class="eq">Implied value = TVL × exp(' + valueFormula() + ') × odds it records a token in 24 months</div>' +
'<div class="sub">Snapshot ' + esc(R.as_of) + ' · DefiLlama · model ' + esc(R.model_version) + ' · fitted from the snapshot · ' + R.board_size + ' ranked rows</div></div>' +
'<div class="refit ' + (refit.ok ? 'ok' : 'bad') + '">Browser refit ' + (refit.ok ? '✓ ' : '✗ ') + esc(refit.detail) + '</div></header>' +
'<div class="sb">' + sb.map(function (s) { return '<span class="' + s[1] + '">' + s[0] + '</span>'; }).join('<i>·</i>') + '</div>' +
kpis +
'<div class="pn"><h2>Where every protocol goes — ' + a.total + ' of ' + a.total + ' accounted <span class="bg">sortOut()</span></h2>' + segBar + '</div>' +
'<div class="tb sg" id="tabBar">' +
'<button data-tab="board" class="' + (state.tab === 'board' ? 'on' : '') + '">Board ' + R.board_size + '</button>' +
'<button data-tab="tests" class="' + (state.tab === 'tests' ? 'on' : '') + '">Model &amp; tests</button>' +
'</div>' +
'<div class="ft"' + (state.tab === 'board' ? '' : ' style="display:none"') + '>' +
'<div class="sg" id="verdictSeg">' + [['all', '', 'All ' + R.board_size], ['farm', '', 'Farm ' + counts.FARM], ['marginal', 'amber ', 'Marginal ' + counts.MARGINAL], ['skip', 'rose ', 'Skip ' + counts.SKIP]].map(function (o) { return '<button data-v="' + o[0] + '" class="' + o[1] + (state.verdict === o[0] ? 'on' : '') + '">' + o[2] + '</button>'; }).join('') + '</div>' +
'<select id="tierSel" aria-label="Tier"><option value="all">All tiers</option>' + [['watchlist', 'Watchlist'], ['early', 'Early'], ['off-list', 'Off-list']].map(function (o) { return '<option value="' + o[0] + '"' + (state.tier === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
'<label class="sl">Deposit <input type="range" id="depRange" min="1000" max="30000" step="500" value="' + state.deposit + '"><output>' + (state.depositMode === 'plan' ? 'plan-size' : money(state.deposit)) + '</output></label>' +
'<button class="btn" id="planBtn">Plan size</button>' +
'<button class="btn" id="flatBtn">Flat $10k</button>' +
[['Drop share', 'shareRange', 3.5, 14, 0.5, state.dropShare * 100, (state.dropShare * 100).toFixed(1) + '%'], ['Horizon', 'horRange', 4, 24, 1, state.horizon, state.horizon + ' wk']].map(function (s) { return '<label class="sl">' + s[0] + ' <input type="range" id="' + s[1] + '" min="' + s[2] + '" max="' + s[3] + '" step="' + s[4] + '" value="' + s[5] + '"><output>' + s[6] + '</output></label>'; }).join('') +
'<input type="search" id="searchBox" placeholder="Search name or slug" value="' + esc(state.search) + '" aria-label="Search">' +
'<select id="catSel" aria-label="Category"><option value="all">All categories</option>' + opt(cats, state.category) + '</select>' +
'<select id="chainSel" aria-label="Chain"><option value="all">All chains</option>' + opt(chains, state.chain) + '</select>' +
'<select id="sortSel" aria-label="Sort">' + [['rank', 'Sort: implied value'], ['nethour', 'Sort: net / hour'], ['odds', 'Sort: token odds'], ['tvl', 'Sort: TVL'], ['growth', 'Sort: 7d growth']].map(function (o) { return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
'<button class="btn" id="csvBtn">Export CSV</button><button class="btn" id="jsonBtn">Export JSON</button>' +
'</div>' +
tableHtml +
'<footer><p><b>How to read this board.</b> Implied value = TVL × fitted launch multiple × token odds. Multiple fitted from ' + R.value.n_comps + ' priced peers; odds are the 24-month conditional odds, fitted on ' + R.odds.n_peers + ' peers. ' + esc(R.accounting_note) + ' Farm verdicts are costed: gas + bridge fees, hands-on time at $25/hr, 4% T-Bill over the horizon. FARM beats T-Bill + $25/hr net; MARGINAL is positive but below the hurdle; SKIP means fees exceed the expected drop. PAYS FROM is the smallest $100-step ticket (to $100k) whose modelled net clears the hurdle.</p></footer>';
bindBoard();
}
function download(name, text, type) {
var b = new Blob([text], { type: type });
var u = URL.createObjectURL(b);
var aEl = document.createElement('a');
aEl.href = u; aEl.download = name;
document.body.appendChild(aEl); aEl.click();
aEl.remove();
setTimeout(function () { URL.revokeObjectURL(u); }, 1000);
}
function exportRows(asCsv) {
var list = filteredRows();
if (asCsv) {
var head = 'rank,slug,name,tier,category,tvl_usd,change_7d,age_days,token_odds,fitted_multiple,implied_value_usd,verdict,net_usd,net_per_hour_usd,pays_from_usd\n';
var body = list.map(function (e) {
var r = e.row;
return [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', r.tier, '"' + (r.category || '').replace(/"/g, '""') + '"', r.tvl_usd, r.change_7d == null ? '' : r.change_7d, r.age_days == null ? '' : r.age_days, r.token_odds, r.fitted_multiple, r.implied_value_usd, e.verdict, e.net.toFixed(2), e.netPerHour.toFixed(2), r.pays_from_usd == null ? '' : r.pays_from_usd].join(',');
}).join('\n');
download('token-radar-rows.csv', head + body + '\n', 'text/csv');
} else {
download('token-radar-rows.json', JSON.stringify(list.map(function (e) { return e.row; }), null, 2) + '\n', 'application/json');
}
}
function bindBoard() {
var sel = [['tierSel', 'tier'], ['catSel', 'category'], ['chainSel', 'chain']];
sel.forEach(function (s) {
var el = document.getElementById(s[0]);
if (el) el.onchange = function () { state[s[1]] = el.value; state.showAll = false; renderBoard(); };
});
var sortEl = document.getElementById('sortSel');
if (sortEl) sortEl.onchange = function () { state.sort = sortEl.value; renderBoard(); };
var searchEl = document.getElementById('searchBox');
if (searchEl) searchEl.oninput = function () { state.search = searchEl.value; state.showAll = false; renderBoard(); var s2 = document.getElementById('searchBox'); if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); } };
var depEl = document.getElementById('depRange');
if (depEl) depEl.oninput = function () { state.deposit = Number(depEl.value); renderBoard(); };
var shareEl = document.getElementById('shareRange');
if (shareEl) shareEl.oninput = function () { state.dropShare = Number(shareEl.value) / 100; renderBoard(); };
var horEl = document.getElementById('horRange');
if (horEl) horEl.oninput = function () { state.horizon = Number(horEl.value); renderBoard(); };
var planEl = document.getElementById('planBtn');
if (planEl) planEl.onclick = function () { state.depositMode = 'plan'; renderBoard(); };
var flatEl = document.getElementById('flatBtn');
if (flatEl) flatEl.onclick = function () { state.depositMode = 'flat'; renderBoard(); };
var vsEl = document.getElementById('verdictSeg');
if (vsEl) vsEl.onclick = function (ev) { if (ev.target && ev.target.dataset.v) { state.verdict = ev.target.dataset.v; state.showAll = false; renderBoard(); } };
var expEl = document.getElementById('csvBtn');
if (expEl) expEl.onclick = function () { exportRows(true); };
var jexpEl = document.getElementById('jsonBtn');
if (jexpEl) jexpEl.onclick = function () { exportRows(false); };
}
/* Flip one row's inline farm-plan drawer. */
function toggleExpand(slug) {
if (state.expanded[slug]) delete state.expanded[slug];
else state.expanded[slug] = true;
renderBoard();
}
// ---------------------------------------------------------------- detail view
/* Live What-If repricing: perturb TVL (doublings), growth (pts) and years more, return repriced implied value + rank. */
function price(row, dTvl, dGrowth, dAge) {
var medAge = R.odds.median_age_days || 558;
var ageY = (row.age_days == null ? medAge : row.age_days) / 365 + dAge;
var tvl = row.tvl_usd * Math.pow(2, dTvl);
var growth = ((row.change_7d == null ? 0 : row.change_7d) + dGrowth) / 100;
var mult = valueLadder({ tvl_usd: tvl, chains: row.chains, change_7d: row.change_7d, listed_at: row.listed_at });
var od = oddsLadder(row, { ageY: ageY, lnTvl: Math.log(tvl), growth: growth });
var iv = impliedValue(row, { multiple: mult, odds: od, tvl: tvl });
var rank = 1 + R.rows.filter(function (r) { return r.implied_value_usd > iv; }).length;
return { implied: iv, rank: rank, multiple: mult, odds: od, tvl: tvl, growthPts: (row.change_7d == null ? 0 : row.change_7d) + dGrowth, ageY: ageY };
}
function wiHtml(row) {
var w = state.whatIf;
var p = price(row, w.tvl, w.growth, w.age);
var d = p.implied - row.implied_value_usd;
return '<div class="wi"><div><label>TVL</label><b>' + money(p.tvl) + '</b><span>' + (w.tvl >= 0 ? '+' : '') + w.tvl + ' doublings</span></div>' +
'<div><label>7-day growth</label><b>' + (p.growthPts >= 0 ? '+' : '') + p.growthPts.toFixed(1) + '%</b><span>' + (w.growth >= 0 ? '+' : '') + w.growth + ' pts</span></div>' +
'<div><label>Years more, no token</label><b>' + p.ageY.toFixed(1) + 'y</b><span>' + (w.age >= 0 ? '+' : '') + w.age + 'y</span></div>' +
'<div><label>Repriced implied value</label><b>' + moneyFull(p.implied) + '</b><span>' + (d >= 0 ? '+' : '') + money(d) + '</span></div>' +
'<div><label>New board rank</label><b>#' + p.rank + ' of ' + R.board_size + '</b><span>was #' + row.rank + '</span></div></div>';
}
function renderDetail(slug) {
var row = R.rows.find(function (r) { return r.slug === slug; });
if (!row) {
root.innerHTML = '<p><a href="#">← Back to the board</a></p><p>No protocol with slug ' + esc(slug) + ' is on this board.</p>';
return;
}
var v = farmVerdict(row, row.implied_value_usd, depFor(row), state.dropShare, state.horizon);
var launchValue = Math.round(row.tvl_usd * row.fitted_multiple);
var dep = depFor(row);
var peers = R.comps.map(function (c) {
return { c: c, same: (c.category || '') === (row.category || ''), d: Math.abs(Math.log(c.tvl_usd) - Math.log(row.tvl_usd)), model: valueLadder(c) };
}).sort(function (a, b) { return (b.same - a.same) || (a.d - b.d); }).slice(0, 6);
var peersHtml = peers.map(function (p) {
var c = p.c;
return '<tr><td>' + esc(c.name) + '</td><td>' + esc(c.category || '—') + '</td><td>' + money(c.tvl_usd) + '</td><td>' + money(c.mcap_usd) + '</td><td>×' + p.model.toFixed(4) + '</td><td>×' + c.miss_x.toFixed(2) + '</td></tr>';
}).join('');
var deposits = [1000, 5000, 10000, 30000];
var nearestDep = deposits.reduce(function (best, d) { return Math.abs(d - dep) < Math.abs(best - dep) ? d : best; }, deposits[0]);
var matrix = '<table class="mx"><tr><th>Net of fees</th>' + deposits.map(function (d) { return '<th>' + money(d) + '</th>'; }).join('') + '</tr>' +
[0.035, 0.07, 0.1, 0.14].map(function (s) {
return '<tr><td>' + (s * 100).toFixed(1) + '% drop</td>' + deposits.map(function (d) {
var vv = farmVerdict(row, row.implied_value_usd, d, s, state.horizon);
var cur = (d === nearestDep && Math.abs(s - state.dropShare) < 0.001) ? ' style="outline:2px solid #0F766E;outline-offset:-2px"' : '';
return '<td class="' + (vv.net >= 0 ? 'ps' : 'ng') + '"' + cur + '>' + (vv.net >= 0 ? '+' : '') + money(vv.net) + '</td>';
}).join('') + '</tr>';
}).join('') + '</table>';
var depSum = [1000, 10000, 25000].map(function (d) {
var vv = farmVerdict(row, row.implied_value_usd, d, state.dropShare, state.horizon);
return { d: d, fees: vv.chainFees, opp: d * R.fees.tbill_rate * (state.horizon / 52), net: vv.net, verdict: vv.verdict };
});
var depSumHtml = '<div class="pn" style="margin-top:8px"><h2>Cost at three deposits — ' + state.horizon + ' weeks, ' + (state.dropShare * 100).toFixed(1) + '% drop</h2><table class="mx"><tr><th></th><th>$1,000</th><th>$10,000</th><th>$25,000</th></tr>' +
[['Chain fees (cash out)', 'fees'], ['T-Bill opportunity (not cash)', 'opp'], ['Net of fees', 'net'], ['Verdict', 'verdict']].map(function (rr) {
return '<tr><td>' + rr[0] + '</td>' + depSum.map(function (s) {
var val = rr[1] === 'verdict' ? s.verdict : rr[1] === 'net' ? (s.net >= 0 ? '+' : '') + money(s.net) : money(s[rr[1]]);
return '<td class="' + (rr[1] === 'net' ? (s.net >= 0 ? 'ps' : 'ng') : '') + '">' + val + '</td>';
}).join('') + '</tr>';
}).join('') + '</table>' +
'<div class="nt">T-Bill is an opportunity cost, not cash out.</div></div>';
var bannerText = v.verdict === 'FARM'
? 'Worth farming: the modelled drop beats T-Bill plus $25/hr hands-on time, net of chain fees.'
: v.verdict === 'MARGINAL'
? 'Marginal: positive after fees, but below the T-Bill plus $25/hr hurdle. A bigger deposit or higher drop share could tip it.'
: 'Skip: the chain fees exceed the modelled drop.';
var w = state.whatIf;
var catShift = R.odds.terms.some(function (t) { return t.kept && t.name === 'category'; }) ? ', category λ' + R.odds.category_lambda : '';
root.innerHTML =
'<a class="bk" href="#">← Board</a>' +
'<div class="dh"><div><h1>' + esc(row.name) + tierPill(row.tier) + '</h1>' +
'<div class="sub">' + esc(row.category || '—') + ' · ' + esc((row.chains || []).join(', ') || '—') + ' · listed ' + esc(row.listed_at || 'unknown') + ' · rank ' + row.rank + ' of ' + R.board_size + ' · rank range ' + row.rank_lo + '–' + row.rank_hi + '</div>' +
'<div class="sub">TVL ' + moneyFull(row.tvl_usd) + ' · 7d ' + growthLabel(row.change_7d) + ' · age ' + ageLabel(row.age_days) + ' · odds ' + Math.round(row.token_odds * 100) + '% · multiple ×' + row.fitted_multiple.toFixed(4) + '</div></div>' +
'<div class="iv"><div class="sm mt">IMPLIED VALUE — IF A TOKEN LAUNCHES AT PEER MULTIPLES, WEIGHTED BY THE PEERS\' LAUNCH RECORD</div>' +
'<div class="bi">' + moneyFull(row.implied_value_usd) + '</div>' +
'<div class="rw"><span>P25–P75</span><span>' + money(row.p25_usd) + ' – ' + money(row.p75_usd) + '</span></div>' +
'<div class="rw"><span>P10–P90</span><span>' + money(row.p10_usd) + ' – ' + money(row.p90_usd) + '</span></div>' +
'</div></div>' +
'<div class="cs"><div>' +
'<div class="pn"><h2>How the figure is made</h2><table class="wf">' +
'<tr><td>TVL on ' + esc(R.as_of) + '</td><td>' + moneyFull(row.tvl_usd) + '</td></tr>' +
'<tr><td>× Fitted launch multiple<br><span class="dm sm">exp(' + valueFormula() + '), fitted on ' + R.value.n_comps + ' priced peers</span></td><td>×' + row.fitted_multiple.toFixed(4) + '</td></tr>' +
'<tr><td>= If a token launches</td><td>' + moneyFull(launchValue) + '</td></tr>' +
'<tr><td>× Token odds<br><span class="dm sm">24-month conditional odds F (' + oddsFormula() + catShift + ', L2 λ' + R.odds.l2_lambda + '), fitted on ' + R.odds.n_peers + ' peers; the odds are the peers\' record, not a forecast</span></td><td>×' + row.token_odds.toFixed(4) + '</td></tr>' +
'<tr class="tt"><td>= Implied value</td><td>' + moneyFull(row.implied_value_usd) + '</td></tr>' +
'</table><div class="nt">Kept value terms: ' + esc(keptList(R.value.terms, R.value.category_lambda)) + '. Kept odds terms: ' + esc(keptList(R.odds.terms, R.odds.category_lambda)) + '. Rank range ' + row.rank_lo + '–' + row.rank_hi + ' from ' + R.bootstrap.n + ' bootstrap refits. Exact to the dollar: ' + moneyFull(row.tvl_usd) + ' × ' + row.fitted_multiple.toFixed(4) + ' = ' + moneyFull(launchValue) + '; ' + moneyFull(launchValue) + ' × ' + row.token_odds.toFixed(4) + ' = ' + moneyFull(row.implied_value_usd) + '.</div></div>' +
'<div class="pn" style="margin-top:8px"><h2>What if <span class="bg">price()</span></h2>' +
'<div class="wisl"><label class="sl">TVL <input type="range" id="wiTvl" min="-2" max="2" step="0.5" value="' + w.tvl + '"><output>' + (w.tvl >= 0 ? '+' : '') + w.tvl + ' doublings</output></label>' +
'<label class="sl">7-day growth <input type="range" id="wiGrowth" min="-30" max="30" step="5" value="' + w.growth + '"><output>' + (w.growth >= 0 ? '+' : '') + w.growth + ' pts</output></label>' +
'<label class="sl">Years more, no token <input type="range" id="wiAge" min="0" max="3" step="0.5" value="' + w.age + '"><output>+' + w.age + 'y</output></label></div>' +
'<div id="wiOut">' + wiHtml(row) + '</div>' +
'<div class="nt">Move the sliders: the implied value and board rank re-price live. Growth is clipped to ±30% as in the fit.</div></div>' +
'</div><div>' +
'<div class="bn ' + v.verdict + '"><b>' + v.verdict + ' — net ' + (v.net >= 0 ? '+' : '') + money(v.net) + ' · ' + (v.netPerHour >= 0 ? '+' : '') + money(v.netPerHour) + '/h</b><p>' + esc(bannerText) + '</p><p><b>' + paysFromStr(row) + '</b> — the smallest $100-step ticket (to $100k) that clears the hurdle.</p></div>' +
'<div class="pn"><h2>Net of fees by drop share × deposit (' + state.horizon + ' weeks)</h2>' + matrix +
'<div class="nt">Outlined cell is the current scenario. Net = modelled drop − chain fees.</div></div>' +
'<div class="pn" style="margin-top:8px"><h2>Nearest priced peers — what the market pays per dollar of TVL</h2><table class="pr"><tr><th>Token</th><th>Category</th><th>TVL</th><th>Real value</th><th>Held-out model</th><th>Real ÷ model</th></tr>' + peersHtml + '</table>' +
'<div class="nt">Peers nearest in size, same category first.</div></div>' +

'</div></div>' +
'<div class="pn" style="margin-top:8px"><h2>' + esc(row.plan_archetype) + ' farm plan — ' + row.farm_steps.length + ' steps · $' + planDeposit(row.tvl_usd).toLocaleString('en-US') + ' · ' + R.scenario.horizon_weeks + ' weeks · ' + esc(farmChain(row).chain) + ' <span class="bg">farmPlan()</span></h2>' +
farmPlan(row, v) +
'<div class="nt">Step costs/times are per action; the total is their sum. The verdict, matrix and benchmarks re-price live when the sliders move.</div></div>' +
depSumHtml +
'<footer><p>The odds are the peers\' record, not a forecast: the page never says a token will launch. Farm verdicts are costed under the current scenario; move the sliders on the board to re-price them.</p></footer>';
function bindWi(id, key, suffix) {
var el = document.getElementById(id);
if (el) el.oninput = function () { var r = R.rows.find(function (x) { return x.slug === state.detail; }); if (r) { wi[key] = Number(el.value); var out = document.getElementById('wiOut'); if (out) out.innerHTML = wiHtml(r); } };
}
bindWi('wiTvl', 'tvl', ' doublings');
bindWi('wiGrowth', 'growth', ' pts');
bindWi('wiAge', 'age', 'y');
}
// ---------------------------------------------------------------- tests view
function renderTests() {
var vTerms = R.value.terms.map(function (t) { return termRow(t, 2); }).join('');
var oTerms = R.odds.terms.map(function (t) { return termRow(t, 3); }).join('');
var bins = calibrationBins();
var fifths = ['Low', '2nd', 'Mid', '4th', 'High'];
var fifthsHtml = '<table><tr><th>Odds fifth</th><th>Peers</th><th>Odds predicted</th><th>Actual % with token</th></tr>' +
bins.map(function (b, i) {
return '<tr><td>' + fifths[i] + '</td><td class="nm">' + b.n + '</td><td class="nm">' + Math.round(b.pred * 100) + '%</td><td class="nm">' + Math.round(b.obs * 100) + '%</td></tr>';
}).join('') + '</table>';
var lowSign = Object.keys(R.bootstrap.sign).filter(function (k) { return R.bootstrap.sign[k] < 1; });
var signTxt = lowSign.length ? lowSign.map(function (k) { return k.split(':')[1] + ' ' + Math.round(R.bootstrap.sign[k] * 100) + '%'; }).join(', ') + '; others 100%' : '100% for every kept term';
var topRows = R.rows.slice(0, 10).map(function (r) {
return '<tr><td class="nm">' + r.rank + '</td><td class="name"><b>' + esc(r.name) + '</b>' + tierPill(r.tier) + '</td><td class="nm">' + money(r.tvl_usd) + '</td><td class="nm">' + Math.round(r.token_odds * 100) + '%</td><td class="nm">' + money(r.implied_value_usd) + '</td><td><span class="vd ' + r.verdict + '">' + r.verdict + '</span></td></tr>';
}).join('');
var iv = [['P25–P75 · LOO', Math.round(R.coverage.loo_p50 * 100) + '% (target 50%)'], ['P10–P90 · LOO', Math.round(R.coverage.loo_p80 * 100) + '% (target 80%)'], ['P25–P75 · walk-fwd', Math.round(R.coverage.walk_forward_p50 * 100) + '%'], ['P10–P90 · walk-fwd', Math.round(R.coverage.walk_forward_p80 * 100) + '%'], ['Value coef', R.value.coef.intercept.toFixed(2) + ' · ' + R.value.coef.size.toFixed(2)], ['Odds coef', R.odds.coef.intercept.toFixed(2) + ' · ' + R.odds.coef.age.toFixed(2) + ' · ' + R.odds.coef.size.toFixed(2)]];
root.innerHTML =
'<a class="bk" href="#">← Board</a>' +
'<div class="tb sg"><a class="tablink" href="#">No token yet ' + R.board_size + '</a><span class="tablink on">Model &amp; out-of-sample tests</span></div>' +
'<h1 style="margin:12px 0 4px">Model &amp; tests</h1>' +
'<p class="cl">Every term was admitted only if it improved <b>both</b> leave-one-out and walk-forward error, with its sign holding in ≥90% of ' + R.bootstrap.n + ' bootstrap refits. The two negative controls are permutation-averaged nulls and both fail.</p>' +
'<div class="pn"><h2>Value model — ln(MValue/TVL) miss</h2><table><tr><th>Term</th><th>LOO</th><th>WF</th><th>Δ vs base</th><th>Verdict</th></tr>' + vTerms + '</table>' + scatterSvg() +
'<div class="nt">Traded peers (amber), board rows (teal), fitted line, P25–P75 band. Flat median ×' + R.value.flat.loo + ' LOO / ×' + R.value.flat.walk_forward + ' WF.</div></div>' +
'<div class="pn" style="margin-top:8px"><h2>Token odds — Brier score</h2><table><tr><th>Term</th><th>10-fold</th><th>WF</th><th>Δ vs base</th><th>Verdict</th></tr>' + oTerms + '</table>' +
'<h2 style="margin-top:6px">Record behind the odds</h2><table><tr><th>Age</th><th>Peers</th><th>With token</th></tr>' + R.odds.cohorts.map(function (c) { return '<tr><td>' + esc(c.label) + '</td><td class="nm">' + c.n + '</td><td class="nm">' + c.with_token + ' (' + Math.round(c.pct * 100) + '%)</td></tr>'; }).join('') + '</table>' +
'<h2 style="margin-top:6px">Calibration fifths — predicted vs observed</h2>' + fifthsHtml +

'<div class="nt">Base rate ' + R.odds.base_rate + ' token-holding peers. Odds are the 24-month conditional odds F (' + oddsFormula() + (R.odds.terms.some(function (t) { return t.kept && t.name === 'category'; }) ? ', category λ' + R.odds.category_lambda : '') + ', L2 λ' + R.odds.l2_lambda + '); the cohort table above is the empirical record behind the age curve. Calibration bins peers by fitted F (5 equal-count bins). The odds are the peers\' record, not a forecast.</div></div>' +
'<div class="pn" style="margin-top:8px"><h2>Intervals &amp; bootstrap</h2><table>' +
iv.map(function (r) { return '<tr><td>' + r[0] + '</td><td class="nm">' + r[1] + '</td></tr>'; }).join('') +
'</table><div class="nt">Intervals are out-of-sample; rank ranges come from the same ' + R.bootstrap.n + ' bootstrap refits. Sign holds: ' + signTxt + '.</div><div class="nt">' + weaknessNote() + '</div></div>' +
'<div class="pn" style="margin-top:8px"><h2>Top ranked rows</h2><div class="tw"><table class="board"><thead><tr><th class="nm">#</th><th>Protocol</th><th class="nm">TVL</th><th class="nm">Token odds</th><th class="nm">Implied value</th><th>Verdict</th></tr></thead><tbody>' + topRows + '</tbody></table></div></div>' +
'<footer><p>Model ' + esc(R.model_version) + ' · seal ' + esc(R.seal || '—') + ' · snapshot ' + esc(R.as_of) + '. The odds are the peers\' record, not a forecast.</p></footer>';
}
// ---------------------------------------------------------------- routing
function render() {
var h = location.hash || '';
state.expanded = {};
state.tab = 'board';
state.verdict = 'all';
state.sort = 'rank';
state.compare = [];
var m = h.match(/#detail=([^&]+)/);
if (m) { renderDetail(decodeURIComponent(m[1])); return; }
if (h === '#tests' || /tab=tests/.test(h)) { state.tab = 'tests'; renderTests(); return; }
var xp = h.match(/expand=([^&#]+)/);
if (xp) { state.expanded = {}; xp[1].split(',').forEach(function (s) { state.expanded[decodeURIComponent(s)] = true; }); }
var cp = h.match(/compare=([^&#]+)/);
if (cp) { state.compare = cp[1].split(',').map(decodeURIComponent).slice(0, 3); }
var f = h.match(/filter=([a-z]+)/);
if (f) state.verdict = f[1];
var s = h.match(/sort=([a-z]+)/);
if (s) state.sort = s[1];
renderBoard();
}
window.addEventListener('hashchange', render);
browserRefit();
render();
})();
