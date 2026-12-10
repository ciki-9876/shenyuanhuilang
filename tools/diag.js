/* 难度诊断：每幕每场战斗的承伤来源（小怪 / 精英 / 首领 / 持续伤害 / 深渊阴影）、阵亡位置、道具数。
 * 用法：node tools/diag.js [局数=16] [角色等级=35] [水平=0.5]      TEAM=1 带 3 名队友
 * 这是给调数值用的诊断，不参与游戏本身；改完数值先跑它，再看 tools/economy.js。 */
'use strict';
const { playRun, freshSave } = require('./sim.js');
const G = globalThis.G;
const N = +process.argv[2] || 16, LV = +process.argv[3] || 35, SK = +process.argv[4] || 0.5;
const rows = [];
for (let i = 0; i < N; i++) rows.push(playRun(freshSave('erin', LV), G.CFG.SEED + i * 7919, SK));
const mean = f => rows.reduce((s, r) => s + f(r), 0) / rows.length;
const d = {};
for (const r of rows) if (r.death) d[r.death + '@' + r.act] = (d[r.death + '@' + r.act] || 0) + 1;
const per = a => {
  const rs = rows.filter(r => r.log.battlesByAct[a] > 0);
  return rs.length ? [rs.reduce((s, r) => s + r.log.taken[a] / r.log.battlesByAct[a], 0) / rs.length, rs.reduce((s, r) => s + r.log.ring[a] / r.log.battlesByAct[a], 0) / rs.length, rs.reduce((s, r) => s + r.log.timeByAct[a] / r.log.battlesByAct[a], 0) / rs.length].map(Math.round) : [-1, -1, -1];
};
const by = a => {
  const rs = rows.filter(r => r.log.battlesByAct[a] > 0);
  return rs.length ? ['normal', 'elite', 'boss'].map(k => Math.round(rs.reduce((s, r) => s + r.log.by[a][k] / r.log.battlesByAct[a], 0) / rs.length)) : [-1, -1, -1];
};
const sd = a => {
  const rs = rows.filter(r => r.log.battlesByAct[a] > 0);
  return rs.length ? ['dot'].map(k => Math.round(rs.reduce((s, r) => s + r.log[k][a] / r.log.battlesByAct[a], 0) / rs.length)) : [-1];
};
console.log(`lv${LV} skill${SK} ${process.env.TEAM ? 'team' : 'solo'}: clear ${rows.filter(r => r.won).length}/${N}, avg act ${mean(r => r.act).toFixed(2)}, rooms ${mean(r => r.rooms).toFixed(1)}, pieces ${mean(r => r.build.total).toFixed(1)}, deaths ${JSON.stringify(d)}`);
console.log('  per act [monster dmg/battle, ring dmg/battle, sec/battle]:', [0, 1, 2].map(a => JSON.stringify(per(a))).join(' '));
console.log('  per act dmg/battle by [mobs, elites, boss]:', [0, 1, 2].map(a => JSON.stringify(by(a))).join(' '));
console.log('  per act dmg/battle [poison dots]:', [0, 1, 2].map(a => JSON.stringify(sd(a))).join(' '));
for (const a of [0, 1, 2]) {
  const bs = rows.reduce((x, r) => x.concat(r.log.boss.filter(b => b.act === a)), []);
  if (!bs.length) continue;
  const f = (list, k) => Math.round(list.reduce((s, b) => s + (typeof k === 'function' ? k(b) : b[k]), 0) / list.length);
  const line = (list, tag) => list.length ? `${tag} ${list.length} 场：用时 ${f(list, 't')}s，承伤 ${f(list, 'taken')}（首领 ${f(list, b => b.by.boss)}，阴影 ${f(list, 'ring')}），首领剩血 ${(f(list, 'bossHp') / 100).toFixed(0)}%，场上还剩 ${f(list, 'left')} 只` : `${tag} 0 场`;
  console.log(`  第 ${a + 1} 幕首领：` + line(bs.filter(b => b.won), '赢') + ' ｜ ' + line(bs.filter(b => !b.won), '输'));
}
