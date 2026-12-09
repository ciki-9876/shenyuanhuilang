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
      energy: 0, sp: CFG.SP_MAX, spT: 0, charge: 0, charging: false, denied: false, fireT: 0, shotN: 0, reviveUsed: false, shield: 0, cdHasteT: 0, hasteT: 0, rmbBuffT: 0,
      atkBuff: 0, atkBuffT: 0, critBuff: 0, critBuffT: 0, elBuff: 0, elBuffT: 0, afterUlt: 0, afterUltT: 0, vuln: 0, vulnT: 0, slow: 0, slowT: 0, guard: 0, guardT: 0,
      cd: { q: 0, w: 0, e: 0 }, cdMax: { q: 1, w: 1, e: 1 }, skills: Object.assign({ lmb: 1, rmb: 1, q: 0, w: 0, e: 0 }, mem.skills),
      lmbHits: 0, queue: [], fields: [], castK: null, pdots: [],
      inp: { aim: null, move: { x: 0, d: 0 }, fire: false, alt: false, skills: [], ult: false, hold: {}, release: [] },
      ai: null,
    };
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
      kills: 0, dealt: 0, taken: 0, shots: 0, fx: [],
      eshots: [], zones: [], pshots: [],          // 敌人的弹道、延迟落点、角色的子弹
      hpScale: spec.hpScale || 1, hpScaleN: spec.hpScaleN || 1, atkScale: spec.atkScale || 1,      // 队伍越大，怪越硬、越痛（一个人时都是 1）
    };
    S.p = S.heroes[0];
    // AI 队友：每人一个机器人
    for (let i = 1; i < S.heroes.length; i++) S.heroes[i].ai = G.makeBot ? G.makeBot(CFG.TEAM_AI_SKILL, seed0 + i * 101) : null;
    if (spec.type === 'boss') { S.bossId = spawn(S, spec.boss, { x: 0, d: AR.D - 4 }).id; S.addsT = spec.addsEvery; S.fx.push({ type: 'boss', id: S.bossId }); }
    else {
      S.toSpawn = spec.count; S.elitesLeft = spec.elites || 0;
      if (S.elitesLeft) { spawn(S, 'brute', { d: AR.D - 3 }); S.elitesLeft--; }
    }
    return S;
  };

  /** 某个成员当前的有效面板（含临时增益 / 减益）。 */
  function pstats(p) {
    const st = p.st, dmg = Object.assign({}, st.dmg);
    if (p.elBuff) dmg[p.el] += p.elBuff;
    return { level: st.level, atk: st.atk * (1 + p.atkBuff), def: st.def, critRate: st.critRate + p.critBuff, critDmg: st.critDmg, breakEffect: st.breakEffect, ehr: st.ehr, eres: st.eres,
      dmg, allDmg: st.allDmg + p.afterUlt, spd: st.spd * (1 - p.slow) };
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
    h.hp -= amt; S.taken += amt;
    S.fx.push({ type: 'hurt', amount: amt, hero: h.id, self: true });
  }
  function gainEnergy(p, n) { p.energy = Math.min(p.st.energyMax, p.energy + n * p.st.err); }
  function heal(S, p, pct) {
    pct *= 1 - Math.min(0.9, p.st.m.healDown || 0);                 // 异变：治疗效果降低
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * pct));
    if (p.hp > before) S.fx.push({ type: 'heal', amount: p.hp - before, hero: p.id });
  }

  // ---------------------------------------------------------------- 敌人
  function spawn(S, type, opt) {
    opt = opt || {};
    const T = TYPES[type], L = S.spec.level;
    const hp = Math.round(CFG.HP1 * T.hp * ST.curve(CFG.CURVE_HP, L) * (T.tier === 'normal' ? S.hpScaleN : S.hpScale)), atk = CFG.ATK1 * T.atk * ST.curve(CFG.CURVE_ATK, L) * S.atkScale;
    // 弱点：从可操控角色使用的四个元素里抽 2 个（精英 / 首领 3 个）。弱点属性抗性 0%，其余 20%。
    const pool = G.PLAY_EL.slice(), weak = [];
    for (let i = 0; i < (T.tier === 'normal' ? 2 : 3); i++) weak.push(pool.splice(Math.floor(S.rnd() * pool.length), 1)[0]);
    const res = {};
    for (const e of G.EL_KEYS) res[e] = weak.includes(e) ? 0 : 0.2;
    const x0 = opt.x != null ? opt.x : S.rnd.range(-HW + 1.5, HW - 1.5);
    const e = {
      id: S.nextId++, type, tier: T.tier, name: T.name, level: L, x: x0, y: T.y, d: opt.d != null ? opt.d : S.rnd.range(AR.D - 5, AR.D - 1),
      hp, maxHp: hp, atk, def: Math.round((200 + 10 * L) * (T.defMul || 1)), spd: T.spd * (1 + 0.002 * S.depth), r: T.r, h: T.h, ph: S.rnd.range(0, 6.28), age: 0,
      tough: T.tough, tmax: T.tough, broken: false, stun: 0, stunMax: 0, frozen: false, slowT: 0, slow: 0, dots: [], vuln: 0, defShred: 0, defShredT: 0,
      weak, res, eres: T.tier === 'normal' ? 0 : T.tier === 'elite' ? 0.2 : 0.4, ehr: 0, critRate: 0, critDmg: 0, dmgRed: 0,
      flash: 0, wind: 0, atkT: T.atkEvery * 0.8, dead: false, walking: true, engaged: false, enraged: false, skillT: 8,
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
    // 粒子从身体中心炸开，数字锚在头顶上方（headLift 交给画面层）
    S.fx.push({ type: 'hit', id: e.id, amount, crit: o.crit, el: o.el, kind: o.kind, heavy: o.heavy, stop: o.crit ? o.stop : 0, src: o.src, sfx: o.sfx, x: e.x, y: e.y + e.h * 0.6, d: e.d, headLift: e.h * 0.4 + 0.25 });
    if (e.hp <= 0) kill(S, h, e, o.el, o.chain);
  }
  /** 结算一次攻击。o: { mult, el, kind, heavy, tough, stop, boost, vuln, canCrit, forceCrit, critAdd, critDmgAdd, chain } */
  function hit(S, h, e, o) {
    if (e.dead) return;
    const m = h.st.m;
    let boost = o.boost || 0;
    if (e.stun > 0) boost += m.vsStunned;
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
    if (e.id === S.bossId) S.bossId = 0;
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
      if (T.split) for (let i = 0; i < T.split.n; i++) spawn(S, T.split.type, { x: clampX(e.x + (i % 2 ? 0.9 : -0.9)), d: clampD(e.d + (i < 2 ? 0 : 0.9)) }).owner = e.id;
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
  }
  /** 控制（眩晕 / 冻结）。首领时长打四折。 */
  function cc(S, h, e, type, chance, dur) {
    if (e.dead) return;
    if (S.rnd() >= ST.debuffChance(chance, h.st.ehr, e.eres)) return;
    const d = dur * (1 + h.st.m.freezeDur) * (e.tier === 'boss' ? CFG.BOSS_CC : 1);
    if (d > e.stun) { e.stun = d; e.stunMax = d; e.frozen = type === 'freeze'; }
    e.wind = 0;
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
  function fireBasic(S, h, dir, aim, target) {
    const C = G.CHARS[h.charId], m = h.st.m, B = C.basic;
    S.shots++;
    if (m.lmbFizzle > 0 && S.rnd() < m.lmbFizzle) { S.fx.push({ type: 'fizzle', hero: h.id }); return; }      // 异变·不稳：哑火
    h.shotN++; h.lmbHits++;
    selfHurt(S, h, ((m.lmbHpCost || 0) + (m.castHpCost || 0)) * 0.3);
    const nth = m.lmbNth > 0 && h.lmbHits % Math.round(m.lmbNth) === 0;      // 碎冰棱：每第 N 发
    let mult = B.mult * lvl(h, 'lmb') * (1 + m.lmbDmg) * (h.rmbBuffT > 0 ? 1 + m.rmbToLmb : 1);
    if (m.basicExtraMult && h.shotN % 5 === 0) mult *= 1 + m.basicExtraMult;
    if (nth) mult *= 1 + m.lmbNthMult;
    const tough = B.tough * (1 + m.lmbTough), fan = Math.round(m.lmbFan + m.lmbCount), range = CFG.BASIC_RANGE * (1 + m.lmbRange);
    // 疾风连矢 / 增殖：向两侧多射几支
    for (let b = 0; b <= fan; b++) {
      const r = b === 0 ? dir : rot(dir, (b % 2 ? 1 : -1) * Math.ceil(b / 2) * 0.13);
      S.pshots.push({ h, el: h.el, x: h.x, d: h.d, y: 1.15, vx: r.x * CFG.BASIC_SPEED, vd: r.d * CFG.BASIC_SPEED, r: 0.35, life: range / CFG.BASIC_SPEED, targetId: b === 0 && target ? target.id : 0, mult, tough, nth, done: [] });
      S.fx.push({ type: 'shot', heavy: false, hero: h.id });
    }
    if (m.lmbCdr > 0 && h.lmbHits % 12 === 0) for (const k of 'qwe') h.cd[k] = Math.max(0, h.cd[k] - m.lmbCdr);     // 回响
    if (m.lmbTwin > 0 && S.rnd() < m.lmbTwin) h.fireT = Math.min(h.fireT, 0.03);                                     // 双生：立刻补一发
    if (m.autoChain > 0 && h.lmbHits % Math.round(m.autoChain) === 0 && h.skills.e > 0) cast(S, h, 'e', dir, aim, true, true);   // 过载：自动触发一次连锁闪电，不进冷却
  }
  /** 一颗子弹碰到一只怪：结算伤害和轻击的各种附加效果。 */
  function basicHit(S, s, e) {
    const h = s.h, m = h.st.m, C = G.CHARS[h.charId], B = C.basic, el = h.el;
    if (m.basicCritVsCc && e.stun > 0) { h.critBuff = Math.max(h.critBuff, m.basicCritVsCc); h.critBuffT = 2; }
    hit(S, h, e, { mult: s.mult, el, kind: 'hit', tough: s.tough, stop: CFG.STOP_BOLT, src: 'basic', boost: e.tier !== 'normal' ? m.lmbElite : 0 });
    gainEnergy(h, CFG.ENERGY.basic + m.lmbEnergy);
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
  function fireSkill(S, h, dir, c) {
    const p = h, C = G.CHARS[h.charId], m = p.st.m, K = C.skill, el = h.el;
    S.shots++;
    selfHurt(S, h, (m.rmbHpCost || 0) + (m.castHpCost || 0));
    const full = c >= 1, thunder = full ? Math.round(m.rmbThunder) : 0;
    const beams = 1 + (full ? Math.round(m.skillBeams + m.rmbCount) : 0);
    const mult = (K.mult[0] + (K.mult[1] - K.mult[0]) * c) * lvl(p, 'rmb') * (1 + m.skillDmg + m.rmbDmg);
    const tough = (K.tough[0] + (K.tough[1] - K.tough[0]) * c) * (1 + m.rmbTough);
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
    const el = h.el;
    let n = 0;
    if (isUlt) {
      if (!free) p.energy = 0;
      if (m.vulnAfterUlt) { p.vuln = Math.max(p.vuln, m.vulnAfterUlt); p.vulnT = 8; }                 // 异变·时蚀
      selfHurt(S, p, (m.rHpCost || 0) + (m.castHpCost || 0));
      if (m.cdHaste) p.cdHasteT = 6;                                                               // 万雷：冷却流逝翻倍
      if (m.ultFreezeAll) for (const e of S.enemies) if (!e.dead) cc(S, h, e, 'freeze', 1, m.ultFreezeAll);   // 绝对零度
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
    }
    h.castK = null;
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
        continue;
      }
      for (const e of S.enemies) {
        if (e.dead || (e.x - q.x) ** 2 + (e.d - q.d) ** 2 > (q.r + e.r) ** 2) continue;
        n++;
        hit(S, h, e, { mult: q.mult, el: q.el, kind: 'tick', tough: q.tough, stop: CFG.STOP_SKILL, src: q.isUlt ? 'ult' : 'skill', sfx: q.K.fx, boost: q.isUlt && e.tier !== 'normal' ? m.ultElite : 0 });
        if (e.dead) { if (q.isUlt && m.ultKill) heal(S, h, m.ultKill); continue; }                        // 汲取
        const ufx = q.isUlt ? m.ultFx : 0;
        if (q.K.cc) cc(S, h, e, q.K.cc.type, q.K.cc.chance + ufx, q.K.cc.dur * (1 + ufx));
        if (q.K.dot) applyDot(S, h, e, EL[q.el].dot, q.K.dot + ufx);
        if (q.isUlt && q.main && m.ultDetonate > 0) for (const d of e.dots.slice()) {                                  // 焚世：引爆灼烧
          const dmg = ST.dotDamage(pstats(h), e, d.type, d.stacks, m.dotDmg) * m.ultDetonate;
          e.hp -= dmg; S.dealt += dmg;
          S.fx.push({ type: 'dot', id: e.id, amount: dmg, el: G.DOT[d.type].el, x: e.x, y: e.y + e.h * 0.7, d: e.d, headLift: e.h * 0.3 + 0.25 });
          if (e.hp <= 0) { kill(S, h, e, q.el, false); break; }
        }
        if (e.dead) continue;
      }
      S.fx.push({ type: 'boom', x: q.x, d: q.d, r: q.r, el: q.el, n });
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
  /** 这一波会刷出哪些怪、按什么顺序（波次模拟用）。和真实刷怪走同一段 director 逻辑，所以预览和实际一致。 */
  G.planWave = function (spec, seed) {
    const out = [];
    if (spec.list) { for (const [type, n] of spec.list) for (let i = 0; i < n; i++) out.push(TYPES[type].pack ? TYPES[type].pack[0] : type); return out; }      // 自定义波次
    const S = { spec, depth: spec.depth || 0, rnd: U.rng(seed == null ? 1 : seed), enemies: [], nextId: 1, toSpawn: 0, elitesLeft: 0, spawnT: 0.5, addsT: 0, bossId: 0, fx: [], hpScale: 1, hpScaleN: 1, atkScale: 1 };
    if (spec.type === 'boss') { out.push(spec.boss); const add = TYPES[spec.boss].add || 'bt_baby'; out.push(add, add); return out; }
    S.toSpawn = spec.count; S.elitesLeft = spec.elites || 0;
    for (let guard = 0; S.toSpawn > 0 && guard < 400; guard++) {
      director(S, 0.5);
      for (const e of S.enemies) out.push(e.type);
      S.enemies.length = 0; S.fx.length = 0;
    }
    return out;
  };
  function director(S, dt) {
    const sp = S.spec;
    if (sp.type === 'boss') {
      const boss = S.enemies.find(e => e.id === S.bossId);
      if (!boss) { for (const e of S.enemies) kill(S, null, e, 'phys', true); return; }   // 首领倒下，残余敌人一起消散
      S.addsT -= dt;
      if (S.addsT <= 0 && S.enemies.length < 10 + 2 * (S.heroes.length - 1)) {
        S.addsT = sp.addsEvery;
        for (let i = 0; i < sp.adds; i++) spawn(S, TYPES[boss.type].add || 'bat', { x: U.clamp(boss.x + (i ? 2.6 : -2.6), -HW + 1, HW - 1), d: Math.min(AR.D - 1, boss.d + 2 + i) });
      }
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
    S.spawnT -= dt;
    if (S.spawnT > 0 || S.toSpawn <= 0) return;
    S.spawnT += sp.interval * (S.depth < 15 ? 1.25 : 1);      // 第一幕刷得慢一点
    if (S.enemies.length >= sp.cap) return;
    if (S.elitesLeft > 0 && (S.toSpawn % 4 === 3 || S.toSpawn === 1)) { spawn(S, 'brute', { d: AR.D - 3 }); S.elitesLeft--; }
    else { const type = S.rnd.weighted(mixFor(S)), pack = TYPES[type].pack; if (pack) for (let i = 0; i < pack[1]; i++) spawn(S, pack[0]); else spawn(S, type); }      // 蝙蝠群：一次刷 5 只幼崽
    S.toSpawn--;
  }

  // ---------------------------------------------------------------- 敌人行动（打离它最近的人）
  /** 离 (x, d) 最近的还站着的队员；都倒下了就返回队长（战斗此时已经结束）。 */
  function nearestHero(S, x, d) {
    let best = null, bd = 1e9;
    for (const h of S.heroes) { if (!h.alive) continue; const dd = (h.x - x) ** 2 + (h.d - d) ** 2; if (dd < bd) { bd = dd; best = h; } }
    return best || S.p;
  }
  /** 敌人打到某个人身上。k 是这一下的倍率；不传就用怪物自身的 atk（落点和爆炸传的是等级基础攻击的倍率）。 */
  function hurt(S, h, e, T, k) {
    if (S.over || !h.alive) return;
    const st = h.st, m = st.m, H = T.onHit;
    // 敌人打玩家：同样走防御倍率、易伤、伤害减免
    // 落点 / 爆炸（传了 k）：等级基础攻击 × k；普通出手（没传 k）：怪物自身的攻击 × atk 倍率
    const atk = (k != null ? CFG.ATK1 * ST.curve(CFG.CURVE_ATK, e.level) : e.atk) * (e.buff || 1);
    const r = ST.damage({ level: e.level, atk, critRate: 0, critDmg: 0, dmg: null, allDmg: 0 },
      { def: st.def, res: null, vuln: h.vuln + (st.m.dmgTaken || 0), dmgRed: st.dmgRed + h.guard, tough: false }, { mult: k != null ? k : T.atk, el: T.el, canCrit: false, rnd: S.rnd });
    let amt = r.amount;
    if (H && H.lifesteal && !e.dead) e.hp = Math.min(e.maxHp, e.hp + amt * H.lifesteal);          // 吸血
    if (h.shield > 0) { const a = Math.min(h.shield, amt); h.shield -= a; amt -= a; S.fx.push({ type: 'shield', amount: a, hero: h.id }); }   // 霜甲：护盾先挡
    h.hp -= amt; S.taken += amt;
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
          for (let i = 0; i < T.spawn.n && mine + i < T.spawn.max; i++) spawn(S, T.spawn.type, { x: clampX(e.x + (i % 2 ? 1.3 : -1.3)), d: clampD(e.d + 0.9) }).owner = e.id;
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
        if (!e.enraged && e.hp < e.maxHp * 0.5) { e.enraged = true; e.atk *= 1.25; S.fx.push({ type: 'enrage', id: e.id, name: e.name }); }
        e.skillT -= dt;
        if (e.skillT <= 0) {
          if (T.skill === 'summon') {
            e.skillT = 12;
            if (S.enemies.length < 10 + 2 * (S.heroes.length - 1)) for (let i = 0; i < 2; i++) spawn(S, T.add, { x: U.clamp(e.x + (i ? 2.6 : -2.6), -HW + 1, HW - 1), d: Math.min(AR.D - 1, e.d + 2 + i) });
          } else if (T.skill === 'curse') {
            e.skillT = 10;
            if (S.rnd() < ST.debuffChance(1, e.ehr, p.st.eres)) { p.vuln = 0.15; p.vulnT = 6; S.fx.push({ type: 'debuff', hero: p.id, name: '熔火诅咒', desc: '受到伤害提高 15%' }); }
          }
        }
      }
    }
    // 互相挤开（按半径做圆与圆的推挤；首领推不动）
    const A = S.enemies;
    for (let i = 0; i < A.length; i++) {
      for (let j = i + 1; j < A.length; j++) {
        const a = A[i], b = A[j], dx = a.x - b.x, dd = a.d - b.d, min = (a.r + b.r) * 0.9, d2 = dx * dx + dd * dd;
        if (d2 >= min * min) continue;
        const L = Math.sqrt(d2) || 0.01, push = (min - L) * Math.min(1, dt * 8), ux = dx / L, ud = dd / L;
        const wa = a.tier === 'boss' ? 0 : b.tier === 'boss' ? 2 : 1, wb = b.tier === 'boss' ? 0 : a.tier === 'boss' ? 2 : 1;
        a.x += ux * push * wa; a.d += ud * push * wa; b.x -= ux * push * wb; b.d -= ud * push * wb;
      }
    }
    for (const e of A) { e.x = clampX(e.x); e.d = clampD(e.d); }
    if (S.enemies.some(e => e.dead)) S.enemies = S.enemies.filter(e => !e.dead);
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
      let cur = null, bd = 1e9;
      for (const e of S.enemies) {
        if (e.dead || Math.hypot(e.x - px, e.d - pd) - e.r > sh.range) continue;
        const ad = Math.hypot(e.x - aim.x, e.d - aim.d);
        if (ad <= e.r + CFG.PICK_R + 0.6 && ad < bd) { bd = ad; cur = e; }
      }
      if (!cur) cur = inLine(S, px, pd, dir.x, dir.d, sh.range, 0.8)[0] || null;
      const jumps = (K.jumps + m.eJumps + Math.round(m.eCount)) * (m.eDouble > 0 ? 2 : 1), radius = K.radius * (1 + m.eRange);
      for (let j = 0; j < jumps && cur; j++) {
        list.push(cur);
        let next = null, nd = radius * radius;
        for (const e of S.enemies) { if (e.dead || list.includes(e)) continue; const d2 = (e.x - cur.x) ** 2 + (e.d - cur.d) ** 2; if (d2 < nd) { nd = d2; next = e; } }
        cur = next;
      }
    } else {
      // 陨星 / 吸附 / 弹幕：落在准星处；离角色超过施法距离就夹到最大距离
      sh.range = K.cast || 16;
      let ax = aim.x - px, ad = aim.d - pd; const L = Math.hypot(ax, ad);
      if (L > sh.range) { ax *= sh.range / L; ad *= sh.range / L; }
      sh.x = clampX(px + ax); sh.d = clampD(pd + ad);
      sh.r = K.fx === 'volley' ? (K.area || 6) * (1 + m.eRange) : K.radius * (1 + (isUlt ? m.ultRadius : m.wRange));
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
      if (d.tick <= 0) { d.tick += 1; const amt = Math.round(p.maxHp * d.pct); p.hp -= amt; S.taken += amt; S.fx.push({ type: 'hurt', amount: amt, hero: p.id, dot: true }); down(S, p); if (S.over || !p.alive) return; }
      if (d.t <= 0) p.pdots.splice(i, 1);
    }
    // 移动（WASD）：在战场范围内自由走
    const mv = inp.move;
    if (mv && (mv.x || mv.d)) {
      const L = Math.hypot(mv.x, mv.d) || 1, v = CFG.PLAYER_MV * dt * (1 - Math.min(0.6, p.slow));      // 被缚灵缠住会走得更慢
      p.x = U.clamp(p.x + mv.x / L * v, -HW + p.r, HW - p.r);
      p.d = U.clamp(p.d + mv.d / L * v, p.r, AR.D - p.r);
      p.moving = true; p.vx = mv.x / L * CFG.PLAYER_MV * (1 - Math.min(0.6, p.slow)); p.vd = mv.d / L * CFG.PLAYER_MV * (1 - Math.min(0.6, p.slow));
    } else { p.moving = false; p.vx = p.vd = 0; }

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
      const haste = (target && target.stun > 0 ? m.lmbHasteVsCc : 0) + (p.hasteT > 0 ? m.hasteAfterSkill : 0);
      p.fireT = C.basic.every * Math.max(0.3, 1 - m.lmbCd) * Math.max(0.3, 1 - haste) / (1 + m.basicRate);
      fireBasic(S, p, dir, tp, target);
    }

    // 重击：按住蓄力，松手释放；没有技力时按不下去
    if (inp.alt) {
      if (p.sp >= 1 + (m.rmbSpCost || 0) || p.charging) { p.charging = true; p.charge = Math.min(1, p.charge + dt / CFG.SKILL_CHARGE * (1 + m.skillCharge) / Math.max(0.3, 1 - m.rmbCd) * (target && target.dots.length ? 1 + m.rmbHasteVsDot : 1)); }
      else if (!p.denied) { p.denied = true; if (p.isLeader) S.fx.push({ type: 'deny', k: 'skill' }); }
    } else {
      p.denied = false;
      if (p.charging) { if (p.sp >= 1) { p.sp -= 1 + (m.rmbSpCost || 0); fireSkill(S, p, dir, p.charge); } p.charging = false; p.charge = 0; }      // 异变·献祭：多耗技力
    }
    if (inp.ult) cast(S, p, 'r', dir, tp);
    // 未解锁（0 级）的法术按了没反应
    if (inp.skills) for (const k of inp.skills) { if (!(p.skills[k] > 0)) { if (p.isLeader) S.fx.push({ type: 'deny', k }); continue; } cast(S, p, k, dir, tp); }
    // 按住技能键时预览作用范围（地面指示器 + 被覆盖的敌人高亮），松手才释放
    if (inp.release) for (const k of inp.release) { if (k === 'r' || p.skills[k] > 0) cast(S, p, k, dir, tp); }
    if (p.isLeader) {
      const hk = inp.hold ? Object.keys(inp.hold).find(k => inp.hold[k]) : null;
      const shape = p.charging ? beamShape(S, p, dir, p.charge) : (hk && (hk === 'r' || p.skills[hk] > 0) ? areaOf(S, p, hk, dir, tp).sh : null);
      S.aimShape = shape;                                         // 指示器几何（画面层画地面范围用）
      S.preview = shape ? shape.hits : null;                      // 被覆盖的敌人（画面层高亮用）
      S.aimKey = shape ? (p.charging ? 'rmb' : hk) : null;        // 正在预览哪个技能（界面用来点亮图标）
    }
    // 重复施放队列（双生、多波、持续弹幕）
    if (p.queue.length) {
      const keep = [];
      for (const q of p.queue) { if (S.t < q.t) { keep.push(q); continue; } if (q.k === 'rmb') fireSkill(S, p, dir, q.charge); else cast(S, p, q.k, dir, tp, q.again, q.free); }
      p.queue = keep;
    }
    // 持续区域（雷暴领域 / 极寒光环 / 龙卷）：每 0.5 秒跳一次
    if (p.fields.length) {
      const keep = [];
      for (const f of p.fields) {
        if (S.t - f.t0 > f.dur) continue;
        keep.push(f);
        f.tick -= dt;
        if (f.tick > 0) continue;
        f.tick += 0.5;
        for (const e of f.circle ? inCircle(S, f.x, f.d, f.r) : inCone(S, f.x, f.d, f.dx, f.dd, f.range, f.half)) {
          hit(S, p, e, { mult: f.mult, el: f.el, kind: 'tick', tough: f.tough, stop: 0, src: 'skill', sfx: 'sweep' });
          if (e.dead) continue;
          e.slow = Math.max(e.slow, f.slow); e.slowT = 0.8;
          if (f.knock) knock(S, p, e, f.knock);
        }
        S.fx.push({ type: 'field', hero: p.id, x: f.x, d: f.d, range: f.circle ? f.r : f.range, half: f.half, dx: f.dx, dd: f.dd, circle: !!f.circle, el: f.el });
      }
      p.fields = keep;
    }
  }

  /** 推进一帧。inp 是队长（玩家）的输入；AI 队友用各自的机器人。dt 是扣掉顿帧后的模拟时间。 */
  G.step = function (S, inp, dt) {
    if (S.over || dt <= 0) return;
    S.t += dt;
    for (const h of S.heroes) {
      if (!h.alive) continue;
      const o = h.isLeader ? (inp || h.inp) : h.inp;
      if (h.ai) h.ai(S, o, h);
      heroStep(S, h, o, dt);
      if (S.over) return;
    }
    pending(S, dt);
    zones(S);
    eshots(S, dt);
    pshots(S, dt);
    if (!S.room) director(S, dt);                                 // 事件房 / 商店房没有敌人
    enemies(S, dt);
    if (S.room && S.room.tick) S.room.tick(S, dt);          // 事件房 / 商店房的机关（木桩、陷阱等）
    // 清场判定：最后一只怪倒下后，要等它的延迟爆炸（爆骨者等）结算完才算赢
    if (!S.room && !S.over && S.enemies.length === 0 && S.toSpawn <= 0 && !S.zones.length && (S.spec.type !== 'boss' || S.bossId === 0)) { S.won = true; S.over = true; S.fx.push({ type: 'clear' }); }
  };

  /** 调试 / 测试用：当前局面的摘要。 */
  G.snapshot = function (S) {
    const by = {};
    let broken = 0, stunned = 0;
    for (const e of S.enemies) { by[e.type] = (by[e.type] || 0) + 1; if (e.broken) broken++; if (e.stun > 0) stunned++; }
    const boss = S.bossId ? S.enemies.find(e => e.id === S.bossId) : null, p = S.p;
    return {
      t: +S.t.toFixed(2), over: S.over, won: S.won, hp: p.hp, maxHp: p.maxHp, energy: Math.round(p.energy), sp: p.sp,
      team: S.heroes.map(h => ({ charId: h.charId, hp: Math.round(h.hp), maxHp: h.maxHp, alive: h.alive, x: +h.x.toFixed(1), d: +h.d.toFixed(1) })),
      alive: S.enemies.length, by, nearest: S.enemies.length ? +Math.min(...S.enemies.map(e => Math.hypot(e.x - p.x, e.d - p.d))).toFixed(1) : null, broken, stunned,
      kills: S.kills, dealt: Math.round(S.dealt), taken: Math.round(S.taken), pshots: S.pshots.length,
      boss: boss ? { hp: Math.round(boss.hp), maxHp: boss.maxHp, tough: Math.round(boss.tough), broken: boss.broken } : null,
      cd: { q: +p.cd.q.toFixed(1), w: +p.cd.w.toFixed(1), e: +p.cd.e.toFixed(1) },
    };
  };
})(globalThis.G = globalThis.G || {});
