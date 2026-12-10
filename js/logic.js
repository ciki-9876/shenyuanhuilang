/* 深渊回廊 — 战斗逻辑：队伍（队长 + AI 队友）、敌人、韧性 / 破韧、持续伤害、轻击 / 重击 / 法术 / 奥义、伤害结算。
 * 不依赖 three.js 和 DOM，可以在 Node 里无头运行（见 tools/sim.js）。
 * 画面层只读状态，并消费 S.fx 里的事件。属性与公式在 stats.js。
 *
 * 队伍：S.heroes 是数组，第 0 个是队长（玩家操控，简称 S.p），其余是 AI 队友。每个成员有自己的位置、血量、能量、
 * 冷却、技能等级和局内道具。所有结算函数都带一个 h（谁造成的伤害 / 谁挨打），不再假设「只有一个玩家」。 */
(function (G) {
  'use strict';
  const U = G.U, CFG = G.CFG, TYPES = G.TYPES, ST = G.ST, EL = G.EL;
  // 战场：x ∈ [-宽/2, 宽/2]，d ∈ [0, 深]。d 越大越靠屏幕上方，角色在下方。
  const AR = CFG.ARENA, HW = AR.W / 2;
  const clampX = x => U.clamp(x, -HW, HW), clampD = d => U.clamp(d, 0, AR.D);

  // ---------------------------------------------------------------- 队伍
  /** 队伍里的一名成员。mem 是 run.js 里 Run.members(run) 的一项（charId、st、hp、hpMax、skills）。 */
  function makeHero(mem, idx, n) {
    const C = G.CHARS[mem.charId];
    const h = {
      id: idx, charId: mem.charId, el: C.el, isLeader: idx === 0, st: mem.st, hp: mem.hp, maxHp: mem.hpMax,
      x: (idx - (n - 1) / 2) * 2.4, d: CFG.PLAYER_START, fx: 0, fd: 1, vx: 0, vd: 0, moving: false, r: CFG.PLAYER_R, h: 1.9, y: 0, alive: true, aimId: 0,
      energy: 0, sp: CFG.SP_MAX, spT: 0, charge: 0, charging: false, denied: false, fireT: 0, shotN: 0, twinLock: false, reviveUsed: false, shield: 0, cdHasteT: 0, hasteT: 0, rmbBuffT: 0,
      atkBuff: 0, atkBuffT: 0, critBuff: 0, critBuffT: 0, elBuff: 0, elBuffT: 0, afterUlt: 0, afterUltT: 0, vuln: 0, vulnT: 0, slow: 0, slowT: 0, guard: 0, guardT: 0,
      cd: { q: 0, w: 0, e: 0 }, cdMax: { q: 1, w: 1, e: 1 }, skills: Object.assign({ lmb: 1, rmb: 1, q: 0, w: 0, e: 0 }, mem.skills),
      lmbHits: 0, queue: [], fields: [], castK: null, statKey: null, bstat: { dmg: {}, heal: {}, cc: {} }, pdots: [], bagSoul: 0, escaped: false,
      qT: 0, qHealOnHit: 0, qDot: 0, spinT: 0, spinTick: 0, spinK: null, dashT: 0, dashHaste: 0, blinkCritT: 0, wardT: 0, wardDmg: 0, flurry: null, dsN: 0, shieldSrc: null, mvx: 0, mvd: 0,
      inp: { aim: null, move: { x: 0, d: 0 }, fire: false, alt: false, skills: [], ult: false, hold: {}, release: [] },
      ai: null,
    };
    // 这个队员在各技能上投了多少件遗物、叠满（2 层）的有几件：技能栏的「×N」和角色身边环绕的光点用
    const itN = { lmb: 0, rmb: 0, q: 0, w: 0, e: 0, r: 0 }, allIt = G.Run.itemsOf(mem.charId), cnt = {};
    for (const k of mem.items) { const id = k.slice(0, k.lastIndexOf('@')); cnt[id] = (cnt[id] || 0) + 1; const it = allIt.find(x => x.id === id); if (it && it.slot) itN[it.slot]++; }
    h.itemN = itN; h.itemMax = Object.keys(cnt).filter(id => cnt[id] >= CFG.ITEM_STACK_MAX).length;
    // 星魂「起手式」「霜甲」：开战就带能量、技力、护盾
    h.energy = Math.min(h.st.energyMax, h.st.m.startEnergy);
    h.sp = Math.min(CFG.SP_MAX, CFG.SP_MAX + h.st.m.startSP);
    h.shield = Math.round(h.maxHp * h.st.m.startShield);
    if (h.st.m.roomHpLoss) h.hp = Math.max(1, h.hp - Math.round(h.maxHp * h.st.m.roomHpLoss));      // 异变·贪婪：进战斗房先掉血
    return h;
  }

  /** run: 一局远征（见 run.js 的 Run.members）；spec: Run.spec() 的结果。 */
  G.createBattle = function (run, spec, seed) {
    const mems = G.Run.members(run), seed0 = seed == null ? CFG.SEED : seed;
    const S = {
      t: 0, over: false, won: false, rnd: U.rng(seed0), spec, charId: run.charId, el: G.CHARS[run.charId].el, depth: spec.depth,
      heroes: mems.map((m, i) => makeHero(m, i, mems.length)), p: null,
      aimId: 0, aimPt: null, aimShape: null, preview: null, aimKey: null,
      enemies: [], nextId: 1, pending: [], spawnT: 0.5, toSpawn: 0, elitesLeft: 0, addsT: 0, bossId: 0, listI: 0,
      wave: { i: 0, left: 0, elites: 0, need: 0, wait: 0 },          // 第十一版：刷到第几波、这一波还剩多少小怪 / 精英
      kills: 0, dealt: 0, taken: 0, takenRing: 0, takenSelf: 0, takenDot: 0, takenBy: { normal: 0, elite: 0, boss: 0 }, shots: 0, fx: [],
      eshots: [], zones: [], pshots: [], swings: [], hazards: [],          // 敌人的弹道、延迟落点、角色的子弹、这一帧的近战挥击、首领模组的预警
      bags: [], bagId: 1, ring: null,                       // 掉在地上的钱袋；缩圈（countdown 倒计时 → shrink 缩圈 → open 收到最小）
      mobHp: spec.mobHp || 1, hpScale: spec.hpScale || 1, hpScaleN: spec.hpScaleN || 1, atkScale: spec.atkScale || 1,      // 队伍越大，怪越硬、越痛（一个人时都是 1）
    };
    S.p = S.heroes[0];
    if (G.AI && G.AI.reset) for (const h of S.heroes) G.AI.reset(h);      // 决策层：每场战斗重新仲裁
    // AI 队友：每人一个机器人
    for (let i = 1; i < S.heroes.length; i++) S.heroes[i].ai = G.makeBot ? G.makeBot(CFG.TEAM_AI_SKILL, seed0 + i * 101) : null;
    if (spec.type === 'boss') { S.bossId = spawn(S, spec.boss, { x: 0, d: AR.D - 4 }).id; S.addsT = spec.addsEvery; S.fx.push({ type: 'boss', id: S.bossId }); }
    else { S.toSpawn = spec.count || 0; S.elitesLeft = spec.elites || 0; }      // 第十一版：第一只怪由波次导演刷
    return S;
  };

  /** 某个成员当前的有效面板（含临时增益 / 减益）。 */
  function pstats(p) {
    const st = p.st, dmg = Object.assign({}, st.dmg);
    if (p.elBuff) dmg[p.el] += p.elBuff;
    return { level: st.level, atk: st.atk * (1 + p.atkBuff), def: st.def, critRate: st.critRate + p.critBuff, critDmg: st.critDmg, breakEffect: st.breakEffect, ehr: st.ehr, eres: st.eres,
      dmg, allDmg: st.allDmg + p.afterUlt + (p.wardT > 0 ? p.wardDmg : 0), spd: st.spd * (1 - p.slow) };
  }
  /** 技能等级加成：1 级以上每级 +6% 伤害（遗物「熟能生巧」可以再提高）。 */
  function lvl(p, slot) { return 1 + Math.max(0, p.skills[slot] - 1) * (G.SKILL_LV_DMG + p.st.m.levelBonus); }
  /** 立即生效的小范围爆炸（轻击爆炸、破韧爆炸等）。 */
  function blast(S, h, x, d, r, mult, el, tough, src, sfx) {
    for (const e of S.enemies) {
      if (e.dead || (e.x - x) ** 2 + (e.d - d) ** 2 > (r + e.r) ** 2) continue;
      hit(S, h, e, { mult, el, kind: 'tick', tough, stop: 0, src, sfx });
    }
    S.fx.push({ type: 'boom', x, d, r, el, n: 1, small: true });
  }
  /** 异变道具的代价：施放技能时扣自己的血（不会扣到 0）。 */
  function selfHurt(S, h, pct) {
    if (!(pct > 0)) return;
    const amt = Math.min(h.hp - 1, Math.round(h.maxHp * pct));
    if (amt <= 0) return;
    h.hp -= amt; S.taken += amt; S.takenSelf += amt;
    S.fx.push({ type: 'hurt', amount: amt, hero: h.id, self: true });
  }
  function gainEnergy(p, n) { p.energy = Math.min(p.st.energyMax, p.energy + n * p.st.err); }
  function heal(S, p, pct, key) {
    const m = p.st.m;
    pct *= (1 + m.heal) * (1 - Math.min(0.9, m.healDown || 0));    // 治疗量加成；异变：治疗效果降低
    const before = p.hp, amt = Math.round(p.maxHp * pct);
    p.hp = Math.min(p.maxHp, before + amt);
    if (p.hp > before) { S.fx.push({ type: 'heal', amount: p.hp - before, hero: p.id }); const bk = key || p.statKey || 'other'; p.bstat.heal[bk] = (p.bstat.heal[bk] || 0) + (p.hp - before); }
    if (m.healOverflow > 0 && amt > p.maxHp - before) grantShield(S, p, (amt - (p.maxHp - before)) * m.healOverflow, p);      // 溢流：溢出量变护盾
  }
  /** 给某人加护盾。src 是谁给的（护盾破裂时的效果算在给的人头上）。 */
  function grantShield(S, p, amt, src) {
    amt = Math.round(amt * (1 + p.st.m.shieldPct));
    if (!(amt > 0)) return;
    p.shield += amt; p.shieldSrc = src || p;
    S.fx.push({ type: 'ward', hero: p.id, dur: 0.6, el: p.el });
  }
  /** 生命比例最低的队友（可以是自己）；都倒下了返回 null。 */
  function lowestAlly(S, self) {
    let best = null, br = 2;
    for (const h of S.heroes) { if (!h.alive) continue; const r = h.hp / h.maxHp + (h === self ? 0.001 : 0); if (r < br) { br = r; best = h; } }
    return best;
  }
  /** 净化：清掉身上的持续伤害。 */
  function cleanse(p) { p.pdots.length = 0; }
  /** 引爆：让敌人身上的持续伤害立刻结算一遍（mul 是结算几次）。 */
  function detonate(S, h, e, mul) {
    const m = h.st.m;
    for (const d of e.dots.slice()) {
      const dmg = ST.dotDamage(pstats(h), e, d.type, d.stacks, m.dotDmg) * mul;
      e.hp -= dmg; S.dealt += dmg;
      S.fx.push({ type: 'dot', id: e.id, amount: dmg, el: G.DOT[d.type].el, x: e.x, y: e.y + e.h * 0.7, d: e.d, headLift: e.h * 0.3 + 0.25 });
      if (e.hp <= 0) { kill(S, h, e, G.DOT[d.type].el, false); break; }
    }
  }
  /** 从 (px, pd) 看，e 是不是背对着我们（背击判定）。 */
  function isBehind(x, d, e) {
    const dx = x - e.x, dd = d - e.d, L = Math.hypot(dx, dd) || 1;
    return (dx * (e.fx || 0) + dd * (e.fd || 0)) / L < -0.2;
  }

  // ---------------------------------------------------------------- 敌人
  function spawn(S, type, opt) {
    opt = opt || {};
    const T = TYPES[type], L = S.spec.level;
    const elite = !!opt.elite && T.tier === 'normal';                 // 高强度变体被当成精英：更壮、更痛、更大
    const atkMul = elite ? CFG.ELITE_ATK : T.tier === 'normal' ? CFG.MOB_ATK : 1;      // 攻击倍率：落点 / 爆炸 / 弹道也按它算（见 hurt）
    const tier = elite ? 'elite' : T.tier, hpMul = elite ? CFG.ELITE_HP : (T.tier === 'normal' ? S.mobHp : (T.tier === 'elite' ? CFG.ELITE_BASE_HP : 1)), sc = elite ? CFG.ELITE_SC : 1;
    const hp = Math.round(CFG.HP1 * T.hp * ST.curve(CFG.CURVE_HP, L) * hpMul * (T.tier === 'normal' ? (elite ? S.hpScale : S.hpScaleN) : S.hpScale)), atk = CFG.ATK1 * T.atk * ST.curve(CFG.CURVE_ATK, L) * S.atkScale * atkMul;
    // 弱点：从可操控角色使用的四个元素里抽 2 个（精英 / 首领 3 个）。弱点属性抗性 0%，其余 20%。
    const pool = G.PLAY_EL.slice(), weak = [];
    for (let i = 0; i < (tier === 'normal' ? 2 : 3); i++) weak.push(pool.splice(Math.floor(S.rnd() * pool.length), 1)[0]);
    const res = {};
    for (const e of G.EL_KEYS) res[e] = weak.includes(e) ? 0 : 0.2;
    const x0 = opt.x != null ? opt.x : S.rnd.range(-HW + 1.5, HW - 1.5);
    const e = {
      id: S.nextId++, type, tier, name: elite ? '精英·' + T.name : T.name, level: L, x: x0, y: T.y, d: opt.d != null ? opt.d : S.rnd.range(AR.D - 5, AR.D - 1),
      hp, maxHp: hp, atk, atkMul, def: Math.round((200 + 10 * L) * (T.defMul || 1)), spd: T.spd * (1 + 0.002 * S.depth), r: T.r * sc, h: T.h * sc, scMul: sc, ph: S.rnd.range(0, 6.28), age: 0,
      tough: T.tough, tmax: T.tough, broken: false, stun: 0, stunMax: 0, frozen: false, slowT: 0, slow: 0, dots: [], vuln: 0, defShred: 0, defShredT: 0,
      weak, res, eres: tier === 'normal' ? 0 : tier === 'elite' ? 0.2 : 0.4, ehr: 0, critRate: 0, critDmg: 0, dmgRed: 0,
      flash: 0, wind: 0, atkT: T.atkEvery * 0.8, dead: false, walking: true, engaged: false, enraged: false,
      phase: 0, modT: 5 + S.rnd() * 2, modI: 0,          // 首领：已转了几个阶段、下一个模组什么时候放、轮到第几个模组
      fx: 0, fd: -1, markT: 0, markVuln: 0,          // 朝向（指向它现在的目标，背击判定用）、风痕标记
      buff: 1, owner: 0, dashing: 0, auraT: S.rnd.range(0.5, 3), broodT: T.spawn ? T.spawn.every * (0.5 + S.rnd() * 0.5) : 0,
      dashT: T.dash || T.blink ? (T.dash || T.blink).every * S.rnd() * 0.6 : 0,      // 第一次冲锋 / 闪烁来得早一些
      castT: T.cast ? T.cast.every * (0.6 + S.rnd() * 0.6) : 0,
    };
    S.enemies.push(e);
    S.fx.push({ type: 'spawn', id: e.id, etype: type });
    return e;
  }
  G.spawn = spawn;
  G.kill = kill;                 // 调试 / 测试用：直接让一只怪死亡

  // ---------------------------------------------------------------- 几何（俯视角：地面上的点、圆、扇形、直线）
  /** 准星指着谁。aimId 是画面层按「屏幕上的模型范围」算出来的（鼠标指在怪的身体 / 头上也算）；没有就退回按地面距离找。 */
  G.pick = function (S, aim, aimId) {
    if (aimId) { const e = S.enemies.find(x => x.id === aimId && !x.dead); if (e) return e; }
    let best = null, bd = 1e9;
    for (const e of S.enemies) {
      if (e.dead) continue;
      const dd = Math.hypot(e.x - aim.x, e.d - aim.d);
      if (dd <= e.r + CFG.PICK_R && dd < bd) { bd = dd; best = e; }
    }
    return best;
  };
  /** 直线：从 (x, d) 沿单位方向 (dx, dd)，长度 len、半宽 w 内的敌人，按远近排序。 */
  function inLine(S, x, d, dx, dd, len, w) {
    const out = [];
    for (const e of S.enemies) {
      if (e.dead) continue;
      const cx = e.x - x, cd = e.d - d, t = cx * dx + cd * dd;
      if (t < -e.r || t > len + e.r) continue;
      const px = cx - dx * t, pd = cd - dd * t;
      if (px * px + pd * pd <= (w + e.r) * (w + e.r)) out.push([t, e]);
    }
    return out.sort((a, b) => a[0] - b[0]).map(x => x[1]);
  }
  /** 圆：圆心 (x, d)，半径 r（按敌人半径再放宽一点）。 */
  function inCircle(S, x, d, r) {
    const out = [];
    for (const e of S.enemies) if (!e.dead && (e.x - x) ** 2 + (e.d - d) ** 2 <= (r + e.r) ** 2) out.push(e);
    return out;
  }
  /** 扇形：圆心 (x, d)，方向 (dx, dd)，半径 range，半角 half（弧度）。 */
  function inCone(S, x, d, dx, dd, range, half) {
    const out = [];
    for (const e of S.enemies) {
      if (e.dead) continue;
      const cx = e.x - x, cd = e.d - d, L = Math.hypot(cx, cd);
      if (L - e.r > range) continue;
      if (L < e.r + 0.6) { out.push(e); continue; }                       // 贴脸的全算
      const c = (cx * dx + cd * dd) / L, slack = Math.asin(Math.min(1, e.r / L));
      if (c >= Math.cos(Math.min(Math.PI, half + slack))) out.push(e);
    }
    return out;
  }
  /** 地面方向旋转 a 弧度。 */
  function rot(dir, a) { const c = Math.cos(a), s = Math.sin(a); return { x: dir.x * c - dir.d * s, d: dir.x * s + dir.d * c }; }
  /** 重击光束的长度和半宽：蓄力越久越长越宽。 */
  function beamLen(c) { return CFG.HEAVY_LEN[0] + (CFG.HEAVY_LEN[1] - CFG.HEAVY_LEN[0]) * c; }
  function beamW(p, c) { return (0.6 + 1.1 * c) * (1 + p.st.m.rmbRange); }

  // ---------------------------------------------------------------- 伤害、破韧、异常（h 是谁造成的）
  function shearStacks(e) { const d = e.dots.find(x => x.type === 'shear'); return d ? d.stacks : 0; }
  function apply(S, h, e, amount, o) {
    e.hp -= amount; e.flash = 1; S.dealt += amount;
    const bk = o.src === 'basic' ? 'lmb' : (o.key || h.statKey || 'other');
    h.bstat.dmg[bk] = (h.bstat.dmg[bk] || 0) + amount;
    // 粒子从身体中心炸开，数字锚在头顶上方（headLift 交给画面层）
    S.fx.push({ type: 'hit', id: e.id, hero: h.id, amount, crit: o.crit, el: o.el, kind: o.kind, heavy: o.heavy, stop: o.crit ? o.stop : 0, src: o.src, sfx: o.sfx, x: e.x, y: e.y + e.h * 0.6, d: e.d, headLift: e.h * 0.4 + 0.25 });
    if (e.hp <= 0) kill(S, h, e, o.el, o.chain);
  }
  /** 结算一次攻击。o: { mult, el, kind, heavy, tough, stop, boost, vuln, canCrit, forceCrit, critAdd, critDmgAdd, chain } */
  function hit(S, h, e, o) {
    if (e.dead) return;
    const m = h.st.m;
    let boost = o.boost || 0;
    if (e.stun > 0) boost += m.vsStunned;
    if (e.markT > 0) boost += e.markVuln;                                          // 风痕标记：被标记的敌人受到的伤害提高
    if (m.vsShear && shearStacks(e) >= 5 + m.dotStacks) boost += m.vsShear;
    if (m.vsNormal && e.tier === 'normal') boost -= m.vsNormal;                              // 异变：对普通怪伤害降低
    if (m.lowHpPenalty && h.hp < h.maxHp * 0.3) boost -= m.lowHpPenalty;                     // 异变：残血时伤害降低
    const r = ST.damage(pstats(h), e, { mult: o.mult, el: o.el, rnd: S.rnd, boost, vuln: o.vuln, canCrit: o.canCrit, forceCrit: o.forceCrit, critAdd: o.critAdd, critDmgAdd: o.critDmgAdd });
    apply(S, h, e, r.amount, { crit: r.crit, el: o.el, kind: o.kind, heavy: o.heavy, stop: o.stop, src: o.src, sfx: o.sfx });
    if (m.lifesteal && r.amount > 0 && h.alive) heal(S, h, r.amount * m.lifesteal / h.maxHp);       // 异变·嗜血
    if (h.castK && e.stun > 0 && m.cdOnStunHit) h.cd[h.castK] = Math.max(0, h.cd[h.castK] - m.cdOnStunHit);     // 共鸣
    // 只有命中弱点属性才削韧；韧性归零即破韧
    if (!e.dead && !e.broken && o.tough > 0 && e.weak.includes(o.el)) {
      e.tough -= o.tough;
      if (e.tough <= 0) doBreak(S, h, e, o.el);
    }
  }
  function kill(S, h, e, el, fromExplosion) {
    if (e.dead) return;
    e.dead = true; S.kills++;
    S.fx.push({ type: 'kill', id: e.id, etype: e.type, x: e.x, y: e.y + e.h * 0.5, d: e.d, r: e.r, h: e.h });
    if (e.id === S.bossId) { S.bossId = 0; if (!S.ring) { startCountdown(S); S.ring.t = 0; } S.ring.portal = true; }      // 首领倒下：逃生门打开
    // 钱袋：击杀掉落（精英 / 首领给得多，小怪按概率），捡到的人拿钱
    if (!S.room && !fromExplosion && S.bags) { const v = bagValue(S, e); if (v > 0) S.bags.push({ id: S.bagId++, x: e.x, d: e.d, v, big: e.tier !== 'normal' }); }
    if (h) {
      gainEnergy(h, CFG.ENERGY.kill);
      const m = h.st.m;
      if (m.healOnKill) heal(S, h, m.healOnKill);
      if (m.killSP && e.dots.length) h.sp = Math.min(CFG.SP_MAX, h.sp + m.killSP);
      if (m.freezeSpread && e.stun > 0) for (const o of S.enemies) { if (!o.dead && o !== e && (o.x - e.x) ** 2 + (o.d - e.d) ** 2 <= 16) cc(S, h, o, 'freeze', 1, 1.5); }
      if (m.dotSpreadOnKill && e.dots.length) for (const o of S.enemies) { if (!o.dead && o !== e && (o.x - e.x) ** 2 + (o.d - e.d) ** 2 <= 16) applyDot(S, h, o, EL[h.el].dot, 1); }
      if (m.killExplode && !fromExplosion) explode(S, h, e.x, e.d, m.killExplode, el);
      if (m.ultOnKill > 0 && h.alive && !fromExplosion && S.rnd() < m.ultOnKill) h.queue.push({ t: S.t + 0.3, k: 'r', again: true, free: true });      // 异变·连锁反应
    }
    // 爆骨者 / 肥仔 / 爆裂蝠：死后原地爆炸（有引信，够时间走出圈）；镜影：死后分裂
    const T = TYPES[e.type];
    if (!fromExplosion) {
      if (T.boom) { S.zones.push({ t: S.t + CFG.BOOM_FUSE, x: e.x, d: e.d, r: T.boom.r, e, T, mult: T.boom.dmg }); S.fx.push({ type: 'zone', x: e.x, d: e.d, r: T.boom.r, delay: CFG.BOOM_FUSE, el: T.el }); }
      if (T.split && !roomFull(S, T.split.n)) for (let i = 0; i < T.split.n; i++) spawn(S, T.split.type, { x: clampX(e.x + (i % 2 ? 0.9 : -0.9)), d: clampD(e.d + (i < 2 ? 0 : 0.9)) }).owner = e.id;
    }
  }
  function explode(S, h, x, d, mult, el) {
    const m = h.st.m;
    for (const o of S.enemies) {
      if (o.dead) continue;
      const dx = o.x - x, dd = o.d - d;
      if (dx * dx + dd * dd > 12.25) continue;
      hit(S, h, o, { mult, el, kind: 'tick', tough: 0, stop: 0, chain: !m.killChain, src: 'skill', sfx: 'blast' });
    }
  }
  /** 破韧：破韧伤害 + 眩晕，并按 150% 基础概率附加元素异常。眩晕结束后韧性回满。 */
  function doBreak(S, h, e, el) {
    const p = h, m = p.st.m;
    e.broken = true; e.tough = 0;
    // 破韧带来的眩晕对首领同样有效（普通控制法术才打四折）
    const dur = CFG.BREAK_STUN[e.tier] * (1 + m.freezeDur);
    if (dur > e.stun) { e.stun = dur; e.stunMax = dur; e.frozen = el === 'ice'; }
    e.wind = 0; e.engaged = false;
    const dmg = ST.breakDamage(pstats(p), e, el, e.tmax, m.breakDmg);
    e.hp -= dmg; S.dealt += dmg;
    S.fx.push({ type: 'break', id: e.id, amount: dmg, el, x: e.x, y: e.y + e.h * 0.6, d: e.d, tier: e.tier, headLift: e.h * 0.4 + 0.25 });
    if (el !== 'ice') applyDot(S, h, e, EL[el].dot, 1.5);
    gainEnergy(p, CFG.ENERGY.break);
    if (m.healOnBreak) heal(S, p, m.healOnBreak);
    if (m.cdCutOnBreak) for (const k of 'qwe') p.cd[k] = Math.max(0, p.cd[k] - m.cdCutOnBreak);
    if (m.defShredOnBreak) { e.defShred = m.defShredOnBreak; e.defShredT = 5; }
    if (p.st.flags.frost4) { p.critBuff = Math.max(p.critBuff, 0.15); p.critBuffT = 3; }
    if (m.breakBlast > 0) { for (const o of S.enemies) { if (o.dead || o === e || (o.x - e.x) ** 2 + (o.d - e.d) ** 2 > 16) continue; hit(S, h, o, { mult: dmg / Math.max(1, p.st.atk) * m.breakBlast * 0.5, el, kind: 'tick', tough: 0, stop: 0, src: 'skill', sfx: 'blast' }); o.stun = Math.max(o.stun, e.tier === 'boss' ? 0.4 : 1); } }
    if (e.hp <= 0) kill(S, h, e, el, false);
  }
  /** 持续伤害（灼烧 / 触电 / 风化）。chance 是基础概率。伤害和加成算在「挂上它的人」头上。 */
  function applyDot(S, h, e, type, chance, extra) {
    if (e.dead || type === 'freeze' || type === 'entangle' || type === 'imprison') return;
    if (S.rnd() >= ST.debuffChance(chance, h.st.ehr, e.eres)) return;
    const m = h.st.m;
    let d = e.dots.find(x => x.type === type);
    if (!d) { d = { type, stacks: 0, t: 0, tick: 1, h }; e.dots.push(d); }
    const add = (type === 'shear' ? (e.tier === 'normal' ? 1 : 3) : 1) + m.dotStacksOn + (extra || 0);
    const cap = (type === 'shear' ? 5 : 1) + m.dotStacksOn + m.dotStacks;
    d.stacks = Math.min(cap, d.stacks + add);
    d.t = 4 * (1 + m.dotDur);
    if (m.dotShield > 0 && type === EL[h.el].dot && h.alive && h.dsN < 10) { h.dsN += 1; grantShield(S, h, h.maxHp * m.dotShield, h); }      // 灼甲：最多攒 10 层
  }
  /** 控制（眩晕 / 冻结）。首领时长打四折。 */
  function cc(S, h, e, type, chance, dur) {
    if (e.dead) return;
    if (S.rnd() >= ST.debuffChance(chance, h.st.ehr, e.eres)) return;
    const d = dur * (1 + h.st.m.freezeDur) * (e.tier === 'boss' ? CFG.BOSS_CC : 1);
    if (d > e.stun) { e.stun = d; e.stunMax = d; e.frozen = type === 'freeze'; }
    e.wind = 0;
    const bk = h.statKey || 'other';
    h.bstat.cc[bk] = (h.bstat.cc[bk] || 0) + 1; h.bstat.ccT = h.bstat.ccT || {}; h.bstat.ccT[bk] = (h.bstat.ccT[bk] || 0) + d;
  }
  /** 击退：沿「远离施放者」的方向推开（击退抗性高的怪推不动）。 */
  function knock(S, h, e, amt) {
    const k = 1 - TYPES[e.type].knock;
    if (k <= 0) return;
    const dx = e.x - h.x, dd = e.d - h.d, L = Math.hypot(dx, dd) || 1;
    e.x = clampX(e.x + dx / L * amt * k); e.d = clampD(e.d + dd / L * amt * k);
    e.stun = Math.max(e.stun, 0.25 * k);
    e.wind = 0; e.engaged = false;
  }

  // ---------------------------------------------------------------- 轻击与重击
  /** 轻击：发射一颗飞得很快的子弹。沿途碰到的怪都受伤；打到瞄准的那只后停下，没瞄准目标就飞到射程尽头。 */
  /** 出手放慢后，按「次」触发的东西按节奏系数折算：每 N 击变成每 N×pace 击（最少 1 击）。 */
  const per = (B, n) => Math.max(1, Math.round(n * (B.pace || 1)));

  function fireBasic(S, h, dir, aim, target) {
    const C = G.CHARS[h.charId], m = h.st.m, B = C.basic;
    S.shots++;
    if (m.lmbFizzle > 0 && S.rnd() < m.lmbFizzle) { S.fx.push({ type: 'fizzle', hero: h.id }); return; }      // 异变·不稳：哑火
    h.shotN++; h.lmbHits++;
    selfHurt(S, h, ((m.lmbHpCost || 0) + (m.castHpCost || 0)) * 0.3);
    const nth = m.lmbNth > 0 && h.lmbHits % per(B, m.lmbNth) === 0;         // 碎冰棱：每第 N 发
    let mult = B.mult * lvl(h, 'lmb') * (1 + m.lmbDmg) * (h.rmbBuffT > 0 ? 1 + m.rmbToLmb : 1);
    if (m.basicExtraMult && h.shotN % per(B, 5) === 0) mult *= 1 + m.basicExtraMult;
    if (nth) mult *= 1 + m.lmbNthMult;
    const tough = B.tough * (1 + m.lmbTough), fan = Math.round(m.lmbFan + m.lmbCount), range = CFG.BASIC_RANGE * (1 + m.lmbRange);
    if (B.kind === 'melee') return meleeSwing(S, h, dir, mult, fan);
    // 疾风连矢 / 增殖：向两侧多射几支
    for (let b = 0; b <= fan; b++) {
      const r = b === 0 ? dir : rot(dir, (b % 2 ? 1 : -1) * Math.ceil(b / 2) * 0.13);
      S.pshots.push({ h, el: h.el, x: h.x, d: h.d, y: 1.15, vx: r.x * CFG.BASIC_SPEED, vd: r.d * CFG.BASIC_SPEED, r: 0.35, life: range / CFG.BASIC_SPEED, targetId: b === 0 && target ? target.id : 0, mult, tough, nth, done: [] });
      S.fx.push({ type: 'shot', heavy: false, hero: h.id });
    }
    if (m.lmbCdr > 0 && h.lmbHits % per(B, 12) === 0) for (const k of 'qwe') h.cd[k] = Math.max(0, h.cd[k] - m.lmbCdr);     // 回响
    const twin = h.twinLock ? 0 : m.lmbTwin;                                                  // 双生：立刻补一发（补的那一发不再双生，免得一串连下去）
    h.twinLock = false;
    if (twin > 0 && S.rnd() < twin) { h.twinLock = true; h.fireT = Math.min(h.fireT, 0.03); }
    if (m.autoChain > 0 && h.lmbHits % per(B, m.autoChain) === 0 && h.skills.e > 0) cast(S, h, 'e', dir, aim, true, true);   // 过载：自动触发一次连锁闪电，不进冷却
  }
  /** 近战轻击：不发射子弹，直接结算身前扇形里的所有敌人。每第 N 击是强化一击（烬的重锤 / 岚的终结刺）。 */
  function meleeSwing(S, h, dir, mult, fan) {
    const m = h.st.m, B = G.CHARS[h.charId].basic, el = h.el;
    const every = Math.max(1, Math.round(m.nthEvery || B.nth || 0)), heavy = every > 0 && h.lmbHits % every === 0;
    const range = (heavy && B.nthRange ? B.nthRange : B.range) * (1 + m.lmbRange) + fan * 0.3, half = B.half + fan * 0.12;      // 增殖 / 不稳：近战改为挥得更远更宽
    const hm = heavy ? mult * (1 + (B.nthMult || 0) + m.nthMult) : mult;
    for (const e of inCone(S, h.x, h.d, dir.x, dir.d, range, half)) meleeHit(S, h, e, hm, heavy);
    S.swings.push({ h, x: h.x, d: h.d, dx: dir.x, dd: dir.d, range, half, heavy });      // 房间玩法（木桩）也要判这一挥
    S.fx.push({ type: 'swing', hero: h.id, el, x: h.x, d: h.d, dx: dir.x, dd: dir.d, range, half, heavy });
    if (heavy) {
      const cx = h.x + dir.x * 1.6, cd = h.d + dir.d * 1.6;
      S.fx.push({ type: 'shock', x: cx, d: cd, r: range, el });
      if (m.nthSp > 0) h.spT += m.nthSp * CFG.SP_REGEN;                                // 背刺本能：重击回技力
      if (m.nthLava > 0) h.fields.push({ t0: S.t, dur: m.nthLava, x: cx, d: cd, r: 2.4, circle: true, mult: mult * m.nthLavaMult, el, tough: 0, slow: 0, knock: 0, tick: 0.5, dot: 1 });   // 锻锤余震
    }
    if (m.lmbCdr > 0 && h.lmbHits % per(B, 12) === 0) for (const k of 'qwe') h.cd[k] = Math.max(0, h.cd[k] - m.lmbCdr);     // 回响
    const twin = h.twinLock ? 0 : m.lmbTwin;                                                  // 双生：立刻补一击（补的那一击不再双生）
    h.twinLock = false;
    if (twin > 0 && S.rnd() < twin) { h.twinLock = true; h.fireT = Math.min(h.fireT, 0.03); }
    if (m.autoChain > 0 && h.lmbHits % per(B, m.autoChain) === 0 && h.skills.e > 0) cast(S, h, 'e', dir, { x: h.x + dir.x, d: h.d + dir.d }, true, true);   // 过载
  }
  /** 近战一击打到一只怪身上。 */
  function meleeHit(S, h, e, mult, heavy) {
    const m = h.st.m, B = G.CHARS[h.charId].basic, el = h.el;
    const back = !!B.back && isBehind(h.x, h.d, e);
    if (m.basicCritVsCc && e.stun > 0) { h.critBuff = Math.max(h.critBuff, m.basicCritVsCc); h.critBuffT = 2; }
    hit(S, h, e, { mult, el, kind: 'hit', tough: B.tough * (1 + m.lmbTough), stop: CFG.STOP_BOLT, src: 'basic', sfx: 'sweep',
      boost: e.tier !== 'normal' ? m.lmbElite : 0, forceCrit: back || (heavy && !!B.nthCrit) || h.dashT > 0 || h.blinkCritT > 0, critDmgAdd: back ? m.backCrit : 0 });
    gainEnergy(h, (CFG.ENERGY.basic + m.lmbEnergy) * (B.energy != null ? B.energy : 1));
    if (B.heal) heal(S, h, B.heal);                                             // 双刃连刺：命中回血
    if (e.dead) { if (m.lmbKill) heal(S, h, m.lmbKill); return; }
    if (heavy && B.nthDot) applyDot(S, h, e, EL[el].dot, 1);
    if ((B.dot || 0) + m.basicDot + m.lmbFx > 0) applyDot(S, h, e, EL[el].dot, (B.dot || 0) + m.basicDot + m.lmbFx);
    if (heavy && B.nthKnock) knock(S, h, e, B.nthKnock);
    if (h.qT > 0) {                                                              // 熔火护体：期间命中回血并叠灼烧
      if (h.qHealOnHit > 0) heal(S, h, h.qHealOnHit / (B.pace || 1));                         // 出手放慢后按节奏折算
      if (h.qDot > 0) applyDot(S, h, e, EL[el].dot, h.qDot);
    }
  }
  /** 一颗子弹碰到一只怪：结算伤害和轻击的各种附加效果。 */
  function basicHit(S, s, e) {
    const h = s.h, m = h.st.m, C = G.CHARS[h.charId], B = C.basic, el = h.el;
    if (m.basicCritVsCc && e.stun > 0) { h.critBuff = Math.max(h.critBuff, m.basicCritVsCc); h.critBuffT = 2; }
    hit(S, h, e, { mult: s.mult, el, kind: 'hit', tough: s.tough, stop: CFG.STOP_BOLT, src: 'basic', boost: e.tier !== 'normal' ? m.lmbElite : 0 });
    gainEnergy(h, (CFG.ENERGY.basic + m.lmbEnergy) * (B.energy != null ? B.energy : 1));      // 出手快的角色按系数折算回能
    if (B.heal) { const amt = B.heal * (1 + m.lmbHeal), t = lowestAlly(S, h); heal(S, h, amt); if (t && t !== h) heal(S, t, amt); }      // 冰晶霰弹：奶自己 + 血最少的队友
    if (e.dead) { if (m.lmbKill) heal(S, h, m.lmbKill); return; }
    if (s.nth && m.lmbNthFreeze) cc(S, h, e, 'freeze', 1, m.lmbNthFreeze);
    if ((B.dot || 0) + m.basicDot + m.lmbFx > 0) applyDot(S, h, e, EL[el].dot, (B.dot || 0) + m.basicDot + m.lmbFx);
    if (B.slow) { e.slow = Math.max(e.slow, B.slow); e.slowT = 1.5; }
    if (m.lmbBlast > 0) blast(S, h, e.x, e.d, 2.2, s.mult * m.lmbBlast, el, B.tough * 0.5, 'basic', 'blast');      // 熔火弹
    if (m.lmbCore > 0) S.pending.push({ t: S.t + 1, x: e.x, d: e.d, targetId: e.id, r: 2.4, mult: s.mult * m.lmbCore, tough: s.tough, el, K: {}, isUlt: false, pull: 0, h });   // 雷核弹
  }
  /** 角色的子弹：按帧推进，用「上一帧位置 → 这一帧位置」的线段扫过敌人，按先后结算（飞得快也不会穿过去）。 */
  function pshots(S, dt) {
    if (!S.pshots.length) return;
    const keep = [];
    for (const s of S.pshots) {
      const sp = Math.hypot(s.vx, s.vd), len = sp * dt, ux = s.vx / sp, ud = s.vd / sp, hit = [];
      for (const e of S.enemies) {
        if (e.dead || s.done.includes(e.id)) continue;
        const cx = e.x - s.x, cd = e.d - s.d, t = cx * ux + cd * ud;
        if (t < -e.r || t > len + e.r) continue;
        const px = cx - ux * t, pd = cd - ud * t;
        if (px * px + pd * pd <= (s.r + e.r) * (s.r + e.r)) hit.push([t, e]);
      }
      hit.sort((a, b) => a[0] - b[0]);
      let stop = false;
      for (const [, e] of hit) {
        s.done.push(e.id);
        basicHit(S, s, e);
        if (e.id === s.targetId) { stop = true; break; }             // 打到了瞄准的那只：子弹用掉
      }
      s.x += s.vx * dt; s.d += s.vd * dt; s.life -= dt;
      if (stop || s.life <= 0 || Math.abs(s.x) > HW + 1 || s.d < -1 || s.d > AR.D + 1) continue;
      keep.push(s);
    }
    S.pshots = keep;
  }
  /** 重击：消耗 1 技力，蓄力越久越长、越宽、越痛；蓄满可触发魂印 / 强化的额外效果。 */
  function fireSkill(S, h, dir, c, aim) {
    const p = h, C = G.CHARS[h.charId], m = p.st.m, K = C.skill, el = h.el;
    h.statKey = 'rmb';
    S.shots++;
    selfHurt(S, h, (m.rmbHpCost || 0) + (m.castHpCost || 0));
    const full = c >= 1, thunder = full ? Math.round(m.rmbThunder) : 0;
    const beams = 1 + (full ? Math.round(m.skillBeams + m.rmbCount) : 0);
    const mult = (K.mult[0] + (K.mult[1] - K.mult[0]) * c) * lvl(p, 'rmb') * (1 + m.skillDmg + m.rmbDmg);
    const tough = (K.tough[0] + (K.tough[1] - K.tough[0]) * c) * (1 + m.rmbTough);
    if (K.kind === 'slam') return skillSlam(S, p, dir, c, mult, tough);
    if (K.kind === 'blink') return skillBlink(S, p, dir, c, mult, tough);
    if (K.kind === 'link') return skillLink(S, p, dir, c, mult, tough, aim);
    for (let b = 0; b < beams; b++) {
      const r = b === 0 ? dir : rot(dir, (b % 2 ? 1 : -1) * Math.ceil(b / 2) * 0.09);
      const list = inLine(S, p.x, p.d, r.x, r.d, beamLen(c), beamW(p, c)), lastE = list[list.length - 1];
      S.fx.push({ type: 'shot', heavy: true, hero: h.id, charge: c, to: lastE ? [lastE.x, lastE.y + lastE.h * 0.55, -lastE.d] : [p.x + r.x * beamLen(c), 1.1, -(p.d + r.d * beamLen(c))], n: list.length, dx: r.x, dd: r.d });
      for (const e of list) {
        hit(S, h, e, { mult: mult * (e.dots.length ? 1 + m.rmbVsDot : 1), el, kind: 'hit', heavy: true, tough, stop: CFG.STOP_HEAVY, critAdd: c >= 1 ? m.skillCrit : 0, critDmgAdd: m.skillCritDmg, forceCrit: full && m.skillAlwaysCrit + m.rmbAlwaysCrit > 0, src: 'charged', boost: e.tier !== 'normal' ? m.rmbElite : 0 });
        if (e.dead) { if (m.rmbKill) heal(S, h, m.rmbKill); continue; }
        knock(S, h, e, 2 + 4 * c + (full ? m.rmbKnock : 0));
        if (full && m.rmbFreeze > 0) cc(S, h, e, 'freeze', 1, m.rmbFreeze);                       // 冰川之枪
        if ((K.dot || 0) + m.skillDot + m.rmbFx > 0) applyDot(S, h, e, EL[el].dot, (K.dot || 0) + m.skillDot + m.rmbFx);
        if (m.rmbMeteor > 0) S.pending.push({ t: S.t + 0.8, x: e.x, d: e.d, targetId: e.id, r: 3.2, mult: mult * m.rmbMeteor, tough, el, K: { dot: 0.6 }, isUlt: false, pull: 0, h });   // 陨火长枪
      }
      if (thunder && list.length) {                                                             // 天罚：蓄满时只打第一个，然后降下落雷
        const e = list[0];
        for (let i = 0; i < thunder; i++) S.pending.push({ t: S.t + 0.25 + i * 0.25, x: clampX(e.x + (i - (thunder - 1) / 2) * 1.8), d: e.d, targetId: 0, r: 2.6, mult: mult * m.rmbThunderMult, tough, el, K: { cc: { type: 'stun', chance: 1, dur: 1 } }, isUlt: false, pull: 0, h });
      }
      if (list.length) p.rmbBuffT = 3;                                                          // 余晖
    }
    gainEnergy(p, (K.energy || CFG.ENERGY.skill) + m.rmbEnergy);
    if (m.rmbTwin > 0 && S.rnd() < m.rmbTwin) p.queue.push({ t: S.t + 0.18, k: 'rmb', charge: c });
    if (p.st.flags.ember4) { p.elBuff = 0.1; p.elBuffT = 3; }
  }

  /** 裂地锤（烬）：蓄得越久落点越远、范围越大；砸地眩晕并击退。 */
  function skillSlam(S, p, dir, c, mult, tough) {
    const m = p.st.m, K = G.CHARS[p.charId].skill, el = p.el, sh = slamShape(S, p, dir, c);
    p.castK = 'rmb';
    const delay = 0.18, K2 = { fx: 'blast', cc: K.cc, dot: (K.dot || 0) + m.skillDot + m.rmbFx };
    S.pending.push({ t: S.t + delay, x: sh.x, d: sh.d, r: sh.r, mult, tough, el, K: K2, isUlt: false, pull: 0, h: p, knock: K.knock });
    S.fx.push({ type: 'meteor', x: sh.x, d: sh.d, delay, el, r: sh.r, vortex: false });
    for (let i = 1; i <= Math.round(m.slamWave); i++) S.pending.push({ t: S.t + delay + i * 0.22, x: sh.x, d: sh.d, r: sh.r + i * 1.6, mult: mult * m.slamWaveMult, tough: 0, el, K: { fx: 'slam' }, isUlt: false, pull: 0, h: p, shock: true });   // 裂地余波
    gainEnergy(p, (K.energy || CFG.ENERGY.skill) + m.rmbEnergy);
    if (m.rmbTwin > 0 && S.rnd() < m.rmbTwin) p.queue.push({ t: S.t + 0.18, k: 'rmb', charge: c });
    if (p.st.flags.ember4) { p.elBuff = 0.1; p.elBuffT = 3; }
    p.castK = null;
  }
  /** 影袭（岚）：瞬移到目标背后，落地一击并叠风化。没有目标就纯位移。 */
  function skillBlink(S, p, dir, c, mult, tough) {
    const m = p.st.m, K = G.CHARS[p.charId].skill, el = p.el, reach = K.reach * (1 + m.rmbRange) * (0.5 + 0.5 * c);
    const tgt = blinkTarget(S, p, dir, reach);
    p.castK = 'rmb';
    const L = tgt ? Math.hypot(tgt.x - p.x, tgt.d - p.d) || 1 : 1, ux = tgt ? (tgt.x - p.x) / L : dir.x, ud = tgt ? (tgt.d - p.d) / L : dir.d;
    const back = tgt ? tgt.r + p.r + 0.15 : 0, bx = tgt ? (tgt.fx || ux) : ux, bd = tgt ? (tgt.fd || ud) : ud;
    const nx = clampX(tgt ? tgt.x - bx * back : p.x + ux * reach * 0.8), nd = clampD(tgt ? tgt.d - bd * back : p.d + ud * reach * 0.8);
    S.fx.push({ type: 'teleport', hero: p.id, el, fx: p.x, fy: 1, fd: p.d, x: nx, y: 1, d: nd });
    p.x = nx; p.d = nd;
    if (tgt) {
      hit(S, p, tgt, { mult, el, kind: 'hit', heavy: true, tough, stop: CFG.STOP_HEAVY, src: 'charged', sfx: 'sweep', forceCrit: true, critDmgAdd: m.backCrit + m.skillCritDmg, boost: tgt.tier !== 'normal' ? m.rmbElite : 0 });
      if (!tgt.dead) applyDot(S, p, tgt, EL[el].dot, 1, Math.max(0, (K.stacks || 1) - 1 + m.skillDot));
      if (m.blinkCrit > 0) p.blinkCritT = m.blinkCrit;                                           // 残影：落地后必定暴击
      if (K.guard) { p.guard = Math.max(p.guard, K.guard); p.guardT = K.guardDur; }               // 影袭：落地后短暂减伤
      if (tgt.dead && m.blinkReset > 0) p.queue.push({ t: S.t + 0.15, k: 'rmb', charge: c });   // 连环影袭：击杀后立刻再来一次
    }
    if (m.blinkFree > 0) p.sp = Math.min(CFG.SP_MAX, p.sp + 1 + (m.rmbSpCost || 0));            // 连环影袭：不再消耗技力
    gainEnergy(p, (K.energy || CFG.ENERGY.skill) + m.rmbEnergy);
    if (m.rmbTwin > 0 && S.rnd() < m.rmbTwin) p.queue.push({ t: S.t + 0.18, k: 'rmb', charge: c });
    if (p.st.flags.ember4) { p.elBuff = 0.1; p.elBuffT = 3; }
    p.castK = null;
  }
  /** 寒霜锁链（凛）：链式冰枪，命中第一个敌人后沿敌群传导，每次传导给生命最低的队友加护盾。 */
  function skillLink(S, p, dir, c, mult, tough, aim) {
    const m = p.st.m, K = G.CHARS[p.charId].skill, el = p.el;
    const reach = 16 * (1 + m.rmbRange), jumps = (K.jumps + m.linkJumps + Math.round(m.rmbCount)) * (m.eDouble > 0 ? 2 : 1), radius = K.radius * (1 + m.eRange);
    const list = chainList(S, p.x, p.d, aim, dir, reach, radius, jumps);
    p.castK = 'rmb';
    const pts = list.map(e => [e.x, e.y + e.h * 0.55, -e.d]);
    for (let j = 0; j < list.length; j++) {
      const e = list[j];
      hit(S, p, e, { mult: mult * Math.pow(K.falloff, j), el, kind: 'hit', heavy: true, tough, stop: CFG.STOP_HEAVY, src: 'charged', sfx: 'chain', critAdd: c >= 1 ? m.skillCrit : 0, critDmgAdd: m.skillCritDmg, boost: e.tier !== 'normal' ? m.rmbElite : 0 });
      if (!e.dead && (K.dot || 0) + m.skillDot + m.rmbFx > 0) applyDot(S, p, e, EL[el].dot, (K.dot || 0) + m.skillDot + m.rmbFx);
      if (K.shield) { const t = lowestAlly(S, p); if (t) { grantShield(S, t, t.maxHp * K.shield, p); if (m.linkCleanse > 0) cleanse(t); } }      // 冰封链接：顺便净化
    }
    if (list.length) { S.fx.push({ type: 'chain', pts, el }); p.rmbBuffT = 3; }
    gainEnergy(p, (K.energy || CFG.ENERGY.skill) + m.rmbEnergy);
    if (m.rmbTwin > 0 && S.rnd() < m.rmbTwin) p.queue.push({ t: S.t + 0.18, k: 'rmb', charge: c });
    if (p.st.flags.ember4) { p.elBuff = 0.1; p.elBuffT = 3; }
    p.castK = null;
  }
  /** 弹射链：从准星压着的敌人（没压着就沿方向找最近的）起，在 radius 内逐个往后跳。 */
  function chainList(S, px, pd, aim, dir, reach, radius, jumps) {
    let cur = null, bd = 1e9;
    for (const e of S.enemies) {
      if (e.dead || Math.hypot(e.x - px, e.d - pd) - e.r > reach) continue;
      if (aim) { const ad = Math.hypot(e.x - aim.x, e.d - aim.d); if (ad <= e.r + CFG.PICK_R + 0.6 && ad < bd) { bd = ad; cur = e; } }
    }
    if (!cur) cur = inLine(S, px, pd, dir.x, dir.d, reach, 0.8)[0] || null;
    const list = [];
    for (let j = 0; j < jumps && cur; j++) {
      list.push(cur);
      let next = null, nd = radius * radius;
      for (const e of S.enemies) { if (e.dead || list.includes(e)) continue; const d2 = (e.x - cur.x) ** 2 + (e.d - cur.d) ** 2; if (d2 < nd) { nd = d2; next = e; } }
      cur = next;
    }
    return list;
  }
  /** 影袭此刻能闪到谁：施法距离内、最贴近准星方向的那只。 */
  function blinkTarget(S, h, dir, reach) {
    let best = null, bd = 1e9;
    for (const e of S.enemies) {
      if (e.dead) continue;
      const dx = e.x - h.x, dd = e.d - h.d, L = Math.hypot(dx, dd);
      if (L - e.r > reach) continue;
      const s = L - (L < 0.01 ? 1 : (dx * dir.x + dd * dir.d) / L) * 2;
      if (s < bd) { bd = s; best = e; }
    }
    return best;
  }
  function slamShape(S, h, dir, c) {
    const m = h.st.m, K = G.CHARS[h.charId].skill, reach = K.reach * (1 + m.rmbRange), dist = 1.2 + (reach - 1.2) * c;
    const sh = { k: 'rmb', type: 'point', px: h.x, pd: h.d, dx: dir.x, dd: dir.d, range: reach, x: clampX(h.x + dir.x * dist), d: clampD(h.d + dir.d * dist), r: (K.r0 + (K.r1 - K.r0) * c) * (1 + m.rmbRange), half: 0, hits: [] };
    sh.hits = inCircle(S, sh.x, sh.d, sh.r);
    return sh;
  }
  function blinkShape(S, h, dir, c) {
    const m = h.st.m, K = G.CHARS[h.charId].skill, reach = K.reach * (1 + m.rmbRange) * (0.5 + 0.5 * c), tgt = blinkTarget(S, h, dir, reach);
    const sh = { k: 'rmb', type: 'point', px: h.x, pd: h.d, dx: dir.x, dd: dir.d, range: reach, x: tgt ? tgt.x : clampX(h.x + dir.x * reach), d: tgt ? tgt.d : clampD(h.d + dir.d * reach), r: 1.2, half: 0, hits: tgt ? [tgt] : [] };
    return sh;
  }
  function linkShape(S, h, dir, c, aim) {
    const m = h.st.m, K = G.CHARS[h.charId].skill, reach = 16 * (1 + m.rmbRange);
    const sh = { k: 'rmb', type: 'chain', px: h.x, pd: h.d, dx: dir.x, dd: dir.d, range: reach, x: h.x, d: h.d, r: 0, half: 0, hits: [] };
    sh.hits = chainList(S, h.x, h.d, aim, dir, reach, K.radius * (1 + m.eRange), K.jumps + m.linkJumps + Math.round(m.rmbCount));
    return sh;
  }
  /** 重击此刻的作用范围（按角色的重击类型）。 */
  function skillShape(S, h, dir, c, aim) {
    const K = G.CHARS[h.charId].skill;
    if (K.kind === 'slam') return slamShape(S, h, dir, c);
    if (K.kind === 'blink') return blinkShape(S, h, dir, c);
    if (K.kind === 'link') return linkShape(S, h, dir, c, aim);
    return beamShape(S, h, dir, c);
  }

  // ---------------------------------------------------------------- 法术与奥义
  function cast(S, h, k, dir, aim, again, free) {
    h.castK = k;
    const p = h, C = G.CHARS[h.charId], m = p.st.m, isUlt = k === 'r', K = isUlt ? C.ult : C.skills[k];
    const A = areaOf(S, h, k, dir, aim), sh = A.sh;                 // 作用范围：{ list: 会打到的敌人, sh: 指示器几何 }
    if (isUlt) {
      if (!free && p.energy < p.st.energyMax) { if (p.isLeader) S.fx.push({ type: 'deny', k }); return; }
    } else {
      if (p.cd[k] > 0 && !free) { if (p.isLeader) S.fx.push({ type: 'deny', k }); return; }
      if (K.fx === 'chain' && !A.list.length) { if (p.isLeader) S.fx.push({ type: 'deny', k }); return; }      // 连锁闪电需要至少一个目标
    }
    const el = h.el, stat0 = h.statKey;
    h.statKey = k;
    let n = 0;
    if (isUlt) {
      if (!free) p.energy = 0;
      if (m.vulnAfterUlt) { p.vuln = Math.max(p.vuln, m.vulnAfterUlt); p.vulnT = 8; }                 // 异变·时蚀
      selfHurt(S, p, (m.rHpCost || 0) + (m.castHpCost || 0));
      if (m.cdHaste) p.cdHasteT = 6;                                                               // 万雷：冷却流逝翻倍
      if (m.dmgAfterUlt) { p.afterUlt = m.dmgAfterUlt; p.afterUltT = 6; }
      if (m.ultRefresh) for (const q of 'qwe') p.cd[q] = 0;                                   // 回流
      if (m.ultRefund) gainEnergy(p, m.ultRefund);                                                  // 回能：施放后返还能量
    } else if (!again) {
      // 实际冷却 = 基础冷却 × 100 / 速度，再乘道具带来的缩减；重复施放（双生 / 多波）不再进冷却
      p.cd[k] = p.cdMax[k] = ST.cd(K.cd * (1 - m[k + 'Cd']), pstats(p).spd) * (1 - m.cdMul);
      gainEnergy(p, CFG.ENERGY.cast + m[k + 'Energy']);
      if (m.healOnCast) heal(S, p, m.healOnCast);                                                        // 风佑
      if (m.hasteAfterSkill) p.hasteT = 2.5;                                                           // 追风
      if (p.st.flags.thunder4) { p.atkBuff = Math.max(p.atkBuff, 0.2); p.atkBuffT = 3; }
      selfHurt(S, p, (m[k + 'HpCost'] || 0) + (m.castHpCost || 0));                                // 异变：施放代价
      if (m.castVuln) { p.vuln = Math.max(p.vuln, m.castVuln); p.vulnT = 2; }
    }
    const mult = K.mult * (isUlt ? 1 : lvl(p, k)) * (1 + (isUlt ? m.ultMult : m.skillDmg + m[k + 'Dmg']));
    const tough = K.tough * (1 + (isUlt ? m.ultTough : m[k + 'Tough']));
    const fx = isUlt ? m.ultFx : m[k + 'Fx'];              // 精通：控制 / 异常的概率与时长
    const src = isUlt ? 'ult' : 'skill', sfx = K.fx;        // 命中事件带上来源，画面层据此播放命中音效
    const dot = (K.dot || 0) + (k === 'e' ? m.eDot : 0) + (K.dot ? fx : 0);
    const opt = { el, kind: 'tick', tough, stop: CFG.STOP_SKILL, src, sfx };
    switch (K.fx) {
      case 'sweep': {
        const hits = (K.hits || 1) + Math.round(m.qHits + m.qCount);
        for (const e of A.list) {
          n++;
          for (let i = 0; i < hits; i++) hit(S, h, e, Object.assign({ mult, boost: e.tier !== 'normal' ? m.qElite : 0 }, opt));
          if (e.dead) { if (m.qKill) heal(S, h, m.qKill); continue; }
          knock(S, h, e, K.knock);
          if (K.cc) cc(S, h, e, K.cc.type, K.cc.chance + (m.qStun && K.cc.type === 'stun' ? 1 : 0) + fx, (K.cc.dur + (m.qStun ? 0.5 : 0)) * (1 + fx));
          if (dot > 0) applyDot(S, h, e, EL[el].dot, dot);
        }
        if (!again) for (let i = 1; i < Math.round(m.qRepeat); i++) p.queue.push({ t: S.t + i * 0.25, k });           // 烈焰风暴：连续横扫
        // 雷暴领域 / 极寒光环 / 龙卷：持续区域（留在施放时的位置和方向）
        if (!again && m.qField > 0) p.fields.push({ t0: S.t, dur: m.qField, x: sh.px, d: sh.pd, dx: sh.dx, dd: sh.dd, half: sh.half, range: sh.range, mult: mult * m.qFieldMult, el, tough: tough * 0.5, slow: m.qFieldSlow || 0.3, knock: m.qFieldKnock || 0, tick: 0.5 });
        break;
      }
      case 'nova': {
        const dur = ((K.cc ? K.cc.dur : 0) + m.wFreeze + m.wDur) * (1 + fx);
        for (const e of A.list) {
          n++;
          hit(S, h, e, Object.assign({ mult, boost: e.tier !== 'normal' ? m.wElite : 0 }, opt));
          if (e.dead) { if (m.wKill) heal(S, h, m.wKill); continue; }
          if (K.cc) cc(S, h, e, K.cc.type, K.cc.chance + fx, dur);
          if (m.wVuln > 0) { e.vuln = Math.max(e.vuln, m.wVuln); e.vulnT = 4; }                                       // 绝对零度
          if (dot > 0) applyDot(S, h, e, EL[el].dot, dot);
        }
        if (m.wGuard) { p.guard = m.wGuard; p.guardT = 4; }
        if (!again) for (let i = 1; i < Math.round(m.wWaves + m.wCount); i++) p.queue.push({ t: S.t + i * 0.6, k });    // 雷狱：多波
        break;
      }
      case 'chain': {
        const list = A.list, fall = m.eNoFalloff > 0 ? 1 : K.falloff;
        const pts = list.map(e => [e.x, e.y + e.h * 0.55, -e.d]);
        for (let j = 0; j < list.length; j++) {
          const cur = list[j]; n++;
          hit(S, h, cur, Object.assign({ mult: mult * Math.pow(fall, j), boost: cur.tier !== 'normal' ? m.eElite : 0 }, opt));
          if (!cur.dead && dot > 0) applyDot(S, h, cur, EL[el].dot, dot, m.eStacks);
          if (!cur.dead && m.chainVuln) { cur.vuln = Math.min(0.24, cur.vuln + m.chainVuln); cur.vulnT = 5; }   // 感电
          if (cur.dead && m.eKill) heal(S, h, m.eKill);
        }
        S.fx.push({ type: 'chain', pts, el });
        break;
      }
      case 'meteor': case 'vortex': {
        const delay = K.delay + (K.fx === 'vortex' ? m.wLong : 0);
        S.pending.push({ t: S.t + delay, x: sh.x, d: sh.d, r: sh.r, mult, tough, el, K, isUlt, main: isUlt, pull: K.pull || 0, split: K.fx === 'vortex' ? Math.round(m.wSplit + m.wCount) : 0, splitMult: mult * m.wSplitMult, h });
        S.fx.push({ type: 'meteor', x: sh.x, d: sh.d, delay, el, r: sh.r, vortex: K.fx === 'vortex' });
        // 天谴 / 增殖：奥义额外落下几道（默认每道 50% 伤害；圣物「天谴」是 60%）
        const extra = isUlt ? Math.round(m.ultMulti) : 0, mm = m.ultMultiMult > 0 ? m.ultMultiMult : 0.5;
        for (let i = 0; i < extra; i++) {
          const a = i / extra * 6.283 + 0.5, x = clampX(sh.x + Math.cos(a) * 2.6), d = clampD(sh.d + Math.sin(a) * 2.6), dl = delay + 0.35 * (i + 1);
          S.pending.push({ t: S.t + dl, x, d, r: sh.r * 0.8, mult: mult * mm, tough, el, K, isUlt: true, pull: 0, h });
          S.fx.push({ type: 'meteor', x, d, delay: dl, el, r: sh.r * 0.8, vortex: false });
        }
        break;
      }
      case 'volley': {
        // 弹幕落在准星处的圆里：每发挑圆内一个敌人，溅射周围
        const live = A.list, count = again ? Math.ceil((K.count + Math.round(m.eCount)) / 2) : K.count + Math.round(m.eCount);
        for (let i = 0; i < count && live.length; i++) {
          const e = live[Math.floor(S.rnd() * live.length)];
          S.pending.push({ t: S.t + 0.15 + i * 0.07, targetId: e.id, x: e.x, d: e.d, y: e.y + e.h * 0.5, r: K.radius * (1 + m.eRange), mult, tough, el, K, isUlt: false, pull: 0, single: true, h });
        }
        n = count;
        if (!again) for (let w = 1; w * 0.4 <= m.eRain; w++) p.queue.push({ t: S.t + w * 0.4, k, again: true });      // 暴风雪 / 火雨
        break;
      }
      case 'buff': {                                   // 熔火护体：护盾 + 减伤，期间近战命中回血并叠灼烧
        const dur = K.dur + m.qDur;
        p.qT = dur; p.qHealOnHit = K.healOnHit + m.qHeal; p.qDot = K.dot;
        grantShield(S, p, p.maxHp * (K.shield + m.qShield), p);
        p.guard = Math.max(p.guard, K.guard); p.guardT = dur;
        S.fx.push({ type: 'ward', hero: p.id, dur, el });
        break;
      }
      case 'spin': {                                   // 余烬旋风：贴身旋转若干秒，每跳一次（期间照常走动）
        p.spinT = K.dur + m.spinDur; p.spinTick = 0; p.spinK = K;
        break;
      }
      case 'pull': {                                   // 熔核牵引：把周围的敌人拉到身前，并让它们的灼烧立刻结算一次
        for (const e of A.list) {
          n++;
          hit(S, h, e, Object.assign({}, opt, { sfx: 'vortex', mult, boost: e.tier !== 'normal' ? m.eElite : 0 }));
          if (e.dead) { if (m.eKill) heal(S, h, m.eKill); continue; }
          if (e.tier !== 'boss') {
            const dx = p.x - e.x, dd = p.d - e.d, L = Math.hypot(dx, dd) || 1, s = Math.max(0, L - (e.r + p.r + 0.4));
            e.x = clampX(e.x + dx / L * s); e.d = clampD(e.d + dd / L * s);
          }
          if (m.pullStun > 0) cc(S, h, e, 'stun', 1, m.pullStun);
          if (K.detonate) detonate(S, h, e, 1);
        }
        S.fx.push({ type: 'shock', x: p.x, d: p.d, r: sh.r, el });
        break;
      }
      case 'mark': {                                   // 风痕标记：范围内的敌人受到的伤害提高
        const dur = K.dur + m.markDur;
        for (const e of A.list) { n++; e.markT = dur; e.markVuln = K.vuln + m.markVuln; S.fx.push({ type: 'markfx', id: e.id, dur }); }
        break;
      }
      case 'dash': {                                   // 疾风步：朝移动方向冲刺，之后攻速提高、必定暴击
        const has = p.mvx || p.mvd, L = has ? Math.hypot(p.mvx, p.mvd) : 1, ux = has ? p.mvx / L : dir.x, ud = has ? p.mvd / L : dir.d;
        const ox = p.x, od = p.d;
        p.x = U.clamp(p.x + ux * K.dist, -HW + p.r, HW - p.r); p.d = U.clamp(p.d + ud * K.dist, p.r, AR.D - p.r);
        S.fx.push({ type: 'teleport', hero: p.id, el, fx: ox, fy: 1, fd: od, x: p.x, y: 1, d: p.d });
        p.dashT = K.dur; p.dashHaste = K.haste;
        if (K.guard) { p.guard = Math.max(p.guard, K.guard); p.guardT = K.dur; }
        if (m.dashEcho > 0) S.pending.push({ t: S.t + 1, x: ox, d: od, r: 4, mult: 0, tough: 0, el, K: { fx: 'nova', mark: 1 }, isUlt: false, pull: 0, h });   // 残影：1 秒后原地爆炸并标记
        break;
      }
      case 'flurry': {                                 // 千刃乱舞：自身周围连斩若干次，最后一击引爆风化
        p.flurry = { n: K.hits + Math.round(m.eCount), t: 0, gap: K.gap, r: K.radius * (1 + m.eRange), mult, tough, el, det: K.detonate };
        break;
      }
      case 'reap': {                                   // 风暴收割：逐个瞬移斩击被标记的敌人，每击杀一个刷新 Q 和 E
        const marked = S.enemies.filter(e => !e.dead && e.markT > 0), list = (marked.length ? marked : A.list).slice(0, K.max);
        let kills = 0;
        for (const e of list) {
          n++;
          const L = Math.hypot(e.x - p.x, e.d - p.d) || 1, nx = clampX(e.x - (e.x - p.x) / L * (e.r + p.r + 0.2)), nd = clampD(e.d - (e.d - p.d) / L * (e.r + p.r + 0.2));
          S.fx.push({ type: 'teleport', hero: p.id, el, fx: p.x, fy: 1, fd: p.d, x: nx, y: 1, d: nd });
          p.x = nx; p.d = nd;
          hit(S, h, e, Object.assign({}, opt, { sfx: 'chain', mult, forceCrit: true, critDmgAdd: m.backCrit, boost: e.tier !== 'normal' ? m.ultElite : 0 }));
          if (!e.dead) applyDot(S, h, e, EL[el].dot, 1); else kills++;
        }
        if (kills) { p.cd.q = 0; p.cd.e = 0; if (m.reapSp > 0) for (const a of S.heroes) if (a.alive) a.sp = Math.min(CFG.SP_MAX, a.sp + m.reapSp); }
        break;
      }
      case 'healring': {                               // 冰愈之环：范围内的队友持续回血，敌人减速
        p.fields.push({ t0: S.t, dur: K.dur + m.qDur, x: sh.x, d: sh.d, r: sh.r, circle: true, healRing: true, heal: K.heal, slow: K.slow, freeze: m.qFreeze, el, tick: 0.5, h: p });
        break;
      }
      case 'shield': {                                 // 霜华护盾：给血最少的队友套盾，期间伤害提高
        const t = lowestAlly(S, p) || p;
        grantShield(S, t, t.maxHp * K.absorb * (1 + m.shieldAbs), p);
        t.wardT = K.dur; t.wardDmg = K.dmg; t.shieldSrc = p;
        S.fx.push({ type: 'ward', hero: t.id, dur: K.dur, el: 'ice' });
        break;
      }
      case 'sanctum': {                                // 极寒圣域：冻结身边一圈敌人 + 全队回血 + 留下治疗领域
        for (const e of A.list) {
          n++;
          hit(S, h, e, Object.assign({}, opt, { sfx: 'nova', mult, boost: e.tier !== 'normal' ? m.ultElite : 0 }));
          if (e.dead) { if (m.ultKill) heal(S, h, m.ultKill); continue; }
          cc(S, h, e, 'freeze', 1, K.freeze + m.sanctumFreeze);
        }
        for (const a of S.heroes) if (a.alive) heal(S, a, K.heal + m.sanctumHeal);
        p.fields.push({ t0: S.t, dur: K.field, x: p.x, d: p.d, r: 8, circle: true, healRing: true, heal: K.fieldHeal, slow: 0.3, freeze: 0, el, tick: 0.5, h: p });
        break;
      }
      case 'slam': {                                   // 陨星锻锤：跃起砸向准星，留下熔岩地带
        S.fx.push({ type: 'teleport', hero: p.id, el, fx: p.x, fy: 1, fd: p.d, x: sh.x, y: 1, d: sh.d });
        p.x = sh.x; p.d = sh.d;
        S.pending.push({ t: S.t + K.delay, x: sh.x, d: sh.d, r: sh.r, mult, tough, el, K: { fx: 'blast', cc: { type: 'stun', chance: 1, dur: 1 }, dot: K.dot }, isUlt: true, main: true, pull: 0, h, knock: 3, field: K.field + m.ultFieldDur, fieldMult: K.fieldMult, fieldGuard: m.ultFieldGuard });
        S.fx.push({ type: 'meteor', x: sh.x, d: sh.d, delay: K.delay, el, r: sh.r, vortex: false });
        break;
      }
    }
    h.castK = null; h.statKey = stat0;
    S.fx.push({ type: 'skill', hero: h.id, k, fx: K.fx, el, n, isUlt, x: sh.px, d: sh.pd, tx: sh.x, td: sh.d, r: sh.r, range: sh.range, half: sh.half, dx: sh.dx, dd: sh.dd });
    // 双生（遗物 / 通用圣物）：法术额外施放一次；奥义的双生是不耗能量再放一次
    if (!isUlt && !again && (m.castDoubleAll > 0 || S.rnd() < m[k + 'Twin'] + m.castDouble)) p.queue.push({ t: S.t + 0.2, k, again: true });      // 异变·双生魔核：必定再放一次
    if (isUlt && !again && m.ultTwin > 0 && S.rnd() < m.ultTwin) { p.energy = p.st.energyMax; p.queue.push({ t: S.t + 0.5, k: 'r', again: true }); }
  }

  /** 延迟生效的东西：陨星 / 熔核 / 飓风（先吸附再爆），以及各种弹幕的单发。每条带着施放者 q.h。 */
  function pending(S, dt) {
    if (!S.pending.length) return;
    const keep = [];
    for (const q of S.pending) {
      if (q.pull && S.t < q.t) {
        for (const e of S.enemies) {
          if (e.dead || e.tier === 'boss') continue;
          const dx = q.x - e.x, dd = q.d - e.d, dist = Math.hypot(dx, dd);
          if (dist < q.r + 2 && dist > 0.6) { const s = Math.min(dist - 0.6, q.pull * dt * 2.5); e.x += dx / dist * s; e.d += dd / dist * s; }
        }
      }
      if (S.t < q.t) { keep.push(q); continue; }
      const h = q.h, m = h.st.m;
      let n = 0;
      if (q.targetId && !q.single) { const c = S.enemies.find(e => e.id === q.targetId && !e.dead); if (c) { q.x = c.x; q.d = c.d; } }   // 雷核弹 / 陨火长枪：跟着目标爆
      if (q.single) {
        // 单发弹幕：打在原目标身上（目标没了就打最近的），并波及周围
        let c = S.enemies.find(e => e.id === q.targetId && !e.dead);
        if (!c) { let bd = 9; for (const e of S.enemies) { if (e.dead) continue; const d2 = (e.x - q.x) ** 2 + (e.d - q.d) ** 2; if (d2 < bd) { bd = d2; c = e; } } }
        if (!c) continue;
        const cx = c.x, cd = c.d;
        S.fx.push({ type: 'volley', to: [cx, c.y + c.h * 0.5, -cd], el: q.el });
        for (const e of S.enemies) {
          if (e.dead || (e.x - cx) ** 2 + (e.d - cd) ** 2 > (q.r + e.r) ** 2) continue;
          n++;
          hit(S, h, e, { mult: q.mult, el: q.el, kind: 'tick', tough: q.tough, stop: CFG.STOP_SKILL, src: 'skill', sfx: 'volley', boost: e.tier !== 'normal' ? m.eElite : 0 });
          if (e.dead) { if (m.eKill) heal(S, h, m.eKill); continue; }
          if (q.K.dot) applyDot(S, h, e, EL[q.el].dot, q.K.dot + m.eFx);
        }
        if (q.K.heal) {                                        // 冰棱雨：范围内血最少的队友回血
          let t = null, br = 2;
          for (const a of S.heroes) { if (!a.alive || Math.hypot(a.x - cx, a.d - cd) > (q.K.area || 6) + a.r) continue; const r = a.hp / a.maxHp; if (r < br) { br = r; t = a; } }
          if (t) { heal(S, t, q.K.heal * (1 + m.eHeal)); if (m.eCleanse > 0) cleanse(t); }
        }
        continue;
      }
      for (const e of S.enemies) {
        if (e.dead || (e.x - q.x) ** 2 + (e.d - q.d) ** 2 > (q.r + e.r) ** 2) continue;
        n++;
        if (q.mult > 0) hit(S, h, e, { mult: q.mult, el: q.el, kind: 'tick', tough: q.tough, stop: CFG.STOP_SKILL, src: q.isUlt ? 'ult' : 'skill', sfx: q.K.fx, boost: q.isUlt && e.tier !== 'normal' ? m.ultElite : 0 });
        if (e.dead) { if (q.isUlt && m.ultKill) heal(S, h, m.ultKill); continue; }                        // 汲取
        const ufx = q.isUlt ? m.ultFx : 0;
        if (q.K.cc) cc(S, h, e, q.K.cc.type, q.K.cc.chance + ufx, q.K.cc.dur * (1 + ufx));
        if (q.K.dot) applyDot(S, h, e, EL[q.el].dot, q.K.dot + ufx);
        if (q.knock) knock(S, h, e, q.knock);
        if (q.K.mark) { e.markT = 6 + m.markDur; e.markVuln = 0.25 + m.markVuln; S.fx.push({ type: 'markfx', id: e.id, dur: e.markT }); }      // 残影爆炸：标记周围
        if (q.isUlt && q.main && m.ultDetonate > 0) detonate(S, h, e, m.ultDetonate);                     // 焚世：引爆灼烧
        if (e.dead) continue;
      }
      if (q.shock) S.fx.push({ type: 'shock', x: q.x, d: q.d, r: q.r, el: q.el }); else S.fx.push({ type: 'boom', x: q.x, d: q.d, r: q.r, el: q.el, n });
      if (q.field) h.fields.push({ t0: S.t, dur: q.field, x: q.x, d: q.d, r: q.r, circle: true, mult: q.mult * q.fieldMult, el: q.el, tough: 0, slow: 0.2, knock: 0, tick: 0.5, dot: q.K.dot, guard: q.fieldGuard, h });      // 陨星锻锤：熔岩地带
      if (q.isUlt && m.ultCdCut) for (const k of 'qwe') h.cd[k] *= 1 - m.ultCdCut;
      if (q.isUlt && q.main && m.ultField > 0) h.fields.push({ t0: S.t, dur: m.ultField, x: q.x, d: q.d, r: q.r, circle: true, mult: q.mult * m.ultFieldMult, el: q.el, tough: 0, slow: 0.5, knock: 0, tick: 0.5 });   // 永冬：冰封领域
      if (q.isUlt && q.main && m.ultEcho > 0) {                                                                                                     // 风眼：吸附后再炸一次
        S.pending.push({ t: S.t + 1, x: q.x, d: q.d, r: q.r, mult: q.mult * m.ultEchoMult, tough: q.tough, el: q.el, K: q.K, isUlt: false, pull: 5, h });
        S.fx.push({ type: 'meteor', x: q.x, d: q.d, delay: 1, el: q.el, r: q.r, vortex: true });
      }
      // 裂变熔核：炸完分裂成几个小熔核
      for (let i = 0; i < (q.split || 0); i++) { const a = i / q.split * 6.283 + 0.6; keep.push({ t: S.t + 0.3, x: clampX(q.x + Math.cos(a) * 3.2), d: clampD(q.d + Math.sin(a) * 3.2), r: q.r * 0.6, mult: q.splitMult, tough: q.tough * 0.5, el: q.el, K: { dot: q.K.dot }, isUlt: false, pull: 0, h }); }
    }
    S.pending = keep;
  }

  // ---------------------------------------------------------------- 刷怪
  function mixFor(S) {
    // 按深度决定「目标强度」：越靠后，越强的变体权重越高；每个种族只在它的投放门槛之后才出现（见 data.js 的 RACE / MONSTER_FROM）
    const d = S.depth, target = 1.2 + d / 44 * 7.0, m = [];
    for (const race of Object.keys(G.RACE)) {
      const R = G.RACE[race];
      if (d < R.from) continue;
      for (const id of R.list) {
        const T = TYPES[id];
        if (d < (G.MONSTER_FROM[id] || 0)) continue;
        m.push([id, R.w * Math.max(0.15, 1 - Math.abs(T.rank - target) / 3.5)]);
      }
    }
    return m;
  }
  /** 这一波会刷出哪些怪、按什么顺序（波次模拟用）。和真实刷怪走同一段 director 逻辑，所以预览和实际一致。返回 [{ type, elite }]。 */
  G.planWave = function (spec, seed) {
    const out = [];
    if (spec.list) { for (const [type, n] of spec.list) for (let i = 0; i < n; i++) out.push({ type: TYPES[type].pack ? TYPES[type].pack[0] : type, elite: false }); return out; }      // 自定义波次
    if (spec.type === 'boss') { out.push({ type: spec.boss, elite: false }); for (let w = 0; w < (spec.addWaves || 3); w++) for (let i = 0; i < (spec.adds || 2); i++) out.push({ type: TYPES[spec.boss].add || 'bt_baby', elite: false }); return out; }
    const S = { spec, depth: spec.depth || 0, rnd: U.rng(seed == null ? 1 : seed), enemies: [], nextId: 1, toSpawn: spec.count || 0, elitesLeft: spec.elites || 0, spawnT: 0, addsT: 0, bossId: 0, listI: 0, fx: [], hpScale: 1, hpScaleN: 1, atkScale: 1, mobHp: spec.mobHp || 1, bags: [], bagId: 1, ring: null, wave: { i: 0, left: 0, elites: 0, need: 0, wait: 0 }, heroes: [] };
    for (let guard = 0; guard < 4000 && S.wave.i < (spec.waves || 1); guard++) {
      director(S, 0.5);
      for (const e of S.enemies) out.push({ type: e.type, elite: e.tier === 'elite' });
      S.enemies.length = 0; S.fx.length = 0; S.spawnT = 0;
    }
    return out;
  };
  /** 精英从哪些怪里抽：已经投放出来的头领级变体（强度 7–8）加石像巨像；越靠后种类越多。 */
  function elitePool(S) {
    const out = [['brute', 1]];
    for (const id of Object.keys(TYPES)) { const T = TYPES[id]; if (T.tier === 'normal' && T.rank >= 7 && T.rank <= 8 && S.depth >= (G.MONSTER_FROM[id] || 0)) out.push([id, 3]); }
    return out;
  }
  function spawnElite(S) { return spawn(S, S.rnd.weighted(elitePool(S)), { elite: true, d: AR.D - 3 }); }
  /** 战斗房里再放 n 只怪会不会超过 100 只（召唤、分裂也受这个上限约束）。 */
  function roomFull(S, n) { return !!S.spec.waves && S.enemies.length + n > CFG.ROOM.battle.max; }
  function director(S, dt) {
    const sp = S.spec, W = S.wave;
    if (sp.type === 'boss') {
      const boss = S.enemies.find(e => e.id === S.bossId);
      if (!boss) { for (const e of S.enemies) kill(S, null, e, 'phys', true); return; }   // 首领倒下，残余敌人一起消散
      // 援军分几波来：上一波剩得不多或等够久就来下一波；全部来完之后进入倒计时
      const waves = sp.addWaves || 3;
      if (W.i < waves) {
        W.wait -= dt;
        if (W.i === 0 || S.enemies.length <= 3 || W.wait <= 0) {
          W.i++; W.wait = sp.addsEvery;
          for (let i = 0; i < sp.adds; i++) spawn(S, TYPES[boss.type].add || 'bt_baby', { x: U.clamp(boss.x + (i ? 2.6 : -2.6), -HW + 1, HW - 1), d: Math.min(AR.D - 1, boss.d + 2 + i) });
          S.fx.push({ type: 'wave', i: W.i, n: waves });
        }
      } else if (!S.ring) startCountdown(S);
      return;
    }
    if (sp.list) {                                       // 自定义波次（波次模拟）：按清单顺序刷
      S.spawnT -= dt;
      if (S.spawnT > 0) return;
      S.spawnT += sp.interval;
      if (S.enemies.length >= sp.cap) return;
      const it = sp.list[S.listI];
      if (!it) return;
      spawn(S, it[0]);
      if (--it[1] <= 0) S.listI++;
      return;
    }
    // 第十一版：逐波刷。开场 sp.waves 波：每波的小怪 / 精英只数按总数均分，上一波剩得不多（或等太久）就刷下一波；开场波刷完进入倒计时。
    // 阴影出现后进入循环：只要场上没满 100 只，就一波接一波地刷下去（不再有「最后一波」）。
    const looping = !!S.ring && S.ring.phase !== 'countdown', MAX = CFG.ROOM.battle.max;
    if (W.left <= 0 && W.elites <= 0) {
      if (!looping && W.i >= sp.waves) { if (!S.ring) startCountdown(S); return; }
      if (W.i > 0) { W.wait -= dt; if (S.enemies.length > W.need && W.wait > 0) return; }
      const size = Math.ceil(sp.count / sp.waves), k = looping ? (W.i % sp.waves) + 1 : W.i + 1;      // 循环波按开场的节奏轮转
      const left = looping || W.i + 1 < sp.waves ? size : sp.count - size * (sp.waves - 1);             // 开场最后一波拿剩下的，总数不会多刷
      const elites = Math.floor(sp.elites * k / sp.waves) - Math.floor(sp.elites * (k - 1) / sp.waves);
      if (looping && S.enemies.length >= MAX) return;                                                // 场上满了 100 只：等杀出位置再刷下一波
      W.i++; W.left = left; W.elites = elites;
      W.need = Math.max(2, Math.round((W.left + W.elites) * CFG.WAVE_REMAIN)); W.wait = CFG.WAVE_MAX_T;
      S.fx.push({ type: 'wave', i: W.i, n: looping ? 0 : sp.waves });
    }
    S.spawnT -= dt;
    if (S.spawnT > 0) return;
    if (S.enemies.length >= (looping ? MAX : sp.cap)) { if (looping) { W.left = 0; W.elites = 0; } return; }      // 循环波刷到一半场上满了：这一波剩下的作废，等下一波
    S.spawnT += sp.interval;
    if (W.elites > 0 && (W.left % 3 === 0 || W.left <= 1)) { spawnElite(S); W.elites--; if (S.elitesLeft > 0) S.elitesLeft--; }
    else if (W.left > 0) { spawn(S, S.rnd.weighted(mixFor(S))); W.left--; if (S.toSpawn > 0) S.toSpawn--; }      // 成群出现的怪也只算一只：同房间最多 100 只
  }

  // ---------------------------------------------------------------- 钱袋、倒计时、缩圈、逃生门
  function bagValue(S, e) {
    const act = Math.min(2, Math.floor(S.depth / 15)), B = CFG.BAG;
    if (e.tier === 'boss') return B.boss[act];
    if (e.tier === 'elite') return B.elite[act];
    return S.rnd() < B.chance ? B.mob[act] : 0;
  }
  /** 钱袋：谁离得近谁捡，捡到的人自己拿钱（战斗结束时写回这一局）。 */
  function pickup(S) {
    if (!S.bags.length) return;
    const keep = [];
    for (const b of S.bags) {
      let best = null, bd = CFG.BAG.pick;
      const L = S.p, nearLeader = L.alive && Math.hypot(L.x - b.x, L.d - b.d) <= CFG.BAG.leaderFirst;      // 队长就在旁边：队友不抢，留给队长
      for (const h of S.heroes) { if (!h.alive || (nearLeader && h !== L)) continue; const d = Math.hypot(h.x - b.x, h.d - b.d); if (d < bd) { bd = d; best = h; } }
      if (!best) { keep.push(b); continue; }
      best.bagSoul += b.v;
      S.fx.push({ type: 'gain', hero: best.id, x: best.x, y: 2.3, d: best.d, text: '+' + b.v, color: '#ffd76a', coin: true });      // 飘字：金币图标 + 数值，跟在捡到的人头顶
    }
    S.bags = keep;
  }
  /** 所有波次刷完：倒计时。 */
  function startCountdown(S) { S.ring = { phase: 'countdown', t: CFG.RING_COUNT, tick: 0, portal: false, cx: 0, cd: 0, r: 0, r0: 0, r1: 0, dur: 0 }; S.fx.push({ type: 'countdown', sec: CFG.RING_COUNT }); }
  /** 倒计时结束：逃生门出现在随机位置（也是圆心），阴影开始往回收。 */
  function openRing(S) {
    const R = S.ring, boss = S.spec.type === 'boss';
    let cx = 0, cd = AR.D / 2, best = -1;
    for (let i = 0; i < 24; i++) {                         // 离每个队员尽量远一点，别直接刷在脸上
      const x = S.rnd.range(-HW + 5, HW - 5), d = S.rnd.range(5, AR.D - 5);
      let near = 1e9; for (const h of S.heroes) if (h.alive) near = Math.min(near, Math.hypot(h.x - x, h.d - d));
      if (near > best) { best = near; cx = x; cd = d; }
      if (near >= 6) break;
    }
    R.cx = cx; R.cd = cd; R.phase = 'shrink'; R.t = 0; R.t0 = S.t; R.tick = CFG.RING_TICK;
    R.r0 = Math.max(Math.hypot(cx + HW, cd), Math.hypot(cx - HW, cd), Math.hypot(cx, cd), Math.hypot(cx, cd - AR.D)) + 0.5;      // 一开始把整块战场都罩住
    R.r1 = boss ? CFG.RING_END_BOSS : CFG.RING_END; R.dur = boss ? CFG.RING_TIME_BOSS : CFG.RING_TIME; R.r = R.r0;
    R.portal = !boss || S.bossId === 0;                    // 首领房：首领倒下才开门
    S.fx.push({ type: 'ring', boss: !R.portal });
  }
  function ringStep(S, dt) {
    const R = S.ring;
    if (!R) return;
    if (R.phase === 'countdown') { R.t -= dt; if (R.t <= 0) openRing(S); return; }
    if (R.phase === 'shrink') { R.t += dt; R.r = Math.max(R.r1, R.r0 - (R.r0 - R.r1) * R.t / R.dur); if (R.r <= R.r1) R.phase = 'open'; }
    // 深渊阴影：圈外的人按生命上限的百分比掉血，能掉死；怪物不受影响
    R.tick -= dt;
    if (R.tick <= 0) {
      R.tick += CFG.RING_TICK;
      for (const h of S.heroes) {
        if (!h.alive || Math.hypot(h.x - R.cx, h.d - R.cd) <= R.r) continue;
        const amt = h.maxHp * CFG.RING_DPS * CFG.RING_TICK;
        h.hp -= amt; S.taken += amt; S.takenRing += amt;
        S.fx.push({ type: 'hurt', amount: amt, hero: h.id, shadow: true });
        down(S, h);
        if (S.over) return;
      }
    }
    // 逃生门：所有还活着的人都在门里，这一关就结束
    if (R.portal) {
      let all = true;
      for (const h of S.heroes) {
        if (!h.alive) continue;
        if (!h.escaped && Math.hypot(h.x - R.cx, h.d - R.cd) <= CFG.PORTAL_R) { h.escaped = true; S.fx.push({ type: 'inportal', hero: h.id }); }      // 进门即安全：怪不再找他、不再挤他
        if (!h.escaped) all = false;
      }
      if (all) { S.won = true; S.over = true; S.fx.push({ type: 'escape' }); }
    }
  }

  // ---------------------------------------------------------------- 敌人行动（打离它最近的人）
  /** 离 (x, d) 最近的还站着的队员；都倒下了就返回队长（战斗此时已经结束）。 */
  function nearestHero(S, x, d) {
    let best = null, bd = 1e9;
    for (const h of S.heroes) { if (!h.alive || h.escaped) continue; const dd = (h.x - x) ** 2 + (h.d - d) ** 2; if (dd < bd) { bd = dd; best = h; } }
    return best || S.p;
  }
  /** 敌人打到某个人身上。k 是这一下的倍率；不传就用怪物自身的 atk（落点和爆炸传的是等级基础攻击的倍率）。 */
  function hurt(S, h, e, T, k) {
    if (S.over || !h.alive || h.escaped) return;
    const st = h.st;
    // 敌人打玩家：同样走防御倍率、易伤、伤害减免
    // 落点 / 爆炸 / 弹道（传了 k）：等级基础攻击 × k；普通出手（没传 k）：怪物自身的攻击 × atk 倍率。两条路都吃队伍倍率和精英 / 小怪的攻击倍率
    const atk = (k != null ? CFG.ATK1 * ST.curve(CFG.CURVE_ATK, e.level) * S.atkScale * e.atkMul : e.atk) * (e.buff || 1);
    const r = ST.damage({ level: e.level, atk, critRate: 0, critDmg: 0, dmg: null, allDmg: 0 },
      { def: st.def, res: null, vuln: h.vuln + (st.m.dmgTaken || 0), dmgRed: st.dmgRed + h.guard, tough: false }, { mult: k != null ? k : T.atk, el: T.el, canCrit: false, rnd: S.rnd });
    hurtApply(S, h, e, T, r.amount, k);
  }
  /** 首领模组的伤害：按受击者生命上限的百分比结算，不吃防御（首领等级远高于角色，按攻击力算会一击必杀）。易伤、减伤、护盾照常生效。 */
  function hurtPct(S, h, e, T, pct) {
    if (S.over || !h.alive || h.escaped) return;
    const st = h.st;
    const amt = h.maxHp * pct * (1 + h.vuln + (st.m.dmgTaken || 0)) * Math.max(0, 1 - st.dmgRed - h.guard);
    hurtApply(S, h, e, T, Math.max(1, Math.round(amt)), null, pct);
  }
  /** 把已经算好的伤害落到人身上：近战常驻减伤、护盾、吸血、异常、倒下判定。 */
  function hurtApply(S, h, e, T, amount, k, pct) {
    const st = h.st, m = st.m, H = T.onHit;
    let amt = amount;
    const mb = G.CHARS[h.charId].basic;
    if (mb.kind === 'melee') amt *= 1 - (mb.guard != null ? mb.guard : CFG.MELEE_GUARD);      // 近战常驻减伤（每个角色可以单独配，没配就用 CFG 里的默认值）
    if (S.onHurt) S.onHurt(h, e, T, k, amt, pct);                                              // 调试 / 测试用：记录这一次是谁怎么打的
    if (H && H.lifesteal && !e.dead) e.hp = Math.min(e.maxHp, e.hp + amt * H.lifesteal);          // 吸血
    if (h.shield > 0) {                                      // 霜甲 / 熔火护体 / 霜华护盾：护盾先挡
      const a = Math.min(h.shield, amt); h.shield -= a; amt -= a; S.fx.push({ type: 'shield', amount: a, hero: h.id });
      if (h.shield <= 0) {                                  // 永冻护甲：护盾破裂时冻结周围 4 米
        const src = h.shieldSrc; h.shieldSrc = null;
        if (src && src.st.m.shieldBreak > 0) for (const o of S.enemies) { if (!o.dead && (o.x - h.x) ** 2 + (o.d - h.d) ** 2 <= 16) cc(S, src, o, 'freeze', 1, src.st.m.shieldBreak); }
      }
    }
    if (h.qT > 0 && h.st.m.qThorns > 0 && e && !e.dead) applyDot(S, h, e, EL[h.el].dot, 1, Math.max(0, h.st.m.qThorns - 1));      // 不灭熔炉：被击中反弹灼烧
    h.hp -= amt; S.taken += amt;
    if (e && S.takenBy[e.tier] != null) S.takenBy[e.tier] += amt;      // 记账：这一下是小怪、精英还是首领打的
    S.fx.push({ type: 'hurt', amount: amt, hero: h.id });
    if (H) {
      if (H.slow) { h.slow = Math.max(h.slow, H.slow); h.slowT = H.slowDur || 2; }                    // 缚灵：减速
      if (H.dot) pdot(h, e.type, H.dot, H.dotDur || 4);                                               // 中毒
      if (H.drain && h.sp > 0) { h.sp = Math.max(0, h.sp - H.drain); S.fx.push({ type: 'drain', hero: h.id }); }   // 吸能
    }
    if (m.atkOnHit) { h.atkBuff = Math.max(h.atkBuff, m.atkOnHit); h.atkBuffT = 3; }
    down(S, h);
  }
  /** 某个人身上的持续伤害（中毒）：同一种毒不叠加，取最强的。 */
  function pdot(h, src, pct, dur) {
    let d = h.pdots.find(x => x.src === src);
    if (!d) { d = { src, pct: 0, t: 0, tick: 1 }; h.pdots.push(d); }
    d.pct = Math.max(d.pct, pct); d.t = dur;
  }
  /** 生命归零：队友倒下（本场不再参战，下一间房归队）；队长有不屈则免死一次，否则战斗结束。 */
  function down(S, h) {
    if (h.hp > 0) return;
    if (!h.isLeader) { h.hp = 0; h.alive = false; S.fx.push({ type: 'down', hero: h.id }); return; }
    if (h.st.m.revive && !h.reviveUsed) { h.reviveUsed = true; h.hp = Math.round(h.maxHp * 0.3); S.fx.push({ type: 'revive', hero: h.id }); }
    else { h.hp = 0; S.over = true; S.fx.push({ type: 'over' }); }
  }
  /** 延迟落点（法师的圈、爆骨者的自爆）：到时间才结算，圈里的人都要吃，走出圈就躲掉了。 */
  function zones(S) {
    if (!S.zones.length) return;
    const keep = [];
    for (const z of S.zones) {
      if (S.t < z.t) { keep.push(z); continue; }
      S.fx.push({ type: 'boom', x: z.x, d: z.d, r: z.r, el: z.el, n: 1, small: true });
      for (const h of S.heroes) {
        if (!h.alive || Math.hypot(z.x - h.x, z.d - h.d) > z.r + h.r) continue;
        hurt(S, h, z.e, z.T, z.mult);
        const c = z.T.cast, b = z.T.boom;
        if (c && c.vuln) { h.vuln = Math.max(h.vuln, c.vuln); h.vulnT = c.vulnDur || 5; }             // 咒印：易伤
        if (b && b.dot) pdot(h, z.e.type, b.dot, b.dotDur || 4);                                       // 肥仔：毒爆
      }
    }
    S.zones = keep;
  }

  // ---------------------------------------------------------------- 首领技能模组
  /** 开一个首领模组：把预警形状放进 S.hazards，到点由 hazards() 结算；召唤和诅咒这类不需要预警的直接生效。 */
  function startBossMod(S, e, T, name) {
    const M = G.BOSS_MODS[name], H = [];
    for (const h of S.heroes) if (h.alive) H.push(h);
    if (!M || !H.length || e.dead) return false;
    const pick = () => H[Math.floor(S.rnd() * H.length)];
    const solo = H.length < (M.minHeroes || 1);
    const hz = o => Object.assign({ kind: name, e, el: T.el, name: M.name }, o);
    switch (name) {
      case 'charge': {                                    // 裂空冲锋：朝一名队员蓄力，然后沿预警线冲过去
        const t = pick(), dx = t.x - e.x, dd = t.d - e.d, L = Math.hypot(dx, dd) || 1;
        S.hazards.push(hz({ t: S.t + M.wind, x: e.x, d: e.d, dx: dx / L, dd: dd / L, len: M.len, w: M.w, pct: M.pct }));
        break;
      }
      case 'mark': {                                      // 点名：圈跟着人走，锁定后爆裂
        const t = pick();
        S.hazards.push(hz({ t: S.t + M.wind, lockAt: S.t + M.wind - M.lock, hero: t.id, x: t.x, d: t.d, r: M.r, pct: M.pct }));
        break;
      }
      case 'tether':                                      // 连线：限时拉开距离，否则重伤
        S.hazards.push(hz({ t: S.t + M.wind, hero: pick().id, breakAt: M.breakAt, pct: M.pct }));
        break;
      case 'soak': {                                      // 分摊：点名一人，圈内的人平摊
        const t = pick();
        if (solo) S.hazards.push(hz({ kind: 'mark', name: M.name + '（单人：躲开）', t: S.t + M.wind, lockAt: S.t + M.wind - 1.3, hero: t.id, x: t.x, d: t.d, r: M.soloR || M.r, pct: M.pct * (M.soloMul || 0.5) }));
        else S.hazards.push(hz({ t: S.t + M.wind, lockAt: S.t + M.wind - 1.0, hero: t.id, x: t.x, d: t.d, r: M.r, pct: M.pct }));
        break;
      }
      case 'spread': {                                    // 分散：每人一个圈，叠在一起的人吃两份
        if (solo) S.hazards.push(hz({ kind: 'mark', name: M.name + '（单人：躲开）', t: S.t + M.wind, lockAt: S.t + M.wind - 1.3, hero: H[0].id, x: H[0].x, d: H[0].d, r: M.r, pct: M.pct }));
        else for (const h of H) S.hazards.push(hz({ t: S.t + M.wind, lockAt: S.t + M.wind - 1.0, hero: h.id, x: h.x, d: h.d, r: M.r, pct: M.pct, overlap: M.overlap }));
        break;
      }
      case 'inout': {                                     // 内外圈：内圈危险就站出去，外环危险就站进来
        const inner = S.rnd() < 0.5;
        S.hazards.push(hz({ t: S.t + M.wind, x: e.x, d: e.d, rIn: M.rIn, rOut: M.rOut, inner, pct: M.pct, name: M.name + (inner ? '（内圈：站出去）' : '（外环：站进来）') }));
        break;
      }
      case 'cast':                                        // 读条：读条结束前破韧才能打断
        e.tough = Math.max(1, e.tough * M.ease);          // 读条期间韧性打折：留技能打一波就能破
        S.hazards.push(hz({ t: S.t + M.wind, pct: M.pct }));
        break;
      case 'summon': {
        const cap = 8 + 2 * (S.heroes.length - 1);
        for (let i = 0; i < M.n && S.enemies.length < cap; i++) spawn(S, T.add || 'bt_baby', { x: clampX(e.x + (i % 2 ? 2.6 : -2.6)), d: clampD(e.d + 2 + i) });
        break;
      }
      case 'curse': {
        const t = pick();
        if (S.rnd() < ST.debuffChance(1, e.ehr, t.st.eres)) { t.vuln = Math.max(t.vuln, M.vuln); t.vulnT = M.dur; S.fx.push({ type: 'debuff', hero: t.id, name: '诅咒', desc: '受到伤害提高 ' + Math.round(M.vuln * 100) + '%' }); }
        break;
      }
      default: return false;
    }
    S.fx.push({ type: 'bossmod', id: e.id, name: M.name, kind: name });
    return true;
  }

  /** 首领模组的预警推进与结算。首领倒下后所有预警作废。 */
  function hazards(S) {
    if (!S.hazards.length) return;
    if (S.bossId === 0 || !S.enemies.some(e => e.id === S.bossId && !e.dead)) { S.hazards = []; return; }
    const due = [], keep = [];
    for (const z of S.hazards) {
      const e = z.e;
      if (z.hero != null && z.lockAt != null && S.t < z.lockAt) { const h = S.heroes[z.hero]; if (h && h.alive) { z.x = h.x; z.d = h.d; } }      // 圈跟着人走，锁定后不再动
      if (z.kind === 'inout') { z.x = e.x; z.d = e.d; }
      if (z.kind === 'tether') {
        const h = S.heroes[z.hero];
        if (!h || !h.alive) continue;
        if (Math.hypot(h.x - e.x, h.d - e.d) >= z.breakAt) { S.fx.push({ type: 'tetherbreak', hero: h.id, x: h.x, d: h.d }); continue; }      // 拉断了
      }
      if (z.kind === 'cast' && e.stun > 0) { S.fx.push({ type: 'interrupt', id: e.id, name: z.name }); continue; }                             // 破韧打断
      if (S.t >= z.t) due.push(z); else keep.push(z);
    }
    S.hazards = keep;
    if (!due.length) return;
    const inC = (h, x, d, r) => (h.x - x) ** 2 + (h.d - d) ** 2 <= (r + h.r * 0.5) ** 2;
    for (const z of due) {
      const e = z.e, T = TYPES[e.type];
      if (z.kind === 'mark') {
        S.fx.push({ type: 'boom', x: z.x, d: z.d, r: z.r, el: z.el, n: 1 });
        for (const h of S.heroes) if (h.alive && inC(h, z.x, z.d, z.r)) hurtPct(S, h, e, T, z.pct);
      } else if (z.kind === 'spread') {
        S.fx.push({ type: 'boom', x: z.x, d: z.d, r: z.r, el: z.el, n: 1, small: true });
        for (const h of S.heroes) {
          if (!h.alive) continue;
          let n = 0;
          for (const o of due) if (o.kind === 'spread' && inC(h, o.x, o.d, o.r)) n++;
          if (n > 0) hurtPct(S, h, e, T, z.pct * (n > 1 ? z.overlap : 1));                 // 站在两个圈里：吃两份
        }
      } else if (z.kind === 'soak') {
        S.fx.push({ type: 'boom', x: z.x, d: z.d, r: z.r, el: z.el, n: 1 });
        const inside = S.heroes.filter(h => h.alive && inC(h, z.x, z.d, z.r));
        const share = [1, 1, 0.6, 0.42, 0.34][Math.min(4, inside.length)];            // 人越多每人越轻
        for (const h of inside) hurtPct(S, h, e, T, z.pct * share);
      } else if (z.kind === 'inout') {
        S.fx.push({ type: 'boom', x: z.x, d: z.d, r: z.inner ? z.rIn : z.rOut, el: z.el, n: 1 });
        for (const h of S.heroes) {
          if (!h.alive) continue;
          const L = Math.hypot(h.x - z.x, h.d - z.d);
          if (z.inner ? L <= z.rIn + 0.3 : (L > z.rIn - 0.3 && L <= z.rOut + 0.3)) hurtPct(S, h, e, T, z.pct);
        }
      } else if (z.kind === 'charge') {
        for (const h of S.heroes) {
          if (!h.alive) continue;
          const px = h.x - z.x, pd = h.d - z.d, along = px * z.dx + pd * z.dd, side = Math.abs(px * z.dd - pd * z.dx);
          if (along > -1 && along <= z.len && side <= z.w + h.r) hurtPct(S, h, e, T, z.pct);
        }
        S.fx.push({ type: 'bosscharge', id: e.id, x: z.x, d: z.d, dx: z.dx, dd: z.dd, len: z.len });
        e.x = clampX(z.x + z.dx * z.len * 0.8); e.d = clampD(z.d + z.dd * z.len * 0.8);      // 首领顺着预警线冲过去
      } else if (z.kind === 'tether') {
        const h = S.heroes[z.hero];
        if (h && h.alive) { S.fx.push({ type: 'boom', x: h.x, d: h.d, r: 3, el: z.el, n: 1, small: true }); hurtPct(S, h, e, T, z.pct); }
      } else if (z.kind === 'cast') {
        S.fx.push({ type: 'boom', x: e.x, d: e.d, r: 14, el: z.el, n: 1 });
        for (const h of S.heroes) if (h.alive) hurtPct(S, h, e, T, z.pct);
      }
    }
  }

  /** 敌人的弹道：直线飞行，碰到谁就结算，走开就能躲。 */
  function eshots(S, dt) {
    if (!S.eshots.length) return;
    const keep = [];
    for (const s of S.eshots) {
      s.x += s.vx * dt; s.d += s.vd * dt; s.life -= dt;
      if (s.life <= 0 || Math.abs(s.x) > HW + 2 || s.d < -2 || s.d > AR.D + 2) continue;
      let got = null;
      for (const h of S.heroes) if (h.alive && Math.hypot(s.x - h.x, s.d - h.d) <= s.r + h.r) { got = h; break; }
      if (got) { hurt(S, got, s.e, s.T, 1); continue; }
      keep.push(s);
    }
    S.eshots = keep;
  }
  /** 怪物移速的整体倍率随深度逐步提高：第一幕开头和以前一样慢，到第二幕中段才到满倍率。 */
  function mvScale(S) { return 1 + (CFG.MONSTER_MV - 1) * Math.min(1, S.depth / 20); }
  function enemies(S, dt) {
    const slots = CFG.ATTACK_SLOTS + (S.depth >= 15 ? 1 : 0) + (S.depth >= 30 ? 1 : 0) + 2 * (S.heroes.length - 1);     // 队伍越大，同时能出手的怪越多
    let attackers = 0;
    for (const e of S.enemies) { e.buff = 1; e.dmgRed = 0; }          // 光环每帧重算：攻击加成 / 减伤
    for (const e of S.enemies) if (e.engaged) attackers++;
    for (const e of S.enemies) {
      const T = TYPES[e.type];
      e.age += dt;
      e.flash = Math.max(0, e.flash - dt * 7);
      if (e.slowT > 0) e.slowT -= dt;
      if (e.defShredT > 0) { e.defShredT -= dt; if (e.defShredT <= 0) e.defShred = 0; }
      if (e.vulnT > 0) { e.vulnT -= dt; if (e.vulnT <= 0) e.vuln = 0; }
      if (e.markT > 0) e.markT -= dt;
      // 持续伤害每秒跳一次（算在挂上它的人头上）
      for (let i = e.dots.length - 1; i >= 0; i--) {
        const d = e.dots[i];
        d.t -= dt; d.tick -= dt;
        if (d.tick <= 0) {
          d.tick += 1;
          const dh = d.h, dm = dh.st.m, dmg = ST.dotDamage(pstats(dh), e, d.type, d.stacks, dm.dotDmg), el = G.DOT[d.type].el;
          e.hp -= dmg; S.dealt += dmg;
          S.fx.push({ type: 'dot', id: e.id, amount: dmg, el, x: e.x, y: e.y + e.h * 0.7, d: e.d, headLift: e.h * 0.3 + 0.25 });
          if (dm.energyOnDot) gainEnergy(dh, dm.energyOnDot);
          if (dm.dotVuln) e.vuln = Math.min(0.15, e.vuln + dm.dotVuln);
          if (e.hp <= 0) { kill(S, dh, e, el, false); break; }
        }
        if (d.t <= 0) e.dots.splice(i, 1);
      }
      if (e.dead) continue;
      const p = nearestHero(S, e.x, e.d), m = p.st.m;          // 这只怪现在的目标：离它最近的人
      e.ph += dt * T.wob;
      if (T.fly) e.y = T.y + Math.sin(e.ph * 1.7) * 0.35;
      // 光环：给周围同伴加攻击 / 减伤
      if (T.aura || T.ward) for (const o of S.enemies) {
        if (o.dead || o === e) continue;
        const d2 = (o.x - e.x) ** 2 + (o.d - e.d) ** 2;
        if (T.aura && d2 <= T.aura.r * T.aura.r) o.buff += T.aura.atk;
        if (T.ward && d2 <= T.ward.r * T.ward.r) o.dmgRed = Math.max(o.dmgRed, T.ward.red);
      }
      // 治疗光环
      if (T.heal) {
        e.auraT -= dt;
        if (e.auraT <= 0) {
          e.auraT = T.heal.every;
          for (const o of S.enemies) {
            if (o.dead || o === e || o.hp >= o.maxHp || (o.x - e.x) ** 2 + (o.d - e.d) ** 2 > T.heal.r * T.heal.r) continue;
            o.hp = Math.min(o.maxHp, o.hp + Math.round(o.maxHp * T.heal.pct));
            S.fx.push({ type: 'eheal', x: o.x, y: o.y + o.h * 0.6, d: o.d });
          }
        }
      }
      // 召唤
      if (T.spawn) {
        e.broodT -= dt;
        if (e.broodT <= 0) {
          e.broodT = T.spawn.every;
          let mine = 0; for (const o of S.enemies) if (!o.dead && o.type === T.spawn.type && o.owner === e.id) mine++;
          if (!roomFull(S, T.spawn.n)) for (let i = 0; i < T.spawn.n && mine + i < T.spawn.max; i++) spawn(S, T.spawn.type, { x: clampX(e.x + (i % 2 ? 1.3 : -1.3)), d: clampD(e.d + 0.9) }).owner = e.id;
        }
      }
      // 眩晕 / 冻结：不走不动不打；眩晕结束且处于破韧状态时韧性回满
      if (e.stun > 0) {
        e.stun -= dt; e.walking = false; e.wind = 0;
        if (e.stun <= 0) {
          e.stun = 0; e.frozen = false;
          if (e.broken) { e.broken = false; e.tough = e.tmax; }
          if (m.shatterOnWake) { hit(S, p, e, { mult: m.shatterOnWake, el: p.el, kind: 'tick', tough: 0, stop: 0, src: 'skill', sfx: 'nova' }); if (e.dead) continue; }   // 冰爆
        }
        continue;
      }
      const speed = e.spd / 100 * (e.slowT > 0 ? 1 - e.slow : 1) * (e.enraged ? 1.2 : 1) * (1 - Math.min(0.6, shearStacks(e) * m.dotSlow));   // 裂空：风化减速
      if (T.enrage && !e.enraged && e.hp < e.maxHp * T.enrage.hp) { e.enraged = true; e.atk *= T.enrage.atk; S.fx.push({ type: 'enrage', id: e.id, name: e.name }); }   // 暴君：残血狂暴
      // 朝目标当前位置走；近战走到出手距离，远程停在射程
      const pdx = p.x - e.x, pdd = p.d - e.d, L = Math.hypot(pdx, pdd) || 0.001;
      e.fx = pdx / L; e.fd = pdd / L;                 // 面朝它现在的目标（背击判定看这个）
      const reach = T.range || CFG.REACH + e.r;          // 俯视角下按身体半径算出手距离（首领不再需要「站远一点」）
      // 冲锋：每隔一会儿猛冲一段，期间不受出手距离限制
      if (T.dash) {
        if (e.dashing > 0) e.dashing -= dt;
        else if (L > reach + 1.5 && L < 16 && (e.dashT -= dt) <= 0) { e.dashT = T.dash.every; e.dashing = T.dash.dur; S.fx.push({ type: 'dash', id: e.id }); }
      }
      // 闪烁：瞬移到目标身边
      if (T.blink) {
        if (L > 4 && (e.dashT -= dt) <= 0) {
          e.dashT = T.blink.every;
          const a = S.rnd() * 6.283;
          S.fx.push({ type: 'blink', id: e.id, x: e.x, y: e.y + e.h * 0.5, d: e.d });
          e.x = clampX(p.x + Math.cos(a) * 2.6); e.d = clampD(p.d + Math.sin(a) * 2.6);
          e.atkT = Math.min(e.atkT, 0.4); e.wind = 0;
          continue;
        }
      }
      if (L > reach + 0.02) {          // 留一点余量：飘忽的怪在停步线上来回晃，不留余量会永远判定为「还在走」
        const v = e.dashing > 0 ? T.dash.speed : T.mv * mvScale(S) * speed, step = Math.min(L - reach, v * dt), sway = e.dashing > 0 || T.amp <= 1 ? 0 : Math.cos(e.ph) * T.amp * 0.9 * speed * dt;
        e.x += pdx / L * step - pdd / L * sway; e.d += pdd / L * step + pdx / L * sway;
        e.walking = true; e.engaged = false;
      } else {
        e.walking = false;
        // 近战出手位有限：没抢到位置的敌人只能等；远程不受限制
        if (!e.engaged && (T.range || attackers < slots || e.tier === 'boss')) { e.engaged = true; attackers++; }
      }
      e.x = clampX(e.x); e.d = clampD(e.d);
      // 延迟落点：朝目标脚下放一个圈，过一会儿才炸
      if (T.cast && L <= reach + 1) {
        e.castT -= dt;
        if (e.castT <= 0) { e.castT = T.cast.every; S.zones.push({ t: S.t + T.cast.delay, x: p.x, d: p.d, r: T.cast.r, e, T, mult: T.cast.dmg }); S.fx.push({ type: 'zone', x: p.x, d: p.d, r: T.cast.r, delay: T.cast.delay, el: T.el }); }
      }
      if (e.wind > 0) {
        e.wind -= dt * speed;
        if (e.wind <= 0) {
          e.wind = 0; e.atkT = T.atkEvery;
          if (T.range && T.shot) {                      // 远程：发射一枚有飞行时间的弹道，走开就能躲
            // 预判：朝目标「现在 + 0.7 倍飞行时间后的位置」打，一直走直线的人会被打中，变向才能躲
            const l0 = Math.hypot(p.x - e.x, p.d - e.d) || 1, lead = Math.min(0.8, l0 / T.shot) * 0.7, tx = p.x + p.vx * lead, td = p.d + p.vd * lead;
            const dx = tx - e.x, dd = td - e.d, l = Math.hypot(dx, dd) || 1;
            S.eshots.push({ x: e.x, d: e.d, y: e.y + e.h * 0.6, vx: dx / l * T.shot, vd: dd / l * T.shot, r: 0.35, life: 3, e, T });
            S.fx.push({ type: 'eshot', id: e.id });
          } else if (!T.range && L <= reach + 1.0) hurt(S, p, e, T);      // 近战：出手前摇结束时还够得着才算命中（只有落点、没有弹道的施法者不会近战）
        }
      } else if (e.engaged && !e.walking) {
        e.atkT -= dt * speed;
        if (e.atkT <= 0) { e.wind = 0.55; S.fx.push({ type: 'windup', id: e.id }); }      // 出手前摇 0.55 秒，给玩家反应时间
      }
      if (e.tier === 'boss') {
        const mods = T.mods || [], ph = T.phases || [];
        // 转阶段：血量每掉到一个阈值，就插一次内外圈 + 召唤，并让之后的模组转得更快
        if (e.phase < ph.length && e.hp < e.maxHp * ph[e.phase]) {
          e.phase++; e.enraged = true;
          S.fx.push({ type: 'enrage', id: e.id, name: e.name + ' · 第 ' + (e.phase + 1) + ' 阶段' });
          startBossMod(S, e, T, 'inout'); startBossMod(S, e, T, 'summon');
          e.modT = 6;
        }
        // 模组轮转：场上没有别的预警时才开下一个，避免两个机制叠在一起没法躲
        e.modT -= dt;
        if (e.modT <= 0 && !S.hazards.length && mods.length) {
          const name = mods[e.modI % mods.length]; e.modI++;
          e.modT = startBossMod(S, e, T, name) ? (G.BOSS_MODS[name].every || 10) * Math.pow(0.8, e.phase) * CFG.BOSS_MOD_GAP : 2;
        }
      }
    }
    // 互相挤开（按半径做圆与圆的推挤；首领推不动）
    // 这里沿用两两遍历而不是均匀网格：实测 36×32 米的战场上，24 / 67 只怪时两两遍历 0.47 / 3.12 微秒每帧，
    // 比均匀网格的 1.46 / 3.44 还快；网格要到 150 只以上才占优，而四人队同屏上限就是 67 只。
    const A = S.enemies, n = A.length;
    for (let i = 0; i < n; i++) {
      const a = A[i];
      if (a.dead) continue;
      for (let j = i + 1; j < n; j++) {
        const b = A[j], dx = a.x - b.x, dd = a.d - b.d, min = (a.r + b.r) * 0.9, d2 = dx * dx + dd * dd;
        if (d2 >= min * min || b.dead) continue;
        const L = Math.sqrt(d2) || 0.01, push = (min - L) * Math.min(1, dt * 8), ux = dx / L, ud = dd / L;
        const wa = a.tier === 'boss' ? 0 : b.tier === 'boss' ? 2 : 1, wb = b.tier === 'boss' ? 0 : a.tier === 'boss' ? 2 : 1;
        a.x += ux * push * wa; a.d += ud * push * wa; b.x -= ux * push * wb; b.d -= ud * push * wb;
      }
    }
    for (const e of A) { e.x = clampX(e.x); e.d = clampD(e.d); }
    if (S.enemies.some(e => e.dead)) S.enemies = S.enemies.filter(e => !e.dead);
  }

  // ---------------------------------------------------------------- 物理碰撞
  /** 角色和怪物的身体互相挡路：谁也不能从谁身上穿过去。
   *  重叠时按权重分摊：普通怪让三成、精英让一成半、首领和被眩晕 / 冻结的怪完全不让，角色让剩下的。
   *  这样玩家推不动首领和冰块，但能把小怪慢慢挤开，不会被围死在怪堆里。
   *  角色被战场边界卡住、让不开的那部分，改由怪来让（首领除外）。
   *  代价很低：角色最多 4 个、怪最多 67 只，每帧最多 268 次平方距离比较（不到 0.3 微秒）。 */
  function collide(S) {
    const H = S.heroes, A = S.enemies;
    for (let i = 0; i < H.length; i++) {
      const h = H[i];
      if (!h.alive || h.escaped) continue;
      for (let j = 0; j < A.length; j++) {
        const e = A[j];
        if (e.dead) continue;
        const dx = h.x - e.x, dd = h.d - e.d, min = h.r + e.r, d2 = dx * dx + dd * dd;
        if (d2 >= min * min) continue;
        const L = Math.sqrt(d2) || 0.01, push = min - L, ux = dx / L, ud = dd / L;
        const solid = e.tier === 'boss' || e.stun > 0, we = solid ? 0 : e.tier === 'elite' ? 0.15 : 0.3;
        const hp = push * (1 - we), nx = U.clamp(h.x + ux * hp, -HW + h.r, HW - h.r), nd = U.clamp(h.d + ud * hp, h.r, AR.D - h.r);
        const ep = push * we + (solid ? 0 : hp - Math.hypot(nx - h.x, nd - h.d));
        h.x = nx; h.d = nd;
        if (ep > 0) { e.x = clampX(e.x - ux * ep); e.d = clampD(e.d - ud * ep); }
      }
    }
    // 队友之间也不互相穿过。队长不让位（队友绕着玩家走），否则 AI 队友会把玩家挤离原来的位置。
    for (let i = 0; i < H.length; i++) {
      const a = H[i];
      if (!a.alive || a.escaped) continue;
      for (let j = i + 1; j < H.length; j++) {
        const b = H[j];
        if (!b.alive) continue;
        const dx = b.x - a.x, dd = b.d - a.d, min = a.r + b.r, d2 = dx * dx + dd * dd;
        if (d2 >= min * min) continue;
        const L = Math.sqrt(d2) || 0.01, push = min - L, ux = dx / L, ud = dd / L;
        const wa = a.isLeader ? 0 : b.isLeader ? 1 : 0.5, wb = b.isLeader ? 0 : a.isLeader ? 1 : 0.5;
        a.x = U.clamp(a.x - ux * push * wa, -HW + a.r, HW - a.r); a.d = U.clamp(a.d - ud * push * wa, a.r, AR.D - a.r);
        b.x = U.clamp(b.x + ux * push * wb, -HW + b.r, HW - b.r); b.d = U.clamp(b.d + ud * push * wb, b.r, AR.D - b.r);
      }
    }
  }

  /** 成员 h 的技能 k 此刻的作用范围。返回 { list: 会打到的敌人, sh: 指示器几何 }。预览和结算共用这一份。 */
  function areaOf(S, h, k, dir, aim) {
    const p = h, C = G.CHARS[h.charId], m = p.st.m, isUlt = k === 'r', K = isUlt ? C.ult : C.skills[k], px = p.x, pd = p.d;
    const sh = { k, type: 'point', px, pd, dx: dir.x, dd: dir.d, x: px, d: pd, r: 0, range: 0, half: 0, hits: [] };
    let list = [];
    if (K.fx === 'sweep') {
      sh.type = 'cone'; sh.range = K.range * (1 + m.qRange); sh.half = K.half || 0.95;
      list = inCone(S, px, pd, dir.x, dir.d, sh.range, sh.half);
    } else if (K.fx === 'nova') {
      sh.type = 'self'; sh.r = K.radius * (1 + m.wRange);
      list = inCircle(S, px, pd, sh.r);
    } else if (K.fx === 'chain') {
      // 起点：准星压着的敌人；没压着就取「角色 → 准星」方向上最近的；都得在施法距离内
      sh.type = 'chain'; sh.range = K.cast || 14;
      const jumps = (K.jumps + m.eJumps + Math.round(m.eCount)) * (m.eDouble > 0 ? 2 : 1), radius = K.radius * (1 + m.eRange);
      list = chainList(S, px, pd, aim, dir, sh.range, radius, jumps);
    } else if (K.fx === 'pull') {
      sh.type = 'self'; sh.r = K.radius + m.pullRange;
      list = inCircle(S, px, pd, sh.r);
    } else if (K.fx === 'sanctum' || K.fx === 'reap') {
      sh.type = 'self'; sh.r = (K.radius || K.cast || 16) * (1 + m.ultRadius);        // 以自己为圆心；奥义同样吃「广域」
      list = inCircle(S, px, pd, sh.r);
    } else if (K.fx === 'buff' || K.fx === 'spin' || K.fx === 'dash' || K.fx === 'flurry' || K.fx === 'shield') {
      // 自身增益 / 贴身技能：只预览范围（护体、疾风步、护盾不锁目标）
      sh.type = 'self'; sh.r = K.fx === 'spin' ? K.radius * (1 + m.wRange) : K.fx === 'flurry' ? K.radius * (1 + m.eRange) : 2;
      if (K.fx === 'spin' || K.fx === 'flurry') list = inCircle(S, px, pd, sh.r);
    } else {
      // 陨星 / 吸附 / 弹幕：落在准星处；离角色超过施法距离就夹到最大距离
      sh.range = K.cast || 16;
      let ax = aim.x - px, ad = aim.d - pd; const L = Math.hypot(ax, ad);
      if (L > sh.range) { ax *= sh.range / L; ad *= sh.range / L; }
      sh.x = clampX(px + ax); sh.d = clampD(pd + ad);
      sh.r = K.fx === 'volley' ? (K.area || 6) * (1 + m.eRange) : K.fx === 'mark' || K.fx === 'healring' ? (K.area || 6) * (1 + m.qRange) : K.radius * (1 + (isUlt ? m.ultRadius : m.wRange));
      list = inCircle(S, sh.x, sh.d, sh.r);
    }
    sh.hits = list;
    return { list, sh };
  }
  /** 重击光束此刻的作用范围。 */
  function beamShape(S, h, dir, c) {
    const p = h, sh = { k: 'rmb', type: 'line', px: p.x, pd: p.d, dx: dir.x, dd: dir.d, len: beamLen(c), w: beamW(p, c), r: 0, range: 0, half: 0, hits: [] };
    sh.hits = inLine(S, p.x, p.d, dir.x, dir.d, sh.len, sh.w);
    return sh;
  }

  // ---------------------------------------------------------------- 主循环
  /** 推进一名成员的一帧。inp: { aim: {x, d} 准星地面点, aimId 准星指着的怪, move: {x, d} 移动方向, fire, alt, skills: [], ult, hold: {}, release: [] }。 */
  function heroStep(S, h, inp, dt) {
    const p = h, m = p.st.m, C = G.CHARS[h.charId];
    // 临时增益 / 减益计时
    for (const k of ['atkBuff', 'critBuff', 'elBuff', 'afterUlt', 'vuln', 'slow', 'guard']) { if (p[k + 'T'] > 0) { p[k + 'T'] -= dt; if (p[k + 'T'] <= 0) p[k] = 0; } }
    if (p.rmbBuffT > 0) p.rmbBuffT -= dt;
    for (const k of ['qT', 'dashT', 'blinkCritT', 'wardT']) if (p[k] > 0) p[k] -= dt;      // 熔火护体 / 疾风步 / 影袭必暴 / 霜华护盾
    if (p.dsN > 0) p.dsN = Math.max(0, p.dsN - dt * 2);
    const spd = pstats(p).spd;
    if (p.cdHasteT > 0) p.cdHasteT -= dt;
    if (p.hasteT > 0) p.hasteT -= dt;
    const cdRate = p.cdHasteT > 0 ? 2 : 1;
    for (const k of 'qwe') p.cd[k] = Math.max(0, p.cd[k] - dt * cdRate);
    p.fireT -= dt;
    if (p.sp < CFG.SP_MAX) { p.spT += dt * (1 + m.spRegen) * spd / 100; if (p.spT >= CFG.SP_REGEN) { p.spT = 0; p.sp++; } }

    // 中毒等持续伤害：每秒跳一次
    for (let i = p.pdots.length - 1; i >= 0; i--) {
      const d = p.pdots[i]; d.t -= dt; d.tick -= dt;
      if (d.tick <= 0) { d.tick += 1; const amt = Math.round(p.maxHp * d.pct); p.hp -= amt; S.taken += amt; S.takenDot += amt; S.fx.push({ type: 'hurt', amount: amt, hero: p.id, dot: true }); down(S, p); if (S.over || !p.alive) return; }
      if (d.t <= 0) p.pdots.splice(i, 1);
    }
    // 移动（WASD）：在战场范围内自由走
    const mv = p.escaped ? null : inp.move;                     // 已经进了逃生门：站定不动
    if (mv && (mv.x || mv.d)) {
      const L = Math.hypot(mv.x, mv.d) || 1, v = CFG.PLAYER_MV * dt * (1 - Math.min(0.6, p.slow));      // 被缚灵缠住会走得更慢
      p.x = U.clamp(p.x + mv.x / L * v, -HW + p.r, HW - p.r);
      p.d = U.clamp(p.d + mv.d / L * v, p.r, AR.D - p.r);
      p.moving = true; p.vx = mv.x / L * CFG.PLAYER_MV * (1 - Math.min(0.6, p.slow)); p.vd = mv.d / L * CFG.PLAYER_MV * (1 - Math.min(0.6, p.slow));
    } else { p.moving = false; p.vx = p.vd = 0; }
    p.mvx = mv ? mv.x : 0; p.mvd = mv ? mv.d : 0;                 // 疾风步要按「移动方向」冲刺

    // 准星与朝向。准星指着一只怪时，以怪站的位置为准（鼠标指在怪身上时，地面点会落在怪身后）
    const aim = inp.aim || { x: p.x, d: p.d + 1 };
    const target = G.pick(S, aim, inp.aimId);
    const tp = target ? { x: target.x, d: target.d } : aim;
    const ax = tp.x - p.x, ad = tp.d - p.d, aL = Math.hypot(ax, ad);
    if (aL > 0.05) { p.fx = ax / aL; p.fd = ad / aL; }
    const dir = { x: p.fx, d: p.fd };
    p.aimId = target ? target.id : 0;
    if (p.isLeader) { S.aimPt = aim; S.aimId = p.aimId; }
    if (inp.fire && p.fireT <= 0) {
      // 冰棱：对被控敌人射速更快；追风：施法后短时间内射速更快
      const haste = (target && target.stun > 0 ? m.lmbHasteVsCc : 0) + (p.hasteT > 0 ? m.hasteAfterSkill : 0) + (p.dashT > 0 ? p.dashHaste : 0);
      p.fireT = C.basic.every * Math.max(0.3, 1 - m.lmbCd) * Math.max(0.3, 1 - haste) / (1 + m.basicRate);
      fireBasic(S, p, dir, tp, target);
    }

    // 重击：按住蓄力，松手释放；没有技力时按不下去
    if (inp.alt) {
      if (p.sp >= 1 + (m.rmbSpCost || 0) || p.charging) { p.charging = true; p.charge = Math.min(1, p.charge + dt / CFG.SKILL_CHARGE * (1 + m.skillCharge) / Math.max(0.3, 1 - m.rmbCd) * (target && target.dots.length ? 1 + m.rmbHasteVsDot : 1)); }
      else if (!p.denied) { p.denied = true; if (p.isLeader) S.fx.push({ type: 'deny', k: 'skill' }); }
    } else {
      p.denied = false;
      if (p.charging) { if (p.sp >= 1) { p.sp -= 1 + (m.rmbSpCost || 0); fireSkill(S, p, dir, p.charge, tp); } p.charging = false; p.charge = 0; }      // 异变·献祭：多耗技力
    }
    if (inp.ult) cast(S, p, 'r', dir, tp);
    // 未解锁（0 级）的法术按了没反应
    if (inp.skills) for (const k of inp.skills) { if (!(p.skills[k] > 0)) { if (p.isLeader) S.fx.push({ type: 'deny', k }); continue; } cast(S, p, k, dir, tp); }
    // 按住技能键时预览作用范围（地面指示器 + 被覆盖的敌人高亮），松手才释放
    if (inp.release) for (const k of inp.release) { if (k === 'r' || p.skills[k] > 0) cast(S, p, k, dir, tp); }
    if (p.isLeader) {
      const hk = inp.hold ? Object.keys(inp.hold).find(k => inp.hold[k]) : null;
      const ready = hk && (hk === 'r' ? p.energy >= p.st.energyMax : p.skills[hk] > 0);      // R 能量不够：不显示指示器
      const shape = p.charging ? skillShape(S, p, dir, p.charge, tp) : (ready ? areaOf(S, p, hk, dir, tp).sh : null);
      S.aimShape = shape;                                         // 指示器几何（画面层画地面范围用）
      S.preview = shape ? shape.hits : null;                      // 被覆盖的敌人（画面层高亮用）
      S.aimKey = shape ? (p.charging ? 'rmb' : hk) : null;        // 正在预览哪个技能（界面用来点亮图标）
    }
    // 重复施放队列（双生、多波、持续弹幕）
    if (p.queue.length) {
      const keep = [];
      for (const q of p.queue) { if (S.t < q.t) { keep.push(q); continue; } if (q.k === 'rmb') fireSkill(S, p, dir, q.charge, tp); else cast(S, p, q.k, dir, tp, q.again, q.free); }
      p.queue = keep;
    }
    // 余烬旋风：每 0.2 秒对周围造成伤害并击退（期间照常走动）
    if (p.spinT > 0) {
      p.spinT -= dt; p.spinTick -= dt;
      if (p.spinTick <= 0) {
        const K = p.spinK, r = K.radius * (1 + m.wRange); p.spinTick += K.tick;
        for (const e of inCircle(S, p.x, p.d, r)) {
          hit(S, p, e, { mult: K.mult * lvl(p, 'w') * (1 + m.skillDmg + m.wDmg), el: p.el, kind: 'tick', tough: K.tough * (1 + m.wTough), stop: 0, src: 'skill', sfx: 'nova' });
          if (e.dead) continue;
          knock(S, p, e, K.knock);
          if ((K.dot || 0) + m.spinDot > 0) applyDot(S, p, e, EL[p.el].dot, Math.min(1, (K.dot || 0) + m.spinDot));
        }
        S.fx.push({ type: 'shock', x: p.x, d: p.d, r, el: p.el });
      }
      if (p.spinT <= 0) p.spinK = null;
    }
    // 千刃乱舞：连斩，最后一击引爆风化
    if (p.flurry) {
      const fl = p.flurry; fl.t -= dt;
      if (fl.t <= 0) {
        fl.t += fl.gap; fl.n--;
        const last = fl.n <= 0;
        for (const e of inCircle(S, p.x, p.d, fl.r)) {
          hit(S, p, e, { mult: fl.mult * (last ? 1.6 : 1), el: fl.el, kind: 'tick', tough: fl.tough, stop: CFG.STOP_SKILL, src: 'skill', sfx: 'sweep', forceCrit: p.dashT > 0 || p.blinkCritT > 0 });
          if (!e.dead && last && fl.det) detonate(S, p, e, 1 + m.flurryDetMul);
        }
        S.fx.push({ type: 'swing', hero: p.id, el: fl.el, x: p.x, d: p.d, dx: p.fx, dd: p.fd, range: fl.r, half: 3.15, heavy: last });
        if (last) p.flurry = null;
      }
    }
    // 持续区域：雷暴领域 / 极寒光环 / 龙卷（每 0.5 秒跳一次）、熔岩地带、冰愈之环 / 治疗领域
    if (p.fields.length) {
      const keep = [];
      for (const f of p.fields) {
        if (S.t - f.t0 > f.dur) continue;
        keep.push(f);
        f.tick -= dt;
        if (f.tick > 0) continue;
        f.tick += 0.5;
        const own = f.h || p;
        if (f.healRing) {                                   // 治疗环：队友每秒回血（每跳一半）、敌人减速（可带冻结）
          for (const a of S.heroes) if (a.alive && Math.hypot(a.x - f.x, a.d - f.d) <= f.r + a.r) heal(S, a, f.heal * 0.5);
          for (const e of inCircle(S, f.x, f.d, f.r)) { e.slow = Math.max(e.slow, f.slow); e.slowT = 0.8; if (f.freeze > 0) cc(S, own, e, 'freeze', f.freeze, 1); }
        } else {
          for (const e of f.circle ? inCircle(S, f.x, f.d, f.r) : inCone(S, f.x, f.d, f.dx, f.dd, f.range, f.half)) {
            if (f.mult > 0) hit(S, own, e, { mult: f.mult, el: f.el, kind: 'tick', tough: f.tough, stop: 0, src: 'skill', sfx: 'sweep' });
            if (e.dead) continue;
            if (f.slow) { e.slow = Math.max(e.slow, f.slow); e.slowT = 0.8; }
            if (f.knock) knock(S, own, e, f.knock);
            if (f.dot) applyDot(S, own, e, EL[f.el].dot, f.dot);
          }
          if (f.guard) for (const a of S.heroes) if (a.alive && Math.hypot(a.x - f.x, a.d - f.d) <= f.r + a.r) { a.guard = Math.max(a.guard, f.guard); a.guardT = 0.8; }      // 陨星余温：领域内队友减伤
        }
        S.fx.push({ type: 'field', hero: own.id, x: f.x, d: f.d, range: f.circle ? f.r : f.range, half: f.half, dx: f.dx, dd: f.dd, circle: !!f.circle, el: f.el, heal: !!f.healRing });
      }
      p.fields = keep;
    }
  }

  /** 推进一帧。inp 是队长（玩家）的输入；AI 队友用各自的机器人。dt 是扣掉顿帧后的模拟时间。 */
  G.step = function (S, inp, dt) {
    if (S.over || dt <= 0) return;
    S.t += dt;
    S.swings.length = 0;                                             // 上一帧没被房间玩法用掉的挥击作废
    for (const h of S.heroes) {
      if (!h.alive) continue;
      const o = h.isLeader ? (inp || h.inp) : h.inp;
      if (h.ai) h.ai(S, o, h);
      heroStep(S, h, o, dt);
      if (S.over) return;
    }
    pending(S, dt);
    zones(S);
    hazards(S);                                                   // 首领模组：推进预警、到点结算
    eshots(S, dt);
    pshots(S, dt);
    if (!S.room) director(S, dt);                                 // 事件房 / 商店房没有敌人
    enemies(S, dt);
    collide(S);                                                   // 角色和怪物互相挡路（放在最后：这一帧两边都走完了再解重叠）
    if (S.room) { if (S.room.tick) S.room.tick(S, dt); }      // 事件房 / 商店房的机关（木桩、陷阱等）
    else { pickup(S); ringStep(S, dt); }                     // 战斗房：捡钱袋、倒计时 / 缩圈 / 逃生门
    // 胜负：第十一版的战斗房靠逃生门结束（见 ringStep）；自定义波次（波次模拟）仍然清场即胜
    if (!S.room && !S.over && S.spec.list && S.enemies.length === 0 && S.listI >= S.spec.list.length && !S.zones.length) { S.won = true; S.over = true; S.fx.push({ type: 'clear' }); }
  };

  /** 调试 / 测试用：当前局面的摘要。 */
  G.snapshot = function (S) {
    const by = {};
    let broken = 0, stunned = 0;
    for (const e of S.enemies) { by[e.type] = (by[e.type] || 0) + 1; if (e.broken) broken++; if (e.stun > 0) stunned++; }
    const boss = S.bossId ? S.enemies.find(e => e.id === S.bossId) : null, p = S.p;
    return {
      t: +S.t.toFixed(2), over: S.over, won: S.won, hp: p.hp, maxHp: p.maxHp,
      wave: S.wave.i, bags: S.bags.length, ring: S.ring ? { phase: S.ring.phase, r: +S.ring.r.toFixed(1), portal: S.ring.portal, cx: +S.ring.cx.toFixed(1), cd: +S.ring.cd.toFixed(1) } : null, energy: Math.round(p.energy), sp: p.sp,
      team: S.heroes.map(h => ({ charId: h.charId, hp: Math.round(h.hp), maxHp: h.maxHp, alive: h.alive, x: +h.x.toFixed(1), d: +h.d.toFixed(1) })),
      alive: S.enemies.length, by, nearest: S.enemies.length ? +Math.min(...S.enemies.map(e => Math.hypot(e.x - p.x, e.d - p.d))).toFixed(1) : null, broken, stunned,
      kills: S.kills, dealt: Math.round(S.dealt), taken: Math.round(S.taken), takenRing: Math.round(S.takenRing), takenBy: { normal: Math.round(S.takenBy.normal), elite: Math.round(S.takenBy.elite), boss: Math.round(S.takenBy.boss) }, pshots: S.pshots.length,
      boss: boss ? { hp: Math.round(boss.hp), maxHp: boss.maxHp, tough: Math.round(boss.tough), broken: boss.broken } : null,
      cd: { q: +p.cd.q.toFixed(1), w: +p.cd.w.toFixed(1), e: +p.cd.e.toFixed(1) },
    };
  };
})(globalThis.G = globalThis.G || {});
