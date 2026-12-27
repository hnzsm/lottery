// 诊断：手机窄屏下各视图关键元素是否溢出/挤压
const sleep = ms => new Promise(r => setTimeout(r, ms));
let t = await (await fetch('http://localhost:9222/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const p = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && p.has(m.id)) { p.get(m.id)(m); p.delete(m.id); } };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; p.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result?.result?.value ?? r.result?.exceptionDetails?.text; };
await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Page.navigate', { url: 'http://localhost:8123/' }); await sleep(1600);

// 手机 390 宽
await cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await sleep(300);
const probe = async (label, sel) => {
  const r = await ev(`(function(){var e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'none';var r=e.getBoundingClientRect();var par=e.parentElement.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),right:Math.round(r.right),parentRight:Math.round(par.right),overflow:r.right>par.right+1,scrollW:e.scrollWidth,clientW:e.clientWidth,innerOverflow:e.scrollWidth>e.clientWidth+1}})()`);
  console.log(label, JSON.stringify(r));
};

// 首页最新开奖
console.log('\n=== 手机 390x844 ===');
await probe('首页最新开奖行', '#latestBox');
await probe('首页快捷按钮', '.quick');

// 查历史 - 历史一等奖列表（关键！期号+7球+按钮）
await ev("document.querySelector('.tab[data-view=\"check\"]').click()"); await sleep(200);
await probe('一等奖列表首行', '#firstPrizeList .fp-row');
await probe('  期号列', '#firstPrizeList .fp-meta');
await probe('  号码区', '#firstPrizeList .fp-nums');
await probe('  查询按钮', '#firstPrizeList .fp-check');
// 号码球是否换行
console.log('号码球行数:', await ev("(function(){var b=document.querySelectorAll('#firstPrizeList .fp-row:first-child .fp-nums .ball');var tops={};for(var i=0;i<b.length;i++){var t=Math.round(b[i].getBoundingClientRect().top);tops[t]=1}return Object.keys(tops).length})()"));
await probe('查询输入框区', '#checkMain');

// 选号页
await ev("document.querySelector('.tab[data-view=\"pick\"]').click()"); await sleep(200);
await probe('选号 chip区', '#oeChips');
await probe('三分区行', '#zoneRow');
await probe('表单grid', '.grid2');
await ev("document.getElementById('genBtn').click()"); await sleep(300);
await probe('生成结果一行', '#resultList .set-item');
console.log('结果球是否换行行数:', await ev("(function(){var e=document.querySelector('#resultList .set-nums');if(!e)return 'none';var b=e.querySelectorAll('.ball'),tops={};for(var i=0;i<b.length;i++)tops[Math.round(b[i].getBoundingClientRect().top)]=1;return Object.keys(tops).length})()"));

// 弹窗详情
await ev("document.querySelector('.tab[data-view=\"check\"]').click()"); await sleep(150);
await ev("document.querySelector('#firstPrizeList [data-fp]').click()"); await sleep(200);
await probe('详情弹窗', '#detailModal .dialog');
await probe('弹窗号码区', '#detailBody .set-nums');
await probe('弹窗导航条', '.detail-nav');
ws.close();
