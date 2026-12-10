/* 解密（事件房）的逻辑自测（Node）：五种谜题、完成度量化、结算、失误扣钱、空格互动、确定性、AI 能解。
 * 用法：node tools/puzzletest.js */
'use strict';
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'vendor', 'yuka-goal.js'));
for (const f of ['data', 'util', 'stats', 'meta', 'run', 'logic', 'ai', 'bot', 'minigame', 'traps', 'puzzles']) require(path.join(__dirname, '..', 'js', f + '.js'));
const G = globalThis.G, DT = 1 / 60, CFG = G.CFG, P = G.PUZZLES;
const mem = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
function fresh(team) { const s = G.Meta.newSave(); G.Meta.load(mem()); G.Meta.save = s; for (const id of Object.keys(s.chars)) { s.chars[id].owned = true; s.chars[id].lv = 17; } if (team) s.team = Object.keys(s.chars).filter(id => id !== s.active).slice(0, 3); return s; }
function room(variant, seed, team, act) { const run = G.Run.create(fresh(team), 'erin', 11); run.act = act || 0; const S = G.createRoom(run, 'puzzle', { seed: seed || 50, act: act || 0, variant }); return { run, S, st: S.heroes[0].station }; }
const idle = () => ({ aim: null, move: null, fire: false, alt: false, skills: [], ult: false });
/** 推进 sec 秒：ai 为 true 时让机器人解，false 时队长站着不动。 */
function play(S, sec, ai) { const inp = idle(); for (let t = 0; t < sec && !S.room.over; t += DT) { if (ai) for (const h of S.heroes) h.ai = (S, o, h) => { o.move = null; P.ai(S, o, h); }, S.heroes.forEach(h => h.ai(S, h.isLeader ? inp : h.inp, h)); G.step(S, inp, DT); S.fx.length = 0; } return S; }
let failed = 0;
function ok(name, cond, detail) { if (!cond) failed++; console.log((cond ? '  通过  ' : '  失败  ') + name + (detail ? '  —  ' + detail : '')); }
const near = (a, b, e) => Math.abs(a - b) <= (e || 1e-6);

console.log('一、五种谜题');
ok('正好五种，名字各不相同', P.list.length === 5 && new Set(P.list.map(v => P[v].name)).size === 5, P.list.map(v => P[v].name).join('、'));

console.log('二、机器人能解：解完时完成度 100%，全员解完提前结束');
for (const v of P.list) {
  const { S } = room(v, 60), R = play(S, 50, true).room, m = R.res.members[0];
  ok(`${P[v].name}：机器人解完`, m.prog === 1 && m.frag === CFG.PUZ_FRAG_MAX && m.tier === 2 && R.t < CFG.PUZ_TIME, `用时 ${R.t.toFixed(1)}s，完成度 ${(m.prog * 100).toFixed(0)}%，符石 ${m.soul}，碎片 ${m.frag}`);
}

console.log('三、完成度是分阶段量化的');
{
  const a = room('runes').st; a.round = 1; a.phase = 'input'; a.step = 2; a.seq = [0, 1, 2, 3];
  ok('符文踏板：过了 1 轮、当前轮走到第 2/4 步 → 50%', near(P.runes.progress(a), 0.5), (P.runes.progress(a) * 100).toFixed(0) + '%');
  const b = room('sokoban').st; b.blocks[0].i = b.blocks[0].ti; b.blocks[0].j = b.blocks[0].tj; b.blocks[1].i = b.blocks[1].ti; b.blocks[1].j = b.blocks[1].tj;
  ok('推石归位：归位 2/3 块 → 67%', near(P.sokoban.progress(b), 2 / 3), (P.sokoban.progress(b) * 100).toFixed(0) + '%');
  const c = room('pairs').st; for (let k = 0; k < 6; k++) c.cards[k].ok = 1;
  ok('翻牌配对：配成 3/6 对 → 50%', near(P.pairs.progress(c), 0.5), (P.pairs.progress(c) * 100).toFixed(0) + '%');
  const { S: Sd, st: d } = room('mirror');
  const stages = [0, 1, 2].map(k => { const m = d.mirrors[k]; m.rot = m.want; P.mirror.trace(Sd, d); return P.mirror.progress(d); });
  ok('折光引线：镜子一面一面转对 → 33% / 67% / 100%', near(stages[0], 1 / 3) && near(stages[1], 2 / 3) && stages[2] === 1 && d.crystal.lit === 1, stages.map(x => (x * 100).toFixed(0) + '%').join(' → '));
  const e = room('lamps').st; e.lamps.forEach((l, k) => { l.on = k < 6 ? 1 : 0; }); P.lamps.sync(e);
  ok('点灯锁阵：亮 6/9 盏 → 67%', near(P.lamps.progress(e), 2 / 3), (P.lamps.progress(e) * 100).toFixed(0) + '%');
}
{
  const { run, S } = room('sokoban', 61), st = S.heroes[0].station;
  st.blocks.forEach(b => { b.i = b.ti; b.j = b.tj; });
  play(S, 1.2, false);
  const m = S.room.res.members[0], soul0 = run.soul, offers = G.roomApply(run, S);
  ok('完成度 100% → 8 片碎片、精英三选一，用时越短奖励系数越高', m.frag === 8 && m.tier === 2 && m.mul > 1 && m.mul <= 1 + CFG.PUZ_TIME_BONUS && m.soul === Math.round(CFG.PUZ_SOUL * m.mul) + CFG.PUZ_BASE_SOUL - m.loss && offers.length === 1 && offers[0].type === 'item' && run.soul === soul0 + m.soul, `用到 ${m.time} 秒 → 系数 ×${m.mul}，符石 ${m.soul}，碎片 ${m.frag}`);
  const z = room('pairs', 62); z.st.cards.slice(0, 6).forEach(c => { c.ok = 1; });
  play(z.S, 46, false);                                             // 没解完：到 45 秒才结算
  const mz = z.S.room.res.members[0];
  ok('完成度 50% → 4 片碎片、普通三选一', mz.prog === 0.5 && mz.frag === 4 && mz.tier === 1 && mz.soul === CFG.PUZ_SOUL / 2 + CFG.PUZ_BASE_SOUL, `符石 ${mz.soul}，碎片 ${mz.frag}`);
  const y = room('mirror', 63); play(y.S, 46, false);
  const my = y.S.room.res.members[0];
  ok('完成度 0% → 只有保底 20 符石，没有三选一', my.prog === 0 && my.frag === 0 && my.tier === 0 && my.soul === CFG.PUZ_BASE_SOUL, `符石 ${my.soul}`);
  ok('解密不扣生命', my.hp === Math.round(y.S.heroes[0].maxHp));
}

console.log('四、失误扣钱');
{
  const { S, st } = room('runes', 64);
  while (st.phase !== 'input') { G.step(S, idle(), DT); S.fx.length = 0; }
  const wrong = st.pads.find(p => p.idx !== st.seq[0]), h = S.heroes[0];
  h.x = wrong.x; h.d = wrong.d; G.step(S, idle(), DT);
  ok('符文踏板：踩错一块 → 扣 5 符石，这一轮重来', st.loss === CFG.PUZ_PEN.runes && st.phase === 'fail', `损失 ${st.loss}`);
}
{
  const { S, st } = room('sokoban', 65), b = st.blocks[0], h = S.heroes[0];
  const corner = [[0, 0], [4, 0], [0, 4], [4, 4]].find(c => !(c[0] === b.ti && c[1] === b.tj));
  h.x = -9; h.d = 5; b.i = corner[0]; b.j = corner[1];
  play(S, 0.3, false);
  const mid = st.loss;
  play(S, 1.5, false);
  ok('推石归位：推进死角 → 1.2 秒后退回起点并扣 5 符石', mid === 0 && st.loss === CFG.PUZ_PEN.sokoban && b.i === b.si && b.j === b.sj, `损失 ${st.loss}，石块回到 ${b.i},${b.j}`);
}
{
  const { S, st } = room('pairs', 66), a = st.cards[0], b = st.cards.find(c => c.sym !== a.sym);
  P.pairs.flip(S, st, a); P.pairs.flip(S, st, b);
  const open = st.open.length; play(S, 0.9, false);
  ok('翻牌配对：两张不一样 → 扣 3 符石，0.7 秒后翻回去', st.loss === CFG.PUZ_PEN.pairs && open === 2 && !a.face && !b.face && !a.ok, `损失 ${st.loss}`);
}
{
  const { S, st } = room('mirror', 67), m = st.mirrors[0], r0 = m.rot;
  P.mirror.turn(S, st, m);
  ok('折光引线：转一面镜子 → 扣 2 符石，朝向翻转', st.loss === CFG.PUZ_PEN.mirror && m.rot === 1 - r0, `损失 ${st.loss}`);
}
{
  const { S, st } = room('lamps', 68), h = S.heroes[0], l = st.lamps.find(l => !st.sol.includes(l.idx));
  h.x = l.x; h.d = l.d; G.step(S, idle(), DT);
  ok('点灯锁阵：踩一盏不是解法的灯 → 扣 4 符石', st.loss === CFG.PUZ_PEN.lamps, `损失 ${st.loss}`);
}

console.log('五、空格互动');
{
  const { S, st } = room('pairs', 69), h = S.heroes[0], c = st.cards[5];
  h.x = c.x; h.d = c.d;                                             // 站在这张牌上（离它最近）
  const pr = P.prompt(S);
  ok('翻牌：站在牌旁边有「翻开」提示，按空格翻开', pr && pr.label === '翻开' && P.use(S) === true && c.face === 1, pr ? pr.label : '无提示');
  const m = room('mirror', 70), h2 = m.S.heroes[0], mm = m.st.mirrors[1], r0 = mm.rot;
  h2.x = mm.x + 1.0; h2.d = mm.d;
  const pr2 = P.prompt(m.S);
  ok('折光：站在镜子旁边有「转动」提示，按空格转动', pr2 && pr2.label === '转动' && P.use(m.S) === true && mm.rot === 1 - r0, pr2 ? pr2.label : '无提示');
  const far = room('pairs', 71); far.S.heroes[0].x = -15; far.S.heroes[0].d = 3;
  ok('离得远时按空格没反应', P.prompt(far.S) === null && P.use(far.S) === false);
}

console.log('六、确定性：同一个种子两次结果完全一样');
for (const v of P.list) {
  const a = play(room(v, 77, true).S, 50, true).room.res.members, b = play(room(v, 77, true).S, 50, true).room.res.members;
  ok(`${P[v].name}：两次一样`, JSON.stringify(a) === JSON.stringify(b), `完成度 ${a.map(m => (m.prog * 100).toFixed(0) + '%').join('/')}`);
}

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
