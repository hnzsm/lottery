// 比值走势（奇偶比/大小比横版）真实浏览器验证
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errors = [];
let t = await (await fetch('http://localhost:9222/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map();
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value || a.description).join(' '));
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => {
  const r = await cmd('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
};
function check(name, got, want) {
  const ok = typeof want === 'function' ? want(got) : got === want;
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + ' -> ' + JSON.stringify(got));
  if (!ok) process.exitCode = 1;
}

await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Page.navigate', { url: 'http://localhost:8123/' });
await sleep(1500);
await ev("document.querySelector('.gbtn[data-game=\"ssq\"]').click()"); await sleep(500);
await ev("document.querySelector('.tab[data-view=\"chart\"]').click()"); await sleep(500);

const raw = await (await fetch('http://localhost:8123/data/ssq_history.json')).json();
const list = raw.list;
// 独立按原始红球计算最近 30 期 oe/bs（阈值 17，红球 6 个）
function vals(d) {
  const o = d.red.filter(x => x % 2 === 1).length;
  const big = d.red.filter(x => x >= 17).length;
  return { oe: o + ':' + (6 - o), bs: big + ':' + (6 - big) };
}
const last30 = list.slice(-30).map(vals);

check('比值走势嵌在走势统计卡片内', await ev("(function(){var a=document.querySelector('#chartStats').closest('.card'),b=document.getElementById('ratioCharts');return a.contains(b)})()"), true);
check('两个比值走势块', await ev("document.querySelectorAll('#ratioCharts .ratio-block').length"), 2);
check('标题含奇偶比/大小比', await ev("Array.from(document.querySelectorAll('#ratioCharts .subtitle')).map(function(e){return e.textContent}).join('|')"), v => v.indexOf('奇偶比走势') >= 0 && v.indexOf('大小比走势') >= 0);
check('摘要 30 期', await ev("document.getElementById('ratioMeta').textContent"), v => v.indexOf('双色球') >= 0 && v.indexOf('30 期') >= 0);
check('每块表头 31 列（比值+30期）', await ev("Array.from(document.querySelectorAll('#ratioCharts thead tr')).map(function(e){return e.children.length}).join(',')"), '31,31');
check('奇偶比 7 行 + 大小比 7 行', await ev("Array.from(document.querySelectorAll('#ratioCharts tbody')).map(function(e){return e.children.length}).join(',')"), '7,7');
check('每块 30 个命中格', await ev("Array.from(document.querySelectorAll('#ratioCharts tbody')).map(function(e){return e.querySelectorAll('td.hit').length}).join(',')"), '30,30');
check('每列恰好一个命中格', await ev("(function(){var t=document.querySelectorAll('#ratioCharts tbody')[0],ok=true;for(var c=0;c<30;c++){var n=0;t.querySelectorAll('tr').forEach(function(r){if(r.children[c+1].classList.contains('hit'))n++});if(n!==1)ok=false}return ok})()"), true);
check('折线点数=30', await ev("Array.from(document.querySelectorAll('#ratioCharts .ratio-lines')).map(function(e){return e.querySelectorAll('circle').length}).join(',')"), '30,30');
check('折线路径存在', await ev("Array.from(document.querySelectorAll('#ratioCharts .ratio-lines path')).map(function(e){return (e.getAttribute('d')||'').length}).join(',')"), v => v.split(',').every(function(x){return +x > 50}));

// 命中格文字与原始数据一致
for (const [bi, field] of [[0, 'oe'], [1, 'bs']]) {
  const got = await ev(`(function(){var t=document.querySelectorAll('#ratioCharts tbody')[${bi}],a=[];for(var c=0;c<30;c++)t.querySelectorAll('tr').forEach(function(r){if(r.children[c+1].classList.contains('hit'))a.push(r.children[c+1].textContent)});return a.join(',')})()`);
  const want = last30.map(d => d[field]).join(',');
  check((field === 'oe' ? '奇偶' : '大小') + '命中值逐期匹配原始数据', got, want);
}

// 遗漏值独立核对：取奇偶比第 0 行（0:6），非命中格应为距上次该值的期数
const cat = '0:6';
let last = null; const expect = [];
list.forEach((d, i) => {
  const v = vals(d).oe;
  if (i >= list.length - 30) expect.push(v === cat ? cat : String(last == null ? i + 1 : i - last));
  if (v === cat) last = i;
});
const got0 = await ev("(function(){var t=document.querySelectorAll('#ratioCharts tbody')[0];return Array.from(t.querySelectorAll('tr:first-child td')).map(function(e){return e.textContent}).join(',')})()");
check('0:6 行遗漏值逐期匹配原始数据', got0, expect.join(','));

// 切换期数联动
await ev("document.querySelector('#chartPeriods button[data-n=\"50\"]').click()"); await sleep(400);
check('切 50 期表头 51 列', await ev("document.querySelectorAll('#ratioCharts thead tr')[0].children.length"), 51);
check('切 50 期命中格 50', await ev("document.querySelectorAll('#ratioCharts tbody')[0].querySelectorAll('td.hit').length"), 50);
await ev("document.querySelector('#chartPeriods button[data-n=\"30\"]').click()"); await sleep(400);

// 大乐透：前区 5 个 → 6 行比值，阈值 18
await ev("document.querySelector('.gbtn[data-game=\"dlt\"]').click()"); await sleep(600);
check('大乐透奇偶 6 行', await ev("document.querySelectorAll('#ratioCharts tbody')[0].children.length"), 6);
check('大乐透摘要含大乐透', await ev("document.getElementById('ratioMeta').textContent"), v => v.indexOf('大乐透') >= 0);
const rawD = await (await fetch('http://localhost:8123/data/dlt_history.json')).json();
const dLast = rawD.list.slice(-30).map(d => {
  const o = d.front.filter(x => x % 2 === 1).length;
  const big = d.front.filter(x => x >= 18).length;
  return { oe: o + ':' + (5 - o), bs: big + ':' + (5 - big) };
});
const dGot = await ev("(function(){var t=document.querySelectorAll('#ratioCharts tbody')[0],a=[];for(var c=0;c<30;c++)t.querySelectorAll('tr').forEach(function(r){if(r.children[c+1].classList.contains('hit'))a.push(r.children[c+1].textContent)});return a.join(',')})()");
check('大乐透奇偶命中值匹配原始数据', dGot, dLast.map(d => d.oe).join(','));

console.log('JS 错误数:', errors.length);
if (errors.length) { console.log(errors.join('\n')); process.exitCode = 1; }
ws.close();
