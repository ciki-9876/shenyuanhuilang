/* 数值循环报表：让机器人打多局，按幕统计「钱怎么来、怎么花」「强化道具从哪来、隔多久拿一件、套路搭不搭得满」。
 * 用法：node tools/economy.js [局数=40] [角色等级=40] [水平=0.9] [角色=erin]
 *   TEAM=1 带上 3 名 AI 队友；角色等级给高一点（默认 40）是为了让大多数局能打满三幕，看清后期。
 * 目标（第十一版批 3）：三幕打完队长 32–36 件道具（1.5 个技能套路），最长连续 2 间房必得一件，钱不会越攒越多。 */
'use strict';
const { playRun, freshSave } = require('./sim.js');

const RUNS = parseInt(process.argv[2] || '40', 10), LV = parseInt(process.argv[3] || '40', 10), SKILL = parseFloat(process.argv[4] || '0.9'), CHAR = process.argv[5] || 'erin';
const rows = [];
for (let i = 0; i < RUNS; i++) rows.push(playRun(freshSave(CHAR, LV), globalThis.G.CFG.SEED + i * 7919, SKILL));
const mean = (list, f) => list.length ? list.reduce((s, r) => s + f(r), 0) / list.length : 0;
const f1 = x => x.toFixed(1), f0 = x => x.toFixed(0);
const KINDS = ['battle', 'elite', 'boss', 'chest', 'rest', 'event'];
const SRC = ['start', 'boss', 'chest', 'play', 'rest', 'fortune', 'npc', 'shop', 'black', 'pity'];

console.log(`[${CHAR} ${LV} 级 · 水平 ${SKILL}${process.env.TEAM ? ' · 四人队' : ''}] ${RUNS} 局：通关 ${rows.filter(r => r.won).length} 局（${f0(rows.filter(r => r.won).length / RUNS * 100)}%），平均到达第 ${f1(mean(rows, r => r.act))} 幕，平均房间 ${f1(mean(rows, r => r.rooms))}`);
console.log('\n每幕（只算进入过这一幕的局）：');
for (let a = 0; a < 3; a++) {
  const rs = rows.filter(r => r.act > a || (r.won && r.act === 3)), A = r => r.log.act[a];
  if (!rs.length) continue;
  const inc = k => f0(mean(rs, r => A(r).income[k])), sp = k => f0(mean(rs, r => A(r).spend[k]));
  console.log(`  第 ${a + 1} 幕（${rs.length} 局）：房间 ${KINDS.map(k => k + ' ' + f1(mean(rs, r => A(r).rooms[k] || 0))).join(' / ')}`);
  console.log(`    收入：钱袋 ${inc('bags')}，玩法房 ${inc('play')}，奇遇 ${inc('npc')}，其他 ${inc('misc')}  ｜  支出：常规商人 ${sp('shop')}，黑市 ${sp('black')}，药剂 ${sp('potion')}，刷新货架 ${sp('reroll')}  ｜  章末剩 ${f0(mean(rs, r => A(r).endSoul))} 符石`);
  console.log(`    道具 ${f1(mean(rs, r => A(r).endPieces))} 件：${SRC.map(k => k + ' ' + f1(mean(rs, r => A(r).pieces[k]))).join('，')}`);
}

const full = rows.filter(r => r.won);
console.log(`\n打满三幕的 ${full.length} 局：`);
if (full.length) {
  const tot = full.map(r => r.build.total), gaps = full.reduce((a, r) => a.concat(r.log.gaps), []);
  console.log(`  队长道具总数：平均 ${f1(mean(full, r => r.build.total))}，最少 ${Math.min(...tot)}，最多 ${Math.max(...tot)}（目标 32–36）`);
  console.log(`  来源：${SRC.map(k => k + ' ' + f1(mean(full, r => r.log.act.reduce((n, a) => n + a.pieces[k], 0)))).join('，')}`);
  console.log(`  间隔：平均每隔 ${(gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(2)} 间房拿一件；最长连续没拿到的房间数 ${Math.max(...full.map(r => r.log.maxDry))}（目标 ≤ 2）；间隔分布 ${JSON.stringify(gaps.reduce((h, g) => { h[g] = (h[g] || 0) + 1; return h; }, {}))}`);
  console.log(`  套路：主技能 ${f1(mean(full, r => r.build.main ? r.build.main.kinds : 0))} 种 / ${f1(mean(full, r => r.build.main ? r.build.main.stacks : 0))} 层（有圣物 ${f0(mean(full, r => r.build.main && r.build.main.relic ? 100 : 0))}%），第二技能 ${f1(mean(full, r => r.build.second ? r.build.second.stacks : 0))} 层，其他技能 ${f1(mean(full, r => r.build.other))} 层，通用遗物 ${f1(mean(full, r => r.build.uni))} 件`);
  const full1 = full.filter(r => r.build.main && r.build.main.relic && r.build.main.kinds >= 10 && r.build.main.stacks >= 20).length;
  console.log(`  主技能整套（圣物 + 10 种 × 2 层 = 21 件）搭满的局：${full1} / ${full.length}；主技能 + 第二技能 ≥ 30 件的局：${full.filter(r => r.build.total >= 30).length} / ${full.length}`);
  console.log(`  钱：章末剩余符石 ${[0, 1, 2].map(a => f0(mean(full, r => r.log.act[a].endSoul))).join(' / ')}`);
  if (full[0].mates.length) console.log(`  队友（每人）：圣物 ${f1(mean(full, r => r.mates.reduce((n, m) => n + m.relics, 0) / r.mates.length))} + 遗物 ${f1(mean(full, r => r.mates.reduce((n, m) => n + m.items, 0) / r.mates.length))}，剩余符石 ${f0(mean(full, r => r.mates.reduce((n, m) => n + m.soul, 0) / r.mates.length))}，保底 ${f1(mean(full, r => r.mates.reduce((n, m) => n + (r.log.gifts[m.charId] || 0), 0) / r.mates.length))} 次`);
}
const allGaps = rows.reduce((a, r) => a.concat(r.log.gaps), []);
console.log(`\n全部 ${RUNS} 局：最长连续没拿到的房间数 ${Math.max(...rows.map(r => r.log.maxDry))}；队长道具平均 ${f1(mean(rows, r => r.build.total))} 件`);
