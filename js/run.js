/* 深渊回廊 — 一局远征：房间树地图、房间规格、宝箱三选一、商店 / 休整 / 事件、结算。
 * 纯逻辑，不依赖 three.js 和 DOM。 */
(function (G) {
  'use strict';
  const CFG = G.CFG, CHARS = G.CHARS, ST = G.ST, U = G.U, Meta = G.Meta;
  const Run = G.Run = {};

  // ---------------------------------------------------------------- 地图
  /** 生成一幕的房间树。复刻《杀戮尖塔》：7 列 × 15 层的网格上铺 6 条互不交叉的路径，没被路径经过的房间删掉；
   *  第 1 层全是战斗、第 9 层全是宝箱、第 15 层全是休整，其余按概率随机并遵守摆放规则；顶上接首领。 */
  const MAP_W = 7, MAP_H = 15, MAP_PATHS = 6;
  const MAP_ODDS = [['battle', 45], ['event', 22], ['elite', 16], ['rest', 12], ['shop', 5]];
  const SHOP_MIN_LAYER = 8;         // 商店最早出现在第 8 层（f = 层号 + 1）：前 7 层还在攒钱，太早遇到也买不起
  const SHOP_MIN_PER_ACT = 2;       // 每幕至少两家：太早的商店没钱买，太少的商店钱花不掉
  function makeMap(rnd, act) {
    const grid = [];
    for (let y = 0; y < MAP_H; y++) {
      const row = [];
      for (let x = 0; x < MAP_W; x++) row.push({ id: act + '-' + y + '-' + x, act, layer: y, idx: x, n: MAP_W, type: null, next: [], prev: [] });
      grid.push(row);
    }
    // 6 条路径：起点随机（头两条的起点不能相同）；每一步在「直走 / 左 / 右」里随机选，左移或右移不能和已有路径交叉
    const starts = [];
    for (let i = 0; i < MAP_PATHS; i++) {
      let x = Math.floor(rnd() * MAP_W);
      if (i < 2 && starts.includes(x)) { i--; continue; }
      starts.push(x);
      for (let y = 0; y < MAP_H - 1; y++) {
        const opts = [x];
        if (x > 0 && !grid[y][x - 1].next.includes(grid[y + 1][x].id)) opts.push(x - 1);
        if (x < MAP_W - 1 && !grid[y][x + 1].next.includes(grid[y + 1][x].id)) opts.push(x + 1);
        const nx = opts[Math.floor(rnd() * opts.length)];
        const a = grid[y][x], b = grid[y + 1][nx];
        if (!a.next.includes(b.id)) { a.next.push(b.id); b.prev.push(a.id); }
        x = nx;
      }
    }
    // 没被任何路径经过的房间删掉
    const layers = grid.map(row => row.filter(nd => nd.prev.length || nd.next.length));      // 第 1 层没被选作起点的房间也一并删掉
    const byId = {};
    for (const row of layers) for (const nd of row) byId[nd.id] = nd;
    // 分配房间类型（自下而上，这样查「上一个房间」时它已经定了）
    for (const row of layers) for (const nd of row) {
      const f = nd.layer + 1;
      if (f === 1) { nd.type = 'battle'; continue; }
      if (f === 9) { nd.type = 'chest'; continue; }
      if (f === 15) { nd.type = 'rest'; continue; }
      for (let tries = 0; tries < 60 && !nd.type; tries++) {
        const t = rnd.weighted(MAP_ODDS);
        if ((t === 'elite' || t === 'rest') && f < 6) continue;                              // 精英和休整不能出现在第 6 层以下
        if (t === 'shop' && f < SHOP_MIN_LAYER) continue;                                    // 商店不能出现在第 8 层以下
        if (t === 'rest' && f === 14) continue;                                               // 休整不能出现在第 14 层
        if ((t === 'elite' || t === 'rest' || t === 'shop') && nd.prev.some(id => byId[id].type === t)) continue;   // 精英 / 商店 / 休整不能相连
        // 一个房间分出两条路时，两边的目的地类型必须不同
        let clash = false;
        for (const pid of nd.prev) {
          const sibs = byId[pid].next;
          if (sibs.length < 2) continue;
          for (const sid of sibs) if (sid !== nd.id && byId[sid].type === t) clash = true;
        }
        if (!clash) nd.type = t;
      }
      if (!nd.type) nd.type = 'event';
    }
    // 每幕至少两家商店：商店被推到第 8 层以后，数量太少的话攒下的钱就花不出去——
    // 不够就把第 8 层以后的事件 / 战斗房间补成商店（原来每幕 3 家以上，全靠前 7 层的「？？」开出来）
    for (let have = layers.reduce((n, row) => n + row.filter(nd => nd.type === 'shop').length, 0); have < SHOP_MIN_PER_ACT; have++) {
      const cand = [];
      for (const row of layers) for (const nd of row) {
        const f = nd.layer + 1;
        if (f < SHOP_MIN_LAYER || f >= MAP_H) continue;
        if (nd.type !== 'event' && nd.type !== 'battle') continue;
        if (nd.prev.some(id => byId[id].type === 'shop')) continue;
        cand.push(nd);
      }
      if (!cand.length) break;
      cand[Math.floor(rnd() * cand.length)].type = 'shop';
    }
    // 首领：第 15 层的所有房间都连到它
    const boss = { id: act + '-15-3', act, layer: MAP_H, idx: 3, n: MAP_W, type: 'boss', next: [], prev: [] };
    for (const nd of layers[MAP_H - 1]) { nd.next.push(boss.id); boss.prev.push(nd.id); }
    layers.push([boss]);
    return layers;
  }
  /** 「？？」房间进去才知道是什么：事件、战斗、商店或宝箱。 */
  Run.resolve = function (run, node) {
    if (node.type !== 'event') return node.type;
    if (node.layer + 1 < SHOP_MIN_LAYER) return run.rnd.weighted([['event', 69], ['battle', 22], ['chest', 9]]);      // 前 7 层的「？？」不会开出商店
    return run.rnd.weighted([['event', 60], ['battle', 22], ['shop', 9], ['chest', 9]]);
  };
  Run.node = function (run, id) {
    for (const act of run.map) for (const row of act) for (const nd of row) if (nd.id === id) return nd;
    return null;
  };
  /** 当前可以选的下一个房间。 */
  Run.options = function (run) {
    if (run.cur) return Run.node(run, run.cur).next.map(id => Run.node(run, id));
    return run.map[run.act][0];
  };

  // ---------------------------------------------------------------- 开局与面板
  Run.create = function (save, charId, seed) {
    const run = { seed, rnd: U.rng(seed), charId, act: 0, layer: -1, cur: null, map: [], hp: 0, hpMax: 0, st: null,
      skills: { lmb: 1, rmb: 1, q: 0, w: 0, e: 0 },          // 技能等级：0 = 未解锁。开局只有轻击和重击
      relics: [], items: [],                                  // 圣物 id；遗物 key（id@品质）
      soul: 0, rooms: 0, bosses: 0, gold: 0, exp: 0, jade: 0, drops: [], total: { gold: 0, exp: 0, jade: 0, relics: 0 }, over: false, won: false, mates: [] };
    // 队友：存档里「编队」选的角色（最多 3 个，不含队长，没解锁的不上）。每个队友有自己的等级、装备、局内道具和符石。
    const team = (save.team || []).filter(id => id !== charId && save.chars[id] && save.chars[id].owned).slice(0, 3);
    for (const id of team) run.mates.push({ charId: id, st: null, hp: 0, hpMax: 0, skills: { lmb: 1, rmb: 1, q: 0, w: 0, e: 0 }, relics: [], items: [], soul: 0 });
    for (let a = 0; a < CFG.ACTS.length; a++) run.map.push(makeMap(run.rnd, a));
    for (const m of Run.members(run)) { Run.refresh(run, save, m); m.hp = m.hpMax; }
    return run;
  };
  /** 队伍成员：第 0 个是队长（就是 run 本身），后面是队友。下面的函数都带一个可选的 m（对哪个成员操作），默认队长。 */
  Run.members = function (run) { return [run].concat(run.mates || []); };
  /** 按序号取队伍成员：0 是队长，1..3 是队友。 */
  Run.member = function (run, i) { return i > 0 ? (run.mates || [])[i - 1] || run : run; };
  Run.relicsOf = function (charId) { return G.RELICS[charId].concat(G.RELICS_UNIVERSAL, G.MUT_RELICS); };      // 含黑市的异变圣物
  Run.itemsOf = function (charId) { return G.itemsFor(charId).concat(G.mutItemsFor(charId)); };                 // 含黑市的异变遗物
  /** 局内道具（圣物 + 遗物）合成的修正。只作用于技能，不改角色面板。 */
  Run.mods = function (run, m) {
    m = m || run;
    const out = ST.newMods(), rel = Run.relicsOf(m.charId), items = Run.itemsOf(m.charId);
    for (const id of m.relics) { const r = rel.find(x => x.id === id); if (r) r.apply(out); }
    for (const key of m.items) { const at = key.lastIndexOf('@'), it = items.find(x => x.id === key.slice(0, at)); if (it) it.apply(out, +key.slice(at + 1)); }
    return out;
  };
  /** 重新计算面板。生命上限变高时按增量补血。 */
  Run.refresh = function (run, save, m) {
    m = m || run;
    const st = ST.charStats(save, m.charId, Run.mods(run, m)), old = m.hpMax || 0;
    m.st = st; m.hpMax = st.hp;
    if (old) m.hp = Math.max(1, Math.min(st.hp, m.hp + Math.max(0, st.hp - old)));
  };
  /** 拿一个圣物：对应技能解锁并 +1 级。 */
  Run.takeRelic = function (run, id, save, m) {
    m = m || run;
    const r = Run.relicsOf(m.charId).find(x => x.id === id);
    if (!r || m.relics.includes(id)) return false;
    m.relics.push(id);
    if (r.slot && r.slot !== 'r') m.skills[r.slot]++;          // 奥义不设等级
    Run.refresh(run, save, m);
    return true;
  };
  /** 拿一件遗物：对应技能解锁并 +1 级。 */
  Run.takeItem = function (run, key, save, m) {
    m = m || run;
    const at = key.lastIndexOf('@'), it = Run.itemsOf(m.charId).find(x => x.id === key.slice(0, at));
    if (!it || m.items.includes(key)) return false;
    m.items.push(key);
    if (it.slot && it.slot !== 'r') m.skills[it.slot]++;
    Run.refresh(run, save, m);
    return true;
  };
  /** 圣物三选一：开局一次，每打完一个首领一次。first = 开局那次，保证至少有一张角色专属圣物。 */
  Run.offerRelics = function (run, first, m) {
    m = m || run;
    const all = Run.relicsOf(m.charId).filter(r => !r.mut && !m.relics.includes(r.id)), out = [];      // 异变圣物只在黑市卖
    const take = list => { if (list.length) out.push(list.splice(Math.floor(run.rnd() * list.length), 1)[0]); };
    if (first) take(all.filter(r => r.slot));
    while (out.length < 3 && all.length) take(all);
    return out;
  };
  /** 遗物三选一。tier：0 普通宝箱，1 精英 / 宝箱房，2 首领。品质按档位掷骰。 */
  Run.offerItems = function (run, tier, m) {
    m = m || run;
    const w = [[50, 32, 15, 3, 0], [20, 40, 30, 9, 1], [0, 20, 45, 28, 7]][tier] || [50, 32, 15, 3, 0];
    const pool = Run.itemsOf(m.charId).filter(it => !it.mut && !m.items.some(k => k.slice(0, k.lastIndexOf('@')) === it.id)), out = [];      // 异变遗物只在黑市卖
    while (out.length < 3 && pool.length) {
      const it = pool.splice(Math.floor(run.rnd() * pool.length), 1)[0];
      out.push({ key: it.id + '@' + run.rnd.weighted(w.map((x, i) => [i, x])), item: it, rar: 0 });
      out[out.length - 1].rar = +out[out.length - 1].key.split('@')[1];
    }
    return out;
  };

  // ---------------------------------------------------------------- 房间
  /** 这间房要打什么：敌人等级、数量、精英 / 首领。 */
  Run.spec = function (run, node) {
    const A = CFG.ACTS[run.act], R = CFG.ROOM, depth = run.act * MAP_H + node.layer;
    const level = node.type === 'boss' ? A.bossLv : A.lv[0] + Math.round((A.lv[1] - A.lv[0]) * node.layer / (MAP_H - 1));
    // 队伍越大怪越多、越硬：普通房间按人数加量加血，精英 / 首领加得更多，攻击也略涨（一个人时都是 1）
    const n = 1 + (run.mates ? run.mates.length : 0), cs = 1 + CFG.TEAM_ROOM * (n - 1), hs = 1 + CFG.TEAM_BOSS * (n - 1), hn = 1 + CFG.TEAM_HP * (n - 1), as = 1 + CFG.TEAM_ATK * (n - 1);
    if (node.type === 'boss') return { type: 'boss', level, depth, boss: A.boss, adds: R.boss.adds * n, addsEvery: R.boss.addsEvery, addWaves: R.boss.waves, hpScale: hs, hpScaleN: hn, atkScale: as };
    // 小怪 + 精英 10:1：小怪随进度涨到 100 只封顶，精英 1–10 只；精英房一半小怪、精英更多
    let mobs = Math.min(R.battle.max, Math.round((R.battle.base + R.battle.perLayer * node.layer + R.battle.perAct * run.act) * cs));
    let elites = U.clamp(Math.round(mobs / 10), 1, R.battle.maxElites);
    if (node.type === 'elite') { elites = Math.min(R.battle.maxElites, Math.round(mobs * R.elite.eliteShare)); mobs = Math.max(10, Math.round(mobs * R.elite.mobShare)); }
    const waves = U.clamp(Math.round(mobs / 12), 3, CFG.WAVES);
    return { type: 'battle', level, depth, count: mobs, elites, waves, interval: R.battle.interval, cap: R.battle.cap, mobHp: CFG.MOB_HP, hpScale: hs, hpScaleN: hn, atkScale: as };
  };

  // ---------------------------------------------------------------- 奖励
  function rollRarity(rnd, weights) { return 1 + rnd.weighted(weights.map((w, i) => [i, w])); }
  /** 打完一间房的奖励。soul 是局内货币；gold / exp / jade / relic 是带回局外的。 */
  Run.reward = function (run, node) {
    const k = 1 + 0.6 * run.act, R = { soul: 0, gold: 0, exp: 0, jade: 0, tier: 0, relic: -1, heal: 0 };
    switch (node.type) {
      case 'battle': R.gold = 160 * k; R.exp = 130 * k; break;                 // 第十一版：战斗房的符石来自钱袋，不再固定发放，也不再必给三选一
      case 'elite': R.gold = 290 * k; R.exp = 240 * k; R.tier = 1; R.relic = rollRarity(run.rnd, [50, 36, 12, 2]); break;
      case 'chest': R.soul = 20; R.gold = 100 * k; R.exp = 80 * k; R.tier = 1; break;
      case 'boss': R.gold = 680 * k; R.exp = 580 * k; R.jade = 80; R.tier = 2; R.relic = rollRarity(run.rnd, [0, 50, 40, 10]); R.heal = 0.25; break;
    }
    return R;
  };
  /** 把这一间赚到的局外奖励存进存档。 */
  Run.bank = function (run) {
    const got = Meta.addRewards({ gold: run.gold, exp: run.exp, jade: run.jade, relics: run.drops });
    run.total.gold += Math.round(run.gold); run.total.exp += Math.round(run.exp); run.total.jade += Math.round(run.jade); run.total.relics += got.length;
    run.gold = run.exp = run.jade = 0; run.drops = [];
    return got;
  };
  /** 首领倒下后：进入下一幕，或者通关。 */
  Run.advance = function (run) {
    run.bosses++;
    run.act++;
    if (run.act >= CFG.ACTS.length) { run.won = true; run.over = true; run.jade += 200; return; }
    run.cur = null; run.layer = -1;
  };

  // ---------------------------------------------------------------- 休整、事件
  Run.heal = function (run, pct, m) { m = m || run; m.hp = Math.min(m.hpMax, m.hp + Math.round(m.hpMax * pct)); };
  /** 休整：全队回复 40% 生命，或每人冥想得到一件通用遗物。 */
  Run.rest = function (run, how, save) {
    const mems = Run.members(run);
    if (how === 'heal') { for (const m of mems) Run.heal(run, 0.4, m); return '全队睡了一觉，回复了 40% 生命。'; }
    const got = [];
    for (const m of mems) {
      const pool = Run.itemsOf(m.charId).filter(it => !it.mut && !it.slot && !m.items.some(k => k.slice(0, k.lastIndexOf('@')) === it.id));
      if (!pool.length) { Run.heal(run, 0.2, m); continue; }
      const b = pool[Math.floor(run.rnd() * pool.length)], rar = run.rnd.weighted([[0, 40], [1, 35], [2, 20], [3, 5]]);
      Run.takeItem(run, b.id + '@' + rar, save, m);
      got.push(G.CHARS[m.charId].name + '：' + G.ITEM_TIERS[rar].n + '遗物「' + b.name + '」');
    }
    return got.length ? '冥想中各有所悟——' + got.join('；') + '。' : '已经没有什么可想的了，全队回复了 20% 生命。';
  };
  /** 事件：返回 { text, offer? }。offer 为 'legend' 时给史诗以上的三选一，'normal' 给普通三选一。损失生命和获得符石对全队生效。 */
  Run.event = function (run, ev, opt, save) {
    const mems = Run.members(run);
    const lose = pct => { for (const m of mems) m.hp = Math.max(1, m.hp - Math.round(m.hp * pct)); };
    const heal = pct => { for (const m of mems) Run.heal(run, pct, m); };
    const gainSoul = n => { for (const m of mems) m.soul += n; };
    if (opt === 'leave' || opt === 'wait') return { text: '你转身离开了。' };
    switch (ev.id) {
      case 'gamble': lose(0.3); gainSoul(40); return { text: '全队各押上了三成气血，牌桌上亮出一堆好东西。', offer: 'legend' };
      case 'altar': {
        const payers = mems.filter(m => m.soul >= 60);
        if (!payers.length) return { text: '符石不够，祭坛没有反应。' };
        for (const m of payers) m.soul -= 60;
        heal(0.15);
        return { text: '祭坛亮了起来，暖流涌过全身。', offer: 'legend' };
      }
      case 'lost':
        if (run.rnd() < 0.5) { heal(0.3); gainSoul(50); return { text: '雾散开了，全队找到一处泉水：回复 30% 生命，每人捡到 50 符石。' }; }
        lose(0.15); gainSoul(80); return { text: '全队在雾里摔了一跤，各损失 15% 生命，但每人都捡到了 80 符石。' };
      case 'smith': {
        const eq = Object.values(save.equip[run.charId] || {}).map(id => Meta.relic(id)).filter(r => r && r.lv < G.RELIC.rar[r.rar].max);
        gainSoul(60);
        if (!eq.length) return { text: '铁匠看了看你的装备：「没有能锤的了。」临走前还是塞给每人 60 符石。' };
        const r = eq[Math.floor(run.rnd() * eq.length)];
        let n = 0;
        for (let i = 0; i < 3; i++) if (Meta.upgradeRelic(r.id, true)) n++;
        return { text: '铁匠三两下把「' + G.RELIC.sets[r.set].name + '」的' + G.RELIC.slots.find(s => s[0] === r.slot)[1] + '强化了 ' + n + ' 级，又给每人 60 符石。' };
      }
      case 'traveler': run.jade += 80; return { text: '旅人留下一袋魂石（+80）和一包杂物。', offer: 'normal' };
    }
    return { text: '' };
  };

  // ---------------------------------------------------------------- 商店房：摊位
  /** 这间商店房里有哪些摊位：常规商人必出；第二个常规摊位、黑市、福星按概率出现。 */
  Run.roomStalls = function (run) {
    const stalls = [{ type: 'regular' }];
    if (run.rnd() < CFG.STALL_SECOND) stalls.push({ type: 'regular', gear: true, rar: rollRarity(run.rnd, [0, 60, 32, 8]) });
    const r = run.rnd();
    if (r < CFG.STALL_BLACK) stalls.push({ type: 'black' });
    else if (r < CFG.STALL_BLACK + CFG.STALL_FORTUNE) stalls.push({ type: 'fortune' });
    return stalls;
  };
  /** 某个摊位对某名队员的货架。常规：遗物三选一 + 药剂（第二个摊位还卖装备）；黑市：异变遗物 + 异变圣物；福星：三选一的免费赠礼。 */
  Run.stallStock = function (run, stall, m) {
    const price = [50, 80, 110];
    if (stall.type === 'black') {
      const w = [20, 40, 30, 9, 1], pool = G.mutItemsFor(m.charId).filter(it => !m.items.some(k => k.slice(0, k.lastIndexOf('@')) === it.id)), items = [];
      while (items.length < 3 && pool.length) { const it = pool.splice(Math.floor(run.rnd() * pool.length), 1)[0], rar = run.rnd.weighted(w.map((x, i) => [i, x])); items.push({ key: it.id + '@' + rar, item: it, rar }); }
      const relics = G.mutRelicsFor(m.charId, m.relics).slice(0, 3);
      return { type: 'black', items, relics, prices: [150, 220, 300], relicPrices: [260, 340, 420] };
    }
    if (stall.type === 'fortune') return { type: 'fortune', gifts: [{ kind: 'item', label: '一件遗物', sub: '普通品质三选一' }, { kind: 'soul', label: '80 符石', sub: '局内货币' }, { kind: 'heal', label: '回复 30% 生命', sub: '' }], taken: !!stall.taken && stall.taken[m.charId] };
    return { type: 'regular', offers: Run.offerItems(run, 1, m).map((o, i) => ({ item: o.item, key: o.key, rar: o.rar, price: price[i] })), potion: { price: 40, heal: 0.35 }, gear: stall.gear ? { rar: stall.rar, price: 90 } : null };
  };
})(globalThis.G = globalThis.G || {});
