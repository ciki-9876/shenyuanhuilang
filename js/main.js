/* 深渊回廊 — 启动、状态机（菜单 / 地图 / 战斗 / 奖励…）、主循环、输入、调试接口。 */
(function (G) {
  'use strict';
  const CFG = G.CFG, CHARS = G.CHARS, D = G.dmg, V = G.V, N = G.N, UI = G.UI, A = G.A, Meta = G.Meta, Run = G.Run;
  const sceneCanvas = document.getElementById('scene');
  const $ = id => document.getElementById(id);

  let mode = 'menu';          // menu | chars | relics | gacha | map | boons | relicpick | battle | reward | shop | rest | event | result
  let run = null, S = null, ctx = {};
  let paused = false, frozen = false, layer = 7, clock = 0, last = 0, time = 0, seed = CFG.SEED;
  let hits = [], bolts = [], auto = false, bot = null, lastSnd = 0, lastSkillSnd = 0, lastDotSnd = 0, lastLay = null, stopLeft = 0, endT = 0;
  let selChar = null, selRelic = null;
  let confirming = false, confirmCb = null;      // 游戏内确认框：开着的时候不推进模拟，也不响应战斗按键
  function askConfirm(o) { confirming = true; confirmCb = o.onYes || null; UI.confirm(o); }
  function closeConfirm() { confirming = false; confirmCb = null; UI.confirmClose(); }
  let waveRun = false;            // 这一局是「波次模拟」开的：打完直接回模拟界面，不发奖励、不动存档
  let offers = [], advanceAfter = false;      // 排队等玩家挑选的强化（每个队员各有一份）；全部选完后是否推进到下一幕
  let roomPanel = null;                      // 事件房 / 安全屋里打开着的面板（货架、对话、结算、三选一）：打开时房间不推进
  let backToShop = false, shopBack = null;     // 福星送的那件遗物挑完后回到商店面板（shopBack 记着当时的摊位）
  let menuOpen = false, menuTab = 'skill', menuHero = 0;      // ESC 菜单：开着的时候不推进模拟
  let pendingSafe = false, backToRoom = false;      // 刚打完一间房：回地图前先去安全屋 / 奇遇给的三选一挑完后回到安全屋
  let mateLog = [];                              // 队友自己挑的东西：攒到下一块三选一面板上一起告诉玩家
  const aim = { x: window.innerWidth / 2, y: window.innerHeight / 2, nx: 0, ny: 0 };
  const inp = { aim: null, move: { x: 0, d: 0 }, fire: false, alt: false, skills: [], ult: false, hold: {}, release: [] };   // aim：准星指着的地面点；move：WASD 的移动方向；hold：按住的技能键；release：刚松开的技能键
  const keys = {};              // 当前按着的移动键
  let aimOverride = null, aimOverrideAt = null;       // 调试用：指定准星的地面点（代替鼠标）；鼠标真的挪动了才恢复
  const none = [0, 0];

  /** 当前出战角色的键位：键盘 code → 内部槽位（q / w / e / r）。按角色自定义，存档里没有就用默认。 */
  function keyMap() {
    const cid = S && S.charId ? S.charId : Meta.save.active;
    const k = G.keysFor(Meta.save, cid), out = {};
    for (const s of G.KEY_SLOTS) out[k[s]] = s;
    return out;
  }
  /** 焦点移出按钮：暂停面板点过「继续」之后，空格别再把那个按钮按一遍。 */
  function blurFocus() { const a = document.activeElement; if (a && a.blur) a.blur(); }
  // 施法 / 命中音效：按技能的 fx 取一个现成的音效名（audio.js 里只有这些）
  const SKILL_SND = { sweep: 'q', nova: 'w', chain: 'e', volley: 'e', meteor: 'r', vortex: 'r', buff: 'q', spin: 'e', pull: 'w', mark: 'q', dash: 'w', flurry: 'e', reap: 'r', healring: 'w', shield: 'w', sanctum: 'r', slam: 'r' };
  const HIT_SND = { spin: 'hit_sweep', flurry: 'hit_sweep', reap: 'hit_sweep', slam: 'hit_meteor', sanctum: 'hit_nova', pull: 'hit_chain', mark: 'hit_chain', buff: 'hit_blast', shield: 'hit_blast', healring: 'hit_blast', dash: 'hit_blast' };

  // ---------------------------------------------------------------- 试玩记录（网址带 ?playtest 或 G.debug.playtest(true) 打开）
  const pt = { on: /[?&]playtest/.test(location.search), t: { battle: 0, safe: 0, pick: 0, map: 0, other: 0 }, n: { rooms: {}, shop: 0, buys: 0, rerolls: 0, picks: 0, matePicks: 0, pity: 0 }, safe: [], pick: [], deaths: [], safeAt: 0, pickAt: 0 };
  const med = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)] / 1000; };
  function ptSnap() {
    const sec = k => Math.round(pt.t[k]);
    return { t: { battle: sec('battle'), safe: sec('safe'), pick: sec('pick'), other: sec('other') }, rooms: pt.n.rooms, shop: pt.n.shop, buys: pt.n.buys, rerolls: pt.n.rerolls, picks: pt.n.picks, matePicks: pt.n.matePicks, pity: pt.n.pity,
      safeMed: +med(pt.safe).toFixed(1), safeMax: +(pt.safe.length ? Math.max.apply(null, pt.safe) / 1000 : 0).toFixed(1), pickMed: +med(pt.pick).toFixed(1), pickMax: +(pt.pick.length ? Math.max.apply(null, pt.pick) / 1000 : 0).toFixed(1), deaths: pt.deaths };
  }

  /** 新手提示：每条只出现一次（记在存档里）；G.debug.hints(false) 可以全部关掉。 */
  let hintsOff = false;
  function hint(key, text, sec) { if (!hintsOff && !Meta.hintDone(key)) UI.hint(text, sec); }

  // ---------------------------------------------------------------- 状态机
  function go(name, d) {
    // 房间里的面板（商店、对话、结算、三选一）：盖在房间场景上，打开时房间不推进
    if (S && S.room && name !== 'room' && name !== 'battle' && name !== 'result' && name !== 'menu') {
      roomPanel = name; if (d) ctx = d; if (run) ctx.run = run; mode = 'room';
      UI.render(name, ctx); UI.showHud(true); $('res').classList.add('hidden'); blurFocus();
      inp.fire = inp.alt = false; for (const k in keys) keys[k] = false;
      return;
    }
    if (S && S.room && name !== 'room') S = null;          // 离开房间：房间状态作废
    roomPanel = null;
    mode = name;
    if (d) ctx = d;
    // 地图、强化列表永远显示当前这一局；其余局内界面也带上这一局
    if (name === 'boons') ctx = { run };
    else if (run && ctx && name !== 'battle' && name !== 'result') ctx.run = run;
    if (name === 'battle' || name === 'room') { $('ui').innerHTML = ''; $('res').classList.add('hidden'); blurFocus(); }
    else { V.clear(); hits = []; bolts = []; UI.render(name, ctx); }      // 离开战斗时把还在飞的飘字清掉
    UI.showHud(name === 'battle' || name === 'room');
    document.body.classList.toggle('playing', name === 'battle');
    document.body.classList.toggle('inroom', name === 'room');
    if (name !== 'battle') { inp.fire = inp.alt = false; inp.hold = {}; inp.release.length = 0; for (const k in keys) keys[k] = false; paused = false; waveRun = false; UI.pause(false); }      // 离开战斗就不再是「波次模拟」的那一局
    if (name !== 'battle' && name !== 'room' && !(S && S.room)) UI.hint(null);
    if (menuOpen) toggleMenu(false);
  }
  function startRun() {
    seed = (seed + 7919) | 0;
    run = G.Run.create(Meta.save, Meta.save.active, seed);
    run.path = [];
    hits = []; bolts = [];
    // 开局先选一个圣物，决定初始构筑。队伍里每个人各一份（first：至少一张是角色专属圣物）：队长挑，队友自己挑
    deal(Run.members(run).map(m => ({ type: 'relic', m, first: true })));
    nextOffer();
  }
  /** 进入一个房间。战斗类房间开战，其余直接开对应的界面。 */
  function enter(node) {
    if (!run || !node || !Run.options(run).some(n => n.id === node.id)) return;
    run.cur = node.id; run.layer = node.layer; run.rooms++; run.path.push(node.id);
    pendingSafe = true;                           // 这一间打完先进安全屋，再回地图选下一间
    const kind = Run.resolve(run, node);            // 「？？」房间进去才知道是什么
    pt.n.rooms[kind] = (pt.n.rooms[kind] || 0) + 1;
    const R = Run.reward(run, { type: kind, layer: node.layer });
    switch (kind) {
      case 'battle': case 'elite': case 'boss':
        S = G.createBattle(run, Run.spec(run, node), seed + run.rooms * 31);
        hits = []; bolts = []; clock = 0; stopLeft = 0; endT = 0; paused = false;
        UI.hudInit(S, CFG.ACTS[run.act].name + ' · ' + G.ROOM[kind].name);
        go('battle');
        break;
      case 'chest': S = G.createRoom(run, 'chest', { seed: seed + run.rooms * 31, act: run.act }); enterRoom('宝箱'); break;
      case 'rest': S = G.createRoom(run, 'rest', { seed: seed + run.rooms * 31, act: run.act }); enterRoom('休整'); break;
      case 'event': {                               // 第十一版：事件房只有玩法房；文字奇遇和商人都在安全屋里
        const kind = run.rnd.weighted(CFG.EVENT_MIX);
        S = G.createRoom(run, kind, { seed: seed + run.rooms * 31, act: run.act });
        enterRoom(kind === 'trap' ? '陷阱躲避' : kind === 'puzzle' ? '解密' : '木桩试炼');
        break;
      }
    }
  }
  /** 波次模拟：按当前设置开打一波。角色用所选等级的基础面板（存档的副本，去掉装备和魂印），技能全开。 */
  function startWave() {
    const w = UI.waveState(), charId = w.charId || Meta.save.active;
    const save = JSON.parse(JSON.stringify(Meta.save));
    save.equip = {}; save.team = []; for (const c of Object.values(save.chars)) c.asc = 0;          // 波次模拟固定单人
    save.chars[charId].owned = true; save.chars[charId].lv = w.lv;
    run = G.Run.create(save, charId, 4242);
    run.skills = { lmb: 1, rmb: 1, q: 1, w: 1, e: 1 };
    Run.refresh(run, save); run.hp = run.hpMax;
    waveRun = true;
    S = G.createBattle(run, UI.waveSpec(), 777);
    hits = []; bolts = []; clock = 0; stopLeft = 0; endT = 0; paused = false;
    UI.hudInit(S, '波次模拟');
    go('battle');
  }
  // ---------------------------------------------------------------- 事件房 / 安全屋
  function enterRoom(label) {
    hits = []; bolts = []; clock = 0; stopLeft = 0; endT = 0; paused = false; roomPanel = null;
    UI.hudInit(S, label);
    go('room');
  }
  /** 队长在房间里按空格：打开摊位的货架 / 和奇遇 NPC 交谈 / 从出口离开安全屋。 */
  function roomInteract() {
    if (S.room.kind === 'puzzle') { G.PUZZLES.use(S); return; }      // 解密：对身边的牌 / 镜子用一下
    const q = G.roomInteract(S);
    if (!q) return;
    if (q.type === 'exit') { endRoom(); return; }
    if (q.type === 'chest') {
      if (S.room.chest.opened) { UI.toast('已经打开过了'); return; }
      S.room.chest.opened = true;
      const R = Run.reward(run, { type: 'chest', layer: run.layer });
      gain(R); backToRoom = true; queueItems(1, { R, got: Run.bank(run) }); return;
    }
    if (q.type === 'campfire') { go('rest', { text: '' }); return; }
    if (q.type === 'npc') {
      if (S.room.npcDone) { UI.toast('对方已经忙完了'); return; }     // 每次进安全屋，一位奇遇对象只招呼一次
      go('event', { ev: S.room.ev, text: '' }); return;
    }
    openStall(q.stall);
  }
  /** 打开安全屋里第 i 个摊位的货架（先给队长看，面板上可以切人）。 */
  function openStall(i) {
    pt.n.shop++; UI.hint(null);
    const st = S.room.stalls[i];
    if (st.type === 'regular') { if (!st.shelf) st.shelf = Run.shelf(run); go('shop', { shop: { type: 'regular', shelf: st.shelf, reroll: Run.rerollCost(run, st) }, text: '', m: 0, stall: i }); }
    else go('shop', { shop: Run.stallStock(run, st, run), text: '', m: 0, stall: i });
  }
  /** 一批「每个队员一份」的奖励：队长的那份排进三选一，队友的由队友自己挑（按他们自己的套路），只记一条汇总。 */
  function deal(list) {
    const mine = [], got = [];
    for (const q of list) {
      if (q.m === run) { mine.push(q); continue; }
      if (q.type === 'item') { const o = Run.autoItem(run, q.m, q.tier, Meta.save); got.push(G.CHARS[q.m.charId].name + ' ' + (o ? '「' + G.withKeys(q.m.charId, o.item.name, Meta.save) + '」' : '40 符石')); }
      else { const r = Run.autoRelic(run, q.m, !!q.first, Meta.save); if (r) got.push(G.CHARS[q.m.charId].name + ' 圣物「' + r.name + '」'); }
    }
    pt.n.matePicks += got.length;
    if (got.length) { mateLog.push(got.join('，')); UI.toast('队友获得：' + got.join('，')); }
    offers = mine;
  }
  /** 房间结束（倒计时到、或玩家选择离开）：安全屋直接回地图，其他房间先进安全屋。 */
  function endRoom() {
    const safe = !!(S && S.room && S.room.kind === 'safe');
    if (safe && pt.safeAt) { pt.safe.push(performance.now() - pt.safeAt); pt.safeAt = 0; }      // 试玩记录：这一间安全屋待了多久
    if (S && S.room) S.room.over = true;
    S = null; roomPanel = null;
    toMap();
  }
  /** 安全屋：每个房间之后的中转站。常规商人必出，奇遇 NPC 按章节预算出现。 */
  function enterSafe() {
    pendingSafe = false;
    Run.endRoom(run);
    const sh = Run.safeHouse(run);
    const opts = Run.options(run), peek = {};
    for (const nd of opts) peek[nd.id] = Run.peekSafe(run, nd);      // 传送门上顺带预告奇遇
    S = G.createRoom(run, 'safe', { seed: seed + run.rooms * 31 + 7, act: run.act, stalls: sh.stalls, npc: sh.npc, portals: opts, peek });
    enterRoom('安全屋');
    pt.safeAt = performance.now(); pt.n.pity += sh.gifts.length;
    deal(sh.gifts.map(id => ({ type: 'item', m: Run.members(run).find(x => x.charId === id), tier: 1, gift: true })));      // 保底：连续两间房没拿到强化道具的人，商人白送一件
    if (offers.length) { backToRoom = true; nextOffer(); }
  }
  /** 回安全屋：那里有一排通往下一间房的传送门。 */
  function toMap() { if (!run || run.over) return; enterSafe(); }
  /** 限时玩法到时间：把结果写回这一局（符石、金币、生命、碎片换来的三选一），弹出结算。 */
  function roomDone() {
    deal(G.roomApply(run, S));
    go('roomsum', { res: S.room.res });
  }
  /** 下一份等着挑选的强化：遗物三选一或圣物三选一。只排队长一个人的；队友的已经在 deal() 里自己挑完了。 */
  function nextOffer() {
    const q = offers.shift(), nowMs = performance.now();
    if (pt.pickAt) { pt.pick.push(nowMs - pt.pickAt); pt.pickAt = 0; }      // 试玩记录：上一块三选一面板开了多久
    if (q) { pt.pickAt = nowMs; pt.n.picks++; }
    if (!q) {
      if (backToShop) { backToShop = false; go('shop', shopBack); shopBack = null; return; }
      if (backToRoom) { backToRoom = false; go('room'); return; }             // 奇遇给的三选一挑完了：回到安全屋继续逛
      if (advanceAfter) { advanceAfter = false; Run.advance(run); }
      if (run.won) endRun(true); else toMap();
      return;
    }
    const name = G.CHARS[q.m.charId].name;
    if (q.type === 'item') { const ex = { boss: !!q.boss, mates: mateLog.splice(0).join('；') }; if (q.R) { ex.R = q.R; ex.got = q.got; } if (q.gift) ex.title = '老板送的 · ' + name; chest(q.m, q.tier, ex); }
    else go('relicpick', { title: (q.first ? '开局圣物 · ' : '首领圣物 · ') + name, offers: Run.offerRelics(run, q.first, q.m), m: q.m, mates: mateLog.splice(0).join('；') });
  }
  /** 给每个队员一份遗物三选一：队长挑，队友自己挑。 */
  function queueItems(tier, extra) { deal(Run.members(run).map(m => Object.assign({ type: 'item', m, tier }, extra || {}))); nextOffer(); }
  /** 某一名队员的宝箱：遗物三选一。拿不到就折成 40 符石。 */
  function chest(m, tier, extra) {
    const of = Run.offerItems(run, tier, m), empty = !of.length;
    if (empty) m.soul += 40;
    go('reward', Object.assign({ title: G.CHARS[m.charId].name + ' · 宝箱', R: { soul: 0, gold: 0, exp: 0, jade: 0 }, offers: of, got: [], empty, m }, extra || {}));
  }
  /** 房间奖励：符石每个队员各拿一份；金币 / 经验 / 魂石 / 装备是账号共用的。 */
  function gain(R) {
    for (const m of Run.members(run)) m.soul += Math.round(R.soul * (1 + (m.st.m.soulMul || 0)));      // 异变·贪婪：符石、金币翻倍
    run.gold += Math.round(R.gold * (1 + (run.st.m.goldMul || 0))); run.exp += R.exp; run.jade += R.jade;
    if (R.relic >= 0) run.drops.push(R.relic);
  }
  function finishBattle() {
    if (waveRun) { waveRun = false; go('wavesim'); return; }
    const node = Run.node(run, run.cur), kind = Run.resolve(run, node);
    if (!S.won) { endRun(false); return; }
    const mems = Run.members(run);
    // 钱袋：捡到的人拿钱；倒下的队友下一间房满血归队
    S.heroes.forEach((h, i) => { mems[i].hp = h.alive ? h.hp : mems[i].hpMax; mems[i].soul += Math.round((h.bagSoul || 0) * (1 + (mems[i].st.m.soulMul || 0))); });
    run.lastStat = S.heroes.map(h => h.bstat);      // 战报：暂时停在结束界面上，ESC 菜单的「伤害统计」看它
    const R = Run.reward(run, { type: kind, layer: node.layer });
    gain(R);
    if (R.heal) for (const m of mems) Run.heal(run, R.heal, m);
    const got = Run.bank(run);
    // 第十一版：战斗房不再必给三选一（钱袋代替）；首领房仍然每人先选遗物、再选圣物，然后进下一幕
    advanceAfter = kind === 'boss';
    if (advanceAfter) deal(mems.map(m => ({ type: 'item', m, tier: R.tier, R, got })).concat(mems.map(m => ({ type: 'relic', m, boss: true }))));
    else offers = [];
    nextOffer();
  }
  /** 远征结束（阵亡 / 通关 / 放弃）：把这一趟赚到的局外奖励存进存档。 */
  function endRun(won) {
    Run.bank(run);
    const gold = run.total.gold, exp = run.total.exp, jade = run.total.jade;
    const s = Meta.save;
    s.runs++;
    if (won) s.wins++;
    s.bestAct = Math.max(s.bestAct, Math.min(CFG.ACTS.length, run.act + (won ? 0 : 1)));
    Meta.persist();
    if (!won && run.cur) { const nd = Run.node(run, run.cur); pt.deaths.push({ act: run.act, layer: run.layer, type: nd ? nd.type : '?' }); }
    go('result', { run, gold, exp, jade, pt: pt.on ? ptSnap() : null });
  }
  /** ESC 菜单：任何界面都能呼出（有远征时），开着的时候模拟不推进。 */
  function toggleMenu(force) {
    const want = force == null ? !menuOpen : !!force;
    if (want && (!run || confirming || UI.capturing())) return;
    menuOpen = want;
    renderMenu();
    if (menuOpen) { inp.fire = inp.alt = false; inp.hold = {}; inp.release.length = 0; for (const k in keys) keys[k] = false; }
    else blurFocus();
  }
  function renderMenu() { UI.menu(menuOpen, { run, S, tab: menuTab, hero: menuHero, save: Meta.save, stat: (S && S.bstat) || run.lastStat || null }); }
  function setLayer(n) { layer = n; UI.setLayer(n); }

  /** 菜单类界面的按钮。 */
  function act(name, arg) {
    A.unlock();
    const s = Meta.save;
    switch (name) {
      case 'go': if (arg === 'menu') { run = null; S = null; } go(arg); break;
      case 'help': UI.toggleHelp(); go('menu'); break;
      case 'mute': s.mute = !s.mute; A.setMute(s.mute); Meta.persist(); go('menu'); break;
      case 'reset':
        askConfirm({ title: '清空存档', text: '确定要清空存档吗？角色、装备、货币都会回到初始状态。', yes: '清空存档', no: '取消', onYes: () => { Meta.reset(); A.setMute(s.mute); UI.toast('存档已重置'); go('menu'); } });
        break;
      case 'start': startRun(); break;
      case 'wave': UI.select('wave', arg); go('wavesim'); break;
      case 'wavec': UI.select('wavec', arg); go('wavesim'); break;
      case 'wavestart': startWave(); break;
      case 'selchar': selChar = arg; UI.select('char', arg); go('chars'); break;
      case 'lvup': { const id = selChar || s.active, n = Meta.levelUp(id, arg === 'max' ? 999 : +arg); UI.toast(n ? '升了 ' + n + ' 级' : (s.chars[id].lv >= CFG.MAX_LEVEL ? '已经满级' : '经验或金币不够')); go('chars'); break; }
      case 'ascend': { const id = selChar || s.active; UI.toast(Meta.ascend(id) ? '升阶成功' : (s.chars[id].asc >= 6 ? '魂印已满' : '没有魂印碎片，去召唤获取')); go('chars'); break; }
      case 'setactive': Meta.setActive(selChar || s.active); s.team = (s.team || []).filter(id => id !== s.active); Meta.persist(); go('chars'); break;      // 队长换了：原队长不再当队友
      // 改键：角色详情里把某个槽位绑到玩家按下的键。捕获状态由 UI 记着，main.js 的 keydown 最前面接住
      case 'rebind': UI.beginCapture(UI.curChar(), arg); go('chars'); break;
      case 'rebindcancel': UI.cancelCapture(); go('chars'); break;
      case 'rebindreset': {
        const id = UI.curChar();
        if (s.keys && s.keys[id]) { delete s.keys[id]; Meta.persist(); UI.toast('已恢复默认键位'); } else UI.toast('本来就是默认键位');
        go('chars'); break;
      }
      case 'teamtoggle': {
        if (arg === s.active) break;
        const t = (s.team || []).slice(), i = t.indexOf(arg);
        if (i >= 0) t.splice(i, 1); else if (t.length < 3) t.push(arg); else { UI.toast('最多 3 名队友'); break; }
        s.team = t; Meta.persist(); go('team'); break;
      }
      case 'selslot': selRelic = null; UI.select('slot', arg); go('relics'); break;
      case 'selrelic': selRelic = +arg; UI.select('relic', arg); go('relics'); break;
      case 'equip': Meta.equip(s.active, selRelic); go('relics'); break;
      case 'uprelic': {
        let n = 0;
        const lim = arg === 'max' ? 99 : 1;
        while (n < lim && Meta.upgradeRelic(selRelic)) n++;
        UI.toast(n ? '强化了 ' + n + ' 次' : (Meta.save.gold < (Meta.relic(selRelic) ? Meta.relicCost(Meta.relic(selRelic)) : 0) ? '金币不够' : '已经满级'));
        go('relics');
        break;
      }
      case 'autoequip': Meta.autoEquip(s.active); UI.toast('已按评分自动装备'); go('relics'); break;
      case 'pull': { const res = Meta.pull(+arg); if (!res) UI.toast('魂石不够'); else go('gacha', { results: res }); break; }
      case 'node': enter(Run.node(run, arg)); break;
      case 'pick': Run.takeItem(run, arg, s, ctx.m); nextOffer(); break;
      case 'pickrelic': Run.takeRelic(run, arg, s, ctx.m); nextOffer(); break;
      case 'skiprelic': nextOffer(); break;
      case 'selskill': UI.select('skill', arg); go('chars'); break;
      case 'selmonster': UI.select('monster', arg); go('codex'); break;
      case 'skip': nextOffer(); break;
      // 安全屋的摊位：每个队员有自己的符石和货架，上面的页签切换「给谁买」。摊位（ctx.stall）按类型走不同货架。
      case 'shopm': { const i = +arg; go('shop', { shop: ctx.shop, text: ctx.text || '', m: i, stall: ctx.stall }); break; }      // 货架是共享的，只换「买给谁」
      case 'buy': {
        const m = Run.member(run, ctx.m || 0), sh = ctx.shop, i = +arg;
        if (sh.type === 'regular') {                      // 共享货架：买一件少一件
          const e = sh.shelf[i];
          if (!e) break;
          if (m.soul < e.price) { UI.toast('符石不够'); break; }
          const txt = Run.buyShelf(run, sh.shelf, i, m, s);
          if (!txt) { UI.toast('买不了'); break; }
          ctx.text = txt; pt.n.buys++; go('shop'); break;
        }
        const list = sh.items, o = list[i], price = sh.prices[i];      // 黑市
        if (o && m.soul >= price) { m.soul -= price; Run.takeItem(run, o.key || o.item.key, s, m); list.splice(i, 1); ctx.text = G.CHARS[m.charId].name + ' 买下了「' + o.item.name + '」。'; pt.n.buys++; } else UI.toast('符石不够');
        go('shop'); break;
      }
      case 'reroll': {                                    // 花钱换一批货架（同一间安全屋里越刷越贵）
        const m = Run.member(run, ctx.m || 0), st = S.room.stalls[ctx.stall], cost = Run.rerollCost(run, st);
        if (ctx.shop.type !== 'regular') break;
        if (m.soul >= cost) { m.soul -= cost; st.rerolls = (st.rerolls || 0) + 1; pt.n.rerolls++; pt.n.buys = pt.n.buys; st.shelf = Run.shelf(run); ctx.shop = { type: 'regular', shelf: st.shelf, reroll: Run.rerollCost(run, st) }; ctx.text = '刷新了货架（−' + cost + ' 符石）。'; } else UI.toast('符石不够');
        go('shop'); break;
      }
      case 'buyrelic': {
        const m = Run.member(run, ctx.m || 0), sh = ctx.shop, r = sh.relics[+arg], price = sh.relicPrices[+arg];      // 黑市：买异变圣物
        if (r && m.soul >= price) { m.soul -= price; Run.takeRelic(run, r.id, s, m); sh.relics.splice(+arg, 1); ctx.text = '给' + G.CHARS[m.charId].name + '买下了「' + r.name + '」。'; } else UI.toast('符石不够');
        go('shop'); break;
      }
      case 'gift': {                                      // 福星：每人每次进店可以免费拿一份赠礼
        const m = Run.member(run, ctx.m || 0), st = S.room.stalls[ctx.stall], g = ctx.shop.gifts[+arg];
        if (g && !st.taken[m.charId]) {
          st.taken[m.charId] = true; ctx.shop.taken = true;
          if (g.kind === 'soul') m.soul += 80; else if (g.kind === 'heal') Run.heal(run, 0.3, m);
          else if (m !== run) { const o = Run.autoItem(run, m, 1, s); UI.toast(G.CHARS[m.charId].name + ' 收到福星的' + (o ? '「' + G.withKeys(m.charId, o.item.name, s) + '」' : ' 40 符石')); }
          else { backToShop = true; shopBack = ctx; offers = [{ type: 'item', m, tier: 1 }]; nextOffer(); break; }
        }
        go('shop'); break;
      }
      case 'roomdone': if (offers.length) nextOffer(); else endRoom(); break;
      case 'leaveroom': endRoom(); break;
      case 'leave': if (mode === 'room') go('room'); else if (offers.length) nextOffer(); else toMap(); break;      // 房间里：关掉面板回到房间（安全屋从出口离开）
      case 'rest': ctx.text = Run.rest(run, arg); go('rest'); break;
      case 'eventopt': {
        const res = Run.event(run, ctx.ev, arg, s);
        if (S && S.room) S.room.npcDone = true;
        if (res.offer) { backToRoom = true; queueItems(res.offer === 'legend' ? 2 : 1); }
        else { ctx.text = res.text; go('event'); }
        break;
      }
      case 'resume': case 'closemenu': toggleMenu(false); break;
      case 'menutab': menuTab = arg || 'skill'; renderMenu(); break;
      case 'menuhero': menuHero = +arg || 0; renderMenu(); break;
      case 'abandon': if (waveRun) { waveRun = false; go('wavesim'); } else if (run) askConfirm({ title: '放弃远征', text: '放弃这次远征？已经拿到的奖励会保留。', yes: '放弃远征', no: '继续远征', onYes: () => endRun(false) }); break;
      case 'confirmyes': { const cb = confirmCb; closeConfirm(); if (cb) cb(); break; }
      case 'confirmno': closeConfirm(); break;
    }
  }

  /** 传送门：队长走进门里，队友跟过去，1 秒后切到下一间房。 */
  function portalStep(dt) {
    const R = S.room;
    if (!R || R.kind === 'dummy' || R.kind === 'trap' || R.kind === 'puzzle') return;
    if (R.chosen) {
      R.chosenT -= dt;
      if (R.chosenT <= 0) {
        if (!R.chosen.nodeId) { endRoom(); return; }                 // 宝箱房 / 休整房的传送门：回安全屋
        const nd = Run.node(run, R.chosen.nodeId); if (nd) enter(nd);
      }
      return;
    }
    const p = S.p;
    for (const q of R.props) {
      if (q.type !== 'portal') continue;
      if (Math.hypot(q.x - p.x, q.d - p.d) > 1.35) continue;
      R.chosen = q; R.chosenT = q.nodeId ? 1.0 : 0.5; R.follow = { x: q.x, d: q.d };
      UI.toast(q.nodeId ? '进入传送门…' : '回到安全屋…');
      break;
    }
  }

  // ---------------------------------------------------------------- 战斗
  /** 把逻辑事件翻译成跳字、音效、提示和画面特效。 */
  function consume() {
    const t = S.t;
    let stepStop = 0;
    const num = (f, o) => {
      const p = V.project(f.x, f.y, f.d);
      if (p.ok) D.append(hits, D.makeHit(hits.length, t, Object.assign({ amount: f.amount, el: f.el, x: p.x, y: p.y, eid: f.id, wx: f.x, wy: f.y + (f.headLift || 0), wd: f.d }, o)));
    };
    for (const f of S.fx) {
      switch (f.type) {
        case 'hit':
          { const own = f.hero === 0; num(f, { crit: f.crit, kind: f.kind, stop: f.stop, heavy: f.heavy, own }); if (own && f.stop > stepStop) stepStop = f.stop; }
          // 轻击 / 重击：命中或暴击音；法术与奥义：各自技能的命中音（每 0.06 秒最多一次）
          if (f.src === 'skill' || f.src === 'ult') { if (time - lastSkillSnd > 0.06) { lastSkillSnd = time; A.play(HIT_SND[f.sfx] || ('hit_' + f.sfx)); } if (f.crit) A.play('crit'); if (f.hero === 0) V.handle({ type: 'skillhit', big: f.src === 'ult' || f.heavy }, S); }      // 队友的命中不震屏
          else if (f.crit) A.play('crit');
          else if (time - lastSnd > 0.05) { lastSnd = time; A.play('hit'); }
          break;
        case 'dot': num(f, { crit: false, kind: 'tick', stop: 0, heavy: false }); if (time - lastDotSnd > 0.08) { lastDotSnd = time; A.play('dot'); } break;
        case 'break': num(f, { crit: false, kind: 'break', stop: 0, heavy: true }); A.play('break'); break;
        case 'chain': bolts.push({ pts: f.pts, life: 0.34, max: 0.34, seed: bolts.length * 17, el: f.el }); break;
        case 'shot': A.play(f.heavy ? 'heavy' : 'bolt', f.charge); break;
        case 'kill': A.play('kill'); break;
        case 'gain': N.gain(f); break;
        case 'skill': A.play(SKILL_SND[f.fx] || 'q'); if (f.fx === 'nova') UI.frost(); break;
        case 'boom': A.play('hit_meteor'); break;
        case 'swing': A.play('heavy'); break;                 // 挥击
        case 'shock': A.play('bolt'); break;                  // 电击
        case 'teleport': A.play('w'); break;                 // 瞬移
        case 'ward': A.play('w'); break;                      // 结界 / 护罩
        case 'markfx': A.play('q'); break;                    // 标记
        case 'volley': if (time - lastSkillSnd > 0.05) { lastSkillSnd = time; A.play('hit_volley'); } break;
        case 'hurt': if (!f.hero) { A.play('hurt'); UI.hurt(); } break;                 // 只有队长挨打才闪红边、响受伤音
        case 'drain': if (!f.hero) UI.banner('技力被吸走', 'boss'); break;
        case 'down': UI.banner(G.CHARS[S.heroes[f.hero].charId].name + ' 倒下了', 'boss'); break;
        case 'zone': A.play('deny'); break;
        case 'shield': if (!f.hero) UI.banner('护盾吸收 ' + Math.round(f.amount), 'heal'); break;
        case 'deny': A.play('deny'); UI.deny(f.k); break;
        case 'boss': A.play('boss'); UI.banner(G.TYPES[S.spec.boss].name + ' 现身', 'boss'); break;
        case 'heal': if (!f.hero) { A.play('heal'); UI.banner('回复 ' + f.amount + ' 生命', 'heal'); } break;
        case 'enrage': UI.banner(f.name + ' 进入狂怒', 'boss'); break;
        case 'bossmod': A.play('w'); UI.banner('首领 · ' + f.name, 'boss'); break;      // 首领放模组：横幅报名字，预警形状由画面层按 S.hazards 画
        case 'interrupt': A.play('heal'); UI.banner('打断成功', 'wave'); break;
        case 'tetherbreak': A.play('heal'); UI.banner('连线拉断', 'wave'); break;
        case 'debuff': if (!f.hero) UI.banner(f.name + '：' + f.desc, 'boss'); break;
        case 'revive': UI.banner('不屈：免死一次', 'heal'); break;
        case 'clear': A.play('heal'); UI.banner('房间清空', 'wave'); break;
        case 'wave': UI.banner(f.n ? '第 ' + f.i + ' / ' + f.n + ' 波' : '第 ' + f.i + ' 波', 'wave'); break;
        case 'countdown': A.play('boss'); UI.banner('深渊阴影 ' + f.sec + ' 秒后降临', 'boss'); break;
        case 'ring': A.play('boss'); UI.banner(f.boss ? '阴影收紧 · 击杀首领，逃生门才会开启' : '逃生门已开启 · 所有存活队员进门', f.boss ? 'boss' : 'heal'); break;
        case 'inportal': if (f.hero === 0) UI.banner('已进门 · 等队友进来', 'wave'); break;
        case 'escape': A.play('heal'); UI.banner('逃生成功', 'wave'); break;
        case 'over': A.play('over'); break;
      }
      V.handle(f, S);
    }
    S.fx.length = 0;
    // 暴击顿帧：一步之内只取最长的那次，每帧最多欠 0.12 秒
    if (layer >= 4 && stepStop > 0) stopLeft = Math.min(0.12, stopLeft + stepStop);
    while (hits.length && hits[0].t < t - 3) hits.shift();
    for (let i = bolts.length - 1; i >= 0; i--) { bolts[i].life -= 1 / 60; if (bolts[i].life <= 0) bolts.splice(i, 1); }
  }
  /** 推进一帧战斗。 */
  function tick(dt) {
    clock += dt;
    // 调试用的「机器人代打」：接管队长；平时由玩家输入
    const lead = S.heroes[0], want = S.room ? (auto ? G.roomBot : null) : (auto && bot ? bot : null);      // 房间里按「机器人代打」时，队长交给房间 AI
    if (lead.ai !== want) lead.ai = want;
    if (auto) inp.aimId = 0;
    else {
      inp.aim = aimOverride || V.ground(aim.nx, aim.ny);
      inp.aimId = aimOverride ? 0 : V.pickAt(aim.x, aim.y, S);          // 鼠标指在哪只怪的模型范围内（脚、身体、头都算）
      if (S.room) { const q = G.roomPick(S, inp.aim); if (q) inp.aim = { x: q.x, d: q.d }; }      // 房间里：准星落在木桩 / 小可爱身上就对准它
      if (!inp.move) inp.move = { x: 0, d: 0 };      // 机器人代打时会把 inp.move 置空，交回玩家时要补回来
      inp.move.x = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);      // D 往右
      inp.move.d = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);      // W 往屏幕上方（远处）
    }
    // 顿帧：这一帧的时间先拿去还顿帧，剩下的才推进模拟
    let adv = dt;
    if (stopLeft > 0) { const used = Math.min(stopLeft, adv); stopLeft -= used; adv -= used; }
    G.step(S, inp, adv);
    inp.skills.length = 0; inp.ult = false; inp.release.length = 0;
    consume();
  }

  /** 把还在飞的飘字按世界坐标重新投到屏幕上：镜头抖动或敌人移动时数字不会和身体分开。 */
  function reproject() {
    if (!hits.length || !S) return;
    const live = new Map();
    for (const e of S.enemies) live.set(e.id, e);
    for (const h of hits) {
      const e = h.eid ? live.get(h.eid) : null;
      const wx = e ? e.x : h.wx, wy = e ? e.y + e.h + 0.25 : h.wy, wd = e ? e.d : h.wd;
      const p = V.project(wx, wy, wd);
      if (p.ok) { h.x = p.x; h.y = p.y; }
      h.wx = wx; h.wy = wy; h.wd = wd;          // 目标死了就停在最后一次的位置
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)), real = Math.max(0, (now - last) / 1000), t0 = performance.now();
    last = now; time += dt;
    if (pt.on && run && mode !== 'menu' && mode !== 'result') {      // 试玩记录：这段时间花在哪
      const pk = roomPanel === 'reward' || roomPanel === 'relicpick';
      pt.t[mode === 'battle' ? 'battle' : pk ? 'pick' : mode === 'room' && S && S.room && S.room.kind === 'safe' ? 'safe' : 'other'] += real;
    }
    const inBattle = mode === 'battle' && S;
    const inRoom = mode === 'room' && S && !roomPanel && !S.room.over;        // 房间里没有打开面板时，房间才推进
    V.camera(dt, time, aim, none);
    if (inBattle && !paused && !frozen && !confirming && !menuOpen) {
      if (!S.over) { const a = performance.now(); tick(dt); perf.logic += performance.now() - a; }
      else { endT -= dt; if (endT <= 0) { finishBattle(); return; } }
    } else if (inRoom && !confirming && !menuOpen) { const a = performance.now(); tick(dt); perf.logic += performance.now() - a; if (mode === 'room' && S) portalStep(dt); }
    else if (mode === 'room' && S && S.room.over && !roomPanel && !menuOpen) { roomDone(); return; }      // 限时玩法到点：结算
    const show = (mode === 'battle' || mode === 'room') && S;
    if (show) reproject();
    lastLay = N.draw({
      hits, t: S ? S.t : 0, simTime: true, layer, ref: S ? S.p.st.atk * CHARS[S.charId].basic.mult : 100, bolts, time, aim, S: show ? S : null,
      aimOn: !!show && !paused && !S.over && !roomPanel, charge: S ? S.p.charge : 0, charging: S ? S.p.charging : false,
    });
    V.tick(S, (inBattle && (paused || frozen)) || (mode === 'room' && roomPanel) ? 0 : dt, time);
    { const a = performance.now(); V.render(show ? S : null, dt, time, S ? S.p.charge : 0); perf.render += performance.now() - a; }      // 不在战斗里就不画上一场留下的角色和敌人
    if (perfOn) { perf.n++; perf.t += real; perf.max = Math.max(perf.max, real); perf.acc += real; if (perf.acc >= 0.5) { perfEl.textContent = perfText(); perf.n = 0; perf.t = 0; perf.max = 0; perf.logic = 0; perf.render = 0; perf.acc = 0; } }
    if (show) UI.update(S);
    UI.tick(time);
  }

  // ---------------------------------------------------------------- 输入
  function setAim(e) {
    aim.x = e.clientX; aim.y = e.clientY;
    aim.nx = e.clientX / window.innerWidth * 2 - 1;
    aim.ny = -(e.clientY / window.innerHeight * 2 - 1);
  }
  window.addEventListener('mousemove', e => { if (aimOverride && Math.hypot(e.clientX - aimOverrideAt.x, e.clientY - aimOverrideAt.y) < 4) return; setAim(e); aimOverride = null; });
  sceneCanvas.addEventListener('mousedown', e => {
    setAim(e); A.unlock();
    if ((mode !== 'battle' && mode !== 'room') || paused || roomPanel || !S || S.over) return;
    if (e.button === 0 && (mode === 'battle' || S.room.kind === 'dummy')) inp.fire = true;      // 木桩试炼里用左键打木桩
    else if (e.button === 2 && mode === 'battle') inp.alt = true;
    e.preventDefault();
  });
  window.addEventListener('mouseup', e => {
    if (e.button === 0) inp.fire = false;
    else if (e.button === 2) inp.alt = false;
  });
  window.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('blur', () => { inp.fire = inp.alt = false; inp.hold = {}; inp.release.length = 0; for (const k in keys) keys[k] = false; });
  window.addEventListener('keydown', e => {
    if (e.repeat) return;
    const c = e.code;
    // 改键捕获中：先接住这一下，别被确认框或暂停吞掉（Esc 是取消改键，不是暂停）
    if (UI.capturing()) {
      e.preventDefault();
      const r = UI.bindKey(c);
      if (r === 'cancel') { UI.toast('已取消改键'); go('chars'); }
      else if (r === 'forbidden') UI.toast('这个键不能用来施法');
      else if (r === 'dup') UI.toast('这个键已经绑给别的技能了');
      else if (r === 'ok') { UI.toast('键位已保存'); go('chars'); }
      return;
    }
    if (confirming) { if (c === 'Escape') closeConfirm(); return; }      // 确认框开着：只认 Esc（等同「取消」），其余按键一律不响应
    if (c === 'Escape' || c === 'KeyP') { e.preventDefault(); toggleMenu(); return; }      // 任何界面都能呼出暂停菜单
    if (menuOpen && c !== 'Escape') return;      // 菜单开着：其余按键不响应（菜单里的按钮用鼠标点）
    if (c === 'KeyM') { const s = Meta.save; s.mute = !s.mute; A.setMute(s.mute); Meta.persist(); UI.toast(s.mute ? '声音：关' : '声音：开'); return; }
    if (mode === 'room') {                                            // 房间：WASD 走动，空格互动；没有战斗技能
      if (roomPanel || !S || S.room.over) return;
      if (c === 'Space') { e.preventDefault(); roomInteract(); return; }
      if (c === 'KeyB' && S.room.kind === 'safe') { e.preventDefault(); openStall(0); return; }      // 不用走到摊位前：按 B 直接开常规商人的货架
      if (c === 'KeyW' || c === 'KeyA' || c === 'KeyS' || c === 'KeyD') keys[c] = true;
      return;
    }
    if (mode !== 'battle') return;
    if (/^Digit[0-7]$/.test(c)) { setLayer(+c.slice(5)); return; }
    if (paused || !S || S.over) return;
    if (c === 'KeyW' || c === 'KeyA' || c === 'KeyS' || c === 'KeyD') { keys[c] = true; return; }      // 移动
    const k = keyMap()[c];                 // 法术 / 奥义：按当前角色的键位（默认 Shift / 空格 / F / R）
    if (k === 'r' && S && S.p.energy < S.p.st.energyMax) { UI.hint('能量不足', 1.2); e.preventDefault(); return; }      // 能量不够：不预览、不释放，屏幕上说一声
    if (k && !e.ctrlKey && !e.metaKey && !e.altKey) { inp.hold[k] = true; e.preventDefault(); }   // 按下：只预览范围，不释放
  });
  window.addEventListener('keyup', e => {
    if (e.code in keys) keys[e.code] = false;
    if (mode !== 'battle' || UI.capturing()) return;
    const k = keyMap()[e.code];
    if (k && inp.hold[k]) { inp.hold[k] = false; inp.release.push(k); }   // 松手：释放
  });
  window.addEventListener('resize', () => { V.resize(); N.resize(); });

  // ---------------------------------------------------------------- 性能浮层（G.debug.perf(true) 打开）
  let perfOn = false, perfEl = null;
  const perf = { n: 0, t: 0, max: 0, logic: 0, render: 0, acc: 0 };
  function perfText() {
    const v = V.stats(), n = Math.max(1, perf.n);
    return `帧率 ${(n / perf.t).toFixed(0)}（最慢一帧 ${(perf.max * 1000).toFixed(0)} ms）· 逻辑 ${(perf.logic / n).toFixed(1)} ms · 画面 ${(perf.render / n).toFixed(1)} ms · 怪 ${S ? S.enemies.length : 0} · 绘制 ${v.calls} 次 / ${v.tris} 三角 · 跳字 ${lastLay ? lastLay.nums.length : 0} · 粒子 ${v.particles}`;
  }

  // ---------------------------------------------------------------- 调试接口（浏览器测试用）
  G.debug = {
    get S() { return S; }, get run() { return run; }, get mode() { return mode; },
    go, act, start: startRun,
    node(id) { enter(Run.node(run, id)); },
    /** 开局圣物选完后进地图（测试用）。 */
    toMap() { if (mode === 'relicpick') nextOffer(); },
    /** 战斗已分出胜负时立刻结算（不等结束动画）。 */
    finish() { if (mode === 'battle' && S && S.over) finishBattle(); },
    /** 试玩记录：打开后结算界面会多一块「这一局的时间都花在哪」。返回当前记录。 */
    playtest(v) { pt.on = v !== false; return ptSnap(); },
    /** 性能浮层：帧率、逻辑 / 画面耗时、绘制次数。 */
    perf(v) {
      perfOn = v !== false;
      if (perfOn && !perfEl) { perfEl = document.createElement('div'); perfEl.id = 'perf'; perfEl.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99;padding:6px 10px;font:12px/1.5 monospace;color:#cfe;background:rgba(0,0,0,.72);border-radius:6px;pointer-events:none'; document.body.appendChild(perfEl); }
      if (perfEl) perfEl.style.display = perfOn ? '' : 'none';
      return perfOn;
    },
    /** 压力测试：在当前战斗里再刷 n 只怪（看真实显卡上的帧率用）。 */
    stress(n) {
      if (mode !== 'battle' || !S) return 'not in battle';
      const types = Object.keys(G.TYPES).filter(t => G.TYPES[t].tier === 'normal');
      for (let i = 0; i < (n || 100); i++) G.spawn(S, types[i % types.length], { x: S.rnd.range(-15, 15), d: S.rnd.range(8, 28) });
      return S.enemies.length;
    },
    /** 新手提示：hints(false) 全部关掉；hints(true) 重新打开（下次遇到时再出现）。 */
    hints(v) { if (v === false) { hintsOff = true; UI.hint(null); } else { hintsOff = false; Meta.resetHints(); } return !hintsOff; },
    /** 机器人代打。 */
    auto(v, skill) { auto = !!v; bot = G.makeBot(skill == null ? 0.6 : skill, 5); },
    /** 定格：主循环不再推进模拟（仍渲染）。 */
    freeze(v) { frozen = !!v; },
    /** 快进 sec 秒（机器人代打，不等真实时间），用于沙箱里摆出指定时刻的局面。 */
    ff(sec, skill) {
      if ((mode !== 'battle' && mode !== 'room') || !S || roomPanel) return;
      const b = G.makeBot(skill == null ? 0.6 : skill, 5), dt = 1 / 60, wasAuto = auto;
      auto = true; bot = b;                      // 快进期间让机器人接管瞄准
      A.silent = true;                           // 快进期间不发声：一秒几十次命中，音频节点会累积到成千上万个
      for (let t = 0; t < sec && !S.over && !(S.room && S.room.over); t += dt) { time += dt; tick(dt); V.tick(S, dt, time); }
      A.silent = false; auto = wasAuto;
      if (S.over) endT = 1.0;
    },
    spawn(type, x, d) { return S ? G.spawn(S, type, { x, d }) : null; },
    /** 决策层：每个队员当前想干什么、四个候选各多少分。 */
    ai() { return S ? S.heroes.map(h => ({ char: h.charId, mode: (h.intent || {}).mode, scores: G.AI.scores(S, h) })) : null; },
    /** 直接开一个房间（测试用）：'dummy' 木桩试炼 | 'trap' 陷阱躲避（可传 { variant }）| 'puzzle' 解密 | 'safe' 安全屋（可传 { npc: 'healer' }、{ stalls: [{ type: 'black' }] }）。 */
    room(kind, opt) {
      if (!run) return 'no run';
      S = G.createRoom(run, kind, Object.assign({ seed: 99, act: run.act, stalls: [{ type: 'regular' }], npc: 'healer' }, opt || {}));
      enterRoom('测试房间'); return kind;
    },
    aim(x, y) { setAim({ clientX: x, clientY: y }); },
    /** 把准星直接放到战场上的某个点（之后真实移动鼠标才会恢复）。 */
    aimAt(x, d) { aimOverride = { x, d }; aimOverrideAt = { x: aim.x, y: aim.y }; },
    clearAim() { aimOverride = null; },
    /** 战场地面点 → 屏幕像素。 */
    screen(x, d) { return V.project(x, 0, d); },
    /** 屏幕像素 → 战场地面点。 */
    ground(x, y) { return V.ground(x / window.innerWidth * 2 - 1, -(y / window.innerHeight * 2 - 1)); },
    state() { return S ? G.snapshot(S) : null; },
    view() { return V.stats(); },
    /** 原始命中记录的最后几条。 */
    raw() { return { clock: +clock.toFixed(3), st: S ? +S.t.toFixed(3) : null, stopLeft: +stopLeft.toFixed(3), layer, future: S ? hits.filter(h => h.t > S.t + 1e-9).length : 0, maxT: hits.length ? Math.max(...hits.map(h => h.t)) : null, last: hits.slice(-8).map(h => ({ t: +h.t.toFixed(3), amount: h.amount, crit: h.crit, kind: h.kind, x: Math.round(h.x), y: Math.round(h.y) })) }; },
    /** 当前这一帧画了几个跳字、连击总数是多少（用来核对画面，不靠肉眼）。 */
    nums() { return { hits: hits.length, nums: lastLay ? lastLay.nums.length : 0, total: lastLay && lastLay.total ? lastLay.total.text : null, chain: lastLay && lastLay.total ? lastLay.total.count : 0, tracers: V.tracers.length, bolts: bolts.length }; },
    lay() { if (!lastLay) return null; const f = n => ({ text: n.text, x: Math.round(n.x), y: Math.round(n.y), size: +n.size.toFixed(1), scale: +n.scale.toFixed(2), alpha: +n.alpha.toFixed(2), crit: n.crit, el: n.el, kind: n.kind }); return { nums: lastLay.nums.map(f), total: lastLay.total ? Object.assign(f(lastLay.total), { count: lastLay.total.count }) : null, stars: lastLay.stars.length, sparks: lastLay.sparks.length, flash: +lastLay.flash.toFixed(2) }; },
  };

  // ---------------------------------------------------------------- 启动
  let store = null;
  try { store = window.localStorage; store.getItem('x'); } catch (e) { const m = {}; store = { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; }
  Meta.load(store);
  UI.onAct = act;
  UI.onLayer = setLayer;
  V.init(sceneCanvas);
  N.init($('fx'));
  UI.init(); UI.setLayer(layer);
  A.setMute(Meta.save.mute);
  go('menu');
  requestAnimationFrame(t => { last = t; requestAnimationFrame(frame); });
})(globalThis.G = globalThis.G || {});
