/* app.js - 网页版交互逻辑（无框架、无构建） */
(function () {
  'use strict';
  var LC = window.LC;
  var $ = function (id) { return document.getElementById(id); };

  var K_CFG = 'lottery_web_cfg_v1', K_SAVED = 'lottery_web_saved_v1', K_GAME = 'lottery_web_game_v1';
  var K_VIEW = 'lottery_web_view_v1', K_SIM = 'lottery_web_sim_v1';
  var MAX_SAVED = 10;

  var state = {
    gameKey: 'ssq',
    hist: {},       // gk -> {count, updated, list}
    cfg: {},        // gk -> cfg
    saved: [],
    result: [],
    fpN: 20,            // 历史一等奖列表当前显示条数
    fpRows: [],         // 历史一等奖列表当前展示的开奖记录
    fpCur: -1,          // 弹窗当前展示的开奖记录在 fpRows 中的索引（-1=非列表来源）
    trendN: 10,
    distN: 30,
    chartN: 30,                 // 走势图当前期数
    chartStatN: 50,             // 走势统计当前期数（独立于主表）
    chartMarks: { repeat: true, chain: true, neighbor: true },  // 默认按 500 彩票网涂改
    sim: {},                    // gk -> 5 组模拟选号 [{main:[],back:[]}]
    view: 'home'
  };

  // ---------- 本地存储 ----------
  function readLS(k, def) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function writeLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  function defaultCfg(gk) {
    var mainCount = LC.GAMES[gk].areas[0].count;
    var oeLen = mainCount + 1;
    var allSel = []; for (var i = 0; i < oeLen; i++) allSel.push(i);
    var consecAll = [0, 1, 2, 3];
    return {
      oeSel: allSel.slice(), bsSel: allSel.slice(), consecSel: consecAll.slice(),
      zoneMin: gk === 'dlt' ? [1, 2, 2] : [2, 2, 2],
      numSets: 5, mainKill: '', mainDan: '', backKill: '', backDan: '', sumMin: '', sumMax: ''
    };
  }
  function normCfg(gk, saved) {
    var def = defaultCfg(gk), n = def.oeSel.length;
    function normSel(arr) {
      if (!Array.isArray(arr)) return null;
      var out = [];
      arr.forEach(function (i) { var v = parseInt(i, 10); if (!isNaN(v) && v >= 0 && v < n && out.indexOf(v) < 0) out.push(v); });
      return out;
    }
    var s = saved || {};
    var zm = s.zoneMin;
    if (!Array.isArray(zm) || zm.length !== 3) zm = def.zoneMin;
    else zm = zm.map(function (v) { v = parseInt(v, 10); if (isNaN(v) || v < 0) v = 0; if (v > def.oeSel.length - 1) v = def.oeSel.length - 1; return v; });
    var ns = parseInt(s.numSets, 10); if (isNaN(ns) || ns < 1 || ns > 10) ns = 5;
    var str = function (v) { return typeof v === 'string' ? v : ''; };
    return {
      oeSel: normSel(s.oeSel) || def.oeSel.slice(),
      bsSel: normSel(s.bsSel) || def.bsSel.slice(),
      consecSel: Array.isArray(s.consecSel) ? s.consecSel.filter(function (v) { return [0,1,2,3].indexOf(parseInt(v,10)) >= 0; }).map(function(v){return parseInt(v,10);}) : def.consecSel.slice(),
      zoneMin: zm, numSets: ns,
      mainKill: str(s.mainKill), mainDan: str(s.mainDan), backKill: str(s.backKill), backDan: str(s.backDan),
      sumMin: str(s.sumMin), sumMax: str(s.sumMax)
    };
  }
  function getCfg(gk) { return state.cfg[gk] || (state.cfg[gk] = normCfg(gk, readLS(K_CFG, {})[gk])); }
  function saveCfg() { var all = readLS(K_CFG, {}) || {}; all[state.gameKey] = getCfg(state.gameKey); writeLS(K_CFG, all); }

  function ball(n, cls) { return '<span class="ball ' + cls + '">' + LC.pad2(n) + '</span>'; }
  function ballColor(gk, area) {
    if (gk === 'ssq') return area === 'main' ? 'red' : 'blue';
    return area === 'main' ? 'front' : 'back';
  }
  function getList(gk) { return state.hist[gk] ? state.hist[gk].list : []; }

  // ---------- 数据加载 ----------
  function loadData() {
    var gks = ['ssq', 'dlt'];
    return Promise.all(gks.map(function (gk) {
      // 站点根与 data/ 同级（Cloudflare 直接部署）；兼容旧版 web/ 与 data/ 同级的本地布局
      return fetch('data/' + gk + '_history.json').then(function (r) {
        if (!r.ok) throw new Error(gk + ' HTTP ' + r.status);
        return r.json();
      }).catch(function () {
        return fetch('../data/' + gk + '_history.json').then(function (r) {
          if (!r.ok) throw new Error(gk + ' HTTP ' + r.status);
          return r.json();
        });
      });
    })).then(function (objs) {
      gks.forEach(function (gk, i) { state.hist[gk] = LC.wrapHistory(gk, objs[i]); });
      $('loading').style.display = 'none';
      renderAll();
    }).catch(function (err) {
      $('loading').innerHTML = '历史数据加载失败：' + err.message + '<br><span style="font-size:12px">请通过本地 HTTP 服务打开（见 README / 启动脚本），不要用 file:// 直接打开。</span>';
    });
  }

  // ---------- 视图切换 ----------
  function switchView(v) {
    ['home', 'pick', 'chart', 'check', 'mine'].forEach(function (name) {
      var el = $('view-' + name); if (el) el.classList.toggle('active', name === v);
    });
    var tabs = document.querySelectorAll('.tab');
    tabs.forEach(function (t) { t.classList.toggle('active', t.dataset.view === v); });
    state.view = v; writeLS(K_VIEW, v);   // 刷新后停留在当前页
    if (v === 'check') buildCheckInputs();
    if (v === 'mine') renderMine();
    if (v === 'chart') renderChart();
  }
  function switchGame(gk) {
    if (gk === state.gameKey) return;
    state.gameKey = gk;
    writeLS(K_GAME, gk);
    document.querySelectorAll('.gbtn').forEach(function (b) { b.classList.toggle('active', b.dataset.game === gk); });
    buildPickConfig();
    buildCheckInputs();
    renderHome();
    renderMine();
    state.fpN = 20; renderFirstPrize();
    renderChart();
    state.result = []; $('resultCard').style.display = 'none';
  }

  // ---------- 首页 ----------
  function renderHome() {
    var gk = state.gameKey, h = state.hist[gk];
    if (!h || !h.list.length) return;
    var d = h.list[h.list.length - 1];
    var html = '<div class="latest-issue">第 ' + d.issue + ' 期 · ' + d.date + '</div>';
    d.main.forEach(function (n) { html += ball(n, ballColor(gk, 'main')); });
    html += '<span style="margin:0 2px;color:#bbb">+</span>';
    d.back.forEach(function (n) { html += ball(n, ballColor(gk, 'back')); });
    $('latestBox').innerHTML = html;
    $('homeUpdated').textContent = '截至 ' + (h.updated || d.date);
    $('homeCount').textContent = h.count + ' 期';
    $('homeDate').textContent = h.updated || '—';
  }

  // ---------- 选号配置 ----------
  function buildPickConfig() {
    var gk = state.gameKey, cfg = getCfg(gk), main = LC.GAMES[gk].areas[0];
    var oeP = LC.ratioPresets(gk, 'oe'), bsP = LC.ratioPresets(gk, 'bs');
    function chipsHtml(presets, sel, box) {
      $(box).innerHTML = presets.map(function (p, i) {
        return '<button class="chip' + (sel.indexOf(i) >= 0 ? ' on' : '') + '" data-type="' + (box === 'oeChips' ? 'oe' : 'bs') + '" data-index="' + i + '">' + p[0] + '</button>';
      }).join('');
    }
    chipsHtml(oeP, cfg.oeSel, 'oeChips');
    chipsHtml(bsP, cfg.bsSel, 'bsChips');
    $('consecChips').innerHTML = [0,1,2,3].map(function (v) {
      return '<button class="chip' + (cfg.consecSel.indexOf(v) >= 0 ? ' on' : '') + '" data-type="consec" data-index="' + v + '">' + (v === 0 ? '0组' : v + '组') + '</button>';
    }).join('');
    var bigThresh = Math.ceil((main.min + main.max) / 2);
    $('bsHint').textContent = '（大=' + bigThresh + '-' + main.max + '，可多选）';
    $('zoneHint').textContent = '（' + LC.GAMES[gk].areas[0].zones.map(function (z) { return z[0] + '-' + z[1]; }).join(' / ') + '）';
    $('zoneRow').innerHTML = ['一区','二区','三区'].map(function (name, i) {
      return '<div class="zgroup">' + name + '<input type="number" min="0" max="' + main.count + '" data-zone="' + i + '" value="' + cfg.zoneMin[i] + '" placeholder="0"></div>';
    }).join('');
    $('numSetsVal').textContent = cfg.numSets;
    ['mainKill','mainDan','backKill','backDan','sumMin','sumMax'].forEach(function (k) { $(k).value = cfg[k]; });
    $('pickError').textContent = '';
  }
  function bindPickConfig() {
    ['oeChips','bsChips','consecChips'].forEach(function (box) {
      $(box).addEventListener('click', function (e) {
        var btn = e.target.closest('.chip'); if (!btn) return;
        var type = btn.dataset.type, idx = parseInt(btn.dataset.index, 10), cfg = getCfg(state.gameKey);
        var key = type + 'Sel', arr = cfg[key].slice(), pos = arr.indexOf(idx);
        if (pos >= 0) { arr.splice(pos, 1); btn.classList.remove('on'); } else { arr.push(idx); btn.classList.add('on'); }
        cfg[key] = arr; saveCfg();
      });
    });
    $('zoneRow').addEventListener('input', function (e) {
      var inp = e.target.closest('input[data-zone]'); if (!inp) return;
      var zi = parseInt(inp.dataset.zone, 10), v = parseInt(inp.value, 10);
      if (isNaN(v) || v < 0) v = 0; var cap = LC.GAMES[state.gameKey].areas[0].count; if (v > cap) v = cap;
      var cfg = getCfg(state.gameKey); cfg.zoneMin[zi] = v; saveCfg();
    });
    ['mainKill','mainDan','backKill','backDan','sumMin','sumMax'].forEach(function (k) {
      $(k).addEventListener('input', function () { getCfg(state.gameKey)[k] = this.value; saveCfg(); });
    });
    $('numSetsMinus').onclick = function () { var c = getCfg(state.gameKey); c.numSets = Math.max(1, c.numSets - 1); $('numSetsVal').textContent = c.numSets; saveCfg(); };
    $('numSetsPlus').onclick = function () { var c = getCfg(state.gameKey); c.numSets = Math.min(10, c.numSets + 1); $('numSetsVal').textContent = c.numSets; saveCfg(); };
    $('resetCfgBtn').onclick = function () {
      var all = readLS(K_CFG, {}) || {}; delete all[state.gameKey]; writeLS(K_CFG, all);
      state.cfg[state.gameKey] = normCfg(state.gameKey, null); buildPickConfig();
    };
    $('genBtn').onclick = doGen;
  }
  function doGen() {
    var gk = state.gameKey, cfg = getCfg(gk), main = LC.GAMES[gk].areas[0], back = LC.GAMES[gk].areas[1];
    var pk = LC.parseNums(cfg.mainKill, main), pd = LC.parseNums(cfg.mainDan, main);
    var bk = LC.parseNums(cfg.backKill, back), bd = LC.parseNums(cfg.backDan, back);
    if (pk.error) return showPickError('主区杀号' + pk.error);
    if (pd.error) return showPickError('主区胆号' + pd.error);
    if (bk.error) return showPickError('后区杀号' + bk.error);
    if (bd.error) return showPickError('后区胆号' + bd.error);
    var sMin = null, sMax = null;
    if (cfg.sumMin !== '') { sMin = parseInt(cfg.sumMin, 10); if (isNaN(sMin)) return showPickError('和值下限非法'); }
    if (cfg.sumMax !== '') { sMax = parseInt(cfg.sumMax, 10); if (isNaN(sMax)) return showPickError('和值上限非法'); }
    if (sMin != null && sMax != null && sMin > sMax) return showPickError('和值下限不能大于上限');
    var oeP = LC.ratioPresets(gk, 'oe'), bsP = LC.ratioPresets(gk, 'bs');
    var collect = function (presets, sel) { return sel.map(function (i) { return presets[i][1]; }); };
    var r = LC.generate(gk, {
      main: { kill: pk.nums, dan: pd.nums, sumMin: sMin, sumMax: sMax,
              oe: collect(oeP, cfg.oeSel), bs: collect(bsP, cfg.bsSel),
              consec: cfg.consecSel.slice(), zoneMin: cfg.zoneMin.slice() },
      back: { kill: bk.nums, dan: bd.nums }, numSets: cfg.numSets
    });
    if (!r.ok) { showPickError(r.error); state.result = []; $('resultCard').style.display = 'none'; return; }
    $('pickError').textContent = '';
    state.result = r.sets.map(function (s) {
      var sum = s.main.reduce(function (a, b) { return a + b; }, 0);
      return { main: s.main, back: s.back, sum: sum, oe: s.main.filter(function (x) { return x % 2 === 1; }).length + ':' + (main.count - s.main.filter(function (x) { return x % 2 === 1; }).length), consec: LC.countConsec(s.main) };
    });
    renderResult();
  }
  function showPickError(msg) { $('pickError').textContent = msg; }

  function renderResult() {
    var gk = state.gameKey;
    $('resultCard').style.display = 'block';
    $('resultMeta').textContent = '共 ' + state.result.length + ' 注 · ' + LC.GAMES[gk].name;
    $('resultList').innerHTML = state.result.map(function (s, i) {
      var nums = s.main.map(function (n) { return ball(n, ballColor(gk, 'main')); }).join('') +
        '<span style="margin:0 3px;color:#bbb">+</span>' +
        s.back.map(function (n) { return ball(n, ballColor(gk, 'back')); }).join('');
      return '<div class="set-item"><div class="set-head"><div class="set-nums">' + nums + '</div>' +
        '<div><button class="mini-btn" data-detail="' + i + '">查历史</button>' +
        '<button class="mini-btn solid" data-save="' + i + '">保存</button>' +
        '<button class="mini-btn danger" data-del="' + i + '">删</button></div></div>' +
        '<div class="set-meta">和值 ' + s.sum + ' · 奇偶 ' + s.oe + ' · 连号 ' + s.consec + '</div></div>';
    }).join('');
  }

  // ---------- 历史一等奖列表（每期开奖号码即该期一等奖号码） ----------
  function renderFirstPrize() {
    var gk = state.gameKey, cfg = LC.GAMES[gk], list = getList(gk);
    var total = list.length, n = Math.min(state.fpN, total);
    var slice = list.slice(-n).reverse(); // 最新在前
    $('fpMeta').textContent = '共 ' + total + ' 期 · 显示最近 ' + n + ' 期';
    if (!slice.length) { $('firstPrizeList').innerHTML = '<div class="fp-empty">暂无历史数据</div>'; $('fpMore').style.display = 'none'; return; }
    state.fpRows = slice;
    $('firstPrizeList').innerHTML = slice.map(function (d, i) {
      var mainHtml = d.main.map(function (x) { return ball(x, ballColor(gk, 'main')); }).join('');
      var backHtml = d.back.map(function (x) { return ball(x, ballColor(gk, 'back')); }).join('');
      return '<div class="fp-row">' +
        '<div class="fp-meta">第 <b>' + d.issue + '</b> 期' + d.date + '</div>' +
        '<div class="fp-nums">' + mainHtml + '<span style="color:#bbb;margin:0 3px">+</span>' + backHtml + '</div>' +
        '<button class="mini-btn fp-check" data-fp="' + i + '">查询历史中奖</button></div>';
    }).join('');
    $('fpMore').style.display = n < total ? '' : 'none';
  }
  // 用某期开奖号码作为一注，弹窗展示其历史中奖统计（带上/下期导航）
  function checkFromPrize(idx) {
    var d = state.fpRows[idx]; if (!d) return;
    state.fpCur = idx;
    openDetail({ main: d.main.slice(), back: d.back.slice() }, state.gameKey, true);
  }

  // ---------- 查历史 ----------
  function buildCheckInputs() {
    var gk = state.gameKey, cfg = LC.GAMES[gk];
    $('checkMainLabel').textContent = cfg.areas[0].name + '（' + cfg.areas[0].count + ' 个，' + cfg.areas[0].min + '-' + cfg.areas[0].max + '）';
    $('checkBackLabel').textContent = cfg.areas[1].name + '（' + cfg.areas[1].count + ' 个，' + cfg.areas[1].min + '-' + cfg.areas[1].max + '）';
    function row(id, area) {
      var html = '';
      for (var i = 0; i < area.count; i++) html += '<input type="number" min="' + area.min + '" max="' + area.max + '" data-area="' + id + '" placeholder="">';
      $(id).innerHTML = html;
    }
    row('checkMain', cfg.areas[0]); row('checkBack', cfg.areas[1]);
    $('checkResult').style.display = 'none'; $('checkError').textContent = '';
  }
  function readCheckInputs() {
    var readArea = function (id) {
      return Array.prototype.slice.call($(id).querySelectorAll('input')).map(function (i) { return i.value.trim(); }).filter(function (v) { return v !== ''; }).map(function (v) { return parseInt(v, 10); });
    };
    return { main: readArea('checkMain'), back: readArea('checkBack') };
  }
  function doCheck() {
    var gk = state.gameKey, areas = LC.GAMES[gk].areas, combo = readCheckInputs(), err = '';
    if (combo.main.length !== areas[0].count) err = areas[0].name + '需填 ' + areas[0].count + ' 个号码';
    else if (combo.back.length !== areas[1].count) err = areas[1].name + '需填 ' + areas[1].count + ' 个号码';
    else if (new Set(combo.main).size !== combo.main.length) err = areas[0].name + '有重复号码';
    else if (new Set(combo.back).size !== combo.back.length) err = areas[1].name + '有重复号码';
    else {
      var all = combo.main.concat(combo.back);
      for (var i = 0; i < all.length; i++) {
        var inMain = combo.main.indexOf(all[i]) >= 0, a = inMain ? areas[0] : areas[1];
        if (all[i] < a.min || all[i] > a.max) { err = a.name + '号码超出范围'; break; }
      }
    }
    if (err) { $('checkError').textContent = err; $('checkResult').style.display = 'none'; return; }
    $('checkError').textContent = '';
    var list = getList(gk), res = LC.analyzeWith(gk, combo, list), cfg = LC.GAMES[gk];
    $('checkSummary').textContent = '比对 ' + res.total + ' 期历史开奖，共中奖 ' + res.winDraws + ' 期，其中一等奖 ' + (res.counts[1] || 0) + ' 期';
    $('checkTiers').innerHTML = cfg.tiers.map(function (t) {
      return '<tr><td>' + t.name + '</td><td>' + t.bonus + '</td><td>' + (res.counts[t.level] || 0) + '</td></tr>';
    }).join('');
    var tierName = {}; cfg.tiers.forEach(function (t) { tierName[t.level] = t.name; });
    var hits = res.hits.filter(function (h) { return h.tier === 1 || h.tier === 2; });
    $('checkHits').innerHTML = hits.length
      ? '<div class="subtitle">一 / 二等奖明细</div>' + hits.map(function (h) { return '<div class="hit-item">第 ' + h.issue + ' 期 · ' + h.date + ' · ' + tierName[h.tier] + '</div>'; }).join('')
      : '<p class="muted" style="margin-top:10px">历史未中一 / 二等奖。</p>';
    $('checkResult').style.display = 'block';
  }

  // ---------- 我的号码 ----------
  function loadSaved() { state.saved = readLS(K_SAVED, []) || []; }
  function persistSaved() { writeLS(K_SAVED, state.saved); }
  function addSaved(item) {
    if (state.saved.length >= MAX_SAVED) return false;
    state.saved.push({ id: Date.now() + '_' + Math.floor(Math.random() * 1000), gameKey: item.gameKey, main: item.main.slice(), back: item.back.slice(), ts: Date.now() });
    persistSaved(); return true;
  }
  function removeSaved(id) { state.saved = state.saved.filter(function (x) { return x.id !== id; }); persistSaved(); }
  function renderMine() {
    $('mineCount').textContent = state.saved.length + ' / ' + MAX_SAVED;
    if (!state.saved.length) {
      $('mineList').innerHTML = '<div class="empty">还没有保存号码，去「选号」生成或点下方自定义添加。</div>';
      return;
    }
    $('mineList').innerHTML = state.saved.map(function (x) {
      var list = getList(x.gameKey), j = LC.judgeLatest(x.gameKey, { main: x.main, back: x.back }, list);
      var win = !!(j && (j.tier === 1 || j.tier === 2));
      var mainHtml = x.main.map(function (n, i) { return ball(n, ballColor(x.gameKey, 'main') + (win && j.matchedMain[i] ? ' hit' : '')); }).join('');
      var backHtml = x.back.map(function (n, i) { return ball(n, ballColor(x.gameKey, 'back') + (win && j.matchedBack[i] ? ' hit' : '')); }).join('');
      var cfg = LC.GAMES[x.gameKey];
      return '<div class="mine-item' + (win ? ' win' : '') + '">' +
        '<div class="mine-head"><span>' + cfg.name + ' · ' + (j ? '第 ' + j.issue + ' 期' : '无开奖数据') + '</span>' +
        (win ? '<span class="win-badge">' + j.tierName + '</span>' : '') + '</div>' +
        '<div class="set-nums">' + mainHtml + '<span style="margin:0 3px;color:#bbb">+</span>' + backHtml + '</div>' +
        '<div style="margin-top:8px;text-align:right">' +
        '<button class="mini-btn" data-mdetail="' + x.id + '">查中奖</button>' +
        '<button class="mini-btn danger" data-mdel="' + x.id + '">删除</button></div></div>';
    }).join('');
  }
  function openDetail(combo, gk, fromPrize) {
    var list = getList(gk), res = LC.analyzeWith(gk, combo, list), cfg = LC.GAMES[gk];
    var nums = combo.main.map(function (n) { return ball(n, ballColor(gk, 'main')); }).join('') + ' + ' + combo.back.map(function (n) { return ball(n, ballColor(gk, 'back')); }).join('');
    var tiers = cfg.tiers.filter(function (t) { return res.counts[t.level]; }).map(function (t) {
      return '<div class="tier-row"><span>' + t.name + '</span><b>' + res.counts[t.level] + ' 次</b></div>';
    }).join('');
    var nav = '';
    if (fromPrize && state.fpCur >= 0) {
      var cur = state.fpRows[state.fpCur];
      nav = '<div class="detail-nav">' +
        '<button class="mini-btn" data-nav="-1"' + (state.fpCur <= 0 ? ' disabled' : '') + '>← 上一期</button>' +
        '<span class="detail-nav-issue">第 ' + (cur ? cur.issue : '') + ' 期</span>' +
        '<button class="mini-btn" data-nav="1"' + (state.fpCur >= state.fpRows.length - 1 ? ' disabled' : '') + '>下一期 →</button></div>';
    }
    $('detailBody').innerHTML = '<div class="set-nums" style="margin-bottom:12px">' + nums + '</div>' +
      '<p class="summary">比对 ' + res.total + ' 期 · 中奖 ' + res.winDraws + ' 期</p>' +
      (tiers || '<p class="muted">该组合历史未中奖（0 次）。</p>') + nav;
    $('detailModal').style.display = 'flex';
  }
  // 弹窗内切换上一期/下一期（仅在历史一等奖列表来源下）
  function navPrize(delta) {
    var idx = state.fpCur + delta;
    if (state.fpCur < 0 || idx < 0 || idx >= state.fpRows.length) return;
    checkFromPrize(idx);
  }

  // ---------- 自定义添加号码 ----------
  function openAdd() {
    if (state.saved.length >= MAX_SAVED) { alert('我的号码已满（' + MAX_SAVED + ' 注）'); return; }
    var gk = state.gameKey, areas = LC.GAMES[gk].areas;
    var html = '<div class="subtitle">彩种</div><div class="game-switch" style="justify-content:flex-start">' +
      '<button class="gbtn add-game active" data-game="ssq">双色球</button><button class="gbtn add-game" data-game="dlt">大乐透</button></div>' +
      '<div id="addGrid"></div>' +
      '<div class="error" id="addError"></div>' +
      '<div class="actions"><button class="btn primary" id="addSave">保存</button></div>';
    openModal('自定义添加号码', html);
    function buildGrid(gg) {
      document.querySelectorAll('.add-game').forEach(function (b) { b.classList.toggle('active', b.dataset.game === gg); });
      var aa = LC.GAMES[gg].areas;
      function grid(area, which) {
        var h = '<div class="subtitle">' + area.name + '（选 ' + area.count + ' 个）</div><div class="chips" data-which="' + which + '">';
        for (var n = area.min; n <= area.max; n++) h += '<button class="chip add-ball" data-which="' + which + '" data-n="' + n + '">' + LC.pad2(n) + '</button>';
        return h + '</div>';
      }
      $('addGrid').innerHTML = grid(aa[0], 'main') + grid(aa[1], 'back');
      $('addGrid').querySelectorAll('.add-ball').forEach(function (b) {
        b.onclick = function () {
          var which = b.dataset.which;
          var max = which === 'main' ? aa[0].count : aa[1].count;
          var on = $('addGrid').querySelectorAll('.add-ball.on[data-which="' + which + '"]').length;
          if (!b.classList.contains('on') && on >= max) { $('addError').textContent = (which === 'main' ? '主区' : '后区') + '最多选 ' + max + ' 个'; return; }
          b.classList.toggle('on'); $('addError').textContent = '';
        };
      });
      $('addSave').onclick = function () {
        var pick = function (which) { return Array.prototype.slice.call($('addGrid').querySelectorAll('.add-ball.on[data-which="' + which + '"]')).map(function (b) { return parseInt(b.dataset.n, 10); }).sort(function (a, b) { return a - b; }); };
        var main = pick('main'), back = pick('back');
        if (main.length !== aa[0].count || back.length !== aa[1].count) { $('addError').textContent = '请选满' + aa[0].name + ' ' + aa[0].count + ' 个、' + aa[1].name + ' ' + aa[1].count + ' 个'; return; }
        if (!addSaved({ gameKey: gg, main: main, back: back })) { closeModal(); alert('我的号码已满（' + MAX_SAVED + ' 注）'); return; }
        closeModal(); renderMine();
      };
    }
    document.querySelectorAll('.add-game').forEach(function (b) { b.onclick = function () { buildGrid(b.dataset.game); }; });
    buildGrid(gk);
  }

  // ---------- 走势统计弹窗（SVG 绘制） ----------
  function openModal(title, html) {
    $('modalTitle').textContent = title; $('modalBody').innerHTML = html; $('modal').style.display = 'flex';
  }
  function closeModal() { $('modal').style.display = 'none'; }

  function trendSlice() {
    var list = getList(state.gameKey), data = LC.buildTrend(state.gameKey, list, 300);
    var n = Math.min(state.trendN, data.length);
    return data.slice(data.length - n);
  }
  function lineSvg(slice, extra) {
    var W = 640, H = 280, L = 46, R = 16, T = 18, B = 40;
    var vals = slice.map(function (d) { return d.sum; });
    if (!vals.length) return '<p class="muted">无数据</p>';
    if (extra) vals = vals.concat([extra.sum]);
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    if (min === max) { min -= 5; max += 5; }
    var pw = W - L - R, ph = H - T - B, n = slice.length;
    var denom = extra ? n : Math.max(1, n - 1);
    var x = function (i) { return L + (n === 1 ? pw / 2 : i * pw / denom); };
    var y = function (v) { return T + (1 - (v - min) / (max - min)) * ph; };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    for (var g = 0; g <= 4; g++) {
      var gy = T + ph * g / 4, gv = Math.round(max - (max - min) * g / 4);
      s += '<line x1="' + L + '" y1="' + gy + '" x2="' + (W - R) + '" y2="' + gy + '" stroke="#eee"/>';
      s += '<text x="' + (L - 6) + '" y="' + (gy + 4) + '" font-size="11" fill="#999" text-anchor="end">' + gv + '</text>';
    }
    var pts = slice.map(function (d, i) { return x(i) + ',' + y(d.sum); }).join(' ');
    s += '<polyline points="' + pts + '" fill="none" stroke="#c0392b" stroke-width="2"/>';
    slice.forEach(function (d, i) {
      s += '<circle cx="' + x(i) + '" cy="' + y(d.sum) + '" r="3.5" fill="#c0392b"><title>第' + d.issue + '期：' + d.sum + '</title></circle>';
      if (n <= 14) s += '<text x="' + x(i) + '" y="' + (y(d.sum) - 9) + '" font-size="10" fill="#666" text-anchor="middle">' + d.sum + '</text>';
      s += '<text x="' + x(i) + '" y="' + (H - B + 16) + '" font-size="9" fill="#999" text-anchor="middle">' + d.issue.slice(-3) + '</text>';
    });
    if (extra) {
      s += '<line x1="' + x(n - 1) + '" y1="' + y(vals[n - 1]) + '" x2="' + (W - R) + '" y2="' + y(extra.sum) + '" stroke="#2980b9" stroke-width="2" stroke-dasharray="4,3"/>';
      s += '<circle cx="' + (W - R) + '" cy="' + y(extra.sum) + '" r="4.5" fill="#2980b9"><title>模拟一：和值 ' + extra.sum + '</title></circle>';
      s += '<text x="' + (W - R) + '" y="' + (y(extra.sum) - 10) + '" font-size="10" fill="#2980b9" text-anchor="end">模拟一 ' + extra.sum + '</text>';
    }
    return s + '</svg>';
  }
  function barSvg(items, lo, binW, extra) {
    var W = 640, H = 300, L = 46, R = 16, T = 18, B = 46;
    var pw = W - L - R, ph = H - T - B, n = items.length;
    if (!n) return '<p class="muted">无数据</p>';
    var extraIdx = -1;
    if (extra && extra.label != null) {
      items.forEach(function (d, i) { if (String(d.label) === String(extra.label)) extraIdx = i; });
    }
    var maxC = Math.max.apply(null, items.map(function (d, i) { return d.count + (i === extraIdx ? 1 : 0); }).concat([1]));
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    for (var g = 0; g <= 4; g++) {
      var gy = T + ph * g / 4, gv = Math.round(maxC - maxC * g / 4);
      s += '<line x1="' + L + '" y1="' + gy + '" x2="' + (W - R) + '" y2="' + gy + '" stroke="#eee"/>';
      s += '<text x="' + (L - 6) + '" y="' + (gy + 4) + '" font-size="11" fill="#999" text-anchor="end">' + gv + '</text>';
    }
    var bw = pw / n;
    items.forEach(function (d, i) {
      var histH = d.count / maxC * ph, exH = i === extraIdx ? ph / maxC : 0;
      var bh = histH + exH, bx = L + i * bw, by = T + ph - bh;
      s += '<rect x="' + (bx + 2) + '" y="' + (by + exH) + '" width="' + Math.max(1, bw - 4) + '" height="' + histH + '" fill="#c0392b"><title>' + d.label + '：' + d.count + ' 次</title></rect>';
      if (exH > 0) s += '<rect x="' + (bx + 2) + '" y="' + by + '" width="' + Math.max(1, bw - 4) + '" height="' + exH + '" fill="#2980b9"><title>模拟一：' + extra.label + '</title></rect>';
      if (d.count > 0 || exH > 0) s += '<text x="' + (bx + bw / 2) + '" y="' + (by - 3) + '" font-size="10" fill="#666" text-anchor="middle">' + (d.count + (exH > 0 ? 1 : 0)) + '</text>';
      var label = (lo != null && binW != null) ? (lo + i * binW) : d.label;
      if (n <= 16 || i % 2 === 0) s += '<text x="' + (bx + bw / 2) + '" y="' + (H - B + 16) + '" font-size="9" fill="#999" text-anchor="middle">' + label + '</text>';
    });
    return s + '</svg>';
  }
  function statZoomToolbar() {
    return '<div class="stat-toolbar"><button data-zoom="-10">缩小</button><b>最近 ' + state.trendN + ' 期</b><button data-zoom="10">放大</button></div>';
  }
  function bindZoom(render) {
    $('modalBody').querySelectorAll('[data-zoom]').forEach(function (b) {
      b.onclick = function () {
        var total = getList(state.gameKey).length;
        var n = Math.max(10, Math.min(total, state.trendN + parseInt(b.dataset.zoom, 10)));
        state.trendN = n; render();
      };
    });
  }
  function renderSumTrend() {
    var slice = trendSlice(), bins = LC.sumBins(slice.map(function (d) { return d.sum; }));
    var items = bins.bins.map(function (c, i) { return { label: String(bins.lo + i * 10), count: c }; });
    $('modalBody').innerHTML = statZoomToolbar() +
      '<div class="subtitle">和值折线（最近 ' + slice.length + ' 期）</div>' + lineSvg(slice) +
      '<div class="subtitle">和值分布（每 10 一档）</div>' + barSvg(items, bins.lo, 10);
    bindZoom(renderSumTrend);
  }
  function renderStat(field) {
    var titles = { oe: '奇偶比分布', bs: '大小比分布', consec: '连号个数分布', zone: '三分区比分布' };
    var slice = trendSlice();
    var cats = LC.trendCats(state.gameKey, field);
    var items = LC.countCats(slice, field, cats);
    $('modalBody').innerHTML = statZoomToolbar() + barSvg(items);
    bindZoom(function () { renderStat(field); });
  }
  function renderDist() {
    var list = getList(state.gameKey);
    var areas = LC.buildDist(state.gameKey, list, state.distN);
    var html = '<div class="dist-btns">' + [30,50,100].map(function (n) { return '<button data-dist="' + n + '" class="' + (n === state.distN ? 'on' : '') + '">' + n + '期</button>'; }).join('') + '</div>';
    areas.forEach(function (a) {
      html += '<div class="dist-title">' + a.name + ' · 最近 ' + state.distN + ' 期（最新在上）</div><div class="dist-wrap"><table class="dist-table"><thead><tr><th>期号</th>' +
        a.nums.map(function (n) { return '<th class="col">' + n + '</th>'; }).join('') + '</tr></thead><tbody>';
      a.rows.forEach(function (r) {
        html += '<tr><th>' + r.issue.slice(-4) + '</th>' + r.cells.map(function (c) { return '<td class="' + c.cls + '">' + c.text + '</td>'; }).join('') + '</tr>';
      });
      html += '</tbody></table></div>';
    });
    html += '<div class="legend"><span><i style="background:#e67e22"></i> hit</span><span><i style="background:#fdebd0"></i>偏冷</span><span><i style="background:#f9e0dd"></i>很冷</span></div>';
    $('modalBody').innerHTML = html;
    $('modalBody').querySelectorAll('[data-dist]').forEach(function (b) {
      b.onclick = function () { state.distN = parseInt(b.dataset.dist, 10); renderDist(); };
    });
  }
  // ---------- 走势图（500 彩票网风格：期号 + 各号码遗漏矩阵） ----------
  // 遗漏定义：某号距上一次开出的期数；当期开出则格内显示号码本身。
  // 统计口径：基于当前显示的最近 N 期。
  function chartData(gk, n) {
    var cfg = LC.GAMES[gk], list = getList(gk), total = list.length;
    var start = Math.max(0, total - n), areas = [];
    [0, 1].forEach(function (ai) {
      var area = cfg.areas[ai], key = ai === 0 ? 'main' : 'back';
      var nums = [], x;
      for (x = area.min; x <= area.max; x++) nums.push(x);
      var last = {}, st = {}, cyc = (area.max - area.min + 1) / area.count;
      nums.forEach(function (num) { st[num] = { count: 0, omitSum: 0, maxOmit: 0, run: 0, maxRun: 0 }; });
      // 窗口之前的历史用于初始化遗漏起点，保证第一行遗漏真实
      for (var p = 0; p < start; p++) list[p][key].forEach(function (num) { last[num] = p; });
      var rows = [];
      for (var i = start; i < total; i++) {
        var cur = new Set(list[i][key]);
        var prev = i > 0 ? new Set(list[i - 1][key]) : new Set();
        var hitNums = list[i][key];
        var cells = nums.map(function (num) {
          var hit = cur.has(num);
          var omit = last[num] == null ? i + 1 : i - last[num];
          var s = st[num], marks = '';
          if (hit) {
            s.count++; s.omitSum += omit; s.run++;
            if (s.run > s.maxRun) s.maxRun = s.run;
            last[num] = i;
            if (state.chartMarks.repeat && prev.has(num)) marks += ' mr';
            if (state.chartMarks.chain && (hitNums.indexOf(num - 1) >= 0 || hitNums.indexOf(num + 1) >= 0)) marks += ' mc';
            if (state.chartMarks.neighbor && (prev.has(num - 1) || prev.has(num + 1))) marks += ' mn';
          } else {
            s.run = 0;
            if (omit > s.maxOmit) s.maxOmit = omit;
          }
          var cls = hit ? 'hit ' + (ai === 0 ? 'hm' : 'hb') + marks
            : (omit > cyc * 3 ? 'far' : omit > cyc * 1.5 ? 'mid' : '');
          return { text: hit ? '<span class="cb">' + LC.pad2(num) + '</span>' : String(omit), cls: cls };
        });
        rows.push({ issue: list[i].issue, date: list[i].date, cells: cells });
      }
      areas.push({ name: area.name, nums: nums, rows: rows, stats: st });
    });
    return areas;
  }

  // 走势统计：与走势图共用当前显示期数，口径与弹窗统计一致（LC.buildTrend）
  function renderChartStats(gk) {
    var slice = LC.buildTrend(gk, getList(gk), state.chartStatN);
    if (!slice.length) { $('chartStats').innerHTML = '<p class="muted">无数据</p>'; return; }
    var sim = getSim(gk)[0];
    var simData = sim && sim.main.length ? LC.buildTrend(gk, [{ main: sim.main.slice(), back: sim.back.slice() }], 1)[0] : null;
    $('chartStatMeta').textContent = LC.GAMES[gk].name + ' · 最近 ' + slice.length + ' 期' + (simData ? ' · 含模拟一' : '');
    $('chartStatPeriods').querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('on', parseInt(b.dataset.n, 10) === state.chartStatN);
      b.onclick = function () { state.chartStatN = parseInt(b.dataset.n, 10); renderChartStats(state.gameKey); };
    });
    var bins = LC.sumBins(slice.map(function (d) { return d.sum; }));
    var sumItems = bins.bins.map(function (c, i) { return { label: String(bins.lo + i * 10), count: c }; });
    var simBin = null;
    if (simData) {
      var bi = Math.max(0, Math.min(sumItems.length - 1, Math.floor((simData.sum - bins.lo) / 10)));
      simBin = String(bins.lo + bi * 10);
    }
    var blocks = [
      { title: '和值折线', svg: lineSvg(slice, simData ? { sum: simData.sum } : null) },
      { title: '和值分布（每 10 一档）', svg: barSvg(sumItems, bins.lo, 10, simBin ? { label: simBin } : null) }
    ];
    [['oe', '奇偶比分布'], ['bs', '大小比分布'], ['consec', '连号个数分布'], ['zone', '三分区比分布']].forEach(function (p) {
      var items = LC.countCats(slice, p[0], LC.trendCats(gk, p[0]));
      if (simData) {
        var simLabel = String(simData[p[0]]), found = false;
        items.forEach(function (d) { if (String(d.label) === simLabel) found = true; });
        if (!found) items = items.concat([{ label: simLabel, count: 0 }]); // 历史未出现的类目也画出模拟一
      }
      blocks.push({ title: p[1], svg: barSvg(items, null, null, simData ? { label: simData[p[0]] } : null) });
    });
    $('chartStats').innerHTML = blocks.map(function (b) {
      return '<div class="stat-block"><div class="subtitle">' + b.title + '</div>' + b.svg + '</div>';
    }).join('');
  }

  // 比值走势：横轴为期号、纵轴为比值，命中格橙色高亮，折线连接相邻期落点
  function renderRatioCharts(gk) {
    var list = getList(gk), total = list.length;
    if (!total) { $('ratioCharts').innerHTML = ''; $('ratioMeta').textContent = ''; return; }
    var n = Math.min(state.chartN, total), start = total - n;
    var trend = LC.buildTrend(gk, list, total), slice = trend.slice(start);
    $('ratioMeta').textContent = LC.GAMES[gk].name + ' · 最近 ' + n + ' 期';
    var LW = 48, CW = 36, RH = 24, HH = 24;
    $('ratioCharts').innerHTML = [['oe', '奇偶比走势'], ['bs', '大小比走势']].map(function (p) {
      var field = p[0], cats = LC.trendCats(gk, field), last = {}, rows = [], pts = [];
      // 窗口之前的历史用于初始化遗漏起点，保证第一行遗漏真实
      for (var i = 0; i < start; i++) last[trend[i][field]] = i;
      for (var j = start; j < total; j++) {
        var val = String(trend[j][field]), ri = cats.indexOf(val);
        var cells = cats.map(function (c) {
          var hit = c === val;
          var omit = last[c] == null ? j + 1 : j - last[c];
          if (hit) last[c] = j;
          return { hit: hit, text: hit ? c : String(omit) };
        });
        if (ri >= 0) pts.push([j - start, ri]);
        rows.push({ issue: list[j].issue, cells: cells });
      }
      var w = LW + n * CW, h = HH + cats.length * RH;
      var html = '<div class="ratio-block"><div class="subtitle">' + p[1] + '</div>' +
        '<div class="ratio-scroll"><div class="ratio-grid" style="width:' + w + 'px;height:' + h + 'px">' +
        '<table class="ratio-table"><colgroup><col class="rl">' +
        slice.map(function () { return '<col class="rc">'; }).join('') + '</colgroup><thead><tr><th class="rl">比值</th>' +
        slice.map(function (d) { return '<th title="第 ' + d.issue + ' 期">' + d.issue.slice(-5) + '</th>'; }).join('') + '</tr></thead><tbody>';
      cats.forEach(function (c, ci) {
        html += '<tr><th class="rl">' + c + '</th>';
        rows.forEach(function (r) {
          var cell = r.cells[ci];
          html += '<td class="' + (cell.hit ? 'hit' : '') + '">' + cell.text + '</td>';
        });
        html += '</tr>';
      });
      html += '</tbody></table>';
      var xy = function (pt) { return [(LW + pt[0] * CW + CW / 2).toFixed(1), (HH + pt[1] * RH + RH / 2).toFixed(1)]; };
      var path = pts.map(function (pt, k) { var a = xy(pt); return (k ? 'L' : 'M') + a[0] + ' ' + a[1]; }).join(' ');
      html += '<svg class="ratio-lines" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
        (path ? '<path d="' + path + '" fill="none" stroke="#e67e22" stroke-width="1.6" opacity="0.85"/>' : '') +
        pts.map(function (pt) { var a = xy(pt); return '<circle cx="' + a[0] + '" cy="' + a[1] + '" r="2.2" fill="#e67e22"/>'; }).join('') +
        '</svg></div></div></div>';
      return html;
    }).join('');
  }

  // 走势图下方的 5 组模拟选号（按彩种持久化）
  var SIM_LABELS = ['一', '二', '三', '四', '五'];
  function getSim(gk) {
    if (!state.sim[gk]) {
      var saved = readLS(K_SIM, {})[gk] || [], out = [];
      for (var i = 0; i < 5; i++) {
        var s = saved[i] || {};
        out.push({ main: Array.isArray(s.main) ? s.main.slice() : [], back: Array.isArray(s.back) ? s.back.slice() : [] });
      }
      state.sim[gk] = out;
    }
    return state.sim[gk];
  }
  function saveSim() {
    var all = readLS(K_SIM, {}) || {};
    all[state.gameKey] = getSim(state.gameKey);
    writeLS(K_SIM, all);
  }
  function simCell(idx, ai, num, sel) {
    return '<td class="c"><button class="sim-num ' + (ai === 0 ? 'sm' : 'sb') + (sel ? ' on' : '') +
      '" data-sim="' + idx + '" data-area="' + ai + '" data-num="' + num + '">' + LC.pad2(num) + '</button></td>';
  }
  function renderSimSummary(gk) {
    var cfg = LC.GAMES[gk];
    var need0 = cfg.areas[0].count, need1 = cfg.areas[1].count;
    $('simSummary').innerHTML = '您选择了：' + getSim(gk).map(function (s, i) {
      var full = s.main.length === need0 && s.back.length === need1;
      var any = s.main.length > 0 || s.back.length > 0;
      return '<span class="sim-item">模拟' + SIM_LABELS[i] + '（' + s.main.length + ' ' + cfg.areas[0].name + '+' +
        s.back.length + ' ' + cfg.areas[1].name + '）' +
        '<button class="sim-check' + (full ? '' : ' disabled') + '" data-simcheck="' + i + '"' +
        (full ? '' : ' disabled') + '>查询历史中奖</button>' +
        '<button class="sim-copy' + (any ? '' : ' disabled') + '" data-simcopy="' + i + '"' +
        (any ? '' : ' disabled') + '>复制</button></span>';
    }).join('');
  }
  // 复制文本到剪贴板（localhost 用 clipboard API，失败回退 execCommand）
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? resolve() : reject(new Error('copy failed')); }
      catch (err) { reject(err); }
      document.body.removeChild(ta);
    });
  }

  function renderChart(keepScroll) {
    var gk = state.gameKey, h = state.hist[gk];
    if (!h || !h.list.length) return;
    var n = Math.min(state.chartN, h.list.length);
    var areas = chartData(gk, n), a0 = areas[0], a1 = areas[1];
    var html = '<table class="chart-table"><colgroup><col class="ci">' +
      a0.nums.map(function () { return '<col class="cn">'; }).join('') + '<col class="cg">' +
      a1.nums.map(function () { return '<col class="cn">'; }).join('') + '</colgroup><thead>' +
      '<tr class="cg-row"><th class="ci issue-h" rowspan="2">期号</th>' +
      '<th colspan="' + a0.nums.length + '">' + a0.name + '</th><th class="cg"></th>' +
      '<th colspan="' + a1.nums.length + '">' + a1.name + '</th></tr><tr class="cn-row">';
    [a0, a1].forEach(function (a, ai) {
      a.nums.forEach(function (num) { html += '<th>' + LC.pad2(num) + '</th>'; });
      if (ai === 0) html += '<th class="cg"></th>';
    });
    html += '</tr></thead><tbody>';
    a0.rows.forEach(function (r, ri) {
      html += '<tr class="draw-row"><th class="ci issue-h" title="第 ' + r.issue + ' 期 · ' + r.date + '">' + r.issue.slice(-5) + '</th>';
      html += r.cells.map(function (c) { return '<td class="c ' + c.cls + '">' + c.text + '</td>'; }).join('');
      html += '<td class="cg"></td>';
      html += a1.rows[ri].cells.map(function (c) { return '<td class="c ' + c.cls + '">' + c.text + '</td>'; }).join('');
      html += '</tr>';
    });
    var sim = getSim(gk);
    SIM_LABELS.forEach(function (label, idx) {
      html += '<tr class="sim-row"><th class="ci sim-label">模拟' + label + '</th>';
      a0.nums.forEach(function (num) { html += simCell(idx, 0, num, sim[idx].main.indexOf(num) >= 0); });
      html += '<td class="cg"></td>';
      a1.nums.forEach(function (num) { html += simCell(idx, 1, num, sim[idx].back.indexOf(num) >= 0); });
      html += '</tr>';
    });
    html += '</tbody><tfoot>';
    ['出现总次数', '平均遗漏值', '最大遗漏值', '最大连出值'].forEach(function (label, fi) {
      html += '<tr><th class="ci">' + label + '</th>';
      [a0, a1].forEach(function (a, ai) {
        a.nums.forEach(function (num) {
          var s = a.stats[num];
          var v = fi === 0 ? s.count : fi === 1 ? (s.count ? Math.round(s.omitSum / s.count) : '-')
            : fi === 2 ? s.maxOmit : s.maxRun;
          html += '<td class="c f">' + v + '</td>';
        });
        if (ai === 0) html += '<td class="cg"></td>';
      });
      html += '</tr>';
    });
    html += '</tfoot></table>';
    $('chartMeta').textContent = LC.GAMES[gk].name + ' · 最近 ' + n + ' 期';
    renderChartStats(gk);
    renderRatioCharts(gk);
    $('chartTable').innerHTML = html;
    $('chartPeriods').querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('on', parseInt(b.dataset.n, 10) === state.chartN);
      b.onclick = function () { state.chartN = parseInt(b.dataset.n, 10); renderChart(); };
    });
    $('chartMarks').querySelectorAll('input').forEach(function (cb) {
      cb.checked = !!state.chartMarks[cb.dataset.mark];
      cb.onchange = function () { state.chartMarks[cb.dataset.mark] = cb.checked; renderChart(true); };
    });
    renderSimSummary(gk);
    $('chartTable').onclick = function (e) {
      var b = e.target.closest('[data-sim]'); if (!b) return;
      var idx = parseInt(b.dataset.sim, 10), ai = parseInt(b.dataset.area, 10), num = parseInt(b.dataset.num, 10);
      var s = getSim(state.gameKey)[idx], arr = ai === 0 ? s.main : s.back;
      var p = arr.indexOf(num);
      if (p >= 0) arr.splice(p, 1); else arr.push(num);
      saveSim(); renderChart(true);
    };
    $('simSummary').onclick = function (e) {
      var cp = e.target.closest('[data-simcopy]');
      if (cp) {
        if (cp.disabled) return;
        var ci = parseInt(cp.dataset.simcopy, 10), cs = getSim(state.gameKey)[ci];
        if (!cs) return;
        var fmt = function (arr) { return arr.slice().sort(function (a, b) { return a - b; }).map(function (n) { return LC.pad2(n); }).join(' '); };
        var text = fmt(cs.main) + (cs.back.length ? ' + ' + fmt(cs.back) : '');
        copyText(text).then(function () {
          cp.textContent = '已复制';
          setTimeout(function () { cp.textContent = '复制'; }, 1200);
        }).catch(function () { alert('复制失败，请手动选择号码复制'); });
        return;
      }
      var b = e.target.closest('[data-simcheck]');
      if (!b || b.disabled) return;
      var idx = parseInt(b.dataset.simcheck, 10), s = getSim(state.gameKey)[idx];
      if (!s) return;
      state.fpCur = -1; // 非历史一等奖列表来源，不显示上一期/下一期
      openDetail({ main: s.main.slice(), back: s.back.slice() }, state.gameKey);
    };
    $('simClear').onclick = function () {
      state.sim[state.gameKey] = SIM_LABELS.map(function () { return { main: [], back: [] }; });
      saveSim(); renderChart(true);
    };
    var sc = $('chartScroll');
    if (!keepScroll) requestAnimationFrame(function () { sc.scrollTop = sc.scrollHeight; });
  }

  function openStat(field) {
    state.trendN = 10;
    if (field === 'sum') { openModal('和值走势', ''); renderSumTrend(); }
    else if (field === 'dist') { openModal('号码分布（遗漏矩阵）', ''); renderDist(); }
    else { openModal({ oe:'奇偶比分布', bs:'大小比分布', consec:'连号分布', zone:'三分区比分布' }[field], ''); renderStat(field); }
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    document.querySelectorAll('.tab').forEach(function (t) { t.onclick = function () { switchView(t.dataset.view); }; });
    document.querySelectorAll('.gbtn').forEach(function (b) { b.onclick = function () { switchGame(b.dataset.game); }; });
    document.querySelectorAll('.qbtn').forEach(function (b) { b.onclick = function () { switchView(b.dataset.go); }; });
    document.querySelectorAll('.tlink').forEach(function (b) { b.onclick = function () { openStat(b.dataset.stat); }; });
    $('modalClose').onclick = closeModal;
    $('detailClose').onclick = function () { $('detailModal').style.display = 'none'; state.fpCur = -1; };
    $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });
    $('detailModal').addEventListener('click', function (e) { if (e.target === $('detailModal')) { $('detailModal').style.display = 'none'; state.fpCur = -1; } });
    $('detailBody').addEventListener('click', function (e) {
      var b = e.target.closest('[data-nav]');
      if (b && !b.disabled) navPrize(parseInt(b.dataset.nav, 10));
    });
    $('checkBtn').onclick = doCheck;
    $('fpMore').onclick = function () { state.fpN += 20; renderFirstPrize(); };
    $('firstPrizeList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-fp]');
      if (b) checkFromPrize(parseInt(b.dataset.fp, 10));
    });
    $('checkRandom').onclick = function () {
      var r = LC.generate(state.gameKey, { main: {}, back: {}, numSets: 1 });
      if (!r.ok) { $('checkError').textContent = r.error; return; }
      var s = r.sets[0], areas = LC.GAMES[state.gameKey].areas;
      function fill(id, arr, area) {
        var ins = $(id).querySelectorAll('input');
        for (var i = 0; i < ins.length; i++) ins[i].value = i < arr.length ? arr[i] : '';
      }
      fill('checkMain', s.main, areas[0]); fill('checkBack', s.back, areas[1]);
      $('checkError').textContent = '';
    };
    $('checkClear').onclick = function () { buildCheckInputs(); };
    $('addBtn').onclick = openAdd;
    $('mineClear').onclick = function () {
      if (!state.saved.length) return;
      if (confirm('确定要清空全部已保存号码吗？此操作不可恢复。')) { state.saved = []; persistSaved(); renderMine(); }
    };
    $('resultList').addEventListener('click', function (e) {
      var d = e.target.closest('[data-detail]'), sv = e.target.closest('[data-save]'), dl = e.target.closest('[data-del]');
      if (d) { var s = state.result[parseInt(d.dataset.detail, 10)]; openDetail(s, state.gameKey); }
      if (sv) {
        var s2 = state.result[parseInt(sv.dataset.save, 10)];
        if (addSaved({ gameKey: state.gameKey, main: s2.main, back: s2.back })) { sv.textContent = '已存'; sv.disabled = true; }
        else alert('我的号码已满（' + MAX_SAVED + ' 注）');
      }
      if (dl) { state.result.splice(parseInt(dl.dataset.del, 10), 1); renderResult(); }
    });
    $('mineList').addEventListener('click', function (e) {
      var d = e.target.closest('[data-mdetail]'), dl = e.target.closest('[data-mdel]');
      if (d) { var x = state.saved.find(function (v) { return v.id === d.dataset.mdetail; }); if (x) openDetail({ main: x.main, back: x.back }, x.gameKey); }
      if (dl) { removeSaved(dl.dataset.mdel); renderMine(); }
    });
  }

  // ---------- 初始化 ----------
  function renderAll() { renderHome(); buildPickConfig(); buildCheckInputs(); renderMine(); renderFirstPrize(); renderChart(); }
  function init() {
    try {
      var gk = readLS(K_GAME, 'ssq'); if (gk !== 'ssq' && gk !== 'dlt') gk = 'ssq';
      state.gameKey = gk;
      document.querySelectorAll('.gbtn').forEach(function (b) { b.classList.toggle('active', b.dataset.game === gk); });
      loadSaved();
      ['ssq','dlt'].forEach(function (g) { state.cfg[g] = normCfg(g, readLS(K_CFG, {})[g]); });
      bindEvents(); bindPickConfig();
      var v = readLS(K_VIEW, 'home');
      if (['home', 'pick', 'chart', 'check', 'mine'].indexOf(v) < 0) v = 'home';
      switchView(v);
      loadData();
    } catch (e) {
      $('loading').textContent = '初始化失败：' + e.message;
      console.error(e);
    }
  }
  init();
})();
