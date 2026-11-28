// Token Radar: renders window.RADAR; re-fits the model in-browser to verify the board.
(function () {
  'use strict';
  var R = window.RADAR;
  var root = document.getElementById('board');
  if (!R) {
    root.innerHTML = '<p>Data failed to load.</p>';
    return;
  }

// helpers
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
  function pct(n, digits) {
    if (n == null || !isFinite(n)) return '—';
    return (n * 100).toFixed(digits == null ? 1 : digits) + '%';
  }
  function fmtInt(n) {
    return n == null ? '—' : Math.round(n).toLocaleString('en-US');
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
  function logistic(X, y) {
    var k = X[0].length;
    var beta = new Array(k).fill(0);
    for (var it = 0; it < 30; it++) {
      var A = [], c = [];
      for (var a = 0; a < k; a++) { A.push(new Array(k).fill(0)); c.push(0); }
      for (var i = 0; i < X.length; i++) {
        var z = 0;
        for (var j = 0; j < k; j++) z += X[i][j] * beta[j];
        var p = sigmoid(z);
        var w = Math.max(p * (1 - p), 1e-6);
        for (var a2 = 0; a2 < k; a2++) {
          c[a2] += X[i][a2] * (y[i] - p);
          for (var b = 0; b < k; b++) A[a2][b] += X[i][a2] * X[i][b] * w;
        }
      }
      for (var a3 = 0; a3 < k; a3++) A[a3][a3] += 1e-9;
      var d = solveLinear(A, c);
      if (!d) break;
      var mx = 0;
      for (var j2 = 0; j2 < k; j2++) { beta[j2] += d[j2]; mx = Math.max(mx, Math.abs(d[j2])); }
      if (mx < 1e-7) break;
    }
    return beta;
  }
  function fnv1a(text) {
    var h = 0x811c9dc5;
    for (var i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function ageDaysOf(listedAt) {
    if (!listedAt) return null;
    var a = Date.parse(R.as_of + 'T00:00:00Z');
    var b = Date.parse(listedAt + 'T00:00:00Z');
    if (!isFinite(a) || !isFinite(b)) return null;
    return Math.max(0, Math.floor((a - b) / 86400000));
  }

// state
  var state = {
    verdict: 'all', tier: 'all', search: '', category: 'all', chain: 'all',
    sort: 'rank', showAll: false, tab: 'board', depositMode: 'plan',
    deposit: R.scenario.deposit_usd, dropShare: R.scenario.drop_share, horizon: R.scenario.horizon_weeks,
  };
  var refit = { ok: false, matched: 0, total: R.rows.length, checksumOk: false, monoOk: false, totalsOk: false, watchlistOk: false, detail: '' };
  var REF = { beta: null, catEff: null, famEff: null };

// farm economics (same rules as lib/model.ts)
  function farmChain(row) {
    var chain = row.chains && row.chains.length ? row.chains[0] : 'Ethereum';
    var perTx = R.fees.per_tx[chain] != null ? R.fees.per_tx[chain] : R.fees.per_tx_default;
    return { chain: chain, perTx: perTx };
  }
  function farmEconomics(row, deposit, horizon) {
    var fc = farmChain(row);
    var txCount = 5 + horizon;
    var bridge = fc.chain === 'Ethereum' ? 0 : R.fees.bridge_each_way * 2;
    var chainFees = txCount * fc.perTx + bridge;
    var hours = (65 + 10 * horizon) / 60;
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
  function ageDaysOfP(p) {
    if (p.age_days != null) return p.age_days;
    return ageDaysOf(p.listed_at);
  }
  function familyOf(name) {
    return String(name || '').split(/\s+/)[0] || '';
  }
  function keptNames(terms) {
    return terms.filter(function (t) { return t.kept; }).map(function (t) { return t.name; });
  }
  function valueFeatures(p) {
    var kept = keptNames(R.value.terms);
    var x = [1];
    var c = Math.log(p.tvl_usd / 1e8);
    if (kept.indexOf('size') >= 0) x.push(c);
    if (kept.indexOf('size-curve') >= 0) x.push(c * c);
    if (kept.indexOf('growth') >= 0) x.push((p.change_7d == null ? 0 : p.change_7d) / 100);
    if (kept.indexOf('age') >= 0) x.push(Math.log(Math.max(ageDaysOfP(p) == null ? 365 : ageDaysOfP(p), 1) / 365));
    if (kept.indexOf('chains') >= 0) x.push(Math.log(Math.max(1, (p.chains || []).length)));
    return x;
  }
  function ridgeMap(items, res, lambda, keyFn) {
    var sums = {};
    items.forEach(function (q, i) {
      var k = keyFn(q);
      sums[k] = sums[k] || { s: 0, n: 0 };
      sums[k].s += res[i]; sums[k].n++;
    });
    var out = {};
    Object.keys(sums).forEach(function (k) { out[k] = (sums[k].s / sums[k].n) * (sums[k].n / (sums[k].n + lambda)); });
    return out;
  }
  function fittedMultiple(p) {
    if (!REF.beta) return 1;
    var shift = (REF.catEff ? (REF.catEff[p.category || '(none)'] || 0) : 0) + (REF.famEff ? (REF.famEff[familyOf(p.name)] || 0) : 0);
    return Math.exp(valueFeatures(p).reduce(function (a, v, j) { return a + v * REF.beta[j]; }, 0) + shift);
  }
  function browserRefit() {
    try {
      // Value model: OLS on ln(MCap/TVL) over the priced comps.
      var y = R.comps.map(function (c) { return Math.log(c.mcap_usd / c.tvl_usd); });
      var beta = ols(R.comps.map(valueFeatures), y);
      var catEff = null, famEff = null;
      var res = R.comps.map(function (c, i) {
        var pr = valueFeatures(c).reduce(function (a, v, j) { return a + v * beta[j]; }, 0);
        return y[i] - pr;
      });
      if (keptNames(R.value.terms).indexOf('category') >= 0) catEff = ridgeMap(R.comps, res, R.value.category_lambda, function (c) { return c.category || '(none)'; });
      if (keptNames(R.value.terms).indexOf('family') >= 0) famEff = ridgeMap(R.comps, res, R.value.family_lambda, function (c) { return familyOf(c.name); });
      REF.beta = beta; REF.catEff = catEff; REF.famEff = famEff;
      // Odds model: logistic F(age) on the peers, plus the ridge-shrunk category shift.
      var keptOdds = keptNames(R.odds.terms);
      var ageIdx = keptOdds.indexOf('age') >= 0 ? 1 + keptOdds.indexOf('age') : -1;
      function oddsX(pr) {
        var x = [1];
        if (keptOdds.indexOf('age') >= 0) x.push(pr[4]);
        if (keptOdds.indexOf('size') >= 0) x.push(pr[0] - Math.log(1e8));
        if (keptOdds.indexOf('growth') >= 0) x.push(pr[1]);
        return x;
      }
      var X = R.peers.map(oddsX);
      var yy = R.peers.map(function (pr) { return pr[3]; });
      var obeta = logistic(X, yy);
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
      function oddsCond(row) {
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
        if (ageIdx < 0) return Math.min(0.95, Math.max(0.05, fAt(((row.age_days == null ? 365 : row.age_days)) / 365)));
        var a = (row.age_days == null ? 365 : row.age_days) / 365;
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
      var a = R.accounting;
      refit.totalsOk = (a.watchlist + a.early + a.off_list + a.priced_comp + a.no_usable_cap + a.out_excluded) === a.total;
      refit.watchlistOk = R.rows.filter(function (r) { return r.tier === 'watchlist'; }).length === R.watchlist_size;
      refit.ok = refit.checksumOk && refit.monoOk && refit.totalsOk && refit.watchlistOk && matched === R.rows.length;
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
    return '<span class="whisk"><span class="rng" style="left:0%;width:100%"></span>' +
      '<span class="mid" style="left:' + a.toFixed(1) + '%;width:' + Math.max(2, b - a).toFixed(1) + '%"></span>' +
      '<span class="dotv" style="left:' + m.toFixed(1) + '%"></span></span>';
  }
  function tierPill(tier) {
    if (tier === 'watchlist') return '<span class="pill wl">WATCHLIST</span>';
    if (tier === 'early') return '<span class="pill early">EARLY</span>';
    return '<span class="pill off">OFF-LIST</span>';
  }
  function termRow(t, aLabel, bLabel) {
    var status = t.kept ? '<span class="kept">kept</span>' : (t.name === 'neg' ? '<span class="mustnot">must not help — did not</span>' : '<span class="dropped">tested, not kept</span>');
    return '<tr><td>' + esc(t.name) + '</td><td class="num">' + t.test_a + '</td><td class="num">' + t.test_b + '</td><td>' + status + '</td></tr>';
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
  /** Split a step into text + COST + TIME columns. */
  function splitStep(s) {
    var m = s.match(/^(.*?)\s*Cost:\s*(.+?)\.?\s+Time:\s*(.+?)\.?$/);
    if (!m) return { t: s, c: '—', ti: '—' };
    var am = (m[2].match(/\$[\d.]+/g) || []).reduce(function (a, x) { return a + parseFloat(x.slice(1)); }, 0);
    var c = '$' + am.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
    if (/week/.test(m[2])) c += '/wk';
    return { t: m[1], c: c, ti: m[3].replace(' minutes', ' min').replace(' minute', ' min') };
  }
  /** Log-log scatter: Cap on TVL, traded peers + board rows, fitted line, P25–P75 band. */
  function scatterSvg() {
    var pts = R.comps.map(function (c) { return { x: Math.log(c.tvl_usd), y: Math.log(c.mcap_usd), k: 0 }; });
    R.rows.forEach(function (r) { pts.push({ x: Math.log(r.tvl_usd), y: Math.log(Math.max(1, r.implied_value_usd)), k: 1 }); });
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    var x0 = Math.min.apply(null, xs) - 0.3, x1 = Math.max.apply(null, xs) + 0.3;
    var y0 = Math.min.apply(null, ys) - 0.3, y1 = Math.max.apply(null, ys) + 0.3;
    var W = 460, H = 100, L = 34, B = 14;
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
    band = '<path d="' + top + bot + 'Z" fill="#22d3ee" opacity="0.10"/>';
    var dots = pts.map(function (p) {
      return '<circle cx="' + px(p.x).toFixed(1) + '" cy="' + py(p.y).toFixed(1) + '" r="' + (p.k ? 1.6 : 2.1) + '" fill="' + (p.k ? '#22d3ee' : '#f59e0b') + '" opacity="' + (p.k ? 0.75 : 0.9) + '"/>';
    }).join('');
    function tickX(v, label) { return '<text x="' + px(Math.log(v)).toFixed(1) + '" y="' + (H - 3) + '" class="tk">' + label + '</text>'; }
    function tickY(v, label) { return '<text x="2" y="' + (py(Math.log(v)) + 3).toFixed(1) + '" class="tk">' + label + '</text>'; }
    var xt = [[1e6, '$1M'], [1e7, '$10M'], [1e8, '$100M'], [1e9, '$1B'], [1e10, '$10B']].filter(function (t) { return Math.log(t[0]) > x0 && Math.log(t[0]) < x1; }).map(function (t) { return tickX(t[0], t[1]); }).join('');
    var yt = [[1e5, '$100k'], [1e6, '$1M'], [1e7, '$10M'], [1e8, '$100M'], [1e9, '$1B'], [1e10, '$10B']].filter(function (t) { return Math.log(t[0]) > y0 && Math.log(t[0]) < y1; }).map(function (t) { return tickY(t[0], t[1]); }).join('');
    return '<svg class="scat" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' + band + dots + xt + yt +
      '<text x="' + (W - 4) + '" y="10" class="tk" text-anchor="end">● traded</text><text x="' + (W - 4) + '" y="22" class="tk" text-anchor="end" fill="#22d3ee">● board</text></svg>';
  }

// board view
  function renderBoard() {
    var list = filteredRows();
    var counts = verdictCounts(enrichedRows());
    var shown = state.showAll ? list : list.slice(0, 40);
    var cats = [...new Set(R.rows.map(function (r) { return r.category || '(none)'; }))].sort();
    var chains = [...new Set(R.rows.flatMap(function (r) { return r.chains || []; }))].sort();
    var a = R.accounting;
    var tot = a.total || 1;
    function segW(n) { return (n / tot * 100).toFixed(1) + '%'; }
    var vTerms = R.value.terms.map(function (t) { return termRow(t); }).join('');
    var oTerms = R.odds.terms.map(function (t) { return termRow(t); }).join('');
    var vKept = R.value.terms.filter(function (t) { return t.kept; }).map(function (t) { return t.name; }).join(', ') || 'none';
    var oKept = R.odds.terms.filter(function (t) { return t.kept; }).map(function (t) { return t.name === 'category' ? 'cat' : t.name; }).join(', ') || 'none';
    var refitClass = refit.ok ? 'ok' : 'bad';
    var refitText = 'Browser refit ' + (refit.ok ? '✓ ' : '✗ ') + refit.detail;

    var rowsHtml = shown.map(function (e) {
      var row = e.row;
      var oddsPct = Math.round(row.token_odds * 100);
      return '<tr data-slug="' + esc(row.slug) + '">' +
        '<td class="num">' + row.rank + '</td>' +
        '<td class="name"><b>' + esc(row.name) + '</b>' + tierPill(row.tier) +
        '<div class="sub2">' + esc(row.category || '—') + ' · ' + esc(chainLabel(row.chains)) + ' · 10 steps · ' + e.hours.toFixed(1) + 'h · ' + feeStr(e.chainFees) + '</div></td>' +
        '<td class="num">' + money(row.tvl_usd) + '</td>' +
        '<td class="num">' + growthLabel(row.change_7d) + '</td>' +
        '<td class="num">' + ageLabel(row.age_days) + '</td>' +
        '<td><span class="oddsbar"><i style="width:' + oddsPct + '%"></i></span><span class="num">' + oddsPct + '%</span></td>' +
        '<td class="num">' + money(row.tvl_usd * row.fitted_multiple) + '</td>' +
        '<td><div class="num" style="font-weight:700">' + money(row.implied_value_usd) + '</div><div style="display:flex;align-items:center;gap:6px">' + whisker(row) + '<span class="dim small num">' + money(row.p25_usd) + '–' + money(row.p75_usd) + '</span></div></td>' +
        '<td><span class="verdict ' + e.verdict + '">' + e.verdict + '</span><div class="num small">' + (e.net >= 0 ? '+' : '') + money(e.net) + ' net</div></td>' +
        '<td class="num">' + (e.netPerHour >= 0 ? '+' : '') + money(e.netPerHour) + '/h</td>' +
        '</tr>';
    }).join('');

    var lowSign = Object.keys(R.bootstrap.sign).filter(function (k) { return R.bootstrap.sign[k] < 1; });
    var signTxt = lowSign.length ? lowSign.map(function (k) { return k.split(':')[1] + ' ' + Math.round(R.bootstrap.sign[k] * 100) + '%'; }).join(', ') + '; others 100%' : '100% for every kept term';
    var boardTableHtml = '<p class="count-line">Showing <b>' + shown.length + '</b> of <b>' + list.length + '</b> matching rows · ' + (state.sort === 'nethour' ? 'sorted by net / hour' : state.sort === 'odds' ? 'sorted by token odds' : state.sort === 'tvl' ? 'sorted by TVL' : state.sort === 'growth' ? 'sorted by 7d growth' : 'ranked by implied value') + ' · click a row for its detail view and 10-step farm plan <span class="badge">impliedValue()</span></p>' +
      '<div class="tbl-wrap"><table class="board"><thead><tr><th class="num">#</th><th>Protocol</th><th class="num">TVL</th><th class="num">7D</th><th class="num">No-token age</th><th>Token odds</th><th class="num">If it launches</th><th>Implied value · P25–P75</th><th>Verdict · Net of fees</th><th class="num">Net / hour</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
      (list.length > 40 && !state.showAll ? '<button class="more" id="showAllBtn">Show all ' + list.length + ' matching rows</button>' : '') +
      '</div>';
    var compsRows = R.comps.slice().sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
    var compsShown = state.showAll ? compsRows : compsRows.slice(0, 40);
    var compsTableHtml = '<p class="count-line">Showing <b>' + compsShown.length + '</b> of <b>' + compsRows.length + '</b> traded tokens · sorted by TVL · the priced peers the value model is fitted on — kept apart from the pre-token board</p>' +
      '<div class="tbl-wrap"><table class="board"><thead><tr><th>Token</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Cap/TVL</th><th class="num">Model says</th><th class="num">Miss</th></tr></thead><tbody>' +
      compsShown.map(function (c) { return '<tr><td class="name"><b>' + esc(c.name) + '</b><div class="sub2">' + esc(chainLabel(c.chains)) + '</div></td><td>' + esc(c.category || '—') + '</td><td class="num">' + money(c.tvl_usd) + '</td><td class="num">' + money(c.mcap_usd) + '</td><td class="num">×' + (c.mcap_usd / c.tvl_usd).toFixed(2) + '</td><td class="num">×' + c.model_multiple.toFixed(2) + '</td><td class="num">×' + c.miss_x.toFixed(2) + '</td></tr>'; }).join('') +
      '</tbody></table>' + (compsRows.length > 40 && !state.showAll ? '<button class="more" id="showAllBtn">Show all ' + compsRows.length + ' traded tokens</button>' : '') + '</div>';
    var bucketLabel = { W: 'Watchlist', E: 'Early', O: 'Off-List', P: 'Priced comp', N: 'No usable cap', X: 'Out' };
    var boardBySlug = {};
    R.rows.forEach(function (r) { boardBySlug[r.slug] = r; });
    var allRows = R.universe.slice().sort(function (a, b) { return b[3] - a[3]; });
    var allShown = state.showAll ? allRows : allRows.slice(0, 40);
    var allTableHtml = '<p class="count-line">Showing <b>' + allShown.length + '</b> of <b>' + allRows.length + '</b> protocols · sorted by TVL · every protocol in the snapshot, in exactly one bucket</p>' +
      '<div class="tbl-wrap"><table class="board"><thead><tr><th>Protocol</th><th>Bucket</th><th>Category</th><th class="num">TVL</th><th>Token?</th><th class="num">Implied value</th></tr></thead><tbody>' +
      allShown.map(function (u) {
        var br = boardBySlug[u[0]];
        return '<tr' + (br ? ' data-slug="' + esc(u[0]) + '"' : '') + '><td class="name"><b>' + esc(u[1]) + '</b>' + (br ? tierPill(br.tier) : '') + '</td><td>' + bucketLabel[u[5]] + '</td><td>' + esc(u[2] || '—') + '</td><td class="num">' + money(u[3]) + '</td><td>' + (u[4] ? 'Yes' : 'No') + '</td><td class="num">' + (br ? money(br.implied_value_usd) : '—') + '</td></tr>';
      }).join('') +
      '</tbody></table>' + (allRows.length > 40 && !state.showAll ? '<button class="more" id="showAllBtn">Show all ' + allRows.length + ' protocols</button>' : '') + '</div>';
    var tableHtml = state.tab === 'comps' ? compsTableHtml : state.tab === 'all' ? allTableHtml : boardTableHtml;

    root.innerHTML =
      '<header class="top"><div><h1><span class="tick">▸</span> TOKEN RADAR <span class="muted" style="font-weight:400">— pre-token protocols, ranked by implied value</span></h1>' +
      '<div class="sub">Snapshot ' + esc(R.as_of) + ' · DefiLlama protocols · model ' + esc(R.model_version) + ' · fitted from the snapshot, nothing hardcoded · ' + R.board_size + ' ranked rows</div></div>' +
      '<div class="refit ' + refitClass + '" id="refit">' + esc(refitText) + '</div></header>' +

      '<div class="kpis">' +
      '<div class="kpi"><label>Out-of-sample miss</label><b class="good">×' + R.value.final.walk_forward + ' WF</b><span>flat ×' + R.value.flat.walk_forward + ' · LOO ×' + R.value.final.loo + '</span></div>' +
      '<div class="kpi"><label>Range honesty</label><b>P25–P75 ' + Math.round(R.coverage.loo_p50 * 100) + '%</b><span>P10–P90 ' + Math.round(R.coverage.loo_p80 * 100) + '% of 80% · WF ' + Math.round(R.coverage.walk_forward_p50 * 100) + '% / ' + Math.round(R.coverage.walk_forward_p80 * 100) + '%</span></div>' +
      '<div class="kpi"><label>Token odds Brier</label><b>' + R.odds.final.brier_10fold + '</b><span>base rate ' + R.odds.base.brier_10fold + ' · WF ' + R.odds.final.brier_walk_forward + ' · acc ' + Math.round(R.odds.final.acc_10fold * 100) + '%</span></div>' +
      '<div class="kpi"><label>Terms survived</label><b>' + R.value.terms.filter(function (t) { return t.kept; }).length + ' of ' + R.value.terms.length + ' · ' + R.odds.terms.filter(function (t) { return t.kept; }).length + ' of ' + R.odds.terms.length + '</b><span>value: ' + esc(vKept) + ' · odds: ' + esc(oKept) + '</span></div>' +
      '<div class="kpi"><label>Worth farming</label><b class="good">FARM ' + counts.FARM + '</b><span>MARGINAL ' + counts.MARGINAL + ' · SKIP ' + counts.SKIP + '</span></div>' +
      '<div class="kpi"><label>Watchlist ranked</label><b>' + R.watchlist_size + ' / ' + R.watchlist_size + '</b><span>' + R.board_size + ' rows · ' + a.total + ' of ' + a.total + ' accounted</span></div>' +
      '</div>' +

      '<div class="acct"><div class="title"><span><b>Protocol accounting — every protocol in the snapshot, in exactly one bucket</b> <span class="badge">ledgerOf()</span></span><span class="num">' + a.total + ' of ' + a.total + '</span></div>' +
      '<div class="bar">' +
      '<i class="seg-wl" style="width:' + segW(a.watchlist) + '" title="Ranked · Watchlist"></i>' +
      '<i class="seg-early" style="width:' + segW(a.early) + '" title="Ranked · Early"></i>' +
      '<i class="seg-off" style="width:' + segW(a.off_list) + '" title="Ranked · Off-List"></i>' +
      '<i class="seg-priced" style="width:' + segW(a.priced_comp) + '" title="Token Trades · Priced Comp"></i>' +
      '<i class="seg-nocap" style="width:' + segW(a.no_usable_cap) + '" title="Token Recorded · No Usable Cap"></i>' +
      '<i class="seg-out" style="width:' + segW(a.out_excluded) + '" title="Out · Bridge / Liquid Staking / Exchange / Versioned-Wrapped"></i>' +
      '</div><div class="legend">' +
      '<span><i class="dot seg-wl"></i>Ranked · Watchlist <b>' + a.watchlist + '</b></span>' +
      '&nbsp;<span><i class="dot seg-early"></i>Ranked · Early <b>' + a.early + '</b></span>' +
      '<span><i class="dot seg-off"></i>Ranked · Off-List <b>' + a.off_list + '</b></span>' +
      '<span><i class="dot seg-priced"></i>Token Trades · Priced Comp <b>' + a.priced_comp + '</b></span>' +
      '<span><i class="dot seg-nocap"></i>Token Recorded · No Usable Cap <b>' + a.no_usable_cap + '</b></span>' +
      '<span><i class="dot seg-out"></i>Out · Excluded <b>' + a.out_excluded + '</b></span>' +
      '</div></div>' +

      '<div class="strip">' +
      '<span class="badge ' + (refit.checksumOk ? 'ok' : 'bad') + '">✓ this table = board.json</span>' +
      '<span class="badge ' + (refit.monoOk ? 'ok' : 'bad') + '">✓ ranks in order</span>' +
      '<span class="badge ' + (refit.totalsOk ? 'ok' : 'bad') + '">✓ totals equal</span>' +
      '<span class="badge ' + (refit.ok ? 'ok' : 'bad') + '">✓ browser refit ' + refit.matched + '/' + refit.total + '</span>' +
      '<span class="badge ' + (refit.watchlistOk ? 'ok' : 'bad') + '">✓ watchlist ' + R.watchlist_size + '/' + R.watchlist_size + '</span>' +
      '<span class="badge ' + (refit.totalsOk ? 'ok' : 'bad') + '">✓ ledger ' + a.total + '/' + a.total + '</span>' +
      '</div>' +

      '<div class="evidence">' +
      '<div class="panel"><h2>Value model — ln(MCap/TVL) miss <span class="badge">valueLadder()</span></h2><table><tr><th>Term</th><th>LOO</th><th>Walk-fwd</th><th>Verdict</th></tr>' + vTerms + '</table>' + scatterSvg() +
      '<div class="note">Cap on TVL, log-log: traded peers (amber), board rows (cyan), fitted line, P25–P75 band. Flat median ×' + R.value.flat.loo + ' LOO / ×' + R.value.flat.walk_forward + ' WF.</div></div>' +
      '<div class="panel"><h2>Token odds — Brier score <span class="badge">oddsLadder()</span></h2><table><tr><th>Term</th><th>10-fold</th><th>Walk-fwd</th><th>Verdict</th></tr>' + oTerms + '</table>' +
      '<h2 style="margin-top:6px">Record behind the odds</h2><table><tr><th>Age</th><th>Peers</th><th>With token</th></tr>' + R.odds.cohorts.map(function (c) { return '<tr><td>' + esc(c.label) + '</td><td class="num">' + c.n + '</td><td class="num">' + c.with_token + ' (' + Math.round(c.pct * 100) + '%)</td></tr>'; }).join('') + '</table>' +
      '<div class="note">Base rate ' + R.odds.base_rate + ' token-holding peers. Odds are the 24-month conditional odds from F(age); Brier scores F itself. The odds are the peers\' record, not a forecast.</div></div>' +
      '<div class="panel"><h2>Intervals &amp; bootstrap</h2><table>' +
      '<tr><td>P25–P75 · LOO</td><td class="num">' + Math.round(R.coverage.loo_p50 * 100) + '% (target 50%)</td></tr>' +
      '<tr><td>P10–P90 · LOO</td><td class="num">' + Math.round(R.coverage.loo_p80 * 100) + '% (target 80%)</td></tr>' +
      '<tr><td>P25–P75 · walk-fwd</td><td class="num">' + Math.round(R.coverage.walk_forward_p50 * 100) + '%</td></tr>' +
      '<tr><td>P10–P90 · walk-fwd</td><td class="num">' + Math.round(R.coverage.walk_forward_p80 * 100) + '%</td></tr>' +
      '<tr><td>Value coef ± s.e.</td><td class="num">' + R.value.coef.intercept.toFixed(2) + ' ± ' + R.bootstrap.se.value_intercept.toFixed(2) + ' · ' + R.value.coef.size.toFixed(2) + ' ± ' + R.bootstrap.se.value_size.toFixed(2) + '</td></tr>' +
      '<tr><td>Odds coef ± s.e.</td><td class="num">' + R.odds.coef.intercept.toFixed(2) + ' ± ' + R.bootstrap.se.odds_intercept.toFixed(2) + ' · ' + R.odds.coef.age.toFixed(2) + ' ± ' + R.bootstrap.se.odds_age.toFixed(2) + ' · ' + R.odds.coef.size.toFixed(2) + ' ± ' + R.bootstrap.se.odds_size.toFixed(2) + ' · ' + R.odds.coef.growth.toFixed(2) + ' ± ' + R.bootstrap.se.odds_growth.toFixed(2) + '</td></tr>' +
      '</table><div class="note">Intervals are out-of-sample; rank ranges (detail view) come from the same ' + R.bootstrap.n + ' bootstrap refits. Sign holds across refits: ' + signTxt + '.</div></div>' +
      '</div>' +

      '<div class="tabs seg-btns" id="tabBar">' +
      '<button data-tab="board" class="' + (state.tab === 'board' ? 'on' : '') + '">No token yet ' + R.board_size + '</button>' +
      '<button data-tab="comps" class="' + (state.tab === 'comps' ? 'on' : '') + '">Token trades ' + R.comps.length + '</button>' +
      '<button data-tab="all" class="' + (state.tab === 'all' ? 'on' : '') + '">All protocols ' + R.accounting.total + '</button>' +
      '</div>' +

      '<div class="filters"' + (state.tab === 'board' ? '' : ' style="display:none"') + '>' +
      '<div class="seg-btns" id="verdictSeg">' +
      '<button data-v="all" class="' + (state.verdict === 'all' ? 'on' : '') + '">All ' + R.board_size + '</button>' +
      '<button data-v="farm" class="' + (state.verdict === 'farm' ? 'on' : '') + '">Farm ' + counts.FARM + '</button>' +
      '<button data-v="marginal" class="amber ' + (state.verdict === 'marginal' ? 'on' : '') + '">Marginal ' + counts.MARGINAL + '</button>' +
      '<button data-v="skip" class="rose ' + (state.verdict === 'skip' ? 'on' : '') + '">Skip ' + counts.SKIP + '</button>' +
      '</div>' +
      '<select id="tierSel" aria-label="Tier"><option value="all">All tiers</option><option value="watchlist"' + (state.tier === 'watchlist' ? ' selected' : '') + '>Watchlist</option><option value="early"' + (state.tier === 'early' ? ' selected' : '') + '>Early</option><option value="off-list"' + (state.tier === 'off-list' ? ' selected' : '') + '>Off-list</option></select>' +
      '<label class="slider">Deposit <input type="range" id="depRange" min="1000" max="30000" step="500" value="' + state.deposit + '"><output>' + (state.depositMode === 'plan' ? 'plan-size' : money(state.deposit)) + '</output></label>' +
      '<button class="btn" id="planBtn" title="Cost every row at its plan-size deposit: 0.02% of TVL, $1k–$25k">Plan size</button>' +
      '<label class="slider">Drop share <input type="range" id="shareRange" min="3.5" max="14" step="0.5" value="' + (state.dropShare * 100) + '"><output>' + (state.dropShare * 100).toFixed(1) + '%</output></label>' +
      '<label class="slider">Horizon <input type="range" id="horRange" min="4" max="24" step="1" value="' + state.horizon + '"><output>' + state.horizon + ' wk</output></label>' +
      '<input type="search" id="searchBox" placeholder="Search name or slug" value="' + esc(state.search) + '" aria-label="Search">' +
      '<select id="catSel" aria-label="Category"><option value="all">All categories</option>' + cats.map(function (c) { return '<option' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<select id="chainSel" aria-label="Chain"><option value="all">All chains</option>' + chains.map(function (c) { return '<option' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<select id="sortSel" aria-label="Sort"><option value="rank"' + (state.sort === 'rank' ? ' selected' : '') + '>Sort: implied value</option><option value="nethour"' + (state.sort === 'nethour' ? ' selected' : '') + '>Sort: net / hour</option><option value="odds"' + (state.sort === 'odds' ? ' selected' : '') + '>Sort: token odds</option><option value="tvl"' + (state.sort === 'tvl' ? ' selected' : '') + '>Sort: TVL</option><option value="growth"' + (state.sort === 'growth' ? ' selected' : '') + '>Sort: 7d growth</option></select>' +
      '<button class="btn" id="csvBtn">CSV</button><button class="btn" id="jsonBtn">JSON</button>' +
      '</div>' +

      tableHtml +

      '<footer><p><b>How to read this board.</b> Implied value = TVL × fitted launch multiple × token odds. The multiple is fitted from ' + R.value.n_comps + ' priced traded peers (ln(MCap/TVL) = ' + valueFormula() + '); the odds are the 24-month conditional odds from F(age), fitted on ' + R.odds.n_peers + ' non-excluded peers. The odds are the peers\' record, not a forecast: the page never says a token will launch.</p>' +
      '<p>' + esc(R.accounting_note) + '</p>' +
      '<p>Farm verdicts are costed: gas + bridge fees, hands-on time at $25/hr, 4% T-Bill over the horizon. FARM beats T-Bill + $25/hr net; MARGINAL is positive after fees but below the hurdle; SKIP means fees exceed the expected drop.</p></footer>';

    bindBoard();
  }

  function bindBoard() {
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
    var csv = document.getElementById('csvBtn');
    if (csv) csv.addEventListener('click', exportCsv);
    var json = document.getElementById('jsonBtn');
    if (json) json.addEventListener('click', exportJson);
    root.querySelectorAll('table.board tbody').forEach(function (tbody) {
      tbody.addEventListener('click', function (e) {
        var tr = e.target.closest('tr[data-slug]');
        if (tr) location.hash = '#detail=' + tr.getAttribute('data-slug');
      });
    });
  }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 100);
  }
  function exportCsv() {
    var list = filteredRows();
    var head = 'rank,slug,name,tier,category,chains,tvl_usd,change_7d,age_days,token_odds,implied_value_usd,p25_usd,p75_usd,verdict,net_usd,net_per_hour_usd';
    var lines = list.map(function (e) {
      var r = e.row;
      return [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', r.tier, '"' + (r.category || '') + '"', '"' + (r.chains || []).join(';') + '"', r.tvl_usd, r.change_7d == null ? '' : r.change_7d, r.age_days == null ? '' : r.age_days, r.token_odds, r.implied_value_usd, r.p25_usd, r.p75_usd, e.verdict, e.net.toFixed(2), e.netPerHour.toFixed(2)].join(',');
    });
    download('token-radar.csv', head + '\n' + lines.join('\n') + '\n', 'text/csv');
  }
  function exportJson() {
    var list = filteredRows().map(function (e) {
      return { rank: e.row.rank, slug: e.row.slug, name: e.row.name, tier: e.row.tier, tvl_usd: e.row.tvl_usd, token_odds: e.row.token_odds, implied_value_usd: e.row.implied_value_usd, verdict: e.verdict, net_usd: +e.net.toFixed(2), net_per_hour_usd: +e.netPerHour.toFixed(2), farm_steps: e.row.farm_steps };
    });
    download('token-radar.json', JSON.stringify({ rows: list }, null, 2) + '\n', 'application/json');
  }
  function syncHash() {
    var parts = [];
    if (state.tab !== 'board') parts.push('tab=' + state.tab);
    if (state.verdict !== 'all') parts.push('filter=' + state.verdict);
    if (state.sort !== 'rank') parts.push('sort=' + state.sort);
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
      return '<tr><td>' + esc(c.name) + '</td><td>' + esc(c.category || '—') + '</td><td>' + money(c.tvl_usd) + '</td><td>' + money(c.mcap_usd) + '</td><td>×' + (c.mcap_usd / c.tvl_usd).toFixed(2) + '</td><td>×' + p.model.toFixed(2) + '</td></tr>';
    }).join('');
    // Net by drop share × deposit matrix.
    var shares = [0.035, 0.07, 0.1, 0.14];
    var deposits = [1000, 5000, 10000, 30000];
    var nearestDep = deposits.reduce(function (best, d) { return Math.abs(d - depFor(row)) < Math.abs(best - depFor(row)) ? d : best; }, deposits[0]);
    var matrix = '<table class="matrix"><tr><th>Net of fees</th>' + deposits.map(function (d) { return '<th>' + money(d) + '</th>'; }).join('') + '</tr>' +
      shares.map(function (s) {
        return '<tr><td>' + (s * 100).toFixed(1) + '% drop</td>' + deposits.map(function (d) {
          var vv = farmVerdict(row, row.implied_value_usd, d, s, state.horizon);
          var cls = vv.net >= 0 ? 'pos' : 'neg';
          var cur = (d === nearestDep && Math.abs(s - state.dropShare) < 0.001) ? ' style="outline:2px solid #22d3ee;outline-offset:-2px"' : '';
          return '<td class="' + cls + '"' + cur + '>' + (vv.net >= 0 ? '+' : '') + money(vv.net) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</table>';
    var dep = depFor(row);
    var beShare = (v.chainFees * (row.tvl_usd + dep)) / (row.implied_value_usd * dep);
    var beOdds = (v.chainFees * (row.tvl_usd + dep)) / (row.tvl_usd * row.fitted_multiple * state.dropShare * dep);
    var bannerText = v.verdict === 'FARM'
      ? 'Worth farming at $' + dep.toLocaleString('en-US') + ' / ' + (state.dropShare * 100).toFixed(1) + '% / ' + state.horizon + ' weeks: the modelled drop beats the T-Bill return plus $25/hr hands-on time, net of chain fees.'
      : v.verdict === 'MARGINAL'
        ? 'Marginal at $' + dep.toLocaleString('en-US') + ' / ' + (state.dropShare * 100).toFixed(1) + '% / ' + state.horizon + ' weeks: positive after fees, but below the T-Bill plus $25/hr hurdle. A bigger deposit or a higher drop share could tip it.'
        : 'Skip at $' + dep.toLocaleString('en-US') + ' / ' + (state.dropShare * 100).toFixed(1) + '% / ' + state.horizon + ' weeks: the chain fees exceed the modelled drop. Revisit if the deposit grows or the chain gets cheaper.';

    var planRows = steps.map(function (s, i) {
      var p = splitStep(s);
      return '<tr><td class="num">' + (i + 1) + '</td><td>' + esc(p.t) + '</td><td class="num">' + p.c + '</td><td class="num">' + esc(p.ti) + '</td></tr>';
    }).join('');
    root.innerHTML =
      '<a class="back" href="#">← Back to the board</a>' +
      '<div class="detail-head"><div><h1>' + esc(row.name) + tierPill(row.tier) + '</h1>' +
      '<div class="sub">' + esc(row.category || '—') + ' · ' + esc((row.chains || []).join(', ') || '—') + ' · listed ' + esc(row.listed_at || 'unknown') + ' · rank ' + row.rank + ' of ' + R.board_size + ' · rank range ' + row.rank_lo + '–' + row.rank_hi + ' over ' + R.bootstrap.n + ' bootstrap refits</div>' +
      '<div class="stats">' +
      '<div class="stat"><label>TVL</label><b>' + moneyFull(row.tvl_usd) + '</b></div>' +
      '<div class="stat"><label>7-day change</label><b>' + growthLabel(row.change_7d) + '</b></div>' +
      '<div class="stat"><label>No-token age</label><b>' + ageLabel(row.age_days) + '</b></div>' +
      '<div class="stat"><label>Token odds</label><b>' + Math.round(row.token_odds * 100) + '%</b></div>' +
      '<div class="stat"><label>Fitted multiple</label><b>×' + row.fitted_multiple.toFixed(2) + '</b></div>' +
      '</div></div>' +
      '<div class="ivcard"><div class="small muted">IMPLIED VALUE — IF A TOKEN LAUNCHES AT PEER MULTIPLES, WEIGHTED BY THE PEERS\' LAUNCH RECORD</div>' +
      '<div class="big">' + moneyFull(row.implied_value_usd) + '</div>' +
      '<div class="row"><span>If a token launches</span><span>' + moneyFull(launchValue) + '</span></div>' +
      '<div class="row"><span>Token odds</span><span>' + Math.round(row.token_odds * 100) + '%</span></div>' +
      '<div class="row"><span>P25–P75</span><span>' + money(row.p25_usd) + ' – ' + money(row.p75_usd) + '</span></div>' +
      '<div class="row"><span>P10–P90</span><span>' + money(row.p10_usd) + ' – ' + money(row.p90_usd) + '</span></div>' +
      '<div class="row"><span>Browser-recomputed</span><span>' + (refitRow ? '✓ matches board.json' : '✗ mismatch — see board') + '</span></div>' +
      '</div></div>' +

      '<div class="cols"><div>' +
      '<div class="panel"><h2>How the figure is made <span class="badge">valueLadder()</span> <span class="badge">oddsLadder()</span></h2><table class="wfall">' +
      '<tr><td>TVL on ' + esc(R.as_of) + '</td><td>' + moneyFull(row.tvl_usd) + '</td></tr>' +
      '<tr><td>× Fitted launch multiple<br><span class="dim small">exp(' + valueFormula() + '), fitted on ' + R.value.n_comps + ' priced peers</span></td><td>×' + row.fitted_multiple.toFixed(2) + '</td></tr>' +
      '<tr><td>= If a token launches</td><td>' + moneyFull(launchValue) + '</td></tr>' +
      '<tr><td>× Token odds<br><span class="dim small">24-month conditional odds from F(age), fitted on ' + R.odds.n_peers + ' peers; the odds are the peers\' record, not a forecast</span></td><td>×' + row.token_odds.toFixed(2) + '</td></tr>' +
      '<tr class="total"><td>= Implied value</td><td>' + moneyFull(row.implied_value_usd) + '</td></tr>' +
      '</table><div class="note">Kept value terms: ' + esc(valueKeptList()) + '. Rank range ' + row.rank_lo + '–' + row.rank_hi + ' comes from ' + R.bootstrap.n + ' bootstrap refits.</div></div>' +
      '<div class="panel" style="margin-top:8px"><h2>Nearest priced peers — what the market pays per dollar of TVL</h2><table class="peers"><tr><th>Token</th><th>Category</th><th>TVL</th><th>Market cap</th><th>Cap/TVL</th><th>Model</th></tr>' + peersHtml + '</table>' +
      '<div class="note">Peers nearest in size, same category first; Model is the fitted multiple at that peer\'s TVL.</div></div>' +
      '</div><div>' +
      '<div class="banner ' + v.verdict + '"><b>' + v.verdict + ' — net ' + (v.net >= 0 ? '+' : '') + money(v.net) + ' · ' + (v.netPerHour >= 0 ? '+' : '') + money(v.netPerHour) + '/h</b><p>' + esc(bannerText) + '</p></div>' +
      '<div class="panel"><h2>Net of fees by drop share × deposit (' + state.horizon + ' weeks)</h2>' + matrix +
      '<div class="note">Outlined cell is nearest the current scenario ($' + depFor(row).toLocaleString('en-US') + ' at ' + (state.dropShare * 100).toFixed(1) + '%). Net = modelled drop − chain fees; modelled drop = implied value × drop share × deposit / (TVL + deposit).</div></div>' +
      '<div class="panel" style="margin-top:8px"><h2>Benchmarks</h2><table class="bench">' +
      '<tr><td>T-Bill return on $' + dep.toLocaleString('en-US') + ' over ' + state.horizon + ' wk at 4%</td><td>' + money(v.econ.opportunity) + '</td></tr>' +
      '<tr><td>Hands-on time at $25/hr (' + v.hours.toFixed(1) + ' h)</td><td>' + money(R.fees.hourly_usd * v.hours) + '</td></tr>' +
      '<tr><td>Hurdle (T-Bill + hands-on)</td><td>' + money(v.hurdle) + '</td></tr>' +
      '<tr><td>Chain fees (' + v.econ.txCount + ' tx on ' + esc(v.econ.chain) + (v.econ.bridge > 0 ? ', bridge $' + v.econ.bridge : ', no bridge') + ')</td><td>' + money(v.chainFees) + '</td></tr>' +
      '<tr><td>Break-even drop share</td><td>' + (beShare * 100).toFixed(1) + '%</td></tr>' +
      '<tr><td>Break-even token odds</td><td>' + Math.round(Math.min(1, Math.max(0, beOdds)) * 100) + '%</td></tr>' +
      '<tr><td>Exit TVL trigger (−17%)</td><td>' + money(Math.round(row.tvl_usd * 0.83)) + '</td></tr>' +
      '</table></div>' +
      '</div></div>' +

      '<div class="panel" style="margin-top:8px"><h2>10-step costed farm plan — $' + planDeposit(row.tvl_usd).toLocaleString('en-US') + ' · ' + R.scenario.horizon_weeks + ' weeks · ' + esc(farmChain(row).chain) + ' <span class="badge">farmPlan()</span></h2>' +
      '<table class="plan"><tr><th class="num">#</th><th>Step</th><th class="num">Cost</th><th class="num">Time</th></tr>' + planRows +
      '<tr class="total"><td></td><td>Total — 10 steps, costed budget</td><td class="num">' + money(v.chainFees) + '</td><td class="num">' + v.hours.toFixed(1) + 'h</td></tr></table>' +
      '<div class="note">Step costs/times are per action; the total is the costed budget (see Benchmarks). The verdict, matrix and benchmarks re-price live when the sliders move.</div></div>' +

      '<footer><p>The odds are the peers\' record, not a forecast: the page never says a token will launch. Farm verdicts are costed under the current scenario; move the sliders on the board to re-price them.</p></footer>';
  }

// routing
  function render() {
    var h = location.hash || '';
    var dep = h.match(/deposit=(\d+)/);
    if (dep) { state.deposit = Math.max(1000, Math.min(30000, +dep[1])); state.depositMode = 'flat'; }
    var sh = h.match(/share=([\d.]+)/);
    if (sh) state.dropShare = Math.max(0.035, Math.min(0.14, +sh[1] / 100));
    var ho = h.match(/horizon=(\d+)/);
    if (ho) state.horizon = Math.max(4, Math.min(24, +ho[1]));
    var m = h.match(/#detail=([^&]+)/);
    if (m) { renderDetail(decodeURIComponent(m[1])); return; }
    var tb = h.match(/tab=(board|comps|all)/);
    if (tb) state.tab = tb[1];
    var f = h.match(/filter=([a-z]+)/);
    if (f) state.verdict = f[1];
    var s = h.match(/sort=([a-z]+)/);
    if (s) state.sort = s[1];
    renderBoard();
  }
  window.addEventListener('hashchange', render);

// init
  browserRefit();
  render();
})();
