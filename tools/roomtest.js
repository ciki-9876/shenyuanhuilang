/* 房间玩法的逻辑自测（Node，不依赖浏览器）：解锁、图鉴技能、异变圣物 / 遗物、木桩试炼、安全屋（商人、奇遇 NPC、出口）。
 * 用法：node tools/roomtest.js */
'use strict';
const path = require('path');
globalThis.window = globalThis;
const root = process.argv[2] || path.join(__dirname, '..');
require(path.join(__dirname, '..', 'js', 'vendor', 'yuka-goal.js'));
for (const f of ['data', 'util', 'stats', 'meta', 'run', 'logic', 'ai', 'bot', 'minigame', 'traps', 'puzzles']) require(path.join(root, 'js', f + '.js'));
const G = globalThis.G;
const mem = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
function fresh(team) {
  const s = G.Meta.newSave(); G.Meta.load(mem()); G.Meta.save = s;
  for (const id of Object.keys(s.chars)) { s.chars[id].owned = true; s.chars[id].lv = 17; }
  if (team) s.team = Object.keys(s.chars).filter(id => id !== s.active).slice(0, 3);
  return s;
}
const ids = Object.keys(G.CHARS);
console.log('角色', ids.join(','), '| 新存档全解锁', ids.every(id => G.Meta.newSave().chars[id].owned));
console.log('异变圣物', G.MUT_RELICS.length, '| 异变遗物', ids.map(id => G.mutItemsFor(id).length).join('/'), '合计', ids.reduce((a, id) => a + G.mutItemsFor(id).length, 0));
const sk = G.monsterSkills('sk_mage'); console.log('图鉴技能示例 sk_mage:', JSON.stringify(sk));
console.log('首领技能条数:', G.CFG.ACTS.map(a => G.monsterSkills(a.boss).length).join('/'), '| 未知类型返回', JSON.stringify(G.monsterSkills('nope')));

// 常规三选一不出异变
{
  const s = fresh(true), run = G.Run.create(s, s.active, 5);
  let bad = 0;
  for (const m of G.Run.members(run)) for (let i = 0; i < 200; i++) { for (const r of G.Run.offerRelics(run, i % 2 === 0, m)) if (r.mut) bad++; for (const o of G.Run.offerItems(run, i % 3, m)) if (o.item.mut) bad++; }
  console.log('常规三选一里出现异变的次数（应为 0）:', bad);
}
// 木桩试炼：单人 / 四人
for (const team of [false, true]) {
  const s = fresh(team), run = G.Run.create(s, s.active, 11);
  for (const m of G.Run.members(run)) { G.Run.takeRelic(run, G.Run.relicsOf(m.charId).find(r => r.slot === 'q').id, s, m); }
  const gold0 = run.gold, soul0 = run.soul, hp0 = run.hp;
  const RS = G.roomSim(run, 'dummy', 77);
  const res = RS.room.res, offers = G.roomApply(run, RS);
  console.log(team ? '四人' : '单人', '木桩用时', RS.room.t.toFixed(1), '敌人', RS.enemies.length, 'S.over', RS.over,
    '| 命中', res.members.map(x => x.hits).join('/'), '金币', res.members.map(x => x.gold).join('/'), '符石', res.members.map(x => x.soul).join('/'),
    '碎片', res.members.map(x => x.frag).join('/'), '误伤', res.members.map(x => x.bad).join('/'), '三选一', offers.map(o => o.tier).join('/'),
    '| 写回：金币', run.gold - gold0, '符石', run.soul - soul0, '生命', hp0, '→', run.hp);
}
// 安全屋：常规商人必出；奇遇 NPC 每章正好 CFG.SAFE_NPC_PER_ACT 次
{
  const s = fresh(false), cnt = { black: 0, fortune: 0, healer: 0, smith: 0, gamble: 0, altar: 0, lost: 0, traveler: 0 }, want = G.CFG.SAFE_NPC_PER_ACT;
  let visits = 0, notExact = 0, noMerchant = 0, unknown = 0;
  for (let i = 0; i < 500; i++) {
    const run = G.Run.create(s, s.active, 100 + i);
    for (let a = 0; a < 3; a++) {                    // 第 1 章 15 次安全屋（没有前一章的首领），之后每章 16 次（首领之后的那次算下一章的第一次）
      run.act = a; let n = 0;
      for (const layer of (a ? [-1] : []).concat([...Array(15).keys()])) {
        run.layer = layer; const sh = G.Run.safeHouse(run); visits++;
        if (!sh.stalls.length || sh.stalls[0].type !== 'regular') noMerchant++;
        if (sh.npc) { n++; if (sh.npc in cnt) cnt[sh.npc]++; else unknown++; }
      }
      if (n !== want) notExact++;
    }
  }
  console.log(`500 局 × 3 章共 ${visits} 次安全屋：奇遇 NPC 次数不是 ${want} 的章数（应为 0）: ${notExact}，缺常规商人（应为 0）: ${noMerchant}，未知 NPC（应为 0）: ${unknown}`);
  console.log('奇遇 NPC 种类分布：', Object.keys(cnt).map(k => k + ' ' + cnt[k]).join('，'));
  const run = G.Run.create(s, s.active, 3); run.soul = 2000;
  for (const type of ['regular', 'black', 'fortune']) {
    const sh = G.Run.stallStock(run, { type }, run);
    if (type === 'black') {
      console.log('黑市：', sh.items.map(o => o.item.name + '[' + G.ITEM_TIERS[o.rar].n + '] ' + o.item.desc(o.rar)).join(' ｜ '));
      console.log('      ', sh.relics.map(r => r.name + '：' + r.desc).join(' ｜ '));
      const before = run.st.m.lmbDmg;
      const okI = G.Run.takeItem(run, sh.items[0].key, s, run), okR = G.Run.takeRelic(run, sh.relics[0].id, s, run);
      console.log('      买异变遗物', okI, '买异变圣物', okR, '| 修正键 lmbDmg', before, '→', run.st.m.lmbDmg, 'dmgTaken', run.st.m.dmgTaken, '圣物数', run.relics.length, '遗物数', run.items.length);
    } else if (type === 'regular') console.log('常规：', sh.offers.map(o => o.item.name + ' ' + o.price).join(' / '), '| 药剂', sh.potion.price);
    else console.log('福星：', sh.gifts.map(g => g.label).join(' / '));
  }
}
// 安全屋的房间：商人、奇遇 NPC、出口
{
  const s = fresh(false), run = G.Run.create(s, s.active, 9);
  const RS = G.createRoom(run, 'safe', { seed: 4, act: 0, stalls: [{ type: 'regular' }], npc: 'healer' });
  const far = G.roomInteract(RS);
  RS.p.x = RS.room.npc.x; RS.p.d = RS.room.npc.d - 2; const q = G.roomInteract(RS);
  RS.p.x = RS.room.exit.x; RS.p.d = RS.room.exit.d - 2; const ex = G.roomInteract(RS);
  RS.p.x = RS.room.stalls[0].x; RS.p.d = RS.room.stalls[0].d - 2; const st = G.roomInteract(RS);
  console.log('安全屋：离得远时', far, '| 走近 NPC', q && q.type, '| 走近出口', ex && ex.type, '| 走近商人', st && st.type, '| 摊位', RS.room.stalls.map(x => x.type).join(','));
  const ev = G.EVENTS.find(e => e.id === 'healer');
  run.hp = Math.round(run.hpMax * 0.5);
  const res = G.Run.event(run, ev, ev.options[0].id, s);
  console.log('医师：', JSON.stringify(res), '生命', Math.round(run.hpMax * 0.5), '→', run.hp, '（应为上限的 85%）');
  // 地图上不再有商店房
  let shops = 0, nodes = 0;
  for (let i = 0; i < 50; i++) { const r = G.Run.create(s, s.active, 300 + i); for (const act of r.map) for (const row of act) for (const nd of row) { nodes++; if (nd.type === 'shop') shops++; } for (let a = 0; a < 3; a++) for (let l = 0; l < 15; l++) { r.act = a; r.layer = l; if (G.Run.resolve(r, { type: 'event', layer: l }) === 'shop') shops++; } }
  console.log(`50 局的地图共 ${nodes} 个房间，商店房数量（应为 0）: ${shops}`);
}
