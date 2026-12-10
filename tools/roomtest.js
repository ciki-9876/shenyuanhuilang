/* 房间玩法的逻辑自测（Node，不依赖浏览器）：解锁、图鉴技能、异变圣物 / 遗物、木桩试炼、三类摊位、奇遇。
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
// 摊位分布
{
  const s = fresh(false), run = G.Run.create(s, s.active, 3), cnt = { regular: 0, black: 0, fortune: 0, n: 0 };
  for (let i = 0; i < 2000; i++) { const st = G.Run.roomStalls(run); cnt.n++; for (const x of st) cnt[x.type]++; }
  console.log('2000 间商店：常规', cnt.regular, '黑市', cnt.black, '福星', cnt.fortune);
  run.soul = 2000;
  for (const type of ['regular', 'black', 'fortune']) {
    const st = { type, gear: type === 'regular', rar: 2 }, sh = G.Run.stallStock(run, st, run);
    if (type === 'black') {
      console.log('黑市：', sh.items.map(o => o.item.name + '[' + G.ITEM_TIERS[o.rar].n + '] ' + o.item.desc(o.rar)).join(' ｜ '));
      console.log('      ', sh.relics.map(r => r.name + '：' + r.desc).join(' ｜ '));
      const before = run.st.m.lmbDmg;
      const okI = G.Run.takeItem(run, sh.items[0].key, s, run), okR = G.Run.takeRelic(run, sh.relics[0].id, s, run);
      console.log('      买异变遗物', okI, '买异变圣物', okR, '| 修正键 lmbDmg', before, '→', run.st.m.lmbDmg, 'dmgTaken', run.st.m.dmgTaken, '圣物数', run.relics.length, '遗物数', run.items.length);
    } else if (type === 'regular') console.log('常规：', sh.offers.map(o => o.item.name + ' ' + o.price).join(' / '), '| 药剂', sh.potion.price, '| 装备', sh.gear && sh.gear.price);
    else console.log('福星：', sh.gifts.map(g => g.label).join(' / '));
  }
}
// 奇遇
{
  const s = fresh(false), run = G.Run.create(s, s.active, 9);
  const ev = G.EVENTS[0], RS = G.createRoom(run, 'npc', { seed: 4, act: 0, ev });
  const far = G.roomInteract(RS); RS.p.x = RS.room.npc.x; RS.p.d = RS.room.npc.d - 2; const q = G.roomInteract(RS);
  console.log('奇遇：离得远时', far, '走近后', q && q.type);
  const res = G.Run.event(run, ev, ev.options[0].id, s);
  console.log('奇遇：NPC', q && q.type, '互动距离', q && Math.hypot(q.x - RS.p.x, q.d - RS.p.d).toFixed(1), '| 结果', JSON.stringify(res));
}
