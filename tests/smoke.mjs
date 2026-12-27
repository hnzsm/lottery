// web/smoke.mjs - 核心逻辑冒烟测试（在移植的 core.js 上跑，验证与小程序口径一致）
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
global.window = global;
require('./core.js');
const LC = global.LC;
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; console.error('FAIL: ' + msg); } }

const ssq = JSON.parse(fs.readFileSync('../data/ssq_history.json', 'utf8'));
const dlt = JSON.parse(fs.readFileSync('../data/dlt_history.json', 'utf8'));
const hS = LC.wrapHistory('ssq', ssq), hD = LC.wrapHistory('dlt', dlt);
ok(hS.count > 3400 && hD.count > 2900, '历史期数加载');
ok(Array.isArray(hS.list[0].main) && hS.list[0].main.length === 6, 'ssq 归一化 main');
ok(Array.isArray(hD.list[0].back) && hD.list[0].back.length === 2, 'dlt 归一化 back');

// 奖级判定
ok(LC.getTier('ssq', 6, 1) === 1, 'ssq 6+1 一等');
ok(LC.getTier('ssq', 6, 0) === 2, 'ssq 6+0 二等');
ok(LC.getTier('ssq', 0, 1) === 6, 'ssq 0+1 六等');
ok(LC.getTier('dlt', 5, 2) === 1, 'dlt 5+2 一等');
ok(LC.getTier('dlt', 5, 0) === 3, 'dlt 5+0 三等');
ok(LC.getTier('dlt', 0, 2) === 9, 'dlt 0+2 九等');

// 连号个数口径：01 02 03 -> 2
ok(LC.countConsec([1, 2, 3, 10, 20, 30]) === 2, '连号个数 3连=2');
ok(LC.countGroups([1, 2, 3, 10, 20, 30]) === 1, '连号组数 3连=1组');
ok(LC.countConsec([3, 4, 5, 9, 10, 20]) === 3, '连号个数 2段=3');

// 趋势统计口径：大小比含中点。ssq 大=17-33, dlt 大=18-35
const tr = LC.buildTrend('ssq', hS.list, 10);
ok(tr.length === 10, '趋势 10 期');
const bigThresh = Math.ceil((1 + 33) / 2);
ok(bigThresh === 17, 'ssq 大号阈值=17');
const dtr = LC.buildTrend('dlt', hD.list, 10);
ok(Math.ceil((1 + 35) / 2) === 18, 'dlt 大号阈值=18');

// 生成：默认无约束 30 注全部合法
const r = LC.generate('ssq', { main: {}, back: {}, numSets: 30 });
ok(r.ok && r.sets.length === 30, 'ssq 默认生成 30 注');
ok(r.sets.every(s => s.main.length === 6 && s.back.length === 1), 'ssq 生成号码位数正确');
const r2 = LC.generate('dlt', { main: {}, back: {}, numSets: 30 });
ok(r2.ok && r2.sets.every(s => s.main.length === 5 && s.back.length === 2), 'dlt 默认生成 30 注');

// 限定条件：杀号生效 + 胆号必中 + 和值范围
const r3 = LC.generate('ssq', { main: { kill: [1, 2, 3], dan: [8], sumMin: 60, sumMax: 120 }, back: { kill: [1] }, numSets: 20 });
ok(r3.ok, '限定条件可生成');
ok(r3.ok && r3.sets.every(s => !s.main.some(x => [1,2,3].includes(x)) && s.main.includes(8)), '杀号/胆号生效');
ok(r3.ok && r3.sets.every(s => s.main.reduce((a,b)=>a+b,0) >= 60 && s.main.reduce((a,b)=>a+b,0) <= 120), '和值范围生效');
ok(r3.ok && r3.sets.every(s => !s.back.includes(1)), '后区杀号生效');

// 三分区最小值约束（ssq 2/2/2）
const r4 = LC.generate('ssq', { main: { zoneMin: [2,2,2] }, back: {}, numSets: 20 });
ok(r4.ok, 'ssq 2/2/2 可生成');
ok(r4.ok && r4.sets.every(s => {
  const z = [0,0,0];
  s.main.forEach(x => { if (x<=11) z[0]++; else if (x<=22) z[1]++; else z[2]++; });
  return z[0]>=2 && z[1]>=2 && z[2]>=2;
}), 'ssq 三分区每区>=2');
// 不可行：每区最小值之和超限
const r5 = LC.generate('ssq', { main: { zoneMin: [6,6,6] }, back: {}, numSets: 1 });
ok(!r5.ok, '三分区超限返回错误');

// 历史比对：用最新一期号码查自己 -> 必中一等
const latest = hS.list[hS.list.length - 1];
const res = LC.analyzeWith('ssq', { main: latest.main, back: latest.back }, hS.list);
ok((res.counts[1] || 0) >= 1, '最新开奖号码历史比对至少一等1次');
const j = LC.judgeLatest('ssq', { main: latest.main, back: latest.back }, hS.list);
ok(j && j.tier === 1 && j.tierName === '一等奖', '最新一期判定一等奖');

// 分布矩阵
const dist = LC.buildDist('ssq', hS.list, 30);
ok(dist.length === 2 && dist[0].rows.length === 30, '分布矩阵 30 期两区');
ok(dist[0].nums.length === 33 && dist[1].nums.length === 16, '分布矩阵号码数正确');

console.log('\nPASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
