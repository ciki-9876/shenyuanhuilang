/* 陷阱躲避（事件房）的逻辑自测（Node）：五种机关、结算、碰撞惩罚、出局、确定性。
 * 用法：node tools/trapstest.js */
'use strict';
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'vendor', 'yuka-goal.js'));
for (const f of ['data', 'util', 'stats', 'meta', 'run', 'logic', 'ai', 'bot', 'minigame', 'traps', 'puzzles']) require(path.join(__dirname, '..', 'js', f + '.js'));
const G = globalThis.G, DT = 1 / 60, CFG = G.CFG, T = G.TRAPS;
const mem = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
function fresh(team) { const s = G.Meta.newSave(); G.Meta.load(mem()); G.Meta.save = s; for (const id of Object.keys(s.chars)) { s.chars[id].owned = true; s.chars[id].lv = 17; } if (team) s.team = Object.keys(s.chars).filter(id => id !== s.active).slice(0, 3); return s; }
function room(variant, seed, team, act) { const run = G.Run.create(fresh(team), 'erin', 11); run.act = act || 0; const S = G.createRoom(run, 'trap', { seed: seed || 50, act: act || 0, variant }); S.heroes.forEach(h => { h.ai = T.ai; }); return { run, S }; }
const idle = () => ({ aim: null, move: null, fire: false, alt: false, skills: [], ult: false });
function play(S, sec) { const inp = idle(); for (let t = 0; t < sec && !S.room.over; t += DT) { for (const h of S.heroes) h.ai(S, h.isLeader ? inp : h.inp, h); G.step(S, inp, DT); S.fx.length = 0; } return S; }
let failed = 0;
function ok(name, cond, detail) { if (!cond) failed++; console.log((cond ? '  通过  ' : '  失败  ') + name + (detail ? '  —  ' + detail : '')); }

console.log('一、五种陷阱');
ok('正好五种，名字各不相同', T.list.length === 5 && new Set(T.list.map(v => T[v].name)).size === 5, T.list.map(v => T[v].name).join('、'));

console.log('二、整间跑完：40 秒结束，每人按自己的存活时长结算');
for (const v of T.list) {
  const { S } = room(v, 60, true), R = play(S, 60).room, res = R.res;
  const okEnd = R.over && Math.abs(R.t - CFG.TRAP_TIME) < 0.05;
  const times = res.members.map(m => m.time), souls = res.members.map(m => m.soul), frags = res.members.map(m => m.frag);
  const hits = res.members.map(m => m.hits);
  ok(`${T[v].name}：到点结束，存活时长不超过 40 秒`, okEnd && times.every(t => t <= CFG.TRAP_TIME + 1e-6), `用时 ${R.t.toFixed(1)}s，存活 ${times.map(t => t.toFixed(0)).join('/')}s，挨打 ${hits.join('/')} 次，符石 ${souls.join('/')}，碎片 ${frags.join('/')}`);
  ok(`${T[v].name}：活满的人拿满 8 片碎片`, res.members.every(m => (m.time >= CFG.TRAP_TIME - 0.05) === (m.frag === CFG.TRAP_FRAG_TIER2)), res.members.map(m => `${m.time.toFixed(0)}s→${m.frag}片`).join('，'));
}

console.log('三、碰到机关：扣生命、扣已攒的符石、弹开并减速，有无敌帧');
{
  const { S } = room('boulder', 71), R = S.room;
  play(S, 6);
  let rock = null;
  for (let i = 0; i < 600 && !rock; i++) { G.step(S, idle(), DT); S.fx.length = 0; rock = R.rocks.find(p => p.st === 'roll' && !p.horiz && p.d > 20); }
  const h = S.heroes[0], hp0 = h.hp, soul0 = h.stat.soul;
  h.ai = null; h.x = rock.x; h.d = rock.d - 4; h.invT = 0;
  let px = h.x, pd = h.d, moved = 0;
  for (let i = 0; i < 90 && h.stat.hits === 0; i++) { px = h.x; pd = h.d; G.step(S, idle(), DT); S.fx.length = 0; if (h.stat.hits) moved = Math.hypot(h.x - px, h.d - pd); }
  ok('被打中：生命减少', h.stat.hits === 1 && h.hp < hp0, `生命 ${Math.round(hp0)} → ${Math.round(h.hp)}`);
  ok('被打中：扣掉已攒符石的一成', h.stat.soulLoss === Math.floor(soul0 * CFG.TRAP_SOUL_LOSS) && h.stat.soul < soul0, `符石 ${soul0.toFixed(0)} → ${h.stat.soul.toFixed(0)}`);
  ok('被打中：被弹开、减速、进入无敌帧', moved > 1.5 && moved < 3 && h.slow > 0 && h.invT > 0, `弹开 ${moved.toFixed(1)} 米，减速 ${h.slow}，无敌 ${h.invT.toFixed(2)}s`);
  const hp1 = h.hp;
  for (let i = 0; i < 20; i++) { G.step(S, idle(), DT); S.fx.length = 0; }
  ok('无敌帧内不会连续挨打', h.stat.hits === 1 && h.hp === hp1);
}

console.log('四、出局：生命归零后这一间不再动，结束后以 25% 生命起身');
{
  const { run, S } = room('fog', 72, false), R = S.room, h = S.heroes[0];
  h.ai = null; h.hp = 1; h.x = R.fogs[0].x; h.d = R.fogs[0].d;
  for (let i = 0; i < 60 * 12 && h.alive; i++) { G.step(S, idle(), DT); S.fx.length = 0; }
  ok('站在毒雾里会出局', !h.alive && h.stat.out && h.hp === 0, `出局于 ${h.stat.time.toFixed(1)}s`);
  const x = h.x;
  for (let i = 0; i < 120; i++) { G.step(S, idle(), DT); S.fx.length = 0; }
  ok('出局后不再移动、不再挨打', h.x === x && h.stat.hits === 0);
  for (let i = 0; i < 60 * 40 && !R.over; i++) { G.step(S, idle(), DT); S.fx.length = 0; }
  const m = R.res.members[0], soul0 = run.soul;
  ok('出局的人存活时长更短、拿得少', m.time < CFG.TRAP_TIME && m.frag < CFG.TRAP_FRAG_TIER2 && m.soul < CFG.TRAP_SOUL * (1 + 0.6 * R.act) * CFG.TRAP_TIME, `存活 ${m.time.toFixed(1)}s，符石 ${m.soul}，碎片 ${m.frag}`);
  ok('结算时以 25% 生命起身', m.hp === Math.round(h.maxHp * CFG.TRAP_REVIVE));
  const offers = G.roomApply(run, S);
  ok('写回这一局：符石到账、生命写回', run.soul === soul0 + m.soul && run.hp === m.hp, `符石 ${soul0} → ${run.soul}`);
  ok('碎片不够不发三选一；发的时候带 type=item', offers.length === (m.tier > 0 ? 1 : 0) && offers.every(o => o.type === 'item'));
}

console.log('五、确定性：同一个种子两次结果完全一样');
for (const v of T.list) {
  const a = play(room(v, 77, true).S, 60).room.res.members, b = play(room(v, 77, true).S, 60).room.res.members;
  ok(`${T[v].name}：两次一样`, JSON.stringify(a) === JSON.stringify(b), `挨打 ${a.map(m => m.hits).join('/')}`);
}

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
