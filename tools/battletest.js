/* 第十一版战斗房的逻辑自测（Node，不依赖浏览器）：波次与 10:1、倒计时、缩圈、阴影伤害、逃生门、钱袋、首领房、机器人逃生。
 * 用法：node tools/battletest.js */
'use strict';
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'vendor', 'yuka-goal.js'));
for (const f of ['data', 'util', 'stats', 'meta', 'run', 'logic', 'ai', 'bot', 'minigame', 'traps', 'puzzles']) require(path.join(__dirname, '..', 'js', f + '.js'));
const G = globalThis.G, DT = 1 / 60, CFG = G.CFG;
const mem = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
function fresh(team) { const s = G.Meta.newSave(); G.Meta.load(mem()); G.Meta.save = s; for (const id of Object.keys(s.chars)) { s.chars[id].owned = true; s.chars[id].lv = 17; } if (team) s.team = Object.keys(s.chars).filter(id => id !== s.active).slice(0, 3); return s; }
function battle(team, act, layer, type, seed) { const run = G.Run.create(fresh(team), 'erin', seed || 5); run.act = act; const spec = G.Run.spec(run, { type, layer }); return { run, spec, S: G.createBattle(run, spec, seed || 7) }; }
let failed = 0;
function ok(name, cond, detail) { if (!cond) failed++; console.log((cond ? '  通过  ' : '  失败  ') + name + (detail ? '  —  ' + detail : '')); }
const idle = () => ({ aim: null, move: null, fire: false, alt: false, skills: [], ult: false });
/** 不再刷怪的空房间：波次已结束，直接给一个指定状态的圈。 */
function quiet(S, ring) { S.spec = Object.assign({}, S.spec, { waves: 0, addWaves: 0 }); S.wave.i = 99; S.toSpawn = 0; S.elitesLeft = 0; S.enemies.length = 0; S.ring = ring; return S; }
const ring = (o) => Object.assign({ phase: 'shrink', t: 0, t0: 0, tick: CFG.RING_TICK, portal: true, cx: 0, cd: 16, r: 30, r0: 30, r1: 3.5, dur: 40 }, o || {});

console.log('一、房间规格：小怪 + 精英 10:1，上限 100 / 10');
for (const team of [false, true]) for (const act of [0, 1, 2]) for (const layer of [0, 7, 14]) {
  const run = G.Run.create(fresh(team), 'erin', 3); run.act = act;
  const b = G.Run.spec(run, { type: 'battle', layer }), e = G.Run.spec(run, { type: 'elite', layer });
  const good = b.count <= 100 && b.elites <= 10 && b.elites === Math.max(1, Math.min(10, Math.round(b.count / 10))) && e.elites <= 10 && e.count + e.elites <= 110 && b.waves >= 3 && b.waves <= CFG.WAVES;
  if (!good || (team && act === 0 && layer === 14) || (!team && act === 0 && layer === 0)) console.log(`  ${team ? '四人' : '单人'} 第${act + 1}幕 层${layer}: 战斗 小怪 ${b.count} + 精英 ${b.elites}（${b.waves} 波）｜精英房 小怪 ${e.count} + 精英 ${e.elites}`);
  ok(`${team ? '四人' : '单人'} 第${act + 1}幕 层${layer} 规格合规`, good);
}

console.log('二、整间房跑完：波次 → 倒计时 → 缩圈 → 逃生');
for (const layer of [0, 14]) {
  const { spec, S } = battle(false, 0, layer, 'battle');
  const bot = G.makeBot(0.9, 11), inp = idle(), t = {}, spawned = { mob: 0, elite: 0 };
  let maxAlive = 0, atCount = null;
  while (!S.over && S.t < 300) {
    bot(S, inp); G.step(S, inp, DT);
    for (const f of S.fx) {
      if (f.type === 'spawn') { const e = S.enemies.find(x => x.id === f.id); if (e && !e.owner) spawned[e.tier === 'elite' ? 'elite' : 'mob']++; }
      else if (f.type === 'countdown') { t.count = S.t; if (!atCount) atCount = { mob: spawned.mob, elite: spawned.elite }; } else if (f.type === 'ring') t.ring = S.t; else if (f.type === 'escape') t.esc = S.t;
    }
    S.fx.length = 0; maxAlive = Math.max(maxAlive, S.enemies.length);
  }
  ok(`层 ${layer}：开场波刷出的小怪 / 精英数和规格一致`, atCount && atCount.mob === spec.count && atCount.elite === spec.elites, `倒计时开始时小怪 ${atCount && atCount.mob}/${spec.count} 精英 ${atCount && atCount.elite}/${spec.elites}；整间房累计小怪 ${spawned.mob}、精英 ${spawned.elite}，同屏峰值 ${maxAlive}`);
  ok(`层 ${layer}：倒计时 ${CFG.RING_COUNT} 秒后开始缩圈`, t.ring - t.count > CFG.RING_COUNT - 0.1 && t.ring - t.count < CFG.RING_COUNT + 0.2, `倒计时 ${t.count.toFixed(1)}s → 缩圈 ${t.ring.toFixed(1)}s`);
  ok(`层 ${layer}：全员进门后结束`, S.won && S.over && t.esc > t.ring, `逃生 ${t.esc.toFixed(1)}s，击杀 ${S.kills}，队长捡到 ${S.p.bagSoul} 符石`);
}

console.log('三、深渊阴影：圈外每秒掉 10% 生命上限，能致死；怪物不受影响');
{
  const { S } = battle(false, 0, 0, 'battle');
  quiet(S, ring({ r: 5, r0: 5, r1: 5 }));
  const e = G.spawn(S, 'skeleton', { x: 10, d: 16 }), hp0 = S.p.hp, ehp = e.hp;
  S.p.x = 0; S.p.d = 4;                                       // 队长站在圈外（离圆心 12 米）
  const inp = idle(); let shadow = 0, ticks = 0;
  for (let i = 0; i < 126; i++) { G.step(S, inp, DT); for (const f of S.fx) if (f.type === 'hurt' && f.shadow) { shadow += f.amount; ticks++; } S.fx.length = 0; }
  ok('圈外 2 秒掉约 20% 生命上限', ticks === 4 && Math.abs(shadow - S.p.maxHp * 0.2) < 1, `掉了 ${Math.round(shadow)} / ${S.p.maxHp}（${ticks} 次结算）`);
  ok('怪物在圈外不掉血', e.hp === ehp, `怪物生命 ${e.hp} / ${ehp}`);
  S.p.x = 0; S.p.d = 14;                                      // 站进圈里
  const hp1 = S.p.hp; let more = 0;
  for (let i = 0; i < 120; i++) { G.step(S, inp, DT); for (const f of S.fx) if (f.type === 'hurt' && f.shadow) more += f.amount; S.fx.length = 0; }
  ok('圈内不再掉血', more === 0 && S.p.hp >= hp1 - 1, `圈内 2 秒阴影伤害 ${more}`);
  S.p.x = 0; S.p.d = 4;                                      // 重新走回圈外，一直站着
  for (let i = 0; i < 900 && !S.over; i++) { G.step(S, inp, DT); S.fx.length = 0; }
  ok('圈外一直站着会死', S.over && !S.won && S.p.hp <= 0, `队长生命 ${Math.round(S.p.hp)}`);
}

console.log('四、逃生门：所有存活队员进门才结束；进门即安全');
{
  const { S } = battle(true, 0, 0, 'battle');
  quiet(S, ring({ r: 5, r0: 5, r1: 5, portal: true }));
  const inp = idle();
  S.heroes[0].x = 0; S.heroes[0].d = 16;                      // 队长在门里
  for (let i = 0; i < 30; i++) { G.step(S, inp, DT); S.fx.length = 0; }
  ok('队长进门后不会被挤出去，房间还没结束（队友没进来）', S.heroes[0].escaped && !S.over);
  const foe = G.spawn(S, 'skeleton', { x: 0, d: 16.5 });       // 一只怪压在队长身上
  const hp = S.heroes[0].hp;
  for (let i = 0; i < 120; i++) { G.step(S, inp, DT); S.fx.length = 0; }
  ok('进门的人不再被怪打、不被挤开', S.heroes[0].hp === hp && Math.hypot(S.heroes[0].x, S.heroes[0].d - 16) < 0.01, `生命 ${Math.round(S.heroes[0].hp)}/${Math.round(hp)}，离门心 ${Math.hypot(S.heroes[0].x, S.heroes[0].d - 16).toFixed(2)} 米（怪 ${foe.type}）`);
  for (const h of S.heroes.slice(1)) { h.x = 0.3; h.d = 16.2; }
  for (let i = 0; i < 10 && !S.over; i++) { G.step(S, inp, DT); S.fx.length = 0; }
  ok('队友也进门后房间结束', S.over && S.won);
}
{
  const { S } = battle(true, 0, 0, 'battle');
  quiet(S, ring({ r: 5, r0: 5, r1: 5, portal: true }));
  const inp = idle();
  S.heroes[0].x = 0; S.heroes[0].d = 16;
  S.heroes[1].x = 0.3; S.heroes[1].d = 16.2; S.heroes[3].x = -0.3; S.heroes[3].d = 16.2;
  S.heroes[2].x = 6; S.heroes[2].d = 16; S.heroes[2].hp = 0; S.heroes[2].alive = false;      // 一名队友已经倒下：不需要他进门
  for (let i = 0; i < 10 && !S.over; i++) { G.step(S, inp, DT); S.fx.length = 0; }
  ok('倒下的队友不用进门', S.over && S.won);
}

console.log('五、钱袋：击杀掉落，拾取者个人所有，金额随幕数提高');
for (const act of [0, 1, 2]) {
  const { S } = battle(false, act, 0, 'battle');
  quiet(S, null); S.ring = null;
  const h = S.heroes[0]; h.x = 0; h.d = 10;
  const el = G.spawn(S, 'brute', { x: 5, d: 10 }), mob = G.spawn(S, 'skeleton', { x: -5, d: 10 });
  G.kill(S, h, el, 'phys', false); G.kill(S, h, mob, 'phys', false);
  const bags = S.bags.map(b => b.v);
  ok(`第 ${act + 1} 幕：精英钱袋 ${CFG.BAG.elite[act]}，小怪钱袋 ${CFG.BAG.mob[act]} 或不掉`, bags.includes(CFG.BAG.elite[act]) && bags.every(v => v === CFG.BAG.elite[act] || v === CFG.BAG.mob[act]), `掉了 ${JSON.stringify(bags)}`);
  const before = h.bagSoul, n = S.bags.length;
  h.x = 5; h.d = 10;                                           // 走到精英的钱袋上
  G.step(S, idle(), DT); G.step(S, idle(), DT);
  ok(`第 ${act + 1} 幕：走过去就捡到，钱记在自己头上`, h.bagSoul === before + CFG.BAG.elite[act] && S.bags.length === n - 1, `队长 ${h.bagSoul} 符石，地上还剩 ${S.bags.length} 个`);
}

console.log('六、首领房：首领倒下才开逃生门');
{
  const { S } = battle(false, 0, 14, 'boss'), boss0 = S.enemies.find(e => e.id === S.bossId);
  boss0.maxHp *= 4; boss0.hp = boss0.maxHp;                 // 先把首领加厚：保证缩圈开始时它还活着（现在的数值下它可能提前被打掉）
  const bot = G.makeBot(0.9, 3), inp = idle();
  let ringAt = -1, portalWhileBoss = null;
  while (!S.over && S.t < 200) {
    bot(S, inp); G.step(S, inp, DT);
    for (const f of S.fx) if (f.type === 'ring') ringAt = S.t;
    const b = S.enemies.find(e => e.id === S.bossId);
    if (S.ring && S.ring.phase !== 'countdown' && b && !b.dead && portalWhileBoss === null) { portalWhileBoss = S.ring.portal; b.maxHp = 1; b.hp = 1; }      // 记下首领活着时门的状态，然后让它一碰就倒
    S.fx.length = 0;
  }
  ok('首领活着时门是关的', portalWhileBoss === false, `缩圈开始于 ${ringAt.toFixed(1)}s`);
  ok('首领倒下后开门，全员进门结束', S.won && S.over, `用时 ${S.t.toFixed(1)}s`);
  const B = battle(false, 0, 14, 'boss');
  const boss = B.S.enemies.find(e => e.id === B.S.bossId);
  G.kill(B.S, B.S.p, boss, 'phys', true);
  ok('首领一倒门就开（援军还没刷完也一样）', B.S.ring && B.S.ring.portal === true);
}

console.log('七、阴影出现后波次循环：场上没满 100 只就一直刷');
{
  const { spec, S } = battle(false, 0, 7, 'battle');
  for (const h of S.heroes) { h.ai = null; h.hp = h.maxHp = 1e9; }             // 全员站着不动：没人打怪，怪会越积越多
  S.enemies.length = 0; S.toSpawn = 0; S.elitesLeft = 0; S.wave = { i: spec.waves, left: 0, elites: 0, need: 0, wait: 0 };
  S.ring = ring({ r: 30, r0: 30, r1: 30, dur: 1e9, portal: false });          // 圈不缩、门关着：只看刷怪
  const inp = idle(), waves = []; let spawned = 0, elites = 0, maxAlive = 0;
  for (let i = 0; i < 60 * 150; i++) {
    G.step(S, inp, DT);
    for (const f of S.fx) {
      if (f.type === 'wave') waves.push(f.i);
      else if (f.type === 'spawn') { const e = S.enemies.find(x => x.id === f.id); if (e && !e.owner) { if (e.tier === 'elite') elites++; else spawned++; } }
    }
    S.fx.length = 0; maxAlive = Math.max(maxAlive, S.enemies.length);
  }
  const seq = waves.every((w, i) => i === 0 || w === waves[i - 1] + 1), full = waves[waves.length - 1];
  ok('没人打怪时波次一直刷到场上满 100 只', waves.length >= 5 && seq && S.enemies.length === 100, `刷了 ${waves.length} 波（第 ${waves[0]} 到第 ${full} 波），场上 ${S.enemies.length} 只`);
  ok('场上最多 100 只', maxAlive === 100, `同屏峰值 ${maxAlive}，累计小怪 ${spawned}、精英 ${elites}`);
  for (const e of S.enemies.slice(0, 40)) G.kill(S, null, e, 'phys', true);                  // 杀出 40 个位置
  for (let i = 0; i < 60 * 40; i++) { G.step(S, inp, DT); for (const f of S.fx) if (f.type === 'wave') waves.push(f.i); S.fx.length = 0; maxAlive = Math.max(maxAlive, S.enemies.length); }
  ok('杀出位置后继续刷下一波，仍不超过 100 只', waves[waves.length - 1] > full && maxAlive === 100 && S.enemies.length >= 95, `又刷到第 ${waves[waves.length - 1]} 波，场上 ${S.enemies.length} 只`);
}

console.log('八、门出来之后，AI 自己判断贪还是走');
/** 一间已经开门、不会再刷怪的战斗房：门在 (-10, 24)，队友站在 (6, 6) 附近。 */
function openRoom(o) {
  const { S } = battle(true, 0, 0, 'battle');
  quiet(S, ring(Object.assign({ r: 30, r0: 30, r1: 3.5, dur: 40, portal: true, cx: -10, cd: 24 }, o || {})));
  S.heroes.forEach((h, i) => { h.x = 6 + i * 2; h.d = 6; h.hp = h.maxHp = 1e6; });
  return S;
}
const team = S => S.heroes.map((h, i) => G.makeBot(0.9, 30 + i));
const run = (S, bots, sec) => { const inp = idle(); for (let i = 0; i < sec * 60 && !S.over; i++) { S.heroes.forEach((h, k) => bots[k](S, h.isLeader ? inp : h.inp, h)); G.step(S, inp, DT); S.fx.length = 0; } };
{
  const S = openRoom(), bots = team(S);
  for (let i = 0; i < 2; i++) G.spawn(S, 'skeleton', { x: 8 + i * 3, d: 20 });              // 两只小怪在十几米外
  run(S, bots, 3);
  ok('阴影还远、身边没几只怪：队友继续打，不进门', S.heroes.slice(1).every(h => !h.escaped) && S.dealt > 0, `3 秒后队友离门心 ${S.heroes.slice(1).map(h => Math.hypot(h.x + 10, h.d - 24).toFixed(0)).join(' / ')} 米，已造成伤害 ${Math.round(S.dealt)}`);
}
{
  const S = openRoom(), bots = team(S);
  for (const h of S.heroes.slice(1)) for (let i = 0; i < 2; i++) { const e = G.spawn(S, 'brute', { x: h.x + (i ? 2.5 : -2.5), d: h.d + 2 }); e.hp = e.maxHp = 1e9; }      // 每名队友身边 2 只打不死的精英
  const far = () => S.heroes.slice(1).map(h => Math.hypot(h.x + 10, h.d - 24)), d0 = far();
  run(S, bots, 4);
  const d1 = far();
  ok('身边有精英（被围）：队友往逃生门走', S.heroes.slice(1).every((h, i) => !h.escaped && d0[i] - d1[i] > 4), `4 秒内离门近了 ${d1.map((d, i) => (d0[i] - d).toFixed(0)).join(' / ')} 米`);
  run(S, bots, 40);
  ok('被围时最终进门', S.heroes.slice(1).every(h => h.escaped), `44 秒内进门 ${S.heroes.slice(1).filter(h => h.escaped).length} / 3`);
}
{
  const S = openRoom({ r: 5, r0: 5, r1: 5 }), bots = team(S);
  S.heroes.forEach((h, i) => { h.x = 6 + i * 2; h.d = 22; });                              // 离门 5 米：阴影贴脸
  run(S, bots, 6);
  ok('阴影贴脸：队友直接逃生', S.heroes.slice(1).every(h => h.escaped), `6 秒内进门 ${S.heroes.slice(1).filter(h => h.escaped).length} / 3`);
}
{
  const S = openRoom(), bots = team(S);
  run(S, bots, 3);
  const before = S.heroes.slice(1).filter(h => h.escaped).length;
  S.p.x = -10; S.p.d = 24;                                                                // 队长进门
  run(S, bots, 6);
  ok('队长进门后队友跟进去', before === 0 && S.heroes.slice(1).every(h => h.escaped), `队长进门前队友进门 ${before} / 3，6 秒后 ${S.heroes.slice(1).filter(h => h.escaped).length} / 3`);
}
{
  const { S } = battle(true, 0, 0, 'battle');
  quiet(S, ring({ r: 6, r0: 6, r1: 6, portal: true, cx: -8, cd: 22 }));
  S.heroes.forEach((h, i) => { h.x = 10 + i; h.d = 6; });
  const bots = S.heroes.map((h, i) => G.makeBot(0.9, 20 + i));
  run(S, bots, 6);
  ok('全队在圈外：6 秒内全队走进逃生门', S.won, `队长离门心 ${Math.hypot(S.p.x + 8, S.p.d - 22).toFixed(1)} 米`);
}

console.log('九、决策层（Yuka 的 goal 仲裁）：四个候选的打分与选择');
{
  const { S } = battle(true, 0, 0, 'battle');
  quiet(S, ring({ r: 30, r0: 30, r1: 3.5, dur: 40, portal: true, cx: -10, cd: 24 }));
  S.heroes.forEach((h, i) => { h.x = 6 + i * 2; h.d = 6; h.hp = h.maxHp = 1e6; });
  const lead = S.heroes[0], mate = S.heroes[1];
  const sc = h => G.AI.scores(S, h);
  const show = o => Object.keys(o).map(k => k + ' ' + o[k].toFixed(2)).join(' / ');
  for (let i = 0; i < 2; i++) G.spawn(S, 'skeleton', { x: 9 + i * 3, d: 12 });          // 两只小怪在十几米外
  ok('安全局面：打架分最高', sc(lead).fight > sc(lead).escape && sc(lead).fight > sc(lead).loot, show(sc(lead)));
  for (let i = 0; i < 6; i++) G.spawn(S, 'skeleton', { x: 6 + Math.cos(i) * 3, d: 6 + Math.sin(i) * 3 });
  ok('被围（身边折算 6 只）：逃生分反超', sc(lead).escape > sc(lead).fight, show(sc(lead)));
  S.enemies.length = 0;
  S.bags.push({ id: 1, x: 6.5, d: 6, v: 20, big: true });
  ok('没有怪、脚边有钱袋：队长先捡钱', sc(lead).loot > sc(lead).escape && sc(lead).loot > sc(lead).fight, show(sc(lead)));
  ok('队友不抢钱袋', sc(mate).loot === 0, show(sc(mate)));
  S.bags.length = 0;
  ok('门开着、场上清空：逃生分足够高', sc(lead).escape > sc(lead).fight, show(sc(lead)));
  const a = G.AI.scores(S, lead), b = G.AI.scores(S, lead);
  ok('同样局面两次打分完全一致（确定性）', Object.keys(a).every(k => a[k] === b[k]), show(a));
}
{
  const S = openRoom(), bots = team(S);
  const modes = {};
  for (let i = 0; i < 60 * 4; i++) { S.heroes.forEach((h, k) => bots[k](S, h.isLeader ? idle() : h.inp, h)); for (const h of S.heroes) { G.AI.intent(S, h); modes[h.intent.mode] = (modes[h.intent.mode] || 0) + 1; } G.step(S, idle(), DT); S.fx.length = 0; }
  ok('仲裁有结果、不是空意图', Object.keys(modes).length > 0, `4 秒内各模式出现帧数：${JSON.stringify(modes)}`);
  const flips = []; let last = null;
  for (let i = 0; i < 60 * 4; i++) { G.step(S, idle(), DT); S.fx.length = 0; for (const h of S.heroes.slice(1)) { G.AI.intent(S, h); if (last && last[h.id] && last[h.id] !== h.intent.mode) flips.push(h.intent.mode); last = last || {}; last[h.id] = h.intent.mode; } }
  ok('粘性生效：队友不会每帧换策略', flips.length < 8, `4 秒内策略切换 ${flips.length} 次`);
}

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
