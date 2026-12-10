/* 深渊回廊 — 一局远征：房间树地图、房间规格、宝箱三选一、安全屋 / 休整 / 事件、结算。
 * 纯逻辑，不依赖 three.js 和 DOM。 */
(function (G) {
  'use strict';
  const CFG = G.CFG, CHARS = G.CHARS, ST = G.ST, U = G.U, Meta = G.Meta;
  const Run = G.Run = {};

  // ---------------------------------------------------------------- 地图
  /** 生成一幕的房间树。复刻《杀戮尖塔》：7 列 × 15 层的网格上铺 6 条互不交叉的路径，没被路径经过的房间删掉；
   *  第 1 层全是战斗、第 9 层全是宝箱、第 15 层全是休整，其余按概率随机并遵守摆放规则；顶上接首领。 */
  const MAP_W = 7, MAP_H = 15, MAP_PATHS = 6;
  const MAP_ODDS = [['battle', 48], ['event', 24], ['elite', 16], ['rest', 12]];      // 第十一版：没有商店房了，买东西在每个房间之后的安全屋里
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
        if (t === 'rest' && f === 14) continue;                                               // 休整不能出现在第 14 层
        if ((t === 'elite' || t === 'rest') && nd.prev.some(id => byId[id].type === t)) continue;   // 精英 / 休整不能相连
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
    // 首领：第 15 层的所有房间都连到它
    const boss = { id: act + '-15-3', act, layer: MAP_H, idx: 3, n: MAP_W, type: 'boss', next: [], prev: [] };
    for (const nd of layers[MAP_H - 1]) { nd.next.push(boss.id); boss.prev.push(nd.id); }
    layers.push([boss]);
    return layers;
  }
  /** 「？？」房间进去才知道是什么：事件（玩法房）、战斗或宝箱。 */
  Run.resolve = function (run, node) {
    if (node.type !== 'event') return node.type;
    return run.rnd.weighted([['event', 69], ['battle', 22], ['chest', 9]]);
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
      soul: 0, rooms: 0, bosses: 0, gold: 0, exp: 0, jade: 0, drops: [], total: { gold: 0, exp: 0, jade: 0, relics: 0 }, over: false, won: false, mates: [], dry: 0, got: false };
    // 队友：存档里「编队」选的角色（最多 3 个，不含队长，没解锁的不上）。每个队友有自己的等级、装备、局内道具和符石。
    const team = (save.team || []).filter(id => id !== charId && save.chars[id] && save.chars[id].owned).slice(0, 3);
    for (const id of team) run.mates.push({ charId: id, st: null, hp: 0, hpMax: 0, skills: { lmb: 1, rmb: 1, q: 0, w: 0, e: 0 }, relics: [], items: [], soul: 0, dry: 0, got: false });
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
  /** 某个队员某件遗物叠了几层。 */
  Run.stacks = function (m, id) { let n = 0; for (const k of m.items) if (k.slice(0, k.lastIndexOf('@')) === id) n++; return n; };
  /** 一间房结束：记下每个人连续几间房没拿到强化道具（拿到过就清零）。安全屋据此决定送不送保底。 */
  Run.endRoom = function (run) { for (const m of Run.members(run)) { m.dry = m.got ? 0 : m.dry + 1; m.got = false; } };
  /** 拿一个圣物：对应技能解锁并 +1 级。 */
  Run.takeRelic = function (run, id, save, m) {
    m = m || run;
    const r = Run.relicsOf(m.charId).find(x => x.id === id);
    if (!r || m.relics.includes(id)) return false;
    m.relics.push(id); m.got = true;
    if (r.slot && r.slot !== 'r') m.skills[r.slot]++;          // 奥义不设等级
    Run.refresh(run, save, m);
    return true;
  };
  /** 拿一件遗物：对应技能解锁并 +1 级。同一件可以再拿，数值叠加，最多 CFG.ITEM_STACK_MAX 层。 */
  Run.takeItem = function (run, key, save, m) {
    m = m || run;
    const at = key.lastIndexOf('@'), it = Run.itemsOf(m.charId).find(x => x.id === key.slice(0, at));
    if (!it || Run.stacks(m, it.id) >= CFG.ITEM_STACK_MAX) return false;
    m.items.push(key); m.got = true;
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
    const all = Run.itemsOf(m.charId), pool = all.filter(it => !it.mut && Run.stacks(m, it.id) < CFG.ITEM_STACK_MAX), out = [];      // 异变遗物只在黑市卖；叠满的不再出
    // 越堆越容易出：已经叠了一层的技能权重更高，投得最多的那个技能最高（还没有遗物时看第一件圣物的技能）；三张里至少有一张是它的
    const slotN = {};
    for (const k of m.items) { const it = all.find(x => x.id === k.slice(0, k.lastIndexOf('@'))); if (it && it.slot) slotN[it.slot] = (slotN[it.slot] || 0) + 1; }
    const main = Object.keys(slotN).sort((a, b) => slotN[b] - slotN[a])[0] || (all.length && Run.relicsOf(m.charId).find(r => m.relics.includes(r.id) && r.slot) || {}).slot || null;
    const weight = it => (it.slot && it.slot === main ? 8 : it.slot && slotN[it.slot] ? 4 : it.slot ? 1 : 2) * (Run.stacks(m, it.id) ? 1.5 : 1);
    const card = it => { const rar = run.rnd.weighted(w.map((x, i) => [i, x])); return { key: it.id + '@' + rar, item: it, rar }; };
    const take = () => {
      let tot = 0; for (const it of pool) tot += weight(it);
      let r = run.rnd() * tot, i = 0;
      for (; i < pool.length - 1; i++) { r -= weight(pool[i]); if (r < 0) break; }
      out.push(card(pool.splice(i, 1)[0]));
    };
    while (out.length < 3 && pool.length) take();
    if (main && !out.some(o => o.item.slot === main)) { const i = pool.findIndex(it => it.slot === main); if (i >= 0) out[out.length - 1] = card(pool.splice(i, 1)[0]); }
    return out;
  };

  // ---------------------------------------------------------------- 遗物卡上的「买了会变多少」
  const INT_KEYS = { lmbCount: 1, rmbCount: 1, qCount: 1, wCount: 1, eCount: 1, ultMulti: 1, lmbEnergy: 1, rmbEnergy: 1, qEnergy: 1, wEnergy: 1, eEnergy: 1, ultRefund: 1, ultEnergy: 1, linkJumps: 1, pullRange: 1 };
  /** 买了这件遗物之后，它改的那几个修正键会从多少变成多少（「+34% → +51%」）。给遗物卡显示用。 */
  Run.itemDelta = function (run, m, it, rar) {
    const zero = ST.newMods(), probe = ST.newMods(), now = Run.mods(run, m), after = Run.mods(run, m), out = [];
    it.apply(probe, rar); it.apply(after, rar);
    for (const k in probe) {
      if (k === 'dmg' || probe[k] === zero[k]) continue;
      const f = v => INT_KEYS[k] ? String(Math.round(v * 10) / 10) : (v >= 0 ? '+' : '') + Math.round(v * 100) + '%';
      out.push(f(now[k]) + ' → ' + f(after[k]));
    }
    return out.join('；');
  };

  // ---------------------------------------------------------------- 队友（和模拟里的机器人）怎么自己挑
  const SLOTS = ['lmb', 'rmb', 'q', 'w', 'e', 'r'];
  /** 某个队员的技能按「该先投谁」排序：叠得多的优先，其次是有圣物的。 */
  Run.plan = function (m) {
    const all = Run.itemsOf(m.charId), n = {}, rel = Run.relicsOf(m.charId).filter(r => m.relics.includes(r.id) && r.slot).map(r => r.slot);
    for (const k of m.items) { const it = all.find(x => x.id === k.slice(0, k.lastIndexOf('@'))); if (it && it.slot) n[it.slot] = (n[it.slot] || 0) + 1; }
    return SLOTS.slice().sort((a, b) => (n[b] || 0) - (n[a] || 0) || (rel.includes(b) ? 1 : 0) - (rel.includes(a) ? 1 : 0) || SLOTS.indexOf(a) - SLOTS.indexOf(b));
  };
  /** 一件遗物对这个队员的吸引力：主技能 10、第二个技能 6、通用 3、别的技能 1，品质加分。 */
  Run.itemScore = function (m, it, rar) { const p = Run.plan(m), sl = it.slot; return (sl === p[0] ? 10 : sl === p[1] ? 6 : sl ? 1 : 3) + (rar || 0) * 0.4; };
  /** 替某个队员从三选一里挑一件遗物并拿走。返回拿到的 { key, item, rar }；没得拿就折成 40 符石，返回 null。 */
  Run.autoItem = function (run, m, tier, save) {
    const of = Run.offerItems(run, tier, m);
    if (!of.length) { m.soul += 40; return null; }
    let best = of[0], bs = -1;
    for (const o of of) { const s = Run.itemScore(m, o.item, o.rar); if (s > bs) { bs = s; best = o; } }
    return Run.takeItem(run, best.key, save, m) ? best : null;
  };
  /** 替某个队员挑圣物：开局拿法术的，之后拿通用的、第二个技能的。skipWeak：第三个技能的圣物宁可不要（模拟里的队长用）。 */
  Run.autoRelic = function (run, m, first, save, skipWeak) {
    const of = Run.offerRelics(run, first, m);
    if (!of.length) return null;
    const skillRelics = Run.relicsOf(m.charId).filter(r => m.relics.includes(r.id) && r.slot).length;
    let best = null, bs = -1;
    for (const r of of) { const s = first ? (r.slot === 'q' || r.slot === 'w' || r.slot === 'e' ? 12 : r.slot ? 10 : 1) : !r.slot ? 6 : skillRelics < 2 ? 3 : skipWeak ? 0.5 : 1; if (s > bs) { bs = s; best = r; } }
    if (bs < 1) return null;
    return Run.takeRelic(run, best.id, save, m) ? best : null;
  };

  // ---------------------------------------------------------------- 房间
  /** 这间房要打什么：敌人等级、数量、精英 / 首领。 */
  Run.spec = function (run, node) {
    const A = CFG.ACTS[run.act], R = CFG.ROOM, depth = run.act * MAP_H + node.layer;
    const level = node.type === 'boss' ? A.bossLv : A.lv[0] + Math.round((A.lv[1] - A.lv[0]) * node.layer / (MAP_H - 1));
    // 队伍越大怪越多、越硬：普通房间按人数加量加血，精英 / 首领加得更多，攻击也略涨（一个人时都是 1）
    const n = 1 + (run.mates ? run.mates.length : 0), cs = 1 + CFG.TEAM_ROOM * (n - 1), hs = 1 + CFG.TEAM_BOSS * (n - 1), hn = 1 + CFG.TEAM_HP * (n - 1), as = 1 + CFG.TEAM_ATK * (n - 1);
    if (node.type === 'boss') return { type: 'boss', level, depth, boss: A.boss, adds: R.boss.adds * n, addsEvery: R.boss.addsEvery, addWaves: R.boss.waves, hpScale: hs * CFG.BOSS_HP[Math.min(2, run.act)], hpScaleN: hn, atkScale: as };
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
  /** 休整：全队回复 40% 生命，或每人冥想捡到 CFG.REST_SOUL 符石。
   *  第十一版：冥想不再直接给遗物——道具统一在安全屋买，冥想给钱，免得道具来得太密。 */
  Run.rest = function (run, how) {
    const mems = Run.members(run);
    if (how === 'heal') { for (const m of mems) Run.heal(run, 0.4, m); return '全队睡了一觉，回复了 40% 生命。'; }
    for (const m of mems) m.soul += CFG.REST_SOUL;
    return '冥想中各有所悟，每人捡到 ' + CFG.REST_SOUL + ' 符石。';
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
      case 'healer': heal(CFG.SAFE_HEAL); return { text: '医师给全队包扎了伤口：回复 ' + Math.round(CFG.SAFE_HEAL * 100) + '% 生命。' };
    }
    return { text: '' };
  };

  // ---------------------------------------------------------------- 安全屋：商人与奇遇
  /** 安全屋里有什么：常规商人必出；奇遇 NPC 每章固定出现 CFG.SAFE_NPC_PER_ACT 次。
   *  每次进安全屋按「这一章还差几次 / 还剩几次安全屋」的概率掷骰，章末刚好用完（不会多也不会少）。
   *  奇遇 NPC：黑市 / 福星是摊位，其余是站着说话的事件 NPC（医师、赌局、祭坛、迷途、铁匠、旅人）。
   *  还要在进安全屋前调一次 Run.endRoom(run)：保底（gifts）看的就是它记下的「连续几间房没拿到」。 */
  function safePlan(run, node) {
    const boss = node.type === 'boss', act = boss ? run.act + 1 : run.act;                 // 首领之后的那间安全屋算下一章的第一次
    if (act >= CFG.ACTS.length) return { act, s: null, npc: null };
    const left = MAP_H - 1 - (boss ? -1 : node.layer);          // 这一章还要进几次安全屋（含这一次）：剩下的层 + 首领
    const s = run.safe && run.safe.act === act ? run.safe : { act, left: CFG.SAFE_NPC_PER_ACT };
    let npc = null;
    if (s.left > 0) {
      let h = 0; for (const ch of node.id) h = (h * 31 + ch.charCodeAt(0)) | 0;
      const rnd = U.rng(Math.floor(U.hash(run.seed, h) * 4294967296));      // 每间房一个自己的随机源：不占全局随机数，预告和兑现掷出同一件事
      if (rnd() < s.left / left) npc = rnd.weighted(CFG.SAFE_NPC_MIX);
    }
    return { act, s, npc };
  }
  /** 只看不改：这间房之后的安全屋会碰上什么奇遇（地图上预告用）。进了这间房之后 Run.safeHouse 兑现的就是它。 */
  Run.peekSafe = function (run, node) { return node ? safePlan(run, node).npc : null; };
  Run.safeHouse = function (run) {
    const node = Run.node(run, run.cur) || { type: 'battle', layer: run.layer, id: run.act + '-' + run.layer + '-x' }, pl = safePlan(run, node);
    if (pl.s) { run.safe = pl.s; if (pl.npc) pl.s.left--; }
    const npc = pl.npc, gifts = Run.members(run).filter(m => m.dry >= CFG.PITY_ROOMS).map(m => m.charId);      // 保底：连续 PITY_ROOMS 间房没拿到强化道具的人，商人白送一件
    return { stalls: [{ type: 'regular' }].concat(npc === 'black' || npc === 'fortune' ? [{ type: npc }] : []), npc, gifts };
  };
  /** 刷新一次货架的价钱：同一间安全屋里每刷一次涨 50%，随幕数涨。 */
  Run.rerollCost = function (run, stall) { const k = CFG.SHOP; return Math.round(k.reroll * (1 + 0.5 * (stall.rerolls || 0)) * k.actMul ** run.act / 5) * 5; };
  const ARCH_KEYS = ['dmg', 'cd', 'range', 'tough', 'fx', 'energy', 'twin', 'elite', 'count', 'kill'];
  const UNIV_KEYS = ['u_skill', 'u_cd', 'u_ultE', 'u_ult', 'u_dot', 'u_break', 'u_stun', 'u_lmb', 'u_rmb', 'u_lv'];
  /** 一件东西的价钱：按品质分档，再乘「这个队员已有几件道具」和幕数。 */
  Run.priceOf = function (run, m, rar, range) {
    const k = CFG.SHOP, r = range || k.price[Math.min(4, rar || 0)], span = Math.max(5, r[1] - r[0]);
    const v = r[0] + Math.round(span * run.rnd() / 5) * 5, n = m ? m.relics.length + m.items.length : 0;
    return Math.max(5, Math.round(v * (1 + k.perPiece * n) * k.actMul ** run.act / 5) * 5);
  };
  /**
   * 安全屋的货架：所有角色共享一份，买一件少一件。
   * 强化道具 count[0]–count[1] 件（至少 univMin 件通用），再按概率出现生命恢复、局外货币、局外装备。
   * 道具条目只记「槽位 + 原型 + 品质」，买给谁就换成谁的那件（每个角色的技能名不同）。
   */
  Run.shelf = function (run) {
    const k = CFG.SHOP, rnd = run.rnd, slots = ['lmb', 'rmb', 'q', 'w', 'e', 'r'], out = [];
    const n = k.count[0] + Math.floor(rnd() * (k.count[1] - k.count[0] + 1));
    for (let i = 0; i < n; i++) {
      const rar = rnd.weighted([[0, 12], [1, 42], [2, 30], [3, 13], [4, 3]]);
      const univ = out.filter(e => !e.slot).length, needU = n - i <= k.univMin - univ;      // 剩下几件正好够补通用
      const roll = rnd(), multi = roll < 0.12 ? 3 : roll < 0.38 ? 2 : 1;                    // 12% 三条词条，26% 两条，其余单条
      if (needU || (univ < k.univMin && rnd() < 0.4)) {
        const keys = multi === 1 ? [UNIV_KEYS[Math.floor(rnd() * UNIV_KEYS.length)]] : G.UNI_COMBOS[Math.floor(rnd() * G.UNI_COMBOS.length)].slice(0, multi);
        out.push({ kind: 'item', univ: keys.join('+'), rar });
      } else {
        const keys = multi === 1 ? [ARCH_KEYS[Math.floor(rnd() * ARCH_KEYS.length)]] : G.ITEM_COMBOS.filter(c => c.length === multi)[Math.floor(rnd() * G.ITEM_COMBOS.filter(c => c.length === multi).length)];
        out.push({ kind: 'item', slot: slots[Math.floor(rnd() * slots.length)], affix: keys.join('+'), rar });
      }
    }
    if (rnd() < k.healChance) out.push({ kind: 'heal', pct: 0.35 });
    if (rnd() < k.goldChance) out.push({ kind: 'gold', amount: [400, 800, 1600][Math.min(2, run.act)] });
    if (rnd() < k.jadeChance) out.push({ kind: 'jade', amount: [60, 120, 240][Math.min(2, run.act)] });
    if (rnd() < k.expChance) out.push({ kind: 'exp', amount: [300, 600, 1200][Math.min(2, run.act)] });
    if (rnd() < k.gearChance) out.push({ kind: 'gear', rar: 1 + rnd.weighted([[0, 55], [1, 32], [2, 11], [3, 2]]) });
    for (const e of out) e.price = e.kind === 'item' ? Run.priceOf(run, run, e.rar) : e.kind === 'heal' ? Run.priceOf(run, run, 0, k.heal)
      : e.kind === 'gear' ? Run.priceOf(run, run, 0, k.gear[Math.min(3, e.rar - 1)]) : Run.priceOf(run, run, 1, k[e.kind]);
    return out;
  };
  /** 货架条目对某个角色的实际道具（每个角色的技能名不同，条目本身只记槽位和原型）。 */
  Run.shelfItem = function (run, e, charId) {
    if (e.kind !== 'item') return null;
    const id = e.slot ? charId + '_' + e.slot + '_' + (e.affix || e.arch) : (e.univ || e.arch);
    return Run.itemsOf(charId).find(x => x.id === id) || null;
  };
  /** 买下货架上的第 i 件（买给 m）：扣钱、从货架拿掉、返回一句话；钱不够或买不了返回空串。 */
  Run.buyShelf = function (run, shelf, i, m, save) {
    const e = shelf[i];
    if (!e || m.soul < e.price) return '';
    const txt = Run.buy(run, e, m, save);
    if (!txt) return '';
    m.soul -= e.price; shelf.splice(i, 1);
    return txt;
  };
  /** 买下货架上的一件（买给 m 这名队员）。返回一句话给界面显示；买不了就返回空串。 */
  Run.buy = function (run, e, m, save) {
    if (e.kind === 'item') {
      const it = Run.shelfItem(run, e, m.charId);
      if (!it) return '';
      if (Run.stacks(m, it.id) >= CFG.ITEM_STACK_MAX) return '这个技能上这件已经叠满了';
      return Run.takeItem(run, it.id + '@' + e.rar, save, m) ? G.CHARS[m.charId].name + ' 得到「' + it.name + '」' : '';
    }
    if (e.kind === 'heal') { Run.heal(run, e.pct, m); return G.CHARS[m.charId].name + ' 回复了 ' + Math.round(e.pct * 100) + '% 生命'; }
    if (e.kind === 'gold') { run.gold += e.amount; return '金币 +' + e.amount; }
    if (e.kind === 'jade') { run.jade += e.amount; return '魂石 +' + e.amount; }
    if (e.kind === 'exp') { run.exp += e.amount; return '经验 +' + e.amount; }
    if (e.kind === 'gear') { run.drops.push(e.rar); const got = Run.bank(run); return '装备：' + (got[0] ? G.RELIC.sets[got[0].set].name : ''); }
    return '';
  };

  // ---------------------------------------------------------------- 队友（和模拟里的机器人）怎么自己挑
  /** 某个队员的技能按「该先投谁」排序：叠得多的优先，其次是有圣物的。 */
  Run.plan = function (m) {
    const all = Run.itemsOf(m.charId), n = {}, rel = Run.relicsOf(m.charId).filter(r => m.relics.includes(r.id) && r.slot).map(r => r.slot);
    for (const k of m.items) { const it = all.find(x => x.id === k.slice(0, k.lastIndexOf('@'))); if (it && it.slot) n[it.slot] = (n[it.slot] || 0) + 1; }
    return SLOTS.slice().sort((a, b) => (n[b] || 0) - (n[a] || 0) || (rel.includes(b) ? 1 : 0) - (rel.includes(a) ? 1 : 0) || SLOTS.indexOf(a) - SLOTS.indexOf(b));
  };
  /** 一件遗物对这个队员的吸引力：主技能 10、第二个技能 6、通用 3、别的技能 1，品质加分。 */
  Run.itemScore = function (m, it, rar) { const p = Run.plan(m), sl = it.slot; return (sl === p[0] ? 10 : sl === p[1] ? 6 : sl ? 1 : 3) + (rar || 0) * 0.4; };
  /** 替某个队员从三选一里挑一件遗物并拿走。返回拿到的 { key, item, rar }；没得拿就折成 40 符石，返回 null。 */
  Run.autoItem = function (run, m, tier, save) {
    const of = Run.offerItems(run, tier, m);
    if (!of.length) { m.soul += 40; return null; }
    let best = of[0], bs = -1;
    for (const o of of) { const s = Run.itemScore(m, o.item, o.rar); if (s > bs) { bs = s; best = o; } }
    return Run.takeItem(run, best.key, save, m) ? best : null;
  };
  /** 替某个队员挑圣物：开局拿法术的，之后拿通用的、第二个技能的。skipWeak：第三个技能的圣物宁可不要（模拟里的队长用）。 */
  Run.autoRelic = function (run, m, first, save, skipWeak) {
    const of = Run.offerRelics(run, first, m);
    if (!of.length) return null;
    const skillRelics = Run.relicsOf(m.charId).filter(r => m.relics.includes(r.id) && r.slot).length;
    let best = null, bs = -1;
    for (const r of of) { const s = first ? (r.slot === 'q' || r.slot === 'w' || r.slot === 'e' ? 12 : r.slot ? 10 : 1) : !r.slot ? 6 : skillRelics < 2 ? 3 : skipWeak ? 0.5 : 1; if (s > bs) { bs = s; best = r; } }
    if (bs < 1) return null;
    return Run.takeRelic(run, best.id, save, m) ? best : null;
  };

  // ---------------------------------------------------------------- 房间
  /** 这间房要打什么：敌人等级、数量、精英 / 首领。 */
  Run.spec = function (run, node) {
    const A = CFG.ACTS[run.act], R = CFG.ROOM, depth = run.act * MAP_H + node.layer;
    const level = node.type === 'boss' ? A.bossLv : A.lv[0] + Math.round((A.lv[1] - A.lv[0]) * node.layer / (MAP_H - 1));
    // 队伍越大怪越多、越硬：普通房间按人数加量加血，精英 / 首领加得更多，攻击也略涨（一个人时都是 1）
    const n = 1 + (run.mates ? run.mates.length : 0), cs = 1 + CFG.TEAM_ROOM * (n - 1), hs = 1 + CFG.TEAM_BOSS * (n - 1), hn = 1 + CFG.TEAM_HP * (n - 1), as = 1 + CFG.TEAM_ATK * (n - 1);
    if (node.type === 'boss') return { type: 'boss', level, depth, boss: A.boss, adds: R.boss.adds * n, addsEvery: R.boss.addsEvery, addWaves: R.boss.waves, hpScale: hs * CFG.BOSS_HP[Math.min(2, run.act)], hpScaleN: hn, atkScale: as };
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
  /** 休整：全队回复 40% 生命，或每人冥想捡到 CFG.REST_SOUL 符石。
   *  第十一版：冥想不再直接给遗物——道具统一在安全屋买，冥想给钱，免得道具来得太密。 */
  Run.rest = function (run, how) {
    const mems = Run.members(run);
    if (how === 'heal') { for (const m of mems) Run.heal(run, 0.4, m); return '全队睡了一觉，回复了 40% 生命。'; }
    for (const m of mems) m.soul += CFG.REST_SOUL;
    return '冥想中各有所悟，每人捡到 ' + CFG.REST_SOUL + ' 符石。';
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
      case 'healer': heal(CFG.SAFE_HEAL); return { text: '医师给全队包扎了伤口：回复 ' + Math.round(CFG.SAFE_HEAL * 100) + '% 生命。' };
    }
    return { text: '' };
  };

  // ---------------------------------------------------------------- 安全屋：商人与奇遇
  /** 安全屋里有什么：常规商人必出；奇遇 NPC 每章固定出现 CFG.SAFE_NPC_PER_ACT 次。
   *  每次进安全屋按「这一章还差几次 / 还剩几次安全屋」的概率掷骰，章末刚好用完（不会多也不会少）。
   *  奇遇 NPC：黑市 / 福星是摊位，其余是站着说话的事件 NPC（医师、赌局、祭坛、迷途、铁匠、旅人）。
   *  还要在进安全屋前调一次 Run.endRoom(run)：保底（gifts）看的就是它记下的「连续几间房没拿到」。 */
  function safePlan(run, node) {
    const boss = node.type === 'boss', act = boss ? run.act + 1 : run.act;                 // 首领之后的那间安全屋算下一章的第一次
    if (act >= CFG.ACTS.length) return { act, s: null, npc: null };
    const left = MAP_H - 1 - (boss ? -1 : node.layer);          // 这一章还要进几次安全屋（含这一次）：剩下的层 + 首领
    const s = run.safe && run.safe.act === act ? run.safe : { act, left: CFG.SAFE_NPC_PER_ACT };
    let npc = null;
    if (s.left > 0) {
      let h = 0; for (const ch of node.id) h = (h * 31 + ch.charCodeAt(0)) | 0;
      const rnd = U.rng(Math.floor(U.hash(run.seed, h) * 4294967296));      // 每间房一个自己的随机源：不占全局随机数，预告和兑现掷出同一件事
      if (rnd() < s.left / left) npc = rnd.weighted(CFG.SAFE_NPC_MIX);
    }
    return { act, s, npc };
  }
  /** 只看不改：这间房之后的安全屋会碰上什么奇遇（地图上预告用）。进了这间房之后 Run.safeHouse 兑现的就是它。 */
  Run.peekSafe = function (run, node) { return node ? safePlan(run, node).npc : null; };
  Run.safeHouse = function (run) {
    const node = Run.node(run, run.cur) || { type: 'battle', layer: run.layer, id: run.act + '-' + run.layer + '-x' }, pl = safePlan(run, node);
    if (pl.s) { run.safe = pl.s; if (pl.npc) pl.s.left--; }
    const npc = pl.npc, gifts = Run.members(run).filter(m => m.dry >= CFG.PITY_ROOMS).map(m => m.charId);      // 保底：连续 PITY_ROOMS 间房没拿到强化道具的人，商人白送一件
    return { stalls: [{ type: 'regular' }].concat(npc === 'black' || npc === 'fortune' ? [{ type: npc }] : []), npc, gifts };
  };
  /** 刷新一次常规货架的价钱：同一间安全屋里每刷一次涨 50%，随幕数涨。 */
  Run.rerollCost = function (run, stall) { const k = CFG.SHOP; return Math.round(k.reroll * (1 + 0.5 * (stall.rerolls || 0)) * k.actMul ** run.act / 5) * 5; };
  /** 某个摊位对某名队员的货架。常规：遗物三选一 + 药剂；黑市：异变遗物 + 异变圣物；福星：三选一的免费赠礼。 */
  Run.stallStock = function (run, stall, m) {
    const am = CFG.SHOP.actMul ** run.act, rd = v => Math.round(v * am / 5) * 5;      // 越往后的章节越贵（钱袋也越多）
    if (stall.type === 'black') {
      const w = [20, 40, 30, 9, 1], pool = G.mutItemsFor(m.charId).filter(it => Run.stacks(m, it.id) < CFG.ITEM_STACK_MAX), items = [];
      while (items.length < 3 && pool.length) { const it = pool.splice(Math.floor(run.rnd() * pool.length), 1)[0], rar = run.rnd.weighted(w.map((x, i) => [i, x])); items.push({ key: it.id + '@' + rar, item: it, rar }); }
      const relics = G.mutRelicsFor(m.charId, m.relics).slice(0, 3);
      return { type: 'black', items, relics, prices: [390, 545, 700].map(rd), relicPrices: [625, 780, 935].map(rd) };
    }
    if (stall.type === 'fortune') return { type: 'fortune', gifts: [{ kind: 'item', label: '一件遗物', sub: '普通品质三选一' }, { kind: 'soul', label: '80 符石', sub: '局内货币' }, { kind: 'heal', label: '回复 30% 生命', sub: '' }], taken: !!stall.taken && stall.taken[m.charId] };
    // 越买越贵：第 1/2/3 件递增；这个队员每多 1 件道具（圣物 + 遗物）再涨一截，免得前期一口气把好东西买光
    const n = m.relics.length + m.items.length, k = CFG.SHOP;
    return { type: 'regular', offers: Run.offerItems(run, 1, m).map((o, i) => ({ item: o.item, key: o.key, rar: o.rar, price: rd(k.base * (1 + k.step * i) * (1 + k.perPiece * n)) })), potion: { price: rd(k.potion), heal: 0.35 }, reroll: Run.rerollCost(run, stall) };
  };
})(globalThis.G = globalThis.G || {});
