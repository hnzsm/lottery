// 走势图 tab 的真实浏览器回归验证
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
await ev("localStorage.removeItem('lottery_web_sim_v1')");   // 清掉上次运行残留
await cmd('Page.reload'); await sleep(2200);
await ev("document.querySelector('.gbtn[data-game=\"ssq\"]').click()"); await sleep(500);

// 用原始数据独立算一个遗漏值，验证表格口径
const raw = await (await fetch('http://localhost:8123/data/ssq_history.json')).json();
const list = raw.list, latest = list[list.length - 1], prev = list[list.length - 2];
const omitNum = prev.red.find(x => !latest.red.includes(x));

check('tab 数量为 5', await ev("document.querySelectorAll('.tab').length"), 5);
await ev("document.querySelector('.tab[data-view=\"chart\"]').click()"); await sleep(400);
check('走势图视图激活', await ev("document.getElementById('view-chart').classList.contains('active')"), true);
check('表格已渲染', await ev("document.querySelectorAll('#chartTable table.chart-table').length"), 1);
check('表头列数 33+16+1', await ev("document.querySelectorAll('#chartTable thead .cn-row th').length"), 50);
check('默认 30 行', await ev("document.querySelectorAll('#chartTable tbody tr.draw-row').length"), 30);
check('命中格 30*7', await ev("document.querySelectorAll('#chartTable tbody td.hit').length"), 210);
check('统计行 4 行', await ev("document.querySelectorAll('#chartTable tfoot tr').length"), 4);

// 走势统计板块（与走势图共用当前期数）
check('走势统计 6 个板块', await ev("document.querySelectorAll('#chartStats .stat-block').length"), 6);
check('走势统计 6 个 SVG', await ev("document.querySelectorAll('#chartStats svg').length"), 6);
check('走势统计标题含期数', await ev("document.getElementById('chartStatMeta').textContent"), v => v.indexOf('最近 50 期') >= 0);
check('统计默认50期高亮', await ev("document.querySelector('#chartStatPeriods button.on').dataset.n"), '50');
await ev("document.querySelector('#chartStatPeriods button[data-n=\"100\"]').click()"); await sleep(300);
check('统计切到100期', await ev("document.getElementById('chartStatMeta').textContent"), v => v.indexOf('最近 100 期') >= 0);
check('统计100期按钮高亮', await ev("document.querySelector('#chartStatPeriods button.on').dataset.n"), '100');
await ev("document.querySelector('#chartStatPeriods button[data-n=\"50\"]').click()"); await sleep(300);
check('统计切回50期', await ev("document.getElementById('chartStatMeta').textContent"), v => v.indexOf('最近 50 期') >= 0);
check('走势统计含五类分布', await ev("Array.from(document.querySelectorAll('#chartStats .subtitle')).map(function(e){return e.textContent}).join('|')"), v => ['和值折线','和值分布','奇偶比分布','大小比分布','连号个数分布','三分区比分布'].every(function(k){return v.indexOf(k)>=0}));
check('和值折线末期为最新期', await ev("Array.from(document.querySelectorAll('#chartStats svg circle title')).pop().textContent"), v => v.indexOf(latest.issue) >= 0);
check('未选模拟一时无蓝色标记', await ev("document.querySelectorAll('#chartStats [fill=\"#2980b9\"]').length"), 0);
check('前区出现总次数合计', await ev("(function(){var a=document.querySelectorAll('#chartTable tfoot tr:first-child td.f'),s=0;for(var i=0;i<33;i++)s+=+a[i].textContent;return s})()"), 180);
check('后区出现总次数合计', await ev("(function(){var a=document.querySelectorAll('#chartTable tfoot tr:first-child td.f'),s=0;for(var i=33;i<a.length;i++)s+=+a[i].textContent;return s})()"), 30);
check('遗漏=1 的格与原始数据一致（号 ' + omitNum + '）', await ev("(function(){var td=Array.from(document.querySelectorAll('#chartTable tbody tr.draw-row')).pop().querySelectorAll('td');return td[" + (omitNum - 1) + "].textContent})()"), '1');
check('横向可滚动', await ev("(function(){var s=document.getElementById('chartScroll');return s.scrollWidth>s.clientWidth})()"), true);
check('默认滚到底部', await ev("(function(){var s=document.getElementById('chartScroll');return s.scrollTop>0 && s.scrollHeight-s.scrollTop-s.clientHeight<60})()"), true);

// 期数切换
await ev("document.querySelector('#chartPeriods button[data-n=\"100\"]').click()"); await sleep(400);
check('切到 100 期', await ev("document.querySelectorAll('#chartTable tbody tr.draw-row').length"), 100);
check('主表切期不影响统计', await ev("document.getElementById('chartStatMeta').textContent"), v => v.indexOf('最近 50 期') >= 0);
check('统计仍为6个板块', await ev("document.querySelectorAll('#chartStats .stat-block').length"), 6);
await ev("document.querySelector('#chartPeriods button[data-n=\"30\"]').click()"); await sleep(400);

// 标注开关 + 球样式
check('默认开启重号标注', await ev("document.querySelectorAll('#chartTable td.mr').length"), v => v > 0);
check('默认开启斜连号标注', await ev("document.querySelectorAll('#chartTable td.mn').length"), v => v > 0);
check('命中球是正圆', await ev("(function(){var r=document.querySelector('#chartTable td.hit .cb').getBoundingClientRect();return Math.abs(r.width-r.height)<1})()"), true);
check('重号为青绿(500 chartBall03)', await ev("getComputedStyle(document.querySelector('#chartTable td.mr .cb')).backgroundColor"), 'rgb(73, 148, 149)');
check('斜连号为橙(500 chartBall04)', await ev("getComputedStyle(document.querySelector('#chartTable td.mn:not(.mr):not(.mc) .cb')).backgroundColor"), 'rgb(255, 148, 0)');
check('连号为洋红(500 chartBall05)', await ev("getComputedStyle(document.querySelector('#chartTable td.mc:not(.mr) .cb')).backgroundColor"), 'rgb(255, 0, 255)');
check('三个勾默认都选中', await ev("document.querySelectorAll('#chartMarks input:checked').length"), 3);
// 取消全部标注 → 恢复普通红蓝球
for (const m of ['repeat', 'chain', 'neighbor']) {
  await ev("document.querySelector('#chartMarks input[data-mark=\"" + m + "\"]').click()");
}
await sleep(300);
check('取消后无任何标注', await ev("document.querySelectorAll('#chartTable td.mr,#chartTable td.mc,#chartTable td.mn').length"), 0);
check('前区球恢复红色', await ev("getComputedStyle(document.querySelector('#chartTable td.hm .cb')).backgroundColor"), 'rgb(231, 76, 60)');
check('后区球恢复蓝色', await ev("getComputedStyle(document.querySelector('#chartTable td.hb .cb')).backgroundColor"), 'rgb(41, 128, 185)');
for (const m of ['repeat', 'chain', 'neighbor']) {
  await ev("document.querySelector('#chartMarks input[data-mark=\"" + m + "\"]').click()");
}
await sleep(300);
check('恢复默认涂改', await ev("document.querySelectorAll('#chartTable td.mr').length"), v => v > 0);
check('涂改后仍 30 行', await ev("document.querySelectorAll('#chartTable tbody tr.draw-row').length"), 30);

// 切彩种
await ev("document.querySelector('.gbtn[data-game=\"dlt\"]').click()"); await sleep(500);
check('大乐透表头列数 35+12+1', await ev("document.querySelectorAll('#chartTable thead .cn-row th').length"), 48);
check('大乐透命中格 30*7', await ev("document.querySelectorAll('#chartTable tbody td.hit').length"), 210);
check('大乐透标题', await ev("document.getElementById('chartMeta').textContent"), v => v.indexOf('大乐透') >= 0);

// 模拟选号（切回双色球）
await ev("document.querySelector('.gbtn[data-game=\"ssq\"]').click()"); await sleep(400);
check('模拟选号 5 行', await ev("document.querySelectorAll('#chartTable tr.sim-row').length"), 5);
await ev("document.querySelector('#chartTable tr.sim-row .sim-num[data-area=\"0\"][data-num=\"3\"]').click()"); await sleep(300);
check('模拟一号已选中', await ev("document.querySelector('#chartTable tr.sim-row .sim-num[data-area=\"0\"][data-num=\"3\"]').classList.contains('on')"), true);
check('走势统计出现模拟一蓝色', await ev("document.querySelectorAll('#chartStats rect[fill=\"#2980b9\"],#chartStats circle[fill=\"#2980b9\"]').length"), v => v > 0);
check('走势统计图例已移除', await ev("document.querySelectorAll('#chartStats .stat-legend').length"), 0);
check('走势统计标题含模拟一', await ev("document.getElementById('chartStatMeta').textContent"), v => v.indexOf('含模拟一') >= 0);
check('模拟一蓝色落在奇偶比1:5', await ev("Array.from(document.querySelectorAll('#chartStats rect[fill=\"#2980b9\"] title')).map(function(e){return e.textContent}).join('|')"), v => v.indexOf('1:5') >= 0);
check('摘要显示已选数量', await ev("document.getElementById('simSummary').textContent"), v => v.indexOf('模拟一（1 红球+0 蓝球）') >= 0);
await ev("document.querySelector('#chartTable tr.sim-row .sim-num[data-area=\"1\"][data-num=\"5\"]').click()"); await sleep(300);
check('摘要含后区选择', await ev("document.getElementById('simSummary').textContent"), v => v.indexOf('模拟一（1 红球+1 蓝球）') >= 0);

// 模拟选号「查询历史中奖」链接：选满才可点，点击弹窗展示
check('模拟一未选满时按钮禁用', await ev("document.querySelector('#simSummary [data-simcheck=\"0\"]').disabled"), true);
await ev("[1,2,4,6,7].forEach(function(n){document.querySelector('#chartTable tr.sim-row .sim-num[data-area=\"0\"][data-num=\"'+n+'\"]').click()})"); await sleep(400);
check('模拟一选满后按钮可点', await ev("!document.querySelector('#simSummary [data-simcheck=\"0\"]').disabled"), true);
check('选满后五张柱状图均有蓝色', await ev("document.querySelectorAll('#chartStats rect[fill=\"#2980b9\"]').length"), 5);
check('其他组仍未选满且禁用', await ev("document.querySelector('#simSummary [data-simcheck=\"1\"]').disabled"), true);
await ev("document.querySelector('#simSummary [data-simcheck=\"0\"]').click()"); await sleep(300);
check('点击后弹窗打开', await ev("getComputedStyle(document.getElementById('detailModal')).display"), 'flex');
check('弹窗展示7个号码球', await ev("document.querySelectorAll('#detailBody .ball').length"), 7);
check('弹窗含中奖统计', await ev("document.getElementById('detailBody').textContent"), v => v.indexOf('比对 ') >= 0 && v.indexOf('中奖 ') >= 0);
check('模拟来源无上下期导航', await ev("document.querySelectorAll('#detailBody .detail-nav').length"), 0);
await ev("document.getElementById('detailClose').click()"); await sleep(200);
await ev("document.querySelector('#chartTable tr.sim-row .sim-num[data-area=\"0\"][data-num=\"1\"]').click()"); await sleep(300);
check('取消一球后按钮重新禁用', await ev("document.querySelector('#simSummary [data-simcheck=\"0\"]').disabled"), true);
await ev("document.querySelector('#chartTable tr.sim-row .sim-num[data-area=\"0\"][data-num=\"1\"]').click()"); await sleep(300);

// 刷新保持当前页 + 选号持久化
await cmd('Page.reload'); await sleep(2200);
check('刷新后仍在走势图页', await ev("document.getElementById('view-chart').classList.contains('active')"), true);
check('刷新后走势图已渲染', await ev("document.querySelectorAll('#chartTable tbody tr.draw-row').length"), 30);
check('刷新后模拟选号保留', await ev("document.querySelector('#chartTable tr.sim-row .sim-num[data-area=\"0\"][data-num=\"3\"]').classList.contains('on')"), true);

// 手机视口
await cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await sleep(400);
check('手机视口页面无横向溢出', await ev("document.documentElement.scrollWidth <= window.innerWidth"), true);
check('手机视口表格仍可横向滚', await ev("(function(){var s=document.getElementById('chartScroll');return s.scrollWidth>s.clientWidth})()"), true);
check('手机视口期号列固定', await ev("getComputedStyle(document.querySelector('#chartTable .ci')).position"), 'sticky');
check('手机视口走势统计单列', await ev("getComputedStyle(document.getElementById('chartStats')).gridTemplateColumns.split(' ').length"), 1);

check('无 JS 错误', errors.length, 0);
if (errors.length) console.log(errors.slice(0, 3).join('\n'));
ws.close();
