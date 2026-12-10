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
  const eventIds = G.CFG.SAFE_NPC_MIX.map(x => x[0]).filter(id => id !== 'black' && id !== 'fortune'), missing = eventIds.filter(id => !G.EVENTS.some(e => e.id === id));
  console.log('要站着说话的奇遇 NPC（' + eventIds.join('、') + '）在 G.EVENTS 里缺的（应为空）:', missing.join(',') || '无');
  for (const id of ['black', 'fortune', 'healer']) { const RS = G.createRoom(G.Run.create(s, s.active, 4), 'safe', { seed: 4, act: 0, stalls: [{ type: 'regular' }].concat(id === 'black' || id === 'fortune' ? [{ type: id }] : []), npc: id }); console.log('安全屋里奇遇是', id, '→ NPC', RS.room.npc ? RS.room.npc.ev : '无', '| 事件', RS.room.ev ? RS.room.ev.name : '无', '| 摊位', RS.room.stalls.map(x => x.type).join(',')); }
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
// 局内道具的投放（第十一版批 3）：可叠加、三选一偏向主技能、越买越贵、保底、冥想给钱
{
  const s = fresh(false), run = G.Run.create(s, s.active, 21);
  const it = G.itemsFor(run.charId).find(x => x.id === run.charId + '_q_dmg'), one = (() => { const m = G.ST.newMods(); it.apply(m, 1); return m.qDmg; })();
  const ok1 = G.Run.takeItem(run, it.id + '@1', s, run), ok2 = G.Run.takeItem(run, it.id + '@1', s, run), ok3 = G.Run.takeItem(run, it.id + '@1', s, run);
  console.log('叠加：第 1 次', ok1, '第 2 次', ok2, '第 3 次（应失败）', ok3, '| 修正键 qDmg', run.st.m.qDmg.toFixed(3), '（一件是', one.toFixed(3), '，两件应翻倍）| 遗物数', run.items.length);
  let shown = 0;
  for (let i = 0; i < 300; i++) for (const o of G.Run.offerItems(run, 1, run)) if (o.item.id === it.id) shown++;
  console.log('300 次三选一里出现已叠满的遗物（应为 0）:', shown);
  const r2 = G.Run.create(s, s.active, 22);
  G.Run.takeItem(r2, G.itemsFor(r2.charId).find(x => x.slot === 'q').id + '@0', s, r2);
  let miss = 0, mainShare = 0;
  for (let i = 0; i < 300; i++) { const of = G.Run.offerItems(r2, 1, r2); if (!of.some(o => o.item.slot === 'q')) miss++; mainShare += of.filter(o => o.item.slot === 'q').length / of.length; }
  console.log('300 次三选一里没有主技能遗物的次数（应为 0）:', miss, '| 主技能遗物占比', (mainShare / 300 * 100).toFixed(0) + '%');
  const price = (r, n, act) => { r.act = act; r.relics = []; r.items = []; for (let i = 0; i < n; i++) r.items.push(G.itemsFor(r.charId)[i].id + '@0'); return G.Run.stallStock(r, { type: 'regular' }, r); };
  const p0 = price(run, 0, 0), p10 = price(run, 10, 0), p20 = price(run, 10, 2);
  console.log('常规商人三件的价格：0 件道具', p0.offers.map(o => o.price).join('/'), '| 10 件道具', p10.offers.map(o => o.price).join('/'), '| 10 件道具 · 第三幕', p20.offers.map(o => o.price).join('/'), '| 药剂', p0.potion.price, '→', p20.potion.price);
  run.act = 0; const b0 = G.Run.stallStock(run, { type: 'black' }, run); run.act = 2; const b2 = G.Run.stallStock(run, { type: 'black' }, run);
  console.log('黑市遗物价格：第一幕', b0.prices.join('/'), '→ 第三幕', b2.prices.join('/'), '| 异变圣物', b0.relicPrices.join('/'), '→', b2.relicPrices.join('/'));
  const r3 = G.Run.create(s, s.active, 23);
  G.Run.endRoom(r3); G.Run.endRoom(r3);
  const g1 = G.Run.safeHouse(r3).gifts.length;                       // 连续 2 间房没拿到：送
  G.Run.takeItem(r3, G.itemsFor(r3.charId)[0].id + '@0', s, r3); G.Run.endRoom(r3); G.Run.endRoom(r3);
  const g2 = G.Run.safeHouse(r3).gifts.length;                       // 拿到后只过了 1 间房：不送
  G.Run.endRoom(r3);
  const g3 = G.Run.safeHouse(r3).gifts.length;                       // 又过 1 间：送
  console.log('保底：连续 2 间房没拿到 → 送', g1, '（应为 1）；拿到后再过 1 间 → 送', g2, '（应为 0）；再过 1 间 → 送', g3, '（应为 1）');
  const s0 = r3.soul;
  console.log('冥想：', G.Run.rest(r3, 'meditate'), '符石', s0, '→', r3.soul);
}

// 队友自己挑（第十一版批 P0）：按自己的套路挑，优先主技能；开局圣物优先法术
{
  const s = fresh(true), run = G.Run.create(s, s.active, 31), mems = G.Run.members(run);
  for (const m of mems) { const r = G.Run.autoRelic(run, m, true, s); console.log(m === run ? '队长' : '队友', m.charId, '开局圣物', r && r.name, '| 技能等级', JSON.stringify(m.skills)); }
  const mate = mems[1], main = G.Run.plan(mate)[0];
  let hits = 0, n = 0;
  for (let i = 0; i < 100; i++) { const o = G.Run.autoItem(run, mate, 1, s); if (o) { n++; if (o.item.slot === main) hits++; } }
  const cap = G.Run.itemsOf(mate.charId).filter(it => !it.mut && it.slot === main).length * G.CFG.ITEM_STACK_MAX;
  console.log('队友连拿 100 件：主技能（' + main + '）的件数', hits, '（应等于主技能能叠的总数 ' + cap + '，叠满后才会去投别的技能）；拿到', n, '件');
  const solo = G.Run.create(fresh(false), 'erin', 32);
  console.log('单人开局圣物', G.Run.autoRelic(solo, solo, true, s) && solo.relics.length, '件；一件遗物都没有时 autoItem 给 40 符石：', (() => { const r2 = G.Run.create(fresh(false), 'erin', 33); for (const it of G.Run.itemsOf('erin')) { if (!it.mut) { G.Run.takeItem(r2, it.id + '@0', s, r2); G.Run.takeItem(r2, it.id + '@0', s, r2); } } const before = r2.soul, o = G.Run.autoItem(r2, r2, 1, s); return o === null && r2.soul === before + 40; })());
}

// 可玩性优化 P1：奇遇预告、刷新货架、遗物卡的边际变化
{
  const s = fresh(false), run = G.Run.create(s, s.active, 41);
  let same = 0, n = 0; const seen = {};
  for (const act of run.map) for (const row of act) for (const nd of row) {
    if (nd.type === 'boss' && nd.act === 2) continue;                  // 最终首领之后没有安全屋
    const peek = G.Run.peekSafe(run, nd);
    run.act = nd.act; run.cur = nd.id; run.layer = nd.layer;          // 假装进了这间房
    const sh = G.Run.safeHouse(run);
    n++; if (sh.npc === peek) same++; if (peek) seen[peek] = (seen[peek] || 0) + 1;
  }
  console.log(`奇遇预告：${n} 个房间，预告和兑现一致 ${same}（应相等）；预告到的奇遇`, JSON.stringify(seen));
  run.act = 0; const c0 = G.Run.rerollCost(run, { type: 'regular' }); run.act = 2; const c2 = G.Run.rerollCost(run, { type: 'regular' }), c2b = G.Run.rerollCost(run, { type: 'regular', rerolls: 1 }); run.act = 0;
  console.log('刷新货架：第一幕', c0, '→ 第三幕', c2, '；第三幕第二次', c2b);
  const it = G.Run.itemsOf(run.charId).find(x => x.id === run.charId + '_q_dmg'), d0 = G.Run.itemDelta(run, run, it, 0);
  G.Run.takeItem(run, it.id + '@0', s, run);
  console.log('遗物卡的边际变化：没有时「' + d0 + '」| 已有 1 层时「' + G.Run.itemDelta(run, run, it, 0) + '」');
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
