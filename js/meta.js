/* 深渊回廊 — 存档与局外养成：货币、角色升级 / 升阶、装备、召唤。
 * 纯逻辑，不依赖 three.js 和 DOM；存储介质由外部注入（浏览器里是 localStorage，模拟里是内存对象）。 */
(function (G) {
  'use strict';
  const CFG = G.CFG, CHARS = G.CHARS, RELIC = G.RELIC, ST = G.ST;
  const Meta = G.Meta = {};
  const KEY = 'abyss-corridor-save-v2';
  Meta.save = null; Meta.store = null;

  // ---------------------------------------------------------------- 存档
  Meta.newSave = function () {
    const chars = {};
    for (const id of G.CHAR_IDS) chars[id] = { owned: true, lv: 1, asc: 0, eid: 0 };      // 全部角色一开始就解锁
    return { v: 2, gold: 1200, exp: 1000, jade: 1600, chars, relics: [], nextId: 1, equip: {}, team: [], keys: {}, active: 'erin', pity5: 0, pity4: 0, pulls: 0, runs: 0, wins: 0, bestAct: 0, mute: false };
  };
  Meta.load = function (store) {
    Meta.store = store;
    let s = null;
    try { s = JSON.parse(store.getItem(KEY)); } catch (e) { s = null; }
    const base = Meta.newSave();
    if (!s || s.v !== 2) s = base;
    else {
      // 旧存档缺字段时用默认值补齐
      for (const k in base) if (s[k] === undefined) s[k] = base[k];
      for (const id of G.CHAR_IDS) if (!s.chars[id]) s.chars[id] = base.chars[id];
    }
    for (const id of G.CHAR_IDS) s.chars[id].owned = true;                 // 已有存档也一并解锁
    Meta.save = s;
    return s;
  };
  Meta.persist = function () {
    try { Meta.store.setItem(KEY, JSON.stringify(Meta.save)); } catch (e) { /* 存储满了就算了，不影响本局 */ }
  };
  Meta.reset = function () { Meta.save = Meta.newSave(); Meta.persist(); };
  /** 新手提示：每条只出现一次（记在存档里）。第一次看到返回 false，之后返回 true。 */
  Meta.hintDone = function (key) {
    const s = Meta.save;
    if (!s.hints) s.hints = {};
    if (s.hints[key]) return true;
    s.hints[key] = 1; Meta.persist();
    return false;
  };
  Meta.resetHints = function () { Meta.save.hints = {}; Meta.persist(); };
  Meta.relic = function (id) { return Meta.save.relics.find(r => r.id === id) || null; };

  // ---------------------------------------------------------------- 装备
  /** 随机生成一件装备：部位、套装、主词条、副词条都随机。 */
  Meta.rollRelic = function (rnd, rar, slot) {
    const R = RELIC;
    slot = slot || R.slots[Math.floor(rnd() * 6)][0];
    const kind = slot === 'sphere' || slot === 'rope' ? 'planar' : 'cavern';
    const sets = Object.keys(R.sets).filter(k => R.sets[k].kind === kind);
    const mains = R.main[slot], mk = mains[Math.floor(rnd() * mains.length)];
    const r = { id: Meta.save.nextId++, slot, set: sets[Math.floor(rnd() * sets.length)], rar, lv: 0, main: { k: mk[0], b: mk[1] }, subs: [] };
    const keys = Object.keys(R.sub).filter(k => k !== mk[0]);
    for (let i = 0; i < R.rar[rar].sub && keys.length; i++) {
      const k = keys.splice(Math.floor(rnd() * keys.length), 1)[0];
      r.subs.push({ k, n: 1, v: R.sub[k] * R.rar[rar].f * (0.8 + rnd() * 0.4) });
    }
    return r;
  };
  Meta.relicCost = function (r) { return 60 * (r.rar + 1) * (r.lv + 1); };
  /** 强化一次。每 +3 级强化一次副词条：没满就先加一条新的，满了就随机加在已有的一条上。 */
  Meta.upgradeRelic = function (id, free) {
    const r = Meta.relic(id);
    if (!r || r.lv >= RELIC.rar[r.rar].max) return false;
    if (!free) {
      const c = Meta.relicCost(r);
      if (Meta.save.gold < c) return false;
      Meta.save.gold -= c;
    }
    r.lv++;
    if (r.lv % 3 === 0) {
      const f = RELIC.rar[r.rar].f, cap = Math.max(4, RELIC.rar[r.rar].sub);
      const keys = Object.keys(RELIC.sub).filter(k => k !== r.main.k && !r.subs.some(s => s.k === k));
      const v = k => RELIC.sub[k] * f * (0.8 + Math.random() * 0.4);
      if (r.subs.length < cap && keys.length) { const k = keys[Math.floor(Math.random() * keys.length)]; r.subs.push({ k, n: 1, v: v(k) }); }
      else if (r.subs.length) { const s = r.subs[Math.floor(Math.random() * r.subs.length)]; s.n++; s.v += v(s.k); }
    }
    Meta.persist();
    return true;
  };
  /** 给一件装备打分（自动装备用）：品质、等级、主词条、副词条综合。 */
  Meta.score = function (r) {
    const f = RELIC.rar[r.rar].f, mv = ST.relicMain(r);
    let s = r.rar * 100 + r.lv * 3;
    s += /Flat$/.test(r.main.k) ? mv / 15 : mv * 100;
    for (const sub of r.subs) s += sub.v / (RELIC.sub[sub.k] * f) * 3;
    return s;
  };
  Meta.equip = function (charId, relicId) {
    const r = Meta.relic(relicId);
    if (!r) return false;
    for (const id in Meta.save.equip) { const e = Meta.save.equip[id]; for (const sl in e) if (e[sl] === relicId) delete e[sl]; }
    (Meta.save.equip[charId] || (Meta.save.equip[charId] = {}))[r.slot] = relicId;
    Meta.persist();
    return true;
  };
  Meta.unequip = function (charId, slot) { const e = Meta.save.equip[charId]; if (e && e[slot]) { delete e[slot]; Meta.persist(); } };
  /** 每个部位自动换上评分最高的一件。 */
  Meta.autoEquip = function (charId) {
    const used = new Set(Object.values(Meta.save.equip[charId] || {}));
    for (const [slot] of RELIC.slots) {
      let best = null, bs = -1;
      for (const r of Meta.save.relics) {
        if (r.slot !== slot || used.has(r.id)) continue;
        const s = Meta.score(r);
        if (s > bs) { bs = s; best = r; }
      }
      if (best) { Meta.equip(charId, best.id); used.add(best.id); }
    }
  };

  // ---------------------------------------------------------------- 角色升级与升阶
  Meta.levelCost = function (lv) { return { exp: 12 + 4 * lv, gold: 20 + 6 * lv }; };
  /** 最多能连升几级（不扣资源）。 */
  Meta.canLevel = function (charId, n) {
    const c = Meta.save.chars[charId], s = Meta.save;
    let k = 0, exp = s.exp, gold = s.gold, lv = c.lv;
    while (k < n && lv < CFG.MAX_LEVEL) {
      const cost = Meta.levelCost(lv);
      if (exp < cost.exp || gold < cost.gold) break;
      exp -= cost.exp; gold -= cost.gold; lv++; k++;
    }
    return k;
  };
  Meta.levelUp = function (charId, n) {
    const s = Meta.save, c = s.chars[charId];
    if (!c.owned) return 0;
    let k = 0;
    while (k < n && c.lv < CFG.MAX_LEVEL) {
      const cost = Meta.levelCost(c.lv);
      if (s.exp < cost.exp || s.gold < cost.gold) break;
      s.exp -= cost.exp; s.gold -= cost.gold; c.lv++; k++;
    }
    if (k) Meta.persist();
    return k;
  };
  /** 升阶（魂印）：每阶消耗 1 个魂印碎片，材料只能召唤获得。 */
  Meta.ascend = function (charId) {
    const c = Meta.save.chars[charId];
    if (c.asc >= 6 || c.eid < 1) return false;
    c.eid--; c.asc++;
    Meta.persist();
    return true;
  };
  Meta.setActive = function (charId) { if (Meta.save.chars[charId].owned) { Meta.save.active = charId; Meta.persist(); } };

  // ---------------------------------------------------------------- 召唤
  /**
   * 抽 n 次。传说：解锁角色或对应魂印碎片；史诗：装备或魂印碎片；稀有 / 普通：装备。
   * 50 抽必出传说，10 抽必出史诗以上。
   */
  Meta.pull = function (n) {
    const s = Meta.save, Gc = G.GACHA;
    if (s.jade < Gc.cost * n) return null;
    s.jade -= Gc.cost * n;
    const pick = a => a[Math.floor(Math.random() * a.length)], out = [];
    for (let i = 0; i < n; i++) {
      s.pulls++; s.pity5++; s.pity4++;
      const r = Math.random();
      let tier = r < Gc.legend ? 3 : r < Gc.legend + Gc.epic ? 2 : r < Gc.legend + Gc.epic + Gc.rare ? 1 : 0;
      if (s.pity5 >= Gc.pity5) tier = 3;
      else if (s.pity4 >= Gc.guarantee4 && tier < 2) tier = 2;
      if (tier === 3) s.pity5 = 0;
      if (tier >= 2) s.pity4 = 0;
      const owned = G.CHAR_IDS.filter(id => s.chars[id].owned), un = G.CHAR_IDS.filter(id => !s.chars[id].owned);
      if (tier === 3) {
        const id = un.length && Math.random() < 0.8 ? pick(un) : pick(G.CHAR_IDS), c = s.chars[id];
        if (!c.owned) { c.owned = true; out.push({ t: 'char', id }); } else { c.eid++; out.push({ t: 'eid', id }); }
      } else if (tier === 2 && owned.length && Math.random() < 0.4) {
        const id = pick(owned); s.chars[id].eid++; out.push({ t: 'eid', id });
      } else {
        const rel = Meta.rollRelic(Math.random, tier);
        s.relics.push(rel); out.push({ t: 'relic', id: rel.id, rar: tier });
      }
    }
    Meta.persist();
    return out;
  };

  // ---------------------------------------------------------------- 结算奖励
  Meta.addRewards = function (r) {
    const s = Meta.save;
    s.gold += Math.round(r.gold || 0); s.exp += Math.round(r.exp || 0); s.jade += Math.round(r.jade || 0);
    const got = [];
    for (const rar of r.relics || []) { const rel = Meta.rollRelic(Math.random, rar); s.relics.push(rel); got.push(rel); }
    Meta.persist();
    return got;
  };
})(globalThis.G = globalThis.G || {});
