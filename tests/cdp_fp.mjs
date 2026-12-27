// 验证：查历史卡片下的「历史一等奖列表」，默认20条，查看更多+20
const sleep = ms => new Promise(r => setTimeout(r, ms));
let t = await (await fetch('http://localhost:9222/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const p = new Map(); const errors = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && p.has(m.id)) { p.get(m.id)(m); p.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + m.params.args.map(a => a.value || a.description).join(' '));
};
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; p.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __error: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Page.navigate', { url: 'http://localhost:8123/' }); await sleep(1800);
const results = [];
const check = (name, val, expect) => { const ok = typeof expect === 'function' ? expect(val) : val === expect; results.push({ name, ok, val: String(val).slice(0, 120) }); };

await ev("document.querySelector('.gbtn[data-game=\"ssq\"]').click()"); await sleep(400);
await ev("document.querySelector('.tab[data-view=\"check\"]').click()"); await sleep(300);
// 卡片存在且在查询卡片之后
check('历史一等奖卡片存在', await ev("!!document.getElementById('firstPrizeList')"), true);
check('位于查询卡片下方', await ev("(function(){var a=document.getElementById('checkResult'),b=document.getElementById('firstPrizeList');return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING?true:false})()"), true);
check('默认20条', await ev("document.querySelectorAll('#firstPrizeList .fp-row').length"), 20);
check('meta 显示共N期', await ev("document.getElementById('fpMeta').textContent"), v => /共 \d+ 期 · 显示最近 20 期/.test(v));
check('每行含期号', await ev("document.querySelector('#firstPrizeList .fp-meta').textContent"), v => /第 \d+ 期/.test(v));
check('每行含开奖球(7个)', await ev("document.querySelectorAll('#firstPrizeList .fp-row:first-child .ball').length"), 7);
check('每行带查询历史中奖按钮', await ev("document.querySelectorAll('#firstPrizeList [data-fp]').length"), 20);
check('最新一期在前', await ev("(function(){var rows=document.querySelectorAll('#firstPrizeList .fp-meta b');return rows[0].textContent > rows[1].textContent})()"), true);
check('查看更多按钮可见', await ev("getComputedStyle(document.getElementById('fpMore')).display !== 'none'"), true);
// 点查看更多
await ev("document.getElementById('fpMore').click()"); await sleep(200);
check('点后变40条', await ev("document.querySelectorAll('#firstPrizeList .fp-row').length"), 40);
await ev("document.getElementById('fpMore').click()"); await sleep(200);
check('再点变60条', await ev("document.querySelectorAll('#firstPrizeList .fp-row').length"), 60);
// 切彩种重置20
await ev("document.querySelector('.gbtn[data-game=\"dlt\"]').click()"); await sleep(500);
check('切大乐透重置20条', await ev("document.querySelectorAll('#firstPrizeList .fp-row').length"), 20);
check('大乐透每行7球', await ev("document.querySelectorAll('#firstPrizeList .fp-row:first-child .ball').length"), 7);
// 点第一行的「查询历史中奖」→ 弹窗展示该注号码的历史中奖统计
await ev("document.querySelector('.gbtn[data-game=\"ssq\"]').click()"); await sleep(400);
await ev("document.querySelector('#firstPrizeList [data-fp]').click()"); await sleep(300);
check('点击后弹窗打开', await ev("getComputedStyle(document.getElementById('detailModal')).display !== 'none'"), true);
check('弹窗含号码球(7个)', await ev("document.querySelectorAll('#detailBody .ball').length"), 7);
check('弹窗含比对期数', await ev("document.getElementById('detailBody').textContent"), v => /比对 \d+ 期 · 中奖 \d+ 期/.test(v));
check('弹窗号码与列表首期一致', await ev("(function(){var b=document.querySelectorAll('#detailBody .ball');var s='';for(var i=0;i<b.length;i++)s+=b[i].textContent;var fp=document.querySelectorAll('#firstPrizeList .fp-row:first-child .ball');var t='';for(var j=0;j<fp.length;j++)t+=fp[j].textContent;return s===t})()"), true);
// 上/下期导航
check('弹窗有上一期/下一期按钮', await ev("document.querySelectorAll('#detailBody [data-nav]').length"), 2);
check('首条时上一期禁用', await ev("document.querySelector('#detailBody [data-nav=\"-1\"]').disabled"), true);
check('首条时下一期可用', await ev("document.querySelector('#detailBody [data-nav=\"1\"]').disabled"), false);
const beforeIssue = await ev("document.querySelector('.detail-nav-issue').textContent");
await ev("document.querySelector('#detailBody [data-nav=\"1\"]').click()"); await sleep(250);
const afterIssue = await ev("document.querySelector('.detail-nav-issue').textContent");
check('点下一期切到不同期号', beforeIssue !== afterIssue, true);
check('切换后弹窗仍打开', await ev("getComputedStyle(document.getElementById('detailModal')).display !== 'none'"), true);
check('切换后上一期变为可用', await ev("document.querySelector('#detailBody [data-nav=\"-1\"]').disabled"), false);
await ev("document.querySelector('#detailBody [data-nav=\"-1\"]').click()"); await sleep(250);
check('点上一期回到原期号', await ev("document.querySelector('.detail-nav-issue').textContent"), beforeIssue);
// 关闭弹窗
await ev("document.getElementById('detailClose').click()"); await sleep(150);
check('弹窗可关闭', await ev("getComputedStyle(document.getElementById('detailModal')).display"), 'none');
check('无 JS 错误', errors.length, 0);

console.log('=== CDP 验证：历史一等奖列表 ===');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  [${r.val}]`);
if (errors.length) { console.log('\n=== JS 错误 ==='); errors.forEach(e => console.log(e.slice(0, 300))); }
const failed = results.filter(r => !r.ok);
console.log(`\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`);
ws.close();
process.exit(failed.length ? 1 : 0);
