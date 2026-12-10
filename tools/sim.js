/* 无头模拟：让机器人打完整局远征，检查逻辑错误和数值平衡。
 * 用法：
 *   node tools/sim.js [局数=10] [角色等级=1] [水平=0.9] [详细=0] [角色=erin]
 *   node tools/sim.js battle <幕 0-2> <层 0-5> <类型 battle|elite|boss> [角色等级=1]
 *   node tools/economy.js [局数=40] [角色等级=40] [水平=0.9]      数值循环报表：每幕的金钱与道具（见 tools/economy.js）
 * 只加载纯逻辑文件，不依赖浏览器与 three.js。
 * 机器人像「专心 build 一个套路」的玩家：先投第一件圣物的技能，叠满再投第二个；圣物只拿通用的和第二个技能的。 */
'use strict';
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'vendor', 'yuka-goal.js'));
for (const f of ['data', 'util', 'stats', 'meta', 'run', 'logic', 'ai', 'bot', 'minigame', 'traps', 'puzzles']) require(path.join(__dirname, '..', 'js', f + '.js'));
const G = globalThis.G, DT = 1 / 60;

function memStore() { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; }
function freshSave(charId, lv) {
  const s = G.Meta.newSave();
  if (charId) { s.chars[charId].owned = true; s.active = charId; }
  s.chars[s.active].lv = lv || 1;
  if (process.env.TEAM) {            // TEAM=1：带满 3 名 AI 队友（都设成同样的等级）
    for (const id of Object.keys(s.chars)) { s.chars[id].owned = true; s.chars[id].lv = lv || 1; }
    s.team = Object.keys(s.chars).filter(id => id !== s.active).slice(0, 3);
  }
  G.Meta.load(memStore());
  G.Meta.save = s;
  return s;
}
function fight(run, spec, seed, skill, onSec) {
  const S = G.createBattle(run, spec, seed), bot = G.makeBot(skill, seed + 1), inp = { aim: null, move: null, fire: false, alt: false, skills: [], ult: false };
  let n = 0;
  while (!S.over && S.t < 900) { bot(S, inp); G.step(S, inp, DT); S.fx.length = 0; if (onSec && ++n % 60 === 0) onSec(S); }
  return S;
}
const SLOTS = ['lmb', 'rmb', 'q', 'w', 'e', 'r'];
/** 某个队员的技能按「该先投谁」排序：叠得多的优先，其次是有圣物的。 */
function plan(m) {
  const all = G.Run.itemsOf(m.charId), n = {};
  for (const k of m.items) { const it = all.find(x => x.id === k.slice(0, k.lastIndexOf('@'))); if (it && it.slot) n[it.slot] = (n[it.slot] || 0) + 1; }
  const rel = G.Run.relicsOf(m.charId).filter(r => m.relics.includes(r.id) && r.slot).map(r => r.slot);
  return SLOTS.slice().sort((a, b) => (n[b] || 0) - (n[a] || 0) || (rel.includes(b) ? 1 : 0) - (rel.includes(a) ? 1 : 0) || SLOTS.indexOf(a) - SLOTS.indexOf(b));
}
/** 一件遗物对这个队员的吸引力：主技能 10、第二个技能 6、通用 3、别的技能 1，品质加分。 */
function want(m, it, rar) { const p = plan(m), sl = it.slot; return (sl === p[0] ? 10 : sl === p[1] ? 6 : sl ? 1 : 3) + (rar || 0) * 0.4; }
/** 这件异变遗物 / 圣物会不会每次施放都掉血、每进一间战斗房就掉血？ */
function costsHp(it, rar) {
  const mods = G.ST.newMods();
  if (it.slot) it.apply(mods, rar || 0); else it.apply(mods);
  return Object.keys(mods).some(k => (/HpCost$/.test(k) || k === 'roomHpLoss') && mods[k] > 0);
}
/** 机器人挑圣物：开局拿技能圣物（法术优先）；之后只拿通用的和第二个技能的，拿不到就跳过（保持套路集中）。 */
function pickRelic(run, save, first) {
  let took = false;
  for (const m of G.Run.members(run)) {
    const offers = G.Run.offerRelics(run, first, m);
    if (!offers.length) continue;
    const skillRelics = G.Run.relicsOf(m.charId).filter(r => m.relics.includes(r.id) && r.slot).length;
    let best = null, bs = -1;
    for (const r of offers) {
      const s = first ? (r.slot === 'q' || r.slot === 'w' || r.slot === 'e' ? 12 : r.slot ? 10 : 1) : !r.slot ? 6 : skillRelics < 2 ? 3 : 0.5;
      if (s > bs) { bs = s; best = r; }
    }
    if (bs >= 1 && G.Run.takeRelic(run, best.id, save, m)) took = true;
  }
  return took;
}
/** 机器人给某一名队员挑一件遗物。拿不到就折成 40 符石。 */
function pickItemFor(run, save, m, tier) {
  const offers = G.Run.offerItems(run, tier, m);
  if (!offers.length) { m.soul += 40; return false; }
  let best = offers[0], bs = -1;
  for (const o of offers) { const s = want(m, o.item, o.rar); if (s > bs) { bs = s; best = o; } }
  return G.Run.takeItem(run, best.key, save, m);
}
function pickItem(run, save, tier) { let any = false; for (const m of G.Run.members(run)) if (pickItemFor(run, save, m, tier)) any = true; return any; }
/** 队长这一局的套路搭得怎么样。 */
function buildOf(run) {
  const all = G.Run.itemsOf(run.charId), slots = {};
  let uni = 0;
  for (const k of run.items) { const it = all.find(x => x.id === k.slice(0, k.lastIndexOf('@'))); if (!it) continue; if (!it.slot) { uni++; continue; } const s = slots[it.slot] = slots[it.slot] || { kinds: {}, stacks: 0 }; s.kinds[it.id] = 1; s.stacks++; }
  const rel = G.Run.relicsOf(run.charId).filter(r => run.relics.includes(r.id));
  const order = Object.keys(slots).sort((a, b) => slots[b].stacks - slots[a].stacks);
  const one = sl => sl && { slot: sl, kinds: Object.keys(slots[sl].kinds).length, stacks: slots[sl].stacks, relic: rel.some(r => r.slot === sl) };
  return { total: run.relics.length + run.items.length, relics: rel.length, skillRelics: rel.filter(r => r.slot).length, uni, main: one(order[0]), second: one(order[1]), other: order.slice(2).reduce((n, sl) => n + slots[sl].stacks, 0) };
}

const newLog = () => ({
  battles: 0, time: 0, timeByAct: [0, 0, 0], battlesByAct: [0, 0, 0], hurtByAct: [0, 0, 0], kills: 0, bags: 0, left: 0, safe: 0, npc: 0, black: 0, fortune: 0,
  gaps: [], maxDry: 0, boss: [], gifts: {}, taken: [0, 0, 0], ring: [0, 0, 0], by: [0, 1, 2].map(() => ({ normal: 0, elite: 0, boss: 0 })), self: [0, 0, 0], dot: [0, 0, 0],
  act: [0, 1, 2].map(() => ({
    rooms: {}, income: { bags: 0, play: 0, npc: 0, misc: 0 }, spend: { shop: 0, black: 0, potion: 0 },
    pieces: { start: 0, boss: 0, chest: 0, play: 0, rest: 0, fortune: 0, npc: 0, shop: 0, black: 0, pity: 0 }, endSoul: 0, endPieces: 0,
  })),
});

/** 安全屋（每个房间之后都进）：保底先领；常规商人买得起的都买（先买最想要的）；遇到奇遇 NPC 就按第一个选项处理。 */
function safeHouse(run, save, log, led) {
  const sh = G.Run.safeHouse(run), mems = G.Run.members(run);
  log.safe++;
  for (const id of sh.gifts) { const m = mems.find(x => x.charId === id); log.gifts[id] = (log.gifts[id] || 0) + 1; if (pickItemFor(run, save, m, 1)) led.got(m, 'pity'); }
  for (const st of sh.stalls) for (const m of mems) {
    const stock = G.Run.stallStock(run, st, m);
    if (stock.type === 'regular') {
      if (m.hp / m.hpMax < 0.6 && m.soul >= stock.potion.price) { m.soul -= stock.potion.price; G.Run.heal(run, stock.potion.heal, m); led.spend(m, 'potion', stock.potion.price); }
      for (;;) {
        let best = null, bs = -1;
        for (const o of stock.offers) if (m.soul >= o.price) { const s = want(m, o.item, o.rar); if (s > bs) { bs = s; best = o; } }
        if (!best) break;
        m.soul -= best.price; G.Run.takeItem(run, best.key, save, m); stock.offers.splice(stock.offers.indexOf(best), 1);
        led.spend(m, 'shop', best.price); led.got(m, 'shop');
      }
    } else if (stock.type === 'black') {
      // 黑市：只买没有「每次施放掉血 / 每间房掉血」这类代价的（机器人不会拿命换伤害）
      const ri = stock.relics.findIndex(r => !costsHp(r));
      if (ri >= 0 && m.soul >= stock.relicPrices[ri]) { m.soul -= stock.relicPrices[ri]; G.Run.takeRelic(run, stock.relics[ri].id, save, m); led.spend(m, 'black', stock.relicPrices[ri]); led.got(m, 'black'); }
      for (;;) {
        let best = null, bs = -1;
        for (const o of stock.items) if (m.soul >= stock.prices[stock.items.indexOf(o)] && !costsHp(o.item, o.rar)) { const s = want(m, o.item, o.rar); if (s > bs) { bs = s; best = o; } }
        if (!best) break;
        const price = stock.prices[stock.items.indexOf(best)];
        m.soul -= price; G.Run.takeItem(run, best.key, save, m); stock.items.splice(stock.items.indexOf(best), 1);
        led.spend(m, 'black', price); led.got(m, 'black');
      }
      log.black++;
    } else { if (pickItemFor(run, save, m, 1)) led.got(m, 'fortune'); log.fortune++; }
  }
  if (sh.npc && sh.npc !== 'black' && sh.npc !== 'fortune') {
    const ev = G.EVENTS.find(e => e.id === sh.npc), s0 = run.soul, res = G.Run.event(run, ev, ev.options[0].id, save);
    led.earn(run, 'npc', run.soul - s0);
    if (res.offer && pickItem(run, save, res.offer === 'legend' ? 2 : 1)) led.got(run, 'npc');
    log.npc++;
  }
}

function playRun(save, seed, skill, onSec) {
  const run = G.Run.create(save, save.active, seed), log = newLog();
  const L = () => log.act[Math.min(2, run.act)];
  const led = {
    got(m, src) { if (m !== run) return; L().pieces[src]++; log.gaps.push(m.dry); },      // 队长每拿到一件，记下「隔了几间房」
    earn(m, src, n) { if (m === run) L().income[src] += n; },
    spend(m, sink, n) { if (m === run) L().spend[sink] += n; },
  };
  if (pickRelic(run, save, true)) led.got(run, 'start');                // 开局圣物（每人至少一张角色专属）
  while (!run.over) {
    const opts = G.Run.options(run), hp = run.hp / run.hpMax;
    const node = opts.find(n => n.type === 'rest' && hp < 0.6) || opts.find(n => n.type === 'elite' && hp > 0.7) || opts.find(n => n.type === 'battle') || opts[0];
    run.cur = node.id; run.layer = node.layer; run.rooms++;
    const kind = G.Run.resolve(run, node), R = G.Run.reward(run, { type: kind, layer: node.layer });
    L().rooms[kind] = (L().rooms[kind] || 0) + 1;
    if (kind === 'battle' || kind === 'elite' || kind === 'boss') {
      const S = fight(run, G.Run.spec(run, node), seed + run.rooms * 31, skill, onSec && (S => onSec(S, kind, run)));
      log.battles++; log.time += S.t; log.timeByAct[run.act] += S.t; log.battlesByAct[run.act]++; log.hurtByAct[run.act] += S.taken; log.kills += S.kills;
      log.taken[run.act] += S.taken; log.ring[run.act] += S.takenRing;
      for (const k in log.by[run.act]) log.by[run.act][k] += S.takenBy[k];
      log.self[run.act] += S.takenSelf; log.dot[run.act] += S.takenDot;
      if (kind === 'boss') log.boss.push({ act: run.act, t: S.t, taken: S.taken, ring: S.takenRing, by: Object.assign({}, S.takenBy), dot: S.takenDot, won: S.won, hp: S.heroes[0].hp / S.heroes[0].maxHp, bossHp: (S.enemies.find(e => e.tier === 'boss') || { hp: 0, maxHp: 1 }).hp / ((S.enemies.find(e => e.tier === 'boss') || { maxHp: 1 }).maxHp), left: S.enemies.length });
      if (!S.won) { run.over = true; run.death = kind; break; }
      const mems = G.Run.members(run);
      // 钱袋：捡到的人拿钱；倒下的队友下一间房满血归队
      S.heroes.forEach((h, i) => { mems[i].hp = h.alive ? h.hp : mems[i].hpMax; mems[i].soul += Math.round((h.bagSoul || 0) * (1 + (mems[i].st.m.soulMul || 0))); });
      led.earn(run, 'bags', S.heroes[0].bagSoul || 0);
      log.bags += S.heroes.reduce((n, h) => n + h.bagSoul, 0) / S.heroes.length;
      log.left += S.enemies.length;
      run.gold += R.gold; run.exp += R.exp; run.jade += R.jade;
      if (R.relic >= 0) run.drops.push(R.relic);
      if (R.heal) G.Run.heal(run, R.heal);
      // 第十一版：战斗房不再必给三选一；首领房仍然先选遗物、再选圣物，然后进下一幕
      if (kind === 'boss') {
        for (const m of mems) { if (pickItemFor(run, save, m, R.tier)) led.got(m, 'boss'); if (pickRelic(run, save, false)) led.got(m, 'boss'); }
        G.Run.advance(run);
      }
    } else if (kind === 'chest') {
      for (const m of G.Run.members(run)) m.soul += R.soul;
      led.earn(run, 'misc', R.soul);
      run.gold += R.gold; run.exp += R.exp;
      for (const m of G.Run.members(run)) if (pickItemFor(run, save, m, 1)) led.got(m, 'chest');
    } else if (kind === 'rest') {
      const s0 = run.soul;
      G.Run.rest(run, hp < 0.7 ? 'heal' : 'meditate');
      led.earn(run, 'misc', run.soul - s0);
    } else if (kind === 'event') {               // 玩法房：木桩试炼 / 陷阱躲避 / 解密，全队一起玩，到点结算
      const ek = run.rnd.weighted(G.CFG.EVENT_MIX), RS = G.roomSim(run, ek, seed + run.rooms * 31);
      led.earn(run, 'play', RS.room.res.members[0].soul);
      for (const o of G.roomApply(run, RS)) if (pickItemFor(run, save, o.m, o.tier)) led.got(o.m, 'play');
      log[ek] = (log[ek] || 0) + 1;
      if (ek === 'dummy') { log.dummyHits = (log.dummyHits || 0) + RS.room.res.members.reduce((a, x) => a + x.hits, 0) / RS.heroes.length; log.dummyBad = (log.dummyBad || 0) + RS.room.res.members.reduce((a, x) => a + x.bad, 0) / RS.heroes.length; }
      if (ek === 'trap') log.trapTime = (log.trapTime || 0) + RS.room.res.members.reduce((a, x) => a + x.time, 0) / RS.heroes.length;
      if (ek === 'puzzle') log.puzProg = (log.puzProg || 0) + RS.room.res.members.reduce((a, x) => a + x.prog, 0) / RS.heroes.length;
    }
    G.Run.bank(run);
    if (run.over) break;
    G.Run.endRoom(run);                          // 记下「连续几间房没拿到」
    log.maxDry = Math.max(log.maxDry, run.dry);
    safeHouse(run, save, log, led);               // 每个房间之后都进安全屋
    L().endSoul = run.soul; L().endPieces = run.relics.length + run.items.length;
  }
  return { won: run.won, act: Math.min(3, run.act + (run.won ? 0 : 1)), rooms: run.rooms, relics: run.relics.length, items: run.items.length, skills: run.skills, death: run.death || null, log, build: buildOf(run), mates: run.mates.map(m => ({ charId: m.charId, relics: m.relics.length, items: m.items.length, soul: m.soul })) };
}

module.exports = { playRun, freshSave, buildOf, fight };

if (require.main === module) {
  if (process.argv[2] === 'battle') {
    const act = +process.argv[3] || 0, layer = +process.argv[4] || 0, type = process.argv[5] || 'battle', lv = +process.argv[6] || 1;
    const save = freshSave(null, lv), run = G.Run.create(save, save.active, 1);
    run.act = act; pickRelic(run, save, true);
    const S = fight(run, { type, level: type === 'boss' ? G.CFG.ACTS[act].bossLv : G.CFG.ACTS[act].lv[0] + layer, depth: act * 15 + layer, count: 14, elites: 1, waves: 3, interval: 0.3, cap: 50, mobHp: G.CFG.MOB_HP, boss: G.CFG.ACTS[act].boss, adds: 2, addsEvery: 12, addWaves: 3 }, 7, 0.9);
    const sn = G.snapshot(S);
    console.log(`[${type} 第${act + 1}幕 层${layer} 角色${lv}级] ${S.won ? '通关' : '阵亡'} 用时 ${G.U.fmtTime(S.t)}  击杀 ${sn.kills}  造成 ${sn.dealt}  承受 ${sn.taken}  剩余生命 ${sn.hp}/${sn.maxHp}`);
    process.exit(0);
  }

  const RUNS = parseInt(process.argv[2] || '10', 10), LV = parseInt(process.argv[3] || '1', 10), SKILL = parseFloat(process.argv[4] || '0.9'), VERBOSE = process.argv[5] === '1', CHAR = process.argv[6] || 'erin';
  const rows = [];
  for (let i = 0; i < RUNS; i++) {
    const save = freshSave(CHAR, LV), r = playRun(save, G.CFG.SEED + i * 7919, SKILL);
    rows.push(r);
    if (VERBOSE) console.log(`#${i} ${r.won ? '通关' : '止步第' + r.act + '幕'} 房间 ${r.rooms} 圣物 ${r.relics} 遗物 ${r.items} 技能 ${JSON.stringify(r.skills)} 战斗 ${r.log.battles} 场 ${G.U.fmtTime(r.log.time)} 阵亡于 ${r.death || '-'}`);
  }
  const avg = f => rows.reduce((s, r) => s + f(r), 0) / rows.length;
  const wins = rows.filter(r => r.won).length, deaths = {};
  for (const r of rows) if (r.death) deaths[r.death + '@' + r.act] = (deaths[r.death + '@' + r.act] || 0) + 1;
  console.log(`[${CHAR} ${LV} 级 · 水平 ${SKILL}] ${RUNS} 局：通关 ${wins} 局（${(wins / RUNS * 100).toFixed(0)}%），平均到达第 ${avg(r => r.act).toFixed(1)} 幕，平均房间 ${avg(r => r.rooms).toFixed(1)}，平均圣物 ${avg(r => r.relics).toFixed(1)} / 遗物 ${avg(r => r.items).toFixed(1)}`);
  const perAct = [0, 1, 2].map(a => { const rs = rows.filter(r => r.log.battlesByAct[a] > 0); return rs.length ? G.U.fmtTime(rs.reduce((t, r) => t + r.log.timeByAct[a] / r.log.battlesByAct[a], 0) / rs.length) : '-'; });
  const hurtAct = [0, 1, 2].map(a => { const rs = rows.filter(r => r.log.battlesByAct[a] > 0); return rs.length ? Math.round(rs.reduce((t, r) => t + r.log.hurtByAct[a] / r.log.battlesByAct[a], 0) / rs.length) : '-'; });
  console.log(`  平均战斗 ${avg(r => r.log.battles).toFixed(1)} 场 / ${G.U.fmtTime(avg(r => r.log.time))}，各幕平均每场用时 ${perAct.join(' / ')}，各幕平均每场承受伤害 ${hurtAct.join(' / ')}`);
  console.log('  阵亡位置：', JSON.stringify(deaths));
  console.log(`  钱袋：每场战斗人均捡到 ${(rows.reduce((n, r) => n + r.log.bags, 0) / rows.reduce((n, r) => n + r.log.battles, 0)).toFixed(0)} 符石，逃生时场上还剩 ${(rows.reduce((n, r) => n + r.log.left, 0) / rows.reduce((n, r) => n + r.log.battles, 0)).toFixed(0)} 只怪`);
  console.log(`  房间：木桩试炼 ${avg(r => r.log.dummy || 0).toFixed(1)} 次（人均命中 ${avg(r => r.log.dummyHits || 0).toFixed(0)}、误伤小可爱 ${avg(r => r.log.dummyBad || 0).toFixed(1)}），陷阱躲避 ${avg(r => r.log.trap || 0).toFixed(1)} 次（人均存活 ${avg(r => r.log.trap ? r.log.trapTime / r.log.trap : 0).toFixed(0)} 秒），解密 ${avg(r => r.log.puzzle || 0).toFixed(1)} 次（人均完成度 ${(avg(r => r.log.puzzle ? r.log.puzProg / r.log.puzzle : 0) * 100).toFixed(0)}%）；安全屋 ${avg(r => r.log.safe).toFixed(1)} 次，其中奇遇 NPC ${avg(r => r.log.npc + r.log.black + r.log.fortune).toFixed(1)} 次（黑市 ${avg(r => r.log.black).toFixed(1)}、福星 ${avg(r => r.log.fortune).toFixed(1)}、其他事件 ${avg(r => r.log.npc).toFixed(1)}）`);
  const gaps = rows.reduce((a, r) => a.concat(r.log.gaps), []), maxGap = Math.max(...rows.map(r => r.log.maxDry));
  console.log(`  道具：队长平均 ${avg(r => r.build.total).toFixed(1)} 件（圣物 ${avg(r => r.build.relics).toFixed(1)} + 遗物 ${avg(r => r.items).toFixed(1)}），主技能 ${avg(r => r.build.main ? r.build.main.kinds : 0).toFixed(1)} 种 / ${avg(r => r.build.main ? r.build.main.stacks : 0).toFixed(1)} 层，第二技能 ${avg(r => r.build.second ? r.build.second.stacks : 0).toFixed(1)} 层；平均每隔 ${(gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(2)} 间房拿一件，最长连续 ${maxGap} 间房没拿到`);
}
