// 用真实 Chrome 会话验证网页版（CDP），不是 headless dump-dom
import fs from 'node:fs';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const VER = await (await fetch('http://localhost:9222/json/version')).json();
const t = await (await fetch('http://localhost:9222/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map();
const errors = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text + ': ' + (m.params.exceptionDetails.exception?.description || ''));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + m.params.args.map(a => a.value || a.description).join(' '));
};
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => {
  const r = await cmd('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { __error: r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text };
  return r.result?.result?.value;
};
await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Page.navigate', { url: 'http://localhost:8123/' });
await sleep(2000);
// 显式切到双色球，避免上次测试残留的 localStorage 影响预期
await ev("document.querySelector('.gbtn[data-game=\"ssq\"]').click()"); await sleep(600);

const results = [];
const check = (name, val, expect) => {
  const ok = typeof expect === 'function' ? expect(val) : val === expect;
  results.push({ name, ok, val: String(val).slice(0, 120) });
};

check('LC 对象已加载', await ev('typeof window.LC'), v => v === 'object');
check('loading 已隐藏', await ev("getComputedStyle(document.getElementById('loading')).display"), 'none');
check('首页最新期号码球(6红+1蓝=7)', await ev("document.querySelectorAll('#latestBox .ball').length"), v => v === 7);
check('首页历史期数非空', await ev("document.getElementById('homeCount').textContent"), v => v && v !== '—');

// 选号页
await ev("document.querySelector('.tab[data-view=\"pick\"]').click()"); await sleep(300);
check('奇偶比 chip 数', await ev("document.querySelectorAll('#oeChips .chip').length"), v => v >= 2);
check('大小比 chip 数', await ev("document.querySelectorAll('#bsChips .chip').length"), v => v >= 2);
check('连号 chip 数', await ev("document.querySelectorAll('#consecChips .chip').length"), v => v >= 2);
check('三分区输入数', await ev("document.querySelectorAll('#zoneRow input').length"), v => v >= 3);
await ev("document.getElementById('genBtn').click()"); await sleep(400);
check('生成结果卡显示', await ev("getComputedStyle(document.getElementById('resultCard')).display !== 'none'"), true);
check('生成注数', await ev("document.querySelectorAll('#resultList .set-item').length"), v => v >= 1);

// 统计弹窗（各分项）
for (const st of ['sum', 'oe', 'bs', 'consec', 'zone', 'dist']) {
  await ev(`document.querySelector('.tlink[data-stat="${st}"]').click()`); await sleep(250);
  const shown = await ev("getComputedStyle(document.getElementById('modal')).display !== 'none'");
  const bodyLen = await ev("document.getElementById('modalBody').innerHTML.length");
  check(`统计弹窗 ${st} 打开且有内容`, shown === true && bodyLen > 100, true);
  await ev("document.getElementById('modalClose').click()"); await sleep(150);
}

// 查历史
await ev("document.querySelector('.tab[data-view=\"check\"]').click()"); await sleep(250);
check('查历史主区输入数', await ev("document.querySelectorAll('#checkMain input').length"), v => v >= 6);
await ev("document.getElementById('checkRandom').click()"); await sleep(200);
await ev("document.getElementById('checkBtn').click()"); await sleep(500);
check('查询结果卡显示', await ev("getComputedStyle(document.getElementById('checkResult')).display !== 'none'"), true);
check('奖级表有行', await ev("document.querySelectorAll('#checkTiers tr').length"), v => v >= 1);

// 我的
await ev("document.querySelector('.tab[data-view=\"mine\"]').click()"); await sleep(250);
check('我的视图可切换', await ev("document.getElementById('view-mine').classList.contains('active')"), true);

// 彩种切换
await ev("document.querySelector('.gbtn[data-game=\"dlt\"]').click()"); await sleep(600);
check('切到大乐透后号码球数', await ev("(function(){document.querySelector('.tab[data-view=\"home\"]').click();return document.querySelectorAll('#latestBox .ball').length})()"), v => v === 7);
check('切换后无 JS 错误', errors.length, 0);

console.log('=== CDP 真实浏览器验证 ===');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  [${r.val}]`);
if (errors.length) { console.log('\n=== JS 错误 ==='); errors.forEach(e => console.log(e.slice(0, 300))); }
const failed = results.filter(r => !r.ok);
console.log(`\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`);
ws.close();
process.exit(failed.length ? 1 : 0);
