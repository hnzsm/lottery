/* core.js - 彩票核心逻辑（从 utils/lottery.js / generator.js / history.js 移植）
 * 口径与小程序完全一致；数据由外部以原始 JSON 传入（不依赖 wx / require）。
 */
(function (global) {
  'use strict';

  // ===== 游戏配置与官方奖级 =====
  var GAMES = {
    ssq: {
      key: 'ssq', name: '双色球', org: '中彩',
      areas: [
        { key: 'red', name: '红球', min: 1, max: 33, count: 6, zones: [[1, 11], [12, 22], [23, 33]] },
        { key: 'blue', name: '蓝球', min: 1, max: 16, count: 1, zones: null }
      ],
      tiers: [
        { level: 1, name: '一等奖', bonus: '浮动' }, { level: 2, name: '二等奖', bonus: '浮动' },
        { level: 3, name: '三等奖', bonus: '3000元' }, { level: 4, name: '四等奖', bonus: '200元' },
        { level: 5, name: '五等奖', bonus: '10元' }, { level: 6, name: '六等奖', bonus: '5元' }
      ]
    },
    dlt: {
      key: 'dlt', name: '大乐透', org: '体彩',
      areas: [
        { key: 'front', name: '前区', min: 1, max: 35, count: 5, zones: [[1, 12], [13, 23], [24, 35]] },
        { key: 'back', name: '后区', min: 1, max: 12, count: 2, zones: null }
      ],
      tiers: [
        { level: 1, name: '一等奖', bonus: '浮动' }, { level: 2, name: '二等奖', bonus: '浮动' },
        { level: 3, name: '三等奖', bonus: '10000元' }, { level: 4, name: '四等奖', bonus: '3000元' },
        { level: 5, name: '五等奖', bonus: '300元' }, { level: 6, name: '六等奖', bonus: '200元' },
        { level: 7, name: '七等奖', bonus: '100元' }, { level: 8, name: '八等奖', bonus: '15元' },
        { level: 9, name: '九等奖', bonus: '5元' }
      ]
    }
  };

  function getTier(gameKey, mainMatch, backMatch) {
    if (gameKey === 'ssq') {
      var r = mainMatch, b = backMatch;
      if (r === 6 && b === 1) return 1;
      if (r === 6 && b === 0) return 2;
      if (r === 5 && b === 1) return 3;
      if ((r === 5 && b === 0) || (r === 4 && b === 1)) return 4;
      if ((r === 4 && b === 0) || (r === 3 && b === 1)) return 5;
      if (b === 1 && r <= 2) return 6;
      return 0;
    }
    var f = mainMatch, b = backMatch;
    if (f === 5 && b === 2) return 1;
    if (f === 5 && b === 1) return 2;
    if (f === 5 && b === 0) return 3;
    if (f === 4 && b === 2) return 4;
    if (f === 4 && b === 1) return 5;
    if (f === 3 && b === 2) return 6;
    if (f === 4 && b === 0) return 7;
    if ((f === 3 && b === 1) || (f === 2 && b === 2)) return 8;
    if ((f === 3 && b === 0) || (f === 2 && b === 1) || (f === 1 && b === 2) || (f === 0 && b === 2)) return 9;
    return 0;
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function getArea(gameKey, which) { var c = GAMES[gameKey]; return which === 'main' ? c.areas[0] : c.areas[1]; }

  function ratioPresets(gameKey, type) {
    var n = getArea(gameKey, 'main').count, res = [], a, b;
    if (type === 'oe' || type === 'bs') {
      for (a = 0; a <= n; a++) res.push([a + ':' + (n - a), [a, n - a]]);
      return res;
    }
    if (type === 'zone') {
      for (a = 0; a <= n; a++) for (b = 0; b <= n - a; b++) res.push([a + ':' + b + ':' + (n - a - b), [a, b, n - a - b]]);
      res.sort(function (x, y) { return (y[1][0] - x[1][0]) || (y[1][1] - x[1][1]) || (y[1][2] - x[1][2]); });
    }
    return res;
  }

  // ===== 选号生成（拒绝采样 + 分区生成）=====
  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    return arr;
  }
  function sumArr(arr) { var s = 0; for (var i = 0; i < arr.length; i++) s += arr[i]; return s; }
  // 连号"组数"：长度>=2 的连续段个数。[3,4,5,9,10]->2 组
  function countGroups(arr) {
    var groups = 0, run = 1;
    for (var i = 1; i < arr.length; i++) {
      if (arr[i] === arr[i - 1] + 1) run++;
      else { if (run >= 2) groups++; run = 1; }
    }
    if (run >= 2) groups++;
    return groups;
  }
  // 连号"个数"：每段长度-1 之和。[1,2,3]->2（统计图口径）
  function countConsec(arr) {
    var sorted = arr.slice().sort(function (a, b) { return a - b; }), c = 0, run = 1;
    for (var i = 1; i < sorted.length; i++) {
      if (sorted[i] === sorted[i - 1] + 1) run++;
      else { if (run >= 2) c += run - 1; run = 1; }
    }
    if (run >= 2) c += run - 1;
    return c;
  }
  function parseNums(str, area) {
    if (!str || !String(str).trim()) return { nums: [] };
    var parts = String(str).split(/[\s,，、]+/).filter(Boolean), out = [];
    for (var i = 0; i < parts.length; i++) {
      var n = parseInt(parts[i], 10);
      if (isNaN(n)) return { error: '含有非法数字：' + parts[i] };
      if (n < area.min || n > area.max) return { error: area.name + '号码须在 ' + area.min + '-' + area.max + ' 之间：' + parts[i] };
      out.push(n);
    }
    return { nums: out };
  }
  function genPlain(area, m) {
    var pick = Array.from(m.dan), pool = [], x;
    for (x = area.min; x <= area.max; x++) if (!m.kill.has(x) && !m.dan.has(x)) pool.push(x);
    if (pool.length < area.count - m.dan.size) return null;
    shuffle(pool);
    for (var i = 0; i < area.count - m.dan.size; i++) pick.push(pool[i]);
    return pick.sort(function (a, b) { return a - b; });
  }
  function genByZone(area, m) {
    var pick = [];
    for (var i = 0; i < 3; i++) {
      var ab = area.zones[i], a = ab[0], b = ab[1], need = m.zone[i];
      var danHere = [], x;
      m.dan.forEach(function (v) { if (v >= a && v <= b) danHere.push(v); });
      if (danHere.length > need) return null;
      var avail = [];
      for (x = a; x <= b; x++) if (!m.kill.has(x)) avail.push(x);
      var rest = avail.filter(function (v) { return !m.dan.has(v); });
      if (rest.length < need - danHere.length) return null;
      shuffle(rest);
      danHere.concat(rest.slice(0, need - danHere.length)).forEach(function (v) { pick.push(v); });
    }
    return pick.sort(function (p, q) { return p - q; });
  }
  function pickZoneCounts(area, min, danSet) {
    var n = area.count;
    var caps = area.zones.map(function (z) { return z[1] - z[0] + 1; });
    var cnt = min.slice(), i;
    if (danSet && danSet.size) {
      for (i = 0; i < 3; i++) {
        var ab = area.zones[i], danHere = 0;
        danSet.forEach(function (x) { if (x >= ab[0] && x <= ab[1]) danHere++; });
        if (danHere > cnt[i]) cnt[i] = danHere;
      }
    }
    var remaining = n - cnt.reduce(function (s, v) { return s + v; }, 0), guard = 0;
    if (remaining < 0) return null;
    while (remaining > 0 && guard++ < 10000) {
      var avail = [];
      for (i = 0; i < 3; i++) if (cnt[i] < caps[i]) avail.push(i);
      if (!avail.length) return null;
      cnt[avail[Math.floor(Math.random() * avail.length)]]++;
      remaining--;
    }
    return cnt;
  }
  function normRatio(r) {
    if (!r || (Array.isArray(r) && r.length === 0)) return null;
    return Array.isArray(r[0]) ? r : [r];
  }
  function genMain(area, m) {
    var mid = Math.floor((area.min + area.max) / 2), MAX = 200000;
    for (var t = 0; t < MAX; t++) {
      var zoneCfg = null;
      if (m.zoneMin) {
        zoneCfg = pickZoneCounts(area, m.zoneMin, m.dan);
        if (!zoneCfg) return null;
      }
      var pick = zoneCfg ? genByZone(area, { dan: m.dan, kill: m.kill, zone: zoneCfg }) : genPlain(area, m);
      if (!pick) continue;
      if (m.sumMin != null && (sumArr(pick) < m.sumMin || sumArr(pick) > m.sumMax)) continue;
      if (m.oe) { var o = 0; pick.forEach(function (x) { if (x % 2 === 1) o++; }); if (!m.oe.some(function (p) { return p[0] === o; })) continue; }
      if (m.bs) { var big = 0; pick.forEach(function (x) { if (x > mid) big++; }); if (!m.bs.some(function (p) { return p[0] === big; })) continue; }
      if (m.consec && m.consec.indexOf(countGroups(pick)) < 0) continue;
      return pick;
    }
    return null;
  }
  function genBack(area, b) {
    var pick = Array.from(b.dan), pool = [], x;
    for (x = area.min; x <= area.max; x++) if (!b.kill.has(x) && !b.dan.has(x)) pool.push(x);
    if (pool.length < area.count - b.dan.size) return null;
    shuffle(pool);
    for (var i = 0; i < area.count - b.dan.size; i++) pick.push(pool[i]);
    return pick.sort(function (a, b) { return a - b; });
  }
  function generate(gameKey, opts) {
    var cfg = GAMES[gameKey], mainArea = cfg.areas[0], backArea = cfg.areas[1];
    var m = opts.main || {}, b = opts.back || {}, i;
    for (i = 0; i < (m.dan || []).length; i++) if ((m.kill || []).indexOf(m.dan[i]) >= 0) return { ok: false, error: '主区胆号与杀号冲突：' + m.dan[i] };
    for (i = 0; i < (b.dan || []).length; i++) if ((b.kill || []).indexOf(b.dan[i]) >= 0) return { ok: false, error: '后区胆号与杀号冲突：' + b.dan[i] };
    if ((m.dan || []).length > mainArea.count) return { ok: false, error: '主区胆号数量不能超过 ' + mainArea.count };
    if ((b.dan || []).length > backArea.count) return { ok: false, error: '后区胆号数量不能超过 ' + backArea.count };
    var M = {
      kill: new Set(m.kill || []), dan: new Set(m.dan || []),
      sumMin: m.sumMin != null ? m.sumMin : null, sumMax: m.sumMax != null ? m.sumMax : null,
      oe: normRatio(m.oe), bs: normRatio(m.bs),
      consec: (m.consec && m.consec.length) ? m.consec : null,
      zoneMin: (m.zoneMin && m.zoneMin.length === 3) ? m.zoneMin.map(function (x) { return x | 0; }) : null
    };
    var B = { kill: new Set(b.kill || []), dan: new Set(b.dan || []) };
    if (M.zoneMin) {
      var zmSum = M.zoneMin.reduce(function (s, v) { return s + v; }, 0);
      if (zmSum > mainArea.count) return { ok: false, error: '三分区「至少」每区最小值之和(' + zmSum + ')不能超过主区选号数 ' + mainArea.count + ' 个' };
    }
    var sets = [];
    for (var k = 0; k < (opts.numSets || 5); k++) {
      var main = genMain(mainArea, M);
      if (!main) return { ok: false, error: '主区在给定限定条件下无法生成号码，请放宽条件（如扩大和值范围、减少胆号/连号要求、调整三分区比）' };
      var back = null;
      for (var j = 0; j < 80; j++) { back = genBack(backArea, B); if (back) break; }
      if (!back) return { ok: false, error: '后区在杀号/胆号条件下无法生成，请检查后区限定' };
      sets.push({ main: main, back: back });
    }
    return { ok: true, sets: sets };
  }

  // ===== 历史数据归一化与统计 =====
  function normalize(gk, r) {
    if (Array.isArray(r.main) && Array.isArray(r.back)) return r;
    if (gk === 'ssq') return { issue: r.issue, date: r.date, main: r.red, back: r.blue };
    return { issue: r.issue, date: r.date, main: r.front, back: r.back };
  }
  // 输入原始 JSON 对象 -> {count, updated, list:[{issue,date,main,back}]}
  function wrapHistory(gk, obj) {
    if (!obj || !Array.isArray(obj.list)) return { count: 0, updated: '', list: [] };
    var list = obj.list.map(function (r) { return normalize(gk, r); });
    return { count: list.length, updated: obj.updated || (list.length ? list[list.length - 1].date : ''), list: list };
  }
  function analyzeWith(gameKey, combo, list) {
    var mainSet = new Set(combo.main), backSet = new Set(combo.back), counts = {}, hits = [];
    for (var i = 0; i < list.length; i++) {
      var draw = list[i], dm = draw.main, db = draw.back, m = 0, b = 0, x;
      for (x = 0; x < dm.length; x++) if (mainSet.has(dm[x])) m++;
      for (x = 0; x < db.length; x++) if (backSet.has(db[x])) b++;
      var tier = getTier(gameKey, m, b);
      if (tier > 0) { counts[tier] = (counts[tier] || 0) + 1; hits.push({ issue: draw.issue, date: draw.date, tier: tier }); }
    }
    hits.sort(function (a, b) { return (a.tier - b.tier) || b.issue.localeCompare(a.issue); });
    return { total: list.length, winDraws: hits.length, counts: counts, hits: hits };
  }
  function judgeLatest(gameKey, combo, list) {
    if (!list || !list.length) return null;
    var draw = list[list.length - 1], mainSet = new Set(draw.main), backSet = new Set(draw.back), x;
    var matchedMain = (combo.main || []).map(function (v) { return mainSet.has(v); });
    var matchedBack = (combo.back || []).map(function (v) { return backSet.has(v); });
    var m = 0, b = 0;
    matchedMain.forEach(function (v) { if (v) m++; });
    matchedBack.forEach(function (v) { if (v) b++; });
    var tier = getTier(gameKey, m, b);
    var cfg = GAMES[gameKey], tn = cfg.tiers.find(function (t) { return t.level === tier; });
    return {
      issue: draw.issue, date: draw.date, latestMain: draw.main, latestBack: draw.back,
      tier: tier, tierName: tn ? tn.name : '', matchedMain: matchedMain, matchedBack: matchedBack
    };
  }

  // ===== 趋势统计（口径与小程序 _ensureTrendData 完全一致）=====
  // 返回最近 n 期逐期指标：sum / oe / bs / consec / zone
  function buildTrend(gameKey, list, n) {
    var cfg = GAMES[gameKey], mainArea = cfg.areas[0];
    var bigThresh = Math.ceil((mainArea.min + mainArea.max) / 2), zones = mainArea.zones, mcount = mainArea.count;
    var data = list.slice(-(n || 300)).map(function (d) {
      var m = d.main, sum = m.reduce(function (a, b) { return a + b; }, 0);
      var o = m.filter(function (x) { return x % 2 === 1; }).length;
      var big = m.filter(function (x) { return x >= bigThresh; }).length;
      var zc = [0, 0, 0];
      m.forEach(function (x) { for (var i = 0; i < 3; i++) { var ab = zones[i]; if (x >= ab[0] && x <= ab[1]) { zc[i]++; break; } } });
      return { issue: d.issue, sum: sum, oe: o + ':' + (mcount - o), bs: big + ':' + (mcount - big), consec: countConsec(m), zone: zc.join(':') };
    });
    return data;
  }
  function trendCats(gameKey, field) {
    var mcount = GAMES[gameKey].areas[0].count, res = [], k;
    if (field === 'oe' || field === 'bs') { for (k = 0; k <= mcount; k++) res.push(k + ':' + (mcount - k)); return res; }
    if (field === 'consec') { for (k = 0; k <= mcount - 1; k++) res.push(String(k)); return res; }
    return []; // zone 用出现顺序
  }
  function countCats(slice, field, cats) {
    var out = [];
    if (cats && cats.length) {
      cats.forEach(function (c) {
        var n = 0;
        slice.forEach(function (d) { if (String(d[field]) === String(c)) n++; });
        out.push({ label: String(c), count: n });
      });
    } else {
      var order = [], map = {};
      slice.forEach(function (d) { var v = String(d[field]); if (map[v] == null) { map[v] = 0; order.push(v); } map[v]++; });
      order.sort(function (a, b) { return map[b] - map[a]; });
      order.forEach(function (v) { out.push({ label: v, count: map[v] }); });
    }
    return out;
  }
  // 和值分布：按每 10 一档
  function sumBins(sums) {
    if (!sums.length) return { bins: [], lo: 0 };
    var min = Math.min.apply(null, sums), max = Math.max.apply(null, sums);
    var lo = Math.floor(min / 10) * 10, hi = Math.ceil(max / 10) * 10;
    var binCount = Math.max(1, Math.round((hi - lo) / 10)), bins = new Array(binCount).fill(0);
    sums.forEach(function (s) { var idx = Math.floor((s - lo) / 10); if (idx < 0) idx = 0; if (idx >= binCount) idx = binCount - 1; bins[idx]++; });
    return { bins: bins, lo: lo };
  }

  // ===== 遗漏分布矩阵 =====
  // 窗口期之前先用全历史初始化 lastSeen（保证首行遗漏真实），再逐期统计窗口内命中
  function buildDist(gameKey, list, windowN) {
    var cfg = GAMES[gameKey];
    var areas = [
      { name: cfg.areas[0].name, min: cfg.areas[0].min, max: cfg.areas[0].max, key: 'main', pickCount: cfg.areas[0].count },
      { name: cfg.areas[1].name, min: cfg.areas[1].min, max: cfg.areas[1].max, key: 'back', pickCount: cfg.areas[1].count }
    ];
    var w = Math.min(windowN, list.length);
    var winStart = list.length - w;
    var out = [];
    areas.forEach(function (area) {
      var nums = [], n;
      for (n = area.min; n <= area.max; n++) nums.push(n);
      var lastSeen = {}, i, x;
      for (i = 0; i < winStart; i++) { var d0 = list[i][area.key]; for (x = 0; x < d0.length; x++) lastSeen[d0[x]] = i; }
      var rows = [];
      for (i = winStart; i < list.length; i++) {
        var draw = list[i], hit = {}, k;
        for (k = 0; k < draw[area.key].length; k++) hit[draw[area.key][k]] = true;
        var cells = nums.map(function (num) {
          var miss = lastSeen[num] == null ? i + 1 : i - lastSeen[num];
          var cls = hit[num] ? 'hit' : (miss > area.pickCount * 3 ? 'far' : (miss > area.pickCount * 1.5 ? 'mid' : ''));
          return { text: pad2(num), cls: cls };
        });
        nums.forEach(function (num) { if (hit[num]) lastSeen[num] = i; });
        rows.push({ issue: draw.issue, date: draw.date, cells: cells });
      }
      rows.reverse(); // 最新一期在最上
      out.push({ name: area.name, nums: nums.map(pad2), rows: rows });
    });
    return out;
  }

  global.LC = {
    GAMES: GAMES, getTier: getTier, pad2: pad2, getArea: getArea, ratioPresets: ratioPresets,
    generate: generate, parseNums: parseNums, countGroups: countGroups, countConsec: countConsec,
    wrapHistory: wrapHistory, analyzeWith: analyzeWith, judgeLatest: judgeLatest,
    buildTrend: buildTrend, trendCats: trendCats, countCats: countCats, sumBins: sumBins, buildDist: buildDist
  };
})(typeof window !== 'undefined' ? window : globalThis);
