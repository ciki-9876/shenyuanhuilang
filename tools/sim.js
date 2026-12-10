/* 无头模拟：让机器人打完整局远征，检查逻辑错误和数值平衡。
 * 用法：
 *   node tools/sim.js [局数=10] [角色等级=1] [水平=0.9] [详细=0] [角色=erin]
 *   node tools/sim.js battle <幕 0-2> <层 0-5> <类型 battle|elite|boss> [角色等级=1]
 * 只加载纯逻辑文件，不依赖浏览器与 three.js。 */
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
function fight(run, spec, seed, skill) {
  const S = G.createBattle(run, spec, seed), bot = G.makeBot(skill, seed + 1), inp = { aim: null, move: null, fire: false, alt: false, skills: [], ult: false };
  while (!S.over && S.t < 900) { bot(S, inp); G.step(S, inp, DT); S.fx.length = 0; }
  return S;
}
/** 机器人挑圣物：优先能解锁新法术的，其次专属。队伍里每个人各挑一次。 */
function pickRelic(run, save, first) {
  for (const m of G.Run.members(run)) {
    const offers = G.Run.offerRelics(run, first, m);
    if (!offers.length) continue;
    let best = offers[0], bs = -1;
    for (const r of offers) { const s = (r.slot === 'r' ? 2.5 : r.slot ? 2 + (m.skills[r.slot] === 0 ? 3 : 0) + m.skills[r.slot] * 0.5 : 0); if (s > bs) { bs = s; best = r; } }
    G.Run.takeRelic(run, best.id, save, m);
  }
}
/** 机器人挑遗物：优先给已解锁的技能，品质越高越好。队伍里每个人各挑一次。 */
/** 机器人给某一名队员挑一件遗物。 */
function pickItemFor(run, save, m, tier) {
  const offers = G.Run.offerItems(run, tier, m);
  if (!offers.length) { m.soul += 40; return; }
  let best = offers[0], bs = -1;
  for (const o of offers) { const s = o.rar * 2 + (o.item.slot ? 3 + (o.item.slot === 'r' ? 0.5 : m.skills[o.item.slot]) : 0); if (s > bs) { bs = s; best = o; } }
  G.Run.takeItem(run, best.key, save, m);
}
function pickItem(run, save, tier) { for (const m of G.Run.members(run)) pickItemFor(run, save, m, tier); }
function playRun(save, seed, skill) {
  const run = G.Run.create(save, save.active, seed), log = { battles: 0, time: 0, timeByAct: [0, 0, 0], battlesByAct: [0, 0, 0], hurtByAct: [0, 0, 0], kills: 0 };
  pickRelic(run, save, true);                // 开局圣物（每人至少一张角色专属）
  while (!run.over) {
    const opts = G.Run.options(run), hp = run.hp / run.hpMax;
    const node = opts.find(n => n.type === 'rest' && hp < 0.6) || opts.find(n => n.type === 'elite' && hp > 0.7) || opts.find(n => n.type === 'shop' && run.soul >= 100) || opts.find(n => n.type === 'battle') || opts[0];
    run.cur = node.id; run.layer = node.layer; run.rooms++;
    const kind = G.Run.resolve(run, node);
    const R = G.Run.reward(run, { type: kind, layer: node.layer });
    if (kind === 'battle' || kind === 'elite' || kind === 'boss') {
      const S = fight(run, G.Run.spec(run, node), seed + run.rooms * 31, skill);
      log.battles++; log.time += S.t; log.timeByAct[run.act] += S.t; log.battlesByAct[run.act]++; log.hurtByAct[run.act] += S.taken; log.kills += S.kills;
      if (!S.won) { run.over = true; run.death = kind; break; }
      const mems = G.Run.members(run);
      // 钱袋：捡到的人拿钱；倒下的队友下一间房满血归队
      S.heroes.forEach((h, i) => { mems[i].hp = h.alive ? h.hp : mems[i].hpMax; mems[i].soul += Math.round((h.bagSoul || 0) * (1 + (mems[i].st.m.soulMul || 0))); });
      log.bags = (log.bags || 0) + S.heroes.reduce((n, h) => n + h.bagSoul, 0) / S.heroes.length;
      log.left = (log.left || 0) + S.enemies.length;
      run.gold += R.gold; run.exp += R.exp; run.jade += R.jade;
      if (R.relic >= 0) run.drops.push(R.relic);
      if (R.heal) G.Run.heal(run, R.heal);
      // 第十一版：战斗房不再必给三选一；首领房仍然先选遗物、再选圣物，然后进下一幕
      if (kind === 'boss') { pickItem(run, save, R.tier); pickRelic(run, save); G.Run.advance(run); }
    } else if (kind === 'chest') {
      for (const m of G.Run.members(run)) m.soul += R.soul;
      run.gold += R.gold; run.exp += R.exp;
      pickItem(run, save, 1);
    } else if (kind === 'rest') {
      G.Run.rest(run, hp < 0.7 ? 'heal' : 'meditate', save);
    } else if (kind === 'shop') {                // 商店房：每个摊位、每个队员各逛各的
      for (const st of G.Run.roomStalls(run)) for (const m of G.Run.members(run)) {
        const sh = G.Run.stallStock(run, st, m);
        if (sh.type === 'regular') {
          if (m.hp / m.hpMax < 0.6 && m.soul >= sh.potion.price) { m.soul -= sh.potion.price; G.Run.heal(run, sh.potion.heal, m); }
          for (const o of sh.offers) if (m.soul >= o.price) { m.soul -= o.price; G.Run.takeItem(run, o.key, save, m); }
          if (sh.gear && m === run && m.soul >= sh.gear.price) { m.soul -= sh.gear.price; run.drops.push(sh.gear.rar); }
        } else if (sh.type === 'black') {
          for (let i = 0; i < sh.relics.length; i++) if (m.soul >= sh.relicPrices[i]) { m.soul -= sh.relicPrices[i]; G.Run.takeRelic(run, sh.relics[i].id, save, m); }
          for (let i = 0; i < sh.items.length; i++) if (m.soul >= sh.prices[i]) { m.soul -= sh.prices[i]; G.Run.takeItem(run, sh.items[i].key, save, m); }
          log.black = (log.black || 0) + 1;
        } else if (!st.taken || !st.taken[m.charId]) {
          st.taken = st.taken || {}; st.taken[m.charId] = true;
          pickItemFor(run, save, m, 1);
          log.fortune = (log.fortune || 0) + 1;
        }
      }
    } else if (kind === 'event') {
      const ev = G.EVENTS[Math.floor(run.rnd() * G.EVENTS.length)];
      if (run.rnd() < G.CFG.EVENT_NPC) {         // 奇遇：进房间和 NPC 对话
        const res = G.Run.event(run, ev, ev.options[0].id, save);
        if (res.offer) pickItem(run, save, res.offer === 'legend' ? 2 : 1);
        log.npc = (log.npc || 0) + 1;
      } else {                                   // 玩法房：木桩试炼 / 陷阱躲避 / 解密，全队一起玩，到点结算
        const kind = run.rnd.weighted(G.CFG.EVENT_MIX), RS = G.roomSim(run, kind, seed + run.rooms * 31);
        for (const o of G.roomApply(run, RS)) pickItemFor(run, save, o.m, o.tier);
        log[kind] = (log[kind] || 0) + 1;
        if (kind === 'dummy') { log.dummyHits = (log.dummyHits || 0) + RS.room.res.members.reduce((a, x) => a + x.hits, 0) / RS.heroes.length; log.dummyBad = (log.dummyBad || 0) + RS.room.res.members.reduce((a, x) => a + x.bad, 0) / RS.heroes.length; }
        if (kind === 'trap') log.trapTime = (log.trapTime || 0) + RS.room.res.members.reduce((a, x) => a + x.time, 0) / RS.heroes.length;
        if (kind === 'puzzle') log.puzProg = (log.puzProg || 0) + RS.room.res.members.reduce((a, x) => a + x.prog, 0) / RS.heroes.length;
      }
    }
    G.Run.bank(run);
  }
  return { won: run.won, act: Math.min(3, run.act + (run.won ? 0 : 1)), rooms: run.rooms, relics: run.relics.length, items: run.items.length, skills: run.skills, death: run.death || null, log };
}

if (process.argv[2] === 'battle') {
  const act = +process.argv[3] || 0, layer = +process.argv[4] || 0, type = process.argv[5] || 'battle', lv = +process.argv[6] || 1;
  const save = freshSave(null, lv), run = G.Run.create(save, save.active, 1);
  run.act = act; pickRelic(run, save);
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
console.log(`  钱袋：每场战斗人均捡到 ${(rows.reduce((n, r) => n + (r.log.bags || 0), 0) / rows.reduce((n, r) => n + r.log.battles, 0)).toFixed(0)} 符石，逃生时场上还剩 ${(rows.reduce((n, r) => n + (r.log.left || 0), 0) / rows.reduce((n, r) => n + r.log.battles, 0)).toFixed(0)} 只怪`);
console.log(`  房间：木桩试炼 ${avg(r => r.log.dummy || 0).toFixed(1)} 次（人均命中 ${avg(r => r.log.dummyHits || 0).toFixed(0)}、误伤小可爱 ${avg(r => r.log.dummyBad || 0).toFixed(1)}），奇遇 ${avg(r => r.log.npc || 0).toFixed(1)} 次，陷阱躲避 ${avg(r => r.log.trap || 0).toFixed(1)} 次（人均存活 ${avg(r => r.log.trap ? r.log.trapTime / r.log.trap : 0).toFixed(0)} 秒），解密 ${avg(r => r.log.puzzle || 0).toFixed(1)} 次（人均完成度 ${(avg(r => r.log.puzzle ? r.log.puzProg / r.log.puzzle : 0) * 100).toFixed(0)}%）；黑市 ${avg(r => r.log.black || 0).toFixed(1)} 人次，福星 ${avg(r => r.log.fortune || 0).toFixed(1)} 人次`);
