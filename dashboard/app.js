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
function fnv1a(text) {
var h = 0x811c9dc5;
for (var i = 0; i < text.length; i++) {
h ^= text.charCodeAt(i);
h = Math.imul(h, 0x01000193) >>> 0;
}
return ('0000000' + h.toString(16)).slice(-8);
}
// state
var state = {
verdict: 'all', tier: 'all', search: '', category: 'all', chain: 'all',
sort: 'rank', showAll: false, tab: 'board', depositMode: 'plan',
deposit: R.scenario.deposit_usd, dropShare: R.scenario.drop_share, horizon: R.scenario.horizon_weeks,
expanded: {},
showEvidence: false,
};
var refit = { ok: false, matched: 0, total: R.rows.length, checksumOk: false, monoOk: false, ranksOk: false, totalsOk: false, watchlistOk: false, detail: '' };
var REF = { beta: null, obeta: null, oEff: null, keptOdds: null, ageIdx: -1 };
// farm economics (same rules as lib/model.ts)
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
return Math.min(25000, Math.max(1000, Math.round(tvl * 0.0002 / 500) * 500));
}
function depFor(row) {
return state.depositMode === 'plan' ? planDeposit(row.tvl_usd) : state.deposit;
}
// browser refit
function keptNames(terms) {
return terms.filter(function (t) { return t.kept; }).map(function (t) { return t.name; });
}
/* Refit covers the kept value terms — size alone here (ln(TVL/$100M), centred). */
function valueFeatures(p) {
return [1, Math.log(p.tvl_usd / 1e8)];
}
function fittedMultiple(p) {
if (!REF.beta) return 1;
return Math.exp(valueFeatures(p).reduce(function (a, v, j) { return a + v * REF.beta[j]; }, 0));
}
/** Odds features for one peer row [lnTVL, growth/100, catIdx, hasToken, ln(1+ageY)]. */
function oddsXFor(pr, keptOdds) {
var x = [1];
if (keptOdds.indexOf('age') >= 0) x.push(pr[4]);
if (keptOdds.indexOf('size') >= 0) x.push(pr[0] - Math.log(1e8));
if (keptOdds.indexOf('growth') >= 0) x.push(pr[1]);
return x;
}
function browserRefit() {
try {
// Value model: OLS on ln(MValue/TVL) over the priced comps.
var y = R.comps.map(function (c) { return Math.log(c.mcap_usd / c.tvl_usd); });
var beta = ols(R.comps.map(valueFeatures), y);
REF.beta = beta;
// Odds: L2 logistic (age + category + size + growth); null listed_at at the median dated age.
var keptOdds = keptNames(R.odds.terms);
var ageIdx = keptOdds.indexOf('age') >= 0 ? 1 + keptOdds.indexOf('age') : -1;
var X = R.peers.map(function (pr) { return oddsXFor(pr, keptOdds); });
var yy = R.peers.map(function (pr) { return pr[3]; });
var obeta = logisticRidge(X, yy, R.odds.l2_lambda || 0);
REF.obeta = obeta; REF.keptOdds = keptOdds; REF.ageIdx = ageIdx;
var oEff = {};
if (keptOdds.indexOf('category') >= 0) {
var sums2 = {};
R.peers.forEach(function (pr, i) {
var k = R.peer_categories[pr[2]] || '(none)';
sums2[k] = sums2[k] || { s: 0, n: 0 };
sums2[k].s += yy[i]; sums2[k].n++;
});
Object.keys(sums2).forEach(function (k) {
oEff[k] = (sums2[k].s / sums2[k].n - R.odds.base_rate) * (sums2[k].n / (sums2[k].n + R.odds.category_lambda));
});
}
REF.oEff = oEff;
function oddsCond(row) {
var medAge = R.odds.median_age_days || 365;
var x = [1];
if (keptOdds.indexOf('age') >= 0) x.push(0);
if (keptOdds.indexOf('size') >= 0) x.push(Math.log(row.tvl_usd / 1e8));
if (keptOdds.indexOf('growth') >= 0) x.push((row.change_7d == null ? 0 : row.change_7d) / 100);
var shift = oEff[row.category || '(none)'] || 0;
function fAt(ageY) {
var xx = x.slice();
if (ageIdx >= 0) xx[ageIdx] = Math.log(1 + ageY);
return sigmoid(xx.reduce(function (a, v, j) { return a + v * obeta[j]; }, 0) + shift);
}
if (ageIdx < 0) return Math.min(0.95, Math.max(0.05, fAt(((row.age_days == null ? medAge : row.age_days)) / 365)));
var a = (row.age_days == null ? medAge : row.age_days) / 365;
var fa = fAt(a);
return Math.min(0.95, Math.max(0.05, (fAt(a + 2) - fa) / Math.max(0.05, 1 - fa)));
}
var matched = 0;
R.rows.forEach(function (row) {
var mult = fittedMultiple(row);
var od = oddsCond(row);
var implied = Math.max(1, Math.round(row.tvl_usd * mult * od));
if (Math.abs(implied - row.implied_value_usd) <= Math.max(5, 0.001 * row.implied_value_usd)) matched++;
});
refit.matched = matched;
refit.total = R.rows.length;
refit.checksumOk = fnv1a(JSON.stringify(R.rows)) === R.checksum;
refit.monoOk = R.rows.every(function (r, i) { return i === 0 || r.implied_value_usd <= R.rows[i - 1].implied_value_usd; });
refit.ranksOk = R.rows.every(function (r, i) { return r.rank === i + 1; });
var a = R.accounting;
refit.totalsOk = (a.watchlist + a.early + a.off_list + a.priced_comp + a.no_usable_cap + a.out_excluded) === a.total;
refit.watchlistOk = R.rows.filter(function (r) { return r.tier === 'watchlist'; }).length === R.watchlist_size;
refit.ok = refit.checksumOk && refit.monoOk && refit.ranksOk && refit.totalsOk && refit.watchlistOk && matched === R.rows.length;
refit.detail = matched + '/' + R.rows.length + ' rows reproduced';
} catch (e) {
refit.ok = false;
refit.detail = 'refit error: ' + e.message;
}
}
// derived rows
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
var sort = state.sort;
if (sort === 'nethour') list.sort(function (a, b) { return b.netPerHour - a.netPerHour || b.row.implied_value_usd - a.row.implied_value_usd; });
else if (sort === 'odds') list.sort(function (a, b) { return b.row.token_odds - a.row.token_odds; });
else if (sort === 'tvl') list.sort(function (a, b) { return b.row.tvl_usd - a.row.tvl_usd; });
else if (sort === 'growth') list.sort(function (a, b) { return (b.row.change_7d || 0) - (a.row.change_7d || 0); });
else list.sort(function (a, b) { return a.row.rank - b.row.rank; });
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
function dd(v, dp) { var m = Math.pow(10, dp); var r = Math.round(v * m) / m; return (r === 0 ? 0 : r).toFixed(dp); }
function termRow(t, dp) {
var status;
if (t.kept) status = '<span class="kp">kept</span>';
else if (t.name === 'neg' || t.name === 'placebo') status = (t.test_a < t.base_a && t.test_b < t.base_b) ? '<span class="mn">helped both</span>' : '<span class="dp">rejected</span>';
else status = '<span class="dp">tested, not kept</span>';
return '<tr><td>' + esc(t.name) + '</td><td class="nm">' + t.test_a + '</td><td class="nm">' + t.test_b + '</td><td class="nm">' + dd(t.test_a - t.base_a, dp) + '/' + dd(t.test_b - t.base_b, dp) + '</td><td>' + status + '</td></tr>';
}
function valueKeptList() {
return R.value.terms.filter(function (t) { return t.kept; }).map(function (t) { return t.name === 'category' ? 'category(λ' + R.value.category_lambda + ')' : t.name === 'family' ? 'family(λ' + R.value.family_lambda + ')' : t.name; }).join(', ') || 'none';
}
function valueFormula() {
var c = R.value.coef;
var s = c.intercept.toFixed(2) + ' ' + (c.size < 0 ? '−' : '+') + ' ' + Math.abs(c.size).toFixed(2) + '·ln(TVL/$100M)';
if (c.growth) s += ' ' + (c.growth < 0 ? '−' : '+') + ' ' + Math.abs(c.growth).toFixed(2) + '·g7';
return s;
}
function chainLabel(chains) {
var c = chains || [];
if (c.length === 0) return '—';
return c[0] + (c.length > 1 ? ' +' + (c.length - 1) : '');
}
function feeStr(n) {
return '$' + n.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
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
/* WHEN of one step, from its position and the horizon (rule stated in lib/model.ts, renderStep). */
function whenFor(i, parsed, horizon) {
var p = parsed[i];
if (p.weekly) return 'Weekly ×' + horizon;
if (i === parsed.length - 1) return 'Day ' + (horizon * 7);
if (i === 0) return 'Day 0';
if (/a week later/i.test(p.t)) return 'Day 7';
if (/mid-season/i.test(p.t)) return 'Day ' + Math.round(horizon * 7 / 2);
var cum = 0;
for (var j = 0; j < i; j++) if (!parsed[j].weekly) cum += parsed[j].min;
return 'Day 0 +' + cum + 'm';
}
/* One costed/timed step table, TOTAL summed from the steps: detail view and inline drawer share it. */
function planTableHtml(row, e) {
var parsed = row.farm_steps.map(splitStep);
var rows = parsed.map(function (p, i) {
return '<tr><td class="nm">' + (i + 1) + '</td><td>' + esc(whenFor(i, parsed, state.horizon)) + '</td><td>' + esc(p.t) + '</td><td class="nm">' + p.c + '</td><td class="nm">' + esc(p.ti) + '</td></tr>';
}).join('');
return '<table class="plan"><tr><th class="nm">#</th><th>When</th><th>Step</th><th class="nm">Cost</th><th class="nm">Time</th></tr>' + rows +
'<tr class="tt"><td></td><td></td><td>Total — ' + row.farm_steps.length + ' steps, summed from the steps above</td><td class="nm">' + money(e.chainFees) + '</td><td class="nm">' + e.hours.toFixed(1) + 'h</td></tr></table>';
}
/* Log-log scatter: value on TVL, traded peers + board rows, fitted line, P25–P75 band. Mini form (140×48) is the strip spark-chart. */
function scatterSvg(W, H, mini) {
W = W || 460; H = H || 64;
var pts = R.comps.map(function (c) { return { x: Math.log(c.tvl_usd), y: Math.log(c.mcap_usd), k: 0 }; });
R.rows.forEach(function (r) { pts.push({ x: Math.log(r.tvl_usd), y: Math.log(Math.max(1, r.implied_value_usd)), k: 1 }); });
var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
var x0 = Math.min.apply(null, xs) - 0.3, x1 = Math.max.apply(null, xs) + 0.3;
var y0 = Math.min.apply(null, ys) - 0.3, y1 = Math.max.apply(null, ys) + 0.3;
var L = mini ? 4 : 34, B = mini ? 4 : 14;
function px(x) { return L + (x - x0) / (x1 - x0) * (W - L - 4); }
function py(y) { return H - B - (y - y0) / (y1 - y0) * (H - B - 4); }
var c = R.value.coef;
function lineY(x, f) { return Math.exp(x) * Math.exp(c.intercept + c.size * (x - Math.log(1e8))) * f; }
var band = '';
var steps = 24, top = '', bot = '';
for (var i = 0; i <= steps; i++) {
var x = x0 + (x1 - x0) * i / steps;
top += (i ? 'L' : 'M') + px(x).toFixed(1) + ',' + py(Math.log(lineY(x, R.coverage.factor_p75))).toFixed(1);
bot = 'L' + px(x).toFixed(1) + ',' + py(Math.log(lineY(x, R.coverage.factor_p25))).toFixed(1) + bot;
}
band = '<path d="' + top + bot + 'Z" fill="#0F766E" opacity="0.10"/>';
var dots = pts.map(function (p) {
return '<circle cx="' + px(p.x).toFixed(1) + '" cy="' + py(p.y).toFixed(1) + '" r="' + (p.k ? (mini ? 1.2 : 1.6) : (mini ? 1.5 : 2.1)) + '" fill="' + (p.k ? '#0F766E' : '#B45309') + '" opacity="' + (p.k ? 0.75 : 0.9) + '"/>';
}).join('');
function tickX(v, label) { return '<text x="' + px(Math.log(v)).toFixed(1) + '" y="' + (H - 3) + '" class="tk">' + label + '</text>'; }
function tickY(v, label) { return '<text x="2" y="' + (py(Math.log(v)) + 3).toFixed(1) + '" class="tk">' + label + '</text>'; }
var xt = mini ? '' : [[1e6, '$1M'], [1e7, '$10M'], [1e8, '$100M'], [1e9, '$1B'], [1e10, '$10B']].filter(function (t) { return Math.log(t[0]) > x0 && Math.log(t[0]) < x1; }).map(function (t) { return tickX(t[0], t[1]); }).join('');
var yt = mini ? '' : [[1e5, '$100k'], [1e6, '$1M'], [1e7, '$10M'], [1e8, '$100M'], [1e9, '$1B'], [1e10, '$10B']].filter(function (t) { return Math.log(t[0]) > y0 && Math.log(t[0]) < y1; }).map(function (t) { return tickY(t[0], t[1]); }).join('');
return '<svg class="sc' + (mini ? ' mini' : '') + '" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' + band + dots + xt + yt +
(mini ? '' : '<text x="' + (W - 4) + '" y="10" class="tk" text-anchor="end">● traded</text><text x="' + (W - 4) + '" y="22" class="tk" text-anchor="end" fill="#0F766E">● board</text>') + '</svg>';
}
/* Odds calibration: peers binned by fitted F (5 equal-count bins), mean predicted vs observed token rate, against the diagonal. Computed from the browser refit. */
function calibrationSvg(W, H, mini) {
W = W || 460; H = H || 64;
if (!REF.obeta) return '';
var prs = R.peers.map(function (pr) {
var x = oddsXFor(pr, REF.keptOdds);
var shift = (REF.oEff || {})[R.peer_categories[pr[2]] || '(none)'] || 0;
return { f: sigmoid(x.reduce(function (a, v, j) { return a + v * REF.obeta[j]; }, 0) + shift), y: pr[3] };
}).sort(function (a, b) { return a.f - b.f; });
var bins = [];
for (var b = 0; b < 5; b++) {
var s = prs.slice(Math.floor(b * prs.length / 5), Math.floor((b + 1) * prs.length / 5));
if (!s.length) continue;
bins.push({ x: s.reduce(function (a, p) { return a + p.f; }, 0) / s.length, y: s.reduce(function (a, p) { return a + p.y; }, 0) / s.length });
}
var L = mini ? 4 : 26, B = mini ? 4 : 12, T = 4, Rr = 4;
function px(v) { return L + v * (W - L - Rr); }
function py(v) { return H - B - v * (H - B - T); }
var diag = '<line x1="' + px(0) + '" y1="' + py(0) + '" x2="' + px(1) + '" y2="' + py(1) + '" stroke="#B45309" stroke-width="1" stroke-dasharray="3,2" opacity="0.7"/>';
var dots = bins.map(function (q) { return '<circle cx="' + px(q.x).toFixed(1) + '" cy="' + py(q.y).toFixed(1) + '" r="' + (mini ? 2 : 3) + '" fill="#0F766E"/>'; }).join('');
var axes = mini ? '' : '<text x="' + (L - 2) + '" y="' + (H - 2) + '" class="tk">0</text><text x="' + (W - Rr) + '" y="' + (H - 2) + '" class="tk" text-anchor="end">1</text><text x="2" y="' + (py(1) + 3).toFixed(1) + '" class="tk">1</text>';
return '<svg class="sc' + (mini ? ' mini' : '') + '" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' + diag + dots + axes + '</svg>';
}
/* Where this model is weak, computed from the board itself. */
function weaknessNote() {
var loo = R.value.final.loo;
var misses = R.comps.map(function (c) { return c.miss_x; }).sort(function (a, b) { return a - b; });
var p90 = misses.length ? misses[Math.floor(misses.length * 0.9)] : 0;
function medBand(list) {
var w = list.map(function (r) { return r.rank_hi - r.rank_lo; }).sort(function (a, b) { return a - b; });
return w.length ? w[Math.floor(w.length / 2)] : 0;
}
var young = R.rows.filter(function (r) { return r.age_days != null && r.age_days < 182; });
return 'Where this model is weak: value LOO miss ×' + loo + ' stays high on tail outliers (worst decile misses by ×' + p90.toFixed(1) + '); the youngest protocols (under 0.5y, n=' + young.length + ') have the widest rank bands (median ' + medBand(young) + ' vs ' + medBand(R.rows) + ' ranks overall).';
}
// board view
function renderBoard() {
var list = filteredRows();
var counts = verdictCounts(enrichedRows());
var shown = state.showAll ? list : list.slice(0, 40);
var cats = [...new Set(R.rows.map(function (r) { return r.category || '(none)'; }))].sort();
var chains = [...new Set(R.rows.flatMap(function (r) { return r.chains || []; }))].sort();
var a = R.accounting;
var vTerms = R.value.terms.map(function (t) { return termRow(t, 2); }).join('');
var oTerms = R.odds.terms.map(function (t) { return termRow(t, 3); }).join('');
var refitClass = refit.ok ? 'ok' : 'bad';
var refitText = 'Browser refit ' + (refit.ok ? '✓ ' : '✗ ') + refit.detail;
var rowsHtml = shown.map(function (e) {
var row = e.row;
var oddsPct = Math.round(row.token_odds * 100);
var open = !!state.expanded[row.slug];
var tr = '<tr data-slug="' + esc(row.slug) + '">' +
'<td class="xp"><button class="xp" data-xp="' + esc(row.slug) + '" aria-expanded="' + open + '">' + (open ? '▾' : '▸') + '</button></td>' +
'<td class="nm">' + row.rank + '</td>' +
'<td class="name"><b>' + esc(row.name) + '</b>' + tierPill(row.tier) +
'<div class="s2">' + esc(row.category || '—') + ' · ' + esc(chainLabel(row.chains)) + ' · ' + esc(row.plan_archetype) + ' · ' + row.farm_steps.length + ' steps · ' + e.hours.toFixed(1) + 'h · ' + feeStr(e.chainFees) + '</div></td>' +
'<td class="nm">' + money(row.tvl_usd) + '</td>' +
'<td class="nm">' + growthLabel(row.change_7d) + '</td>' +
'<td class="nm">' + ageLabel(row.age_days) + '</td>' +
'<td><span class="ob"><i style="width:' + oddsPct + '%"></i></span><span class="nm">' + oddsPct + '%</span></td>' +
'<td class="nm">' + money(row.tvl_usd * row.fitted_multiple) + '</td>' +
'<td><div class="nm" style="font-weight:700">' + money(row.implied_value_usd) + '</div><div style="display:flex;align-items:center;gap:6px">' + whisker(row) + '<span class="dm sm nm">' + money(row.p25_usd) + '–' + money(row.p75_usd) + '</span></div></td>' +
'<td><span class="vd ' + e.verdict + '">' + e.verdict + '</span><div class="nm sm">' + (e.net >= 0 ? '+' : '') + money(e.net) + ' net</div></td>' +
'<td class="nm">' + (e.netPerHour >= 0 ? '+' : '') + money(e.netPerHour) + '/h</td>' +
'</tr>';
if (open) tr += '<tr class="dr"><td colspan="11"><div class="dm sm">' + esc(row.plan_archetype) + ' farm plan — ' + row.farm_steps.length + ' steps · ' + e.hours.toFixed(1) + 'h · ' + feeStr(e.chainFees) + '</div>' + planTableHtml(row, e) + '</td></tr>';
return tr;
}).join('');
var lowSign = Object.keys(R.bootstrap.sign).filter(function (k) { return R.bootstrap.sign[k] < 1; });
var signTxt = lowSign.length ? lowSign.map(function (k) { return k.split(':')[1] + ' ' + Math.round(R.bootstrap.sign[k] * 100) + '%'; }).join(', ') + '; others 100%' : '100% for every kept term';
var boardTableHtml = '<p class="cl">Showing <b>' + shown.length + '</b> of <b>' + list.length + '</b> matching rows · ' + (state.sort === 'nethour' ? 'sorted by net / hour' : state.sort === 'odds' ? 'sorted by token odds' : state.sort === 'tvl' ? 'sorted by TVL' : state.sort === 'growth' ? 'sorted by 7d growth' : 'ranked by implied value') + ' · ▸ expands the farm plan · click a name for detail <span class="bg">impliedValue()</span></p>' +
'<div class="tw"><table class="board"><thead><tr><th class="xp"></th><th class="nm">#</th><th>Protocol</th><th class="nm">TVL</th><th class="nm">7D</th><th class="nm">No-token age</th><th>Token odds</th><th class="nm">If it launches</th><th>Implied value · P25–P75</th><th>Verdict · Net of fees</th><th class="nm">Net / hour</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
(list.length > 40 && !state.showAll ? '<button class="mr" id="showAllBtn">Show all ' + list.length + ' matching rows</button>' : '') +
'</div>';
var compsRows = R.comps.slice().sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
var compsShown = state.showAll ? compsRows : compsRows.slice(0, 40);
var compsTableHtml = '<p class="cl">Showing <b>' + compsShown.length + '</b> of <b>' + compsRows.length + '</b> traded tokens · sorted by TVL · the priced peers the value model is fitted on — kept apart from the pre-token board</p>' +
'<div class="tw"><table class="board"><thead><tr><th>Token</th><th>Category</th><th class="nm">TVL</th><th class="nm">Market value</th><th class="nm">Value/TVL</th><th class="nm">Model says</th><th class="nm">Miss</th></tr></thead><tbody>' +
compsShown.map(function (c) { return '<tr><td class="name"><b>' + esc(c.name) + '</b><div class="s2">' + esc(chainLabel(c.chains)) + '</div></td><td>' + esc(c.category || '—') + '</td><td class="nm">' + money(c.tvl_usd) + '</td><td class="nm">' + money(c.mcap_usd) + '</td><td class="nm">×' + (c.mcap_usd / c.tvl_usd).toFixed(2) + '</td><td class="nm">×' + c.model_multiple.toFixed(4) + '</td><td class="nm">×' + c.miss_x.toFixed(2) + '</td></tr>'; }).join('') +
'</tbody></table>' + (compsRows.length > 40 && !state.showAll ? '<button class="mr" id="showAllBtn">Show all ' + compsRows.length + ' traded tokens</button>' : '') + '</div>';
var bucketLabel = { W: 'Watchlist', E: 'Early', O: 'Off-List', P: 'Priced comp', N: 'No usable value', X: 'Out' };
var boardBySlug = {};
R.rows.forEach(function (r) { boardBySlug[r.slug] = r; });
var allRows = R.universe.slice().sort(function (a, b) { return b[3] - a[3]; });
var allShown = state.showAll ? allRows : allRows.slice(0, 40);
var allTableHtml = '<p class="cl">Showing <b>' + allShown.length + '</b> of <b>' + allRows.length + '</b> protocols · sorted by TVL · every protocol in the snapshot, in exactly one bucket</p>' +
'<div class="tw"><table class="board"><thead><tr><th>Protocol</th><th>Bucket</th><th>Category</th><th class="nm">TVL</th><th>Token?</th><th class="nm">Implied value</th></tr></thead><tbody>' +
allShown.map(function (u) {
var br = boardBySlug[u[0]];
return '<tr' + (br ? ' data-slug="' + esc(u[0]) + '"' : '') + '><td class="name"><b>' + esc(u[1]) + '</b>' + (br ? tierPill(br.tier) : '') + '</td><td>' + bucketLabel[u[5]] + '</td><td>' + esc(u[2] || '—') + '</td><td class="nm">' + money(u[3]) + '</td><td>' + (u[4] ? 'Yes' : 'No') + '</td><td class="nm">' + (br ? money(br.implied_value_usd) : '—') + '</td></tr>';
}).join('') +
'</tbody></table>' + (allRows.length > 40 && !state.showAll ? '<button class="mr" id="showAllBtn">Show all ' + allRows.length + ' protocols</button>' : '') + '</div>';
var tableHtml = state.tab === 'comps' ? compsTableHtml : state.tab === 'all' ? allTableHtml : boardTableHtml;
root.innerHTML =
'<header class="top"><div><h1><span class="tick">▸</span> TOKEN RADAR <span class="mt" style="font-weight:400">— pre-token protocols, ranked by implied value</span></h1>' +
'<div class="sub">Snapshot ' + esc(R.as_of) + ' · DefiLlama protocols · model ' + esc(R.model_version) + ' · fitted from the snapshot, nothing hardcoded · <span class="rc">' + R.board_size + ' ranked rows</span></div></div>' +
'<div class="refit ' + refitClass + '" id="refit">' + esc(refitText) + '</div></header>' +
'<div class="lg"><span><b>Ledger ' + a.total + '/' + a.total + '</b></span>' +
'<span>Watchlist <b>' + a.watchlist + '</b></span>' +
'<span>Early <b>' + a.early + '</b></span>' +
'<span>Off-List <b>' + a.off_list + '</b></span>' +
'<span>Priced Comp <b>' + a.priced_comp + '</b></span>' +
'<span>No Usable Value <b>' + a.no_usable_cap + '</b></span>' +
'<span>Out <b>' + a.out_excluded + '</b></span>' +
'<span style="margin-left:auto">FARM <b>' + counts.FARM + '</b> · MARGINAL <b>' + counts.MARGINAL + '</b> · SKIP <b>' + counts.SKIP + '</b></span></div>' +
'<div class="sb">' +
'<span class="' + (refit.totalsOk ? 'ok' : 'bad') + '">' + (refit.totalsOk ? '✓' : '✗') + ' Ledger ' + a.total + '/' + a.total + '</span><i>·</i>' +
'<span class="' + (refit.watchlistOk ? 'ok' : 'bad') + '">' + (refit.watchlistOk ? '✓' : '✗') + ' Watchlist ' + R.watchlist_size + '/' + R.watchlist_size + '</span><i>·</i>' +
'<span class="' + (R.names_in_code === 0 ? 'ok' : 'bad') + '">' + (R.names_in_code === 0 ? '✓' : '✗') + ' ' + R.names_in_code + '/' + R.universe.length + ' names in code</span><i>·</i>' +
'<span class="' + (refit.ok ? 'ok' : 'bad') + '">' + (refit.ok ? '✓' : '✗') + ' Browser refit ' + refit.matched + '/' + refit.total + '</span><i>·</i>' +
'<span class="' + (refit.totalsOk ? 'ok' : 'bad') + '">' + (refit.totalsOk ? '✓' : '✗') + ' Totals exact</span><i>·</i>' +
'<span class="' + (refit.monoOk && refit.ranksOk ? 'ok' : 'bad') + '">' + (refit.monoOk && refit.ranksOk ? '✓' : '✗') + ' Ranks 1–' + R.rows.length + ', values never rise</span><i>·</i>' +
'<span class="' + (refit.checksumOk ? 'ok' : 'bad') + '">' + (refit.checksumOk ? '✓' : '✗') + ' Board = board.json</span>' +
'</div>' +
(state.showEvidence ? '<div class="evs open"><button class="btn" id="evToggle">Hide full ladders &amp; scatter ▴</button></div>' : '<div class="evs">' +
'<div class="pn"><h2>Value model <span class="bg">valueLadder()</span></h2><div class="evrow"><div><div><b>size kept</b> · WF ×' + R.value.final.walk_forward + ' vs flat ×' + R.value.flat.walk_forward + ' · LOO ×' + R.value.final.loo + '</div><div class="dm sm">growth, age tested, not kept · placebo: noise, never kept</div></div>' + scatterSvg(140, 48, true) + '</div></div>' +
'<div class="pn"><h2>Token odds <span class="bg">oddsLadder()</span></h2><div class="evrow"><div><div><b>age + category + size + growth kept</b> · 10-fold Brier ' + R.odds.final.brier_10fold + ' · WF ' + R.odds.final.brier_walk_forward + ' · acc ' + Math.round(R.odds.final.acc_10fold * 100) + '%</div><div class="dm sm">cohort: ' + R.odds.cohorts.map(function (c) { return c.label + ' ' + Math.round(c.pct * 100) + '%'; }).join(' · ') + ' · placebo rejected</div></div>' + calibrationSvg(140, 48, true) + '</div></div>' +
'<div class="pn"><h2>Intervals &amp; bootstrap</h2><div>P25–P75 <b>' + Math.round(R.coverage.loo_p50 * 100) + '%</b> (target 50%) · P10–P90 <b>' + Math.round(R.coverage.loo_p80 * 100) + '%</b> (target 80%)</div><div class="dm sm">' + R.bootstrap.n + ' bootstrap refits · sign ' + signTxt + '</div></div>' +
'<button class="btn" id="evToggle">Show full ladders &amp; scatter ▾</button></div>') +
'<div class="ev"' + (state.showEvidence ? '' : ' style="display:none"') + '>' +
'<div class="pn"><h2>Value model — ln(MValue/TVL) miss <span class="bg">valueLadder()</span></h2><table><tr><th>Term</th><th>LOO</th><th>WF</th><th>Δ vs base</th><th>Verdict</th></tr>' + vTerms + '</table>' + scatterSvg() +
'<div class="nt">Traded peers (amber), board rows (teal), fitted line, P25–P75 band. Flat median ×' + R.value.flat.loo + ' LOO / ×' + R.value.flat.walk_forward + ' WF. growth and age were tested for value and not kept — neither lowers both LOO and WF miss; age\'s signal lives in ODDSLADDER(). neg and placebo are diagnostics, never kept.</div></div>' +
'<div class="pn"><h2>Token odds — Brier score <span class="bg">oddsLadder()</span></h2><table><tr><th>Term</th><th>10-fold</th><th>WF</th><th>Δ vs base</th><th>Verdict</th></tr>' + oTerms + '</table>' +
'<h2 style="margin-top:6px">Record behind the odds</h2><table><tr><th>Age</th><th>Peers</th><th>With token</th></tr>' + R.odds.cohorts.map(function (c) { return '<tr><td>' + esc(c.label) + '</td><td class="nm">' + c.n + '</td><td class="nm">' + c.with_token + ' (' + Math.round(c.pct * 100) + '%)</td></tr>'; }).join('') + '</table>' +
'<h2 style="margin-top:6px">Calibration — predicted vs observed</h2>' + calibrationSvg() +
'<div class="nt">Base rate ' + R.odds.base_rate + ' token-holding peers. Odds are the 24-month conditional odds F (age + category + size + growth, L2 λ' + R.odds.l2_lambda + '); the cohort table above is the empirical record behind the age curve. Calibration bins peers by fitted F (5 equal-count bins). The odds are the peers\' record, not a forecast.</div></div>' +
'<div class="pn"><h2>Intervals &amp; bootstrap</h2><table>' +
'<tr><td>P25–P75 · LOO</td><td class="nm">' + Math.round(R.coverage.loo_p50 * 100) + '% (target 50%)</td></tr>' +
'<tr><td>P10–P90 · LOO</td><td class="nm">' + Math.round(R.coverage.loo_p80 * 100) + '% (target 80%)</td></tr>' +
'<tr><td>P25–P75 · walk-fwd</td><td class="nm">' + Math.round(R.coverage.walk_forward_p50 * 100) + '%</td></tr>' +
'<tr><td>P10–P90 · walk-fwd</td><td class="nm">' + Math.round(R.coverage.walk_forward_p80 * 100) + '%</td></tr>' +
'<tr><td>Value coef</td><td class="nm">' + R.value.coef.intercept.toFixed(2) + ' ± ' + R.bootstrap.se.value_intercept.toFixed(2) + ' · ' + R.value.coef.size.toFixed(2) + ' ± ' + R.bootstrap.se.value_size.toFixed(2) + '</td></tr>' +
'<tr><td>Odds coef</td><td class="nm">' + R.odds.coef.intercept.toFixed(2) + ' ± ' + R.bootstrap.se.odds_intercept.toFixed(2) + ' · ' + R.odds.coef.age.toFixed(2) + ' ± ' + R.bootstrap.se.odds_age.toFixed(2) + ' · ' + R.odds.coef.size.toFixed(2) + ' ± ' + R.bootstrap.se.odds_size.toFixed(2) + ' · ' + R.odds.coef.growth.toFixed(2) + ' ± ' + R.bootstrap.se.odds_growth.toFixed(2) + '</td></tr>' +
'</table><div class="nt">Intervals are out-of-sample; rank ranges come from the same ' + R.bootstrap.n + ' bootstrap refits. Sign holds: ' + signTxt + '.</div><div class="nt">' + weaknessNote() + '</div></div>' +
'</div>' +
'<div class="tb sg" id="tabBar">' +
'<button data-tab="board" class="' + (state.tab === 'board' ? 'on' : '') + '">No token yet ' + R.board_size + '</button>' +
'<button data-tab="comps" class="' + (state.tab === 'comps' ? 'on' : '') + '">Token trades ' + R.comps.length + '</button>' +
'<button data-tab="all" class="' + (state.tab === 'all' ? 'on' : '') + '">All protocols ' + R.accounting.total + '</button>' +
'</div>' +
'<div class="ft"' + (state.tab === 'board' ? '' : ' style="display:none"') + '>' +
'<div class="sg" id="verdictSeg">' +
'<button data-v="all" class="' + (state.verdict === 'all' ? 'on' : '') + '">All ' + R.board_size + '</button>' +
'<button data-v="farm" class="' + (state.verdict === 'farm' ? 'on' : '') + '">Farm ' + counts.FARM + '</button>' +
'<button data-v="marginal" class="amber ' + (state.verdict === 'marginal' ? 'on' : '') + '">Marginal ' + counts.MARGINAL + '</button>' +
'<button data-v="skip" class="rose ' + (state.verdict === 'skip' ? 'on' : '') + '">Skip ' + counts.SKIP + '</button>' +
'</div>' +
'<select id="tierSel" aria-label="Tier"><option value="all">All tiers</option><option value="watchlist"' + (state.tier === 'watchlist' ? ' selected' : '') + '>Watchlist</option><option value="early"' + (state.tier === 'early' ? ' selected' : '') + '>Early</option><option value="off-list"' + (state.tier === 'off-list' ? ' selected' : '') + '>Off-list</option></select>' +
'<label class="sl">Deposit <input type="range" id="depRange" min="1000" max="30000" step="500" value="' + state.deposit + '"><output>' + (state.depositMode === 'plan' ? 'plan-size' : money(state.deposit)) + '</output></label>' +
'<button class="btn" id="planBtn" title="Cost every row at its plan-size deposit: 0.02% of TVL, $1k–$25k">Plan size</button>' +
'<label class="sl">Drop share <input type="range" id="shareRange" min="3.5" max="14" step="0.5" value="' + (state.dropShare * 100) + '"><output>' + (state.dropShare * 100).toFixed(1) + '%</output></label>' +
'<label class="sl">Horizon <input type="range" id="horRange" min="4" max="24" step="1" value="' + state.horizon + '"><output>' + state.horizon + ' wk</output></label>' +
'<input type="search" id="searchBox" placeholder="Search name or slug" value="' + esc(state.search) + '" aria-label="Search">' +
'<select id="catSel" aria-label="Category"><option value="all">All categories</option>' + cats.map(function (c) { return '<option' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
'<select id="chainSel" aria-label="Chain"><option value="all">All chains</option>' + chains.map(function (c) { return '<option' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
'<select id="sortSel" aria-label="Sort"><option value="rank"' + (state.sort === 'rank' ? ' selected' : '') + '>Sort: implied value</option><option value="nethour"' + (state.sort === 'nethour' ? ' selected' : '') + '>Sort: net / hour</option><option value="odds"' + (state.sort === 'odds' ? ' selected' : '') + '>Sort: token odds</option><option value="tvl"' + (state.sort === 'tvl' ? ' selected' : '') + '>Sort: TVL</option><option value="growth"' + (state.sort === 'growth' ? ' selected' : '') + '>Sort: 7d growth</option></select>' +
'' +
'</div>' +
tableHtml +
'<footer><p><b>How to read this board.</b> Implied value = TVL × fitted launch multiple × token odds. Multiple fitted from ' + R.value.n_comps + ' priced peers (ln(MValue/TVL) = ' + valueFormula() + '); odds are the 24-month conditional odds F (age + category + size + growth, L2 λ' + R.odds.l2_lambda + '), fitted on ' + R.odds.n_peers + ' peers. The odds are the peers\' record, not a forecast.</p>' +
'<p>' + esc(R.accounting_note) + '</p>' +
'<p>Farm verdicts are costed: gas + bridge fees, hands-on time at $25/hr, 4% T-Bill over the horizon. FARM beats T-Bill + $25/hr net; MARGINAL is positive but below the hurdle; SKIP means fees exceed the expected drop.</p></footer>';
bindBoard();
}
function bindBoard() {
var evT = document.getElementById('evToggle');
if (evT) evT.addEventListener('click', function () { state.showEvidence = !state.showEvidence; renderBoard(); });
var seg = document.getElementById('verdictSeg');
if (seg) seg.addEventListener('click', function (e) {
var b = e.target.closest('button');
if (!b) return;
state.verdict = b.getAttribute('data-v');
state.showAll = false;
syncHash();
renderBoard();
});
var tabs = document.getElementById('tabBar');
if (tabs) tabs.addEventListener('click', function (e) {
var b = e.target.closest('button');
if (!b) return;
state.tab = b.getAttribute('data-tab');
state.showAll = false;
syncHash();
renderBoard();
});
function bind(id, fn) {
var el = document.getElementById(id);
if (el) el.addEventListener('input', fn);
if (el) el.addEventListener('change', fn);
}
bind('tierSel', function (e) { state.tier = e.target.value; state.showAll = false; syncHash(); renderBoard(); });
bind('catSel', function (e) { state.category = e.target.value; state.showAll = false; syncHash(); renderBoard(); });
bind('chainSel', function (e) { state.chain = e.target.value; state.showAll = false; syncHash(); renderBoard(); });
bind('sortSel', function (e) { state.sort = e.target.value; syncHash(); renderBoard(); });
bind('searchBox', function (e) { state.search = e.target.value; state.showAll = false; renderBoard(); var s = document.getElementById('searchBox'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } });
bind('depRange', function (e) { state.deposit = +e.target.value; state.depositMode = 'flat'; renderBoard(); });
var planBtn = document.getElementById('planBtn');
if (planBtn) planBtn.addEventListener('click', function () { state.depositMode = 'plan'; renderBoard(); });
bind('shareRange', function (e) { state.dropShare = +e.target.value / 100; renderBoard(); });
bind('horRange', function (e) { state.horizon = +e.target.value; renderBoard(); });
var all = document.getElementById('showAllBtn');
if (all) all.addEventListener('click', function () { state.showAll = true; renderBoard(); });
root.querySelectorAll('table.board tbody').forEach(function (tbody) {
tbody.addEventListener('click', function (e) {
var xp = e.target.closest('[data-xp]');
if (xp) { toggleExpand(xp.getAttribute('data-xp')); return; }
var tr = e.target.closest('tr[data-slug]');
if (tr) location.hash = '#detail=' + tr.getAttribute('data-slug');
});
});
}
/* Flip one row's inline farm-plan drawer. */
function toggleExpand(slug) {
if (state.expanded[slug]) delete state.expanded[slug];
else state.expanded[slug] = true;
syncHash();
renderBoard();
}
function syncHash() {
var parts = [];
if (state.tab !== 'board') parts.push('tab=' + state.tab);
if (state.verdict !== 'all') parts.push('filter=' + state.verdict);
if (state.sort !== 'rank') parts.push('sort=' + state.sort);
var ex = Object.keys(state.expanded);
if (ex.length) parts.push('expand=' + ex.join(','));
var h = parts.length ? '#' + parts.join('&') : '#';
if (location.hash !== h) history.replaceState(null, '', h);
}
// detail view
function renderDetail(slug) {
var row = R.rows.find(function (r) { return r.slug === slug; });
if (!row) {
root.innerHTML = '<p><a href="#">← Back to the board</a></p><p>No protocol with slug ' + esc(slug) + ' is on this board.</p>';
return;
}
var v = farmVerdict(row, row.implied_value_usd, depFor(row), state.dropShare, state.horizon);
var launchValue = Math.round(row.tvl_usd * row.fitted_multiple);
var steps = row.farm_steps; // written by farmPlan() in lib/model.ts, at the board's default scenario
var refitRow = refit.ok;
// Nearest priced peers: same category first, then closest in ln(TVL).
var peers = R.comps.map(function (c) {
var model = fittedMultiple(c);
return { c: c, same: (c.category || '') === (row.category || ''), d: Math.abs(Math.log(c.tvl_usd) - Math.log(row.tvl_usd)), model: model };
}).sort(function (a, b) {
return (b.same - a.same) || (a.d - b.d);
}).slice(0, 6);
var peersHtml = peers.map(function (p) {
var c = p.c;
return '<tr><td>' + esc(c.name) + '</td><td>' + esc(c.category || '—') + '</td><td>' + money(c.tvl_usd) + '</td><td>' + money(c.mcap_usd) + '</td><td>×' + (c.mcap_usd / c.tvl_usd).toFixed(2) + '</td><td>×' + p.model.toFixed(4) + '</td></tr>';
}).join('');
// Net by drop share × deposit matrix.
var shares = [0.035, 0.07, 0.1, 0.14];
var deposits = [1000, 5000, 10000, 30000];
var nearestDep = deposits.reduce(function (best, d) { return Math.abs(d - depFor(row)) < Math.abs(best - depFor(row)) ? d : best; }, deposits[0]);
var matrix = '<table class="mx"><tr><th>Net of fees</th>' + deposits.map(function (d) { return '<th>' + money(d) + '</th>'; }).join('') + '</tr>' +
shares.map(function (s) {
return '<tr><td>' + (s * 100).toFixed(1) + '% drop</td>' + deposits.map(function (d) {
var vv = farmVerdict(row, row.implied_value_usd, d, s, state.horizon);
var cls = vv.net >= 0 ? 'ps' : 'ng';
var cur = (d === nearestDep && Math.abs(s - state.dropShare) < 0.001) ? ' style="outline:2px solid #0F766E;outline-offset:-2px"' : '';
return '<td class="' + cls + '"' + cur + '>' + (vv.net >= 0 ? '+' : '') + money(vv.net) + '</td>';
}).join('') + '</tr>';
}).join('') + '</table>';
var dep = depFor(row);
var beShare = (v.chainFees * (row.tvl_usd + dep)) / (row.implied_value_usd * dep);
var beOdds = (v.chainFees * (row.tvl_usd + dep)) / (row.tvl_usd * row.fitted_multiple * state.dropShare * dep);
var depSum = [1000, 10000, 25000].map(function (d) {
var vv = farmVerdict(row, row.implied_value_usd, d, state.dropShare, state.horizon);
var opp = d * R.fees.tbill_rate * (state.horizon / 52);
return { d: d, fees: vv.chainFees, opp: opp, net: vv.net, verdict: vv.verdict };
});
var depSumHtml = '<div class="pn" style="margin-top:8px"><h2>Cost at three deposits — ' + state.horizon + ' weeks, ' + (state.dropShare * 100).toFixed(1) + '% drop</h2><table class="mx"><tr><th></th><th>$1,000</th><th>$10,000</th><th>$25,000</th></tr>' +
'<tr><td>Chain fees (cash out)</td>' + depSum.map(function (s) { return '<td>' + money(s.fees) + '</td>'; }).join('') + '</tr>' +
'<tr><td>T-Bill opportunity (not cash)</td>' + depSum.map(function (s) { return '<td>' + money(s.opp) + '</td>'; }).join('') + '</tr>' +
'<tr><td>Net of fees</td>' + depSum.map(function (s) { return '<td class="' + (s.net >= 0 ? 'ps' : 'ng') + '">' + (s.net >= 0 ? '+' : '') + money(s.net) + '</td>'; }).join('') + '</tr>' +
'<tr><td>Verdict</td>' + depSum.map(function (s) { return '<td>' + s.verdict + '</td>'; }).join('') + '</tr></table>' +
'<div class="nt">T-Bill is an opportunity cost, not cash out — only chain fees leave the wallet. The verdict compares net against T-Bill + $25/hr.</div></div>';
var bannerText = v.verdict === 'FARM'
? 'Worth farming at $' + dep.toLocaleString('en-US') + ' / ' + (state.dropShare * 100).toFixed(1) + '% / ' + state.horizon + ' weeks: the modelled drop beats T-Bill plus $25/hr hands-on time, net of chain fees.'
: v.verdict === 'MARGINAL'
? 'Marginal at $' + dep.toLocaleString('en-US') + ' / ' + (state.dropShare * 100).toFixed(1) + '% / ' + state.horizon + ' weeks: positive after fees, but below the T-Bill plus $25/hr hurdle. A bigger deposit or higher drop share could tip it.'
: 'Skip at $' + dep.toLocaleString('en-US') + ' / ' + (state.dropShare * 100).toFixed(1) + '% / ' + state.horizon + ' weeks: the chain fees exceed the modelled drop.';
root.innerHTML =
'<a class="bk" href="#">← Back to the board</a>' +
'<div class="dh"><div><h1>' + esc(row.name) + tierPill(row.tier) + '</h1>' +
'<div class="sub">' + esc(row.category || '—') + ' · ' + esc((row.chains || []).join(', ') || '—') + ' · listed ' + esc(row.listed_at || 'unknown') + ' · rank ' + row.rank + ' of ' + R.board_size + ' · rank range ' + row.rank_lo + '–' + row.rank_hi + ' over ' + R.bootstrap.n + ' bootstrap refits</div>' +
'<div class="stats">' +
'<div class="st"><label>TVL</label><b>' + moneyFull(row.tvl_usd) + '</b></div>' +
'<div class="st"><label>7-day change</label><b>' + growthLabel(row.change_7d) + '</b></div>' +
'<div class="st"><label>No-token age</label><b>' + ageLabel(row.age_days) + '</b></div>' +
'<div class="st"><label>Token odds</label><b>' + Math.round(row.token_odds * 100) + '%</b></div>' +
'<div class="st"><label>Fitted multiple</label><b>×' + row.fitted_multiple.toFixed(4) + '</b></div>' +
'</div></div>' +
'<div class="iv"><div class="sm mt">IMPLIED VALUE — IF A TOKEN LAUNCHES AT PEER MULTIPLES, WEIGHTED BY THE PEERS\' LAUNCH RECORD</div>' +
'<div class="bi">' + moneyFull(row.implied_value_usd) + '</div>' +
'<div class="rw"><span>If a token launches</span><span>' + moneyFull(launchValue) + '</span></div>' +
'<div class="rw"><span>Token odds</span><span>' + Math.round(row.token_odds * 100) + '%</span></div>' +
'<div class="rw"><span>P25–P75</span><span>' + money(row.p25_usd) + ' – ' + money(row.p75_usd) + '</span></div>' +
'<div class="rw"><span>P10–P90</span><span>' + money(row.p10_usd) + ' – ' + money(row.p90_usd) + '</span></div>' +
'<div class="rw"><span>Browser-recomputed</span><span>' + (refitRow ? '✓ matches board.json' : '✗ mismatch — see board') + '</span></div>' +
'</div></div>' +
'<div class="cs"><div>' +
'<div class="pn"><h2>How the figure is made <span class="bg">valueLadder()</span> <span class="bg">oddsLadder()</span></h2><table class="wf">' +
'<tr><td>TVL on ' + esc(R.as_of) + '</td><td>' + moneyFull(row.tvl_usd) + '</td></tr>' +
'<tr><td>× Fitted launch multiple<br><span class="dm sm">exp(' + valueFormula() + '), fitted on ' + R.value.n_comps + ' priced peers</span></td><td>×' + row.fitted_multiple.toFixed(4) + '</td></tr>' +
'<tr><td>= If a token launches</td><td>' + moneyFull(launchValue) + '</td></tr>' +
'<tr><td>× Token odds<br><span class="dm sm">24-month conditional odds F (age + category + size + growth, L2 λ' + R.odds.l2_lambda + '), fitted on ' + R.odds.n_peers + ' peers; the odds are the peers\' record, not a forecast</span></td><td>×' + row.token_odds.toFixed(4) + '</td></tr>' +
'<tr class="tt"><td>= Implied value</td><td>' + moneyFull(row.implied_value_usd) + '</td></tr>' +
'</table><div class="nt">Kept value terms: ' + esc(valueKeptList()) + '. Rank range ' + row.rank_lo + '–' + row.rank_hi + ' comes from ' + R.bootstrap.n + ' bootstrap refits.</div></div>' +
'<div class="pn" style="margin-top:8px"><h2>Nearest priced peers — what the market pays per dollar of TVL</h2><table class="pr"><tr><th>Token</th><th>Category</th><th>TVL</th><th>Market value</th><th>Value/TVL</th><th>Model</th></tr>' + peersHtml + '</table>' +
'<div class="nt">Peers nearest in size, same category first; Model is the fitted multiple at that peer\'s TVL.</div></div>' +
'</div><div>' +
'<div class="bn ' + v.verdict + '"><b>' + v.verdict + ' — net ' + (v.net >= 0 ? '+' : '') + money(v.net) + ' · ' + (v.netPerHour >= 0 ? '+' : '') + money(v.netPerHour) + '/h</b><p>' + esc(bannerText) + '</p></div>' +
'<div class="pn"><h2>Net of fees by drop share × deposit (' + state.horizon + ' weeks)</h2>' + matrix +
'<div class="nt">Outlined cell is nearest the current scenario ($' + depFor(row).toLocaleString('en-US') + ' at ' + (state.dropShare * 100).toFixed(1) + '%). Net = modelled drop − chain fees; modelled drop = implied value × drop share × deposit / (TVL + deposit).</div></div>' +
'<div class="pn" style="margin-top:8px"><h2>Benchmarks</h2><table class="bc">' +
'<tr><td>T-Bill return on $' + dep.toLocaleString('en-US') + ' over ' + state.horizon + ' wk at 4%</td><td>' + money(v.econ.opportunity) + '</td></tr>' +
'<tr><td>Hands-on time at $25/hr (' + v.hours.toFixed(1) + ' h)</td><td>' + money(R.fees.hourly_usd * v.hours) + '</td></tr>' +
'<tr><td>Hurdle (T-Bill + hands-on)</td><td>' + money(v.hurdle) + '</td></tr>' +
'<tr><td>Chain fees (' + v.econ.txCount + ' tx on ' + esc(v.econ.chain) + (v.econ.bridge > 0 ? ', bridge $' + v.econ.bridge : ', no bridge') + ')</td><td>' + money(v.chainFees) + '</td></tr>' +
'<tr><td>Break-even drop share</td><td>' + (beShare * 100).toFixed(1) + '%</td></tr>' +
'<tr><td>Break-even token odds</td><td>' + Math.round(Math.min(1, Math.max(0, beOdds)) * 100) + '%</td></tr>' +
'<tr><td>Exit TVL trigger (−17%)</td><td>' + money(Math.round(row.tvl_usd * 0.83)) + '</td></tr>' +
'</table></div>' +
'</div></div>' +
'<div class="pn" style="margin-top:8px"><h2>' + esc(row.plan_archetype) + ' farm plan — ' + steps.length + ' steps · $' + planDeposit(row.tvl_usd).toLocaleString('en-US') + ' · ' + R.scenario.horizon_weeks + ' weeks · ' + esc(farmChain(row).chain) + ' <span class="bg">farmPlan()</span></h2>' +
planTableHtml(row, v) +
'<div class="nt">Step costs/times are per action; the total is their sum. The verdict, matrix and benchmarks re-price live when the sliders move.</div></div>' +
depSumHtml +
'<footer><p>The odds are the peers\' record, not a forecast: the page never says a token will launch. Farm verdicts are costed under the current scenario; move the sliders on the board to re-price them.</p></footer>';
}
// routing
function render() {
var h = location.hash || '';
// Reset the hash-driven navigation state on every render: a same-document hash
// change (in-page navigation) must not leave a stale filter, tab, expansion or
// open drawer behind. The scenario sliders are not reset — they persist until moved.
state.expanded = {};
state.tab = 'board';
state.verdict = 'all';
state.sort = 'rank';
state.showEvidence = false;
var dep = h.match(/deposit=(\d+)/);
if (dep) { state.deposit = Math.max(1000, Math.min(30000, +dep[1])); state.depositMode = 'flat'; }
var sh = h.match(/share=([\d.]+)/);
if (sh) state.dropShare = Math.max(0.035, Math.min(0.14, +sh[1] / 100));
var ho = h.match(/horizon=(\d+)/);
if (ho) state.horizon = Math.max(4, Math.min(24, +ho[1]));
var m = h.match(/#detail=([^&]+)/);
if (m) { renderDetail(decodeURIComponent(m[1])); return; }
var xp = h.match(/expand=([^&#]+)/);
if (xp) { state.expanded = {}; xp[1].split(',').forEach(function (s) { state.expanded[decodeURIComponent(s)] = true; }); }
var tb = h.match(/tab=(board|comps|all)/);
if (tb) state.tab = tb[1];
var f = h.match(/filter=([a-z]+)/);
if (f) state.verdict = f[1];
var s = h.match(/sort=([a-z]+)/);
if (s) state.sort = s[1];
var ev = h.match(/evidence=1/);
if (ev) state.showEvidence = true;
renderBoard();
}
window.addEventListener('hashchange', render);
// init
browserRefit();
render();
})();
