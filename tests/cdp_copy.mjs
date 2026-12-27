// 模拟选号「复制」按钮真实浏览器验证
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
await ev("localStorage.removeItem('lottery_web_sim_v1')");
await cmd('Page.reload'); await sleep(2200);
await ev("document.querySelector('.gbtn[data-game=\"ssq\"]').click()"); await sleep(500);
await ev("document.querySelector('.tab[data-view=\"chart\"]').click()"); await sleep(400);
// 拦截剪贴板写入，捕获实际传给剪贴板的文本
await ev("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: function(t){ window.__copied = t; return Promise.resolve(); } } })");

check('每组都有复制按钮', await ev("document.querySelectorAll('#simSummary [data-simcopy]').length"), 5);
check('无号码时复制按钮禁用', await ev("document.querySelector('#simSummary [data-simcopy=\"0\"]').disabled"), true);
await ev("[1,5,3].forEach(function(n){document.querySelector('#chartTable tr.sim-row .sim-num[data-area=\"0\"][data-num=\"'+n+'\"]').click()}); document.querySelector('#chartTable tr.sim-row .sim-num[data-area=\"1\"][data-num=\"5\"]').click()");
await sleep(400);
check('选中号码后复制按钮可用', await ev("!document.querySelector('#simSummary [data-simcopy=\"0\"]').disabled"), true);
check('其他模拟组仍禁用', await ev("document.querySelector('#simSummary [data-simcopy=\"1\"]').disabled"), true);
await ev("document.querySelector('#simSummary [data-simcopy=\"0\"]').click()"); await sleep(200);
check('复制文本按升序且主后区用 + 分隔', await ev("window.__copied"), '01 03 05 + 05');
check('按钮反馈「已复制」', await ev("document.querySelector('#simSummary [data-simcopy=\"0\"]').textContent"), '已复制');
check('点复制不会打开详情弹窗', await ev("getComputedStyle(document.getElementById('detailModal')).display"), 'none');
await sleep(1300);
check('按钮文字恢复「复制」', await ev("document.querySelector('#simSummary [data-simcopy=\"0\"]').textContent"), '复制');

// 大乐透：前区 2 个 + 后区 2 个
await ev("document.querySelector('.gbtn[data-game=\"dlt\"]').click()"); await sleep(500);
await ev("[7,2].forEach(function(n){document.querySelector('#chartTable tr.sim-row .sim-num[data-area=\"0\"][data-num=\"'+n+'\"]').click()}); [9,3].forEach(function(n){document.querySelector('#chartTable tr.sim-row .sim-num[data-area=\"1\"][data-num=\"'+n+'\"]').click()})");
await sleep(400);
await ev("document.querySelector('#simSummary [data-simcopy=\"0\"]').click()"); await sleep(200);
check('大乐透复制文本 02 07 + 03 09', await ev("window.__copied"), '02 07 + 03 09');

console.log('JS 错误数:', errors.length);
if (errors.length) { console.log(errors.join('\n')); process.exitCode = 1; }
ws.close();
