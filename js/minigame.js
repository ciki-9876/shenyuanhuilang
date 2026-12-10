/* 深渊回廊 — 房间玩法：事件房（木桩试炼 / 陷阱躲避 / 解密）和安全屋。纯逻辑，不依赖 three.js 和 DOM。
 * 房间复用战斗状态（成员、子弹、输入），只是没有敌人：S.room 描述这个房间里有什么、怎么结算。 */
(function (G) {
  'use strict';
  const U = G.U, CFG = G.CFG, AR = CFG.ARENA, HW = AR.W / 2;
  const clampX = x => U.clamp(x, -HW + 1, HW - 1), clampD = d => U.clamp(d, 1, AR.D - 1);

  function prop(R, type, x, d, r, extra) {
    const p = Object.assign({ id: 'p' + (R.props.length + 1), type, x, d, r, h: type === 'stall' ? 2.6 : 1.9, y: 0, hitT: 0, ph: R.rnd() * 6.283, vt: 0, vx: 0, vd: 0 }, extra || {});
    R.props.push(p);
    return p;
  }
  function gain(S, x, y, d, text, color) { S.fx.push({ type: 'gain', x, y, d, text, color }); }

  /** 开一个房间。kind: 'dummy' 木桩试炼 | 'trap' 陷阱躲避 | 'puzzle' 解密 | 'safe' 安全屋。opt: { seed, act, variant, stalls, npc }。 */
  G.createRoom = function (run, kind, opt) {
    opt = opt || {};
    const seed = opt.seed || 1;
    const S = G.createBattle(run, { type: 'room', level: 1, depth: 0, count: 0, interval: 1, cap: 0 }, seed);
    const R = { kind, t: 0, dur: 0, over: false, props: [], res: null, act: opt.act || 0, rnd: U.rng(seed * 7 + 3) };
    S.room = R;
    G.Run.members(run).forEach((m, i) => { S.heroes[i].hp = m.hp; });      // 异变·贪婪的「进战斗房掉血」不算在事件房 / 安全屋头上
    for (const h of S.heroes) {
      h.stat = { hits: 0, pts: 0, gold: 0, soul: 0, frag: 0, bad: 0, hpLoss: 0, time: 0, pend: 0, fltT: -1 };
      if (!h.isLeader) h.ai = roomAI;                  // AI 队友在房间里也自己玩
    }
    if (kind === 'dummy') {
      R.dur = CFG.DUMMY_TIME;
      R.dummy = prop(R, 'dummy', 0, 16, 0.9);
      R.decoys = [];
      for (let i = 0; i < CFG.DUMMY_DECOYS; i++) R.decoys.push(prop(R, 'decoy', R.rnd.range(-HW + 3, HW - 3), R.rnd.range(6, AR.D - 4), 0.55));
      R.tick = tickDummy;
    } else if (kind === 'trap') {
      R.variant = opt.variant || G.TRAPS.pick(R); R.dur = CFG.TRAP_TIME; R.tick = G.TRAPS.tick;
      G.TRAPS.start(S); G.TRAPS[R.variant].init(S, R);
    } else if (kind === 'puzzle') {
      R.variant = opt.variant || G.PUZZLES.pick(R); R.dur = CFG.PUZ_TIME; R.tick = G.PUZZLES.tick;
      G.PUZZLES.start(S);
    } else if (kind === 'safe') {                      // 安全屋：货架 + 奇遇对象 + 通往下一间房的传送门
      R.stalls = opt.stalls; R.npcDone = false; R.enc = opt.npc || null;
      R.stalls.forEach((st, i) => { st.i = i; st.x = i ? 7 : -7; st.d = 15; st.taken = {}; prop(R, 'stall', st.x, st.d, 1.6, { stall: i, kind: st.type }); });
      if (opt.npc && opt.npc !== 'black' && opt.npc !== 'fortune') { R.ev = G.EVENTS.find(e => e.id === opt.npc); R.npc = prop(R, 'npc', 7, 12.5, 0.7, { ev: opt.npc }); }      // 黑市 / 福星是摊位，没有站着说话的 NPC
      R.portals = (opt.portals || []).map((nd, i, a) => prop(R, 'portal', (i - (a.length - 1) / 2) * 7.2, 24, 1.5, { nodeId: nd.id, nodeType: nd.type, peeking: opt.peek ? opt.peek[nd.id] : null }));
    } else if (kind === 'chest') {                     // 宝箱房：走到宝箱旁按空格开箱，再从传送门回安全屋
      R.chest = prop(R, 'chest', 0, 17, 1.1, { opened: false });
      R.exit = prop(R, 'portal', 0, 24, 1.5, { nodeId: '', nodeType: 'safe' });
    } else if (kind === 'rest') {                      // 休整房：篝火旁按空格，再从传送门回安全屋
      R.fire = prop(R, 'campfire', 0, 17, 1.2);
      R.exit = prop(R, 'portal', 0, 24, 1.5, { nodeId: '', nodeType: 'safe' });
    }
    return S;
  };

  /** 队长身边可以互动的东西（摊位、奇遇 NPC、出口）：3 米内最近的一个，没有返回 null。 */
  G.roomInteract = function (S) {
    const R = S.room, p = S.p;
    if (!R || R.over) return null;
    let best = null, bd = 3.2;
    for (const q of R.props) { if (q.type !== 'npc' && q.type !== 'stall' && q.type !== 'exit' && q.type !== 'chest' && q.type !== 'campfire') continue; const dd = Math.hypot(q.x - p.x, q.d - p.d); if (dd < bd) { bd = dd; best = q; } }
    return best;
  };

  /** 准星落在木桩 / 小可爱身上（留一点余量）就对准它；否则返回 null。 */
  G.roomPick = function (S, aim) {
    const R = S.room;
    if (!R || !aim || !R.props) return null;
    let best = null, bd = 1e9;
    for (const q of R.props) { if (q.type !== 'dummy' && q.type !== 'decoy') continue; const dd = Math.hypot(q.x - aim.x, q.d - aim.d); if (dd < q.r + 0.7 && dd < bd) { bd = dd; best = q; } }
    return best;
  };

  // ---------------------------------------------------------------- 木桩试炼
  function tickDummy(S, dt) {
    const R = S.room, d = R.dummy;
    R.t += dt;
    // 木桩：时快时慢、满屏乱跑，撞到边界反弹
    d.vt -= dt;
    if (d.vt <= 0) { d.vt = 0.5 + R.rnd() * 1.2; const sp = 2 + R.rnd() * 9, a = R.rnd() * 6.283; d.vx = Math.cos(a) * sp; d.vd = Math.sin(a) * sp; }
    d.x += d.vx * dt; d.d += d.vd * dt;
    if (d.x < -HW + 2 || d.x > HW - 2) { d.vx = -d.vx; d.x = U.clamp(d.x, -HW + 2, HW - 2); }
    if (d.d < 4 || d.d > AR.D - 3) { d.vd = -d.vd; d.d = U.clamp(d.d, 4, AR.D - 3); }
    d.hitT = Math.max(0, d.hitT - dt);
    d.ph += dt * 9;
    // 小可爱：慢慢飘
    for (const c of R.decoys) { c.ph += dt; c.x = clampX(c.x + Math.cos(c.ph * 0.9 + c.id.length) * 1.6 * dt); c.d = clampD(c.d + Math.sin(c.ph * 1.3 + c.id.length) * 1.6 * dt); }
    // 子弹打到木桩 / 小可爱：按这一帧走过的线段找最先碰到的那一个（子弹很快，只看落点会穿过去）
    for (const s of S.pshots) {
      const L = Math.hypot(s.vx, s.vd) || 1, ux = s.vx / L, ud = s.vd / L, len = L * dt;
      let best = null, bt = 1e9;
      for (const q of R.props) {
        if (s.done.includes(q.id)) continue;
        const cx = q.x - s.x, cd = q.d - s.d, t = Math.max(0, Math.min(len, cx * ux + cd * ud));
        if (Math.hypot(cx - ux * t, cd - ud * t) <= s.r + q.r && t < bt) { bt = t; best = q; }
      }
      if (!best) continue;
      s.done.push(best.id); s.life = 0;                          // 一颗子弹只打一个
      if (best === d) hitDummy(S, s); else hitDecoy(S, s, best);
    }
    // 近战挥击：扇形够得着木桩 / 小可爱就算命中（一次挥击只打最近的一个）
    for (const w of S.swings) {
      let best = null, bd = 1e9;
      for (const q of R.props) {
        const cx = q.x - w.x, cd = q.d - w.d, L = Math.hypot(cx, cd);
        if (L - q.r > w.range) continue;
        if (L > q.r + 0.6) { const c = (cx * w.dx + cd * w.dd) / L, slack = Math.asin(Math.min(1, q.r / L)); if (c < Math.cos(Math.min(Math.PI, w.half + slack))) continue; }
        if (L < bd) { bd = L; best = q; }
      }
      if (!best) continue;
      if (best === d) hitDummy(S, { h: w.h, heavy: w.heavy }); else hitDecoy(S, { h: w.h }, best);
    }
    for (const h of S.heroes) if (h.alive) h.stat.time = R.t;
    if (R.t >= R.dur) endDummy(S);
  }
  function hitDummy(S, s) {
    const R = S.room, h = s.h, st = h.stat, k = 1 + 0.6 * R.act, B = G.CHARS[h.charId].basic;
    let w = B.every / CFG.DUMMY_REF;                            // 出手越快的角色单发越不值钱：按「标准命中」折算
    if (B.kind === 'melee') w *= CFG.DUMMY_MELEE_BONUS * (s.heavy ? 1.5 : 1);      // 近战补偿：得贴上去打、还会被小可爱挡住，强化一击再算半次
    st.hits++; st.pts += w; st.gold += CFG.DUMMY_GOLD * k * w; st.soul += CFG.DUMMY_SOUL * w;
    const frag = Math.floor(st.pts / CFG.DUMMY_FRAG_EVERY) > st.frag;
    if (frag) st.frag++;
    R.dummy.hitT = 0.18;
    // 飘字：出手快的角色一秒十几发，每发都飘会糊成一片——攒着，每 0.45 秒飘一次；掉碎片时立刻飘
    st.pend += Math.max(1, Math.round(CFG.DUMMY_GOLD * k * w));
    if (frag || R.t - st.fltT >= 0.45) {
      gain(S, R.dummy.x + (R.rnd() - 0.5) * 1.6, 2.4, R.dummy.d + (R.rnd() - 0.5) * 1.2, '+' + st.pend + ' 金币' + (frag ? '  +碎片' : ''), '#ffd76a');
      st.pend = 0; st.fltT = R.t;
    }
  }
  function hitDecoy(S, s, c) {
    const R = S.room, h = s.h, st = h.stat, amt = Math.round(h.maxHp * CFG.DECOY_HP);
    st.bad++; st.gold = Math.max(0, st.gold - CFG.DECOY_GOLD); st.hpLoss += amt;
    h.hp = Math.max(1, h.hp - amt);
    gain(S, c.x, 1.7, c.d, '打中小可爱  −' + CFG.DECOY_GOLD + ' 金币  −' + amt + ' 生命', '#ff6b7c');
    c.x = R.rnd.range(-HW + 3, HW - 3); c.d = R.rnd.range(6, AR.D - 4);       // 换个位置再出现
  }
  function endDummy(S) {
    const R = S.room;
    R.res = { kind: 'dummy', gold: 0, members: [] };
    for (const h of S.heroes) {
      const st = h.stat, tier = st.frag >= CFG.DUMMY_FRAG_TIER2 ? 2 : st.frag >= CFG.DUMMY_FRAG_TIER1 ? 1 : 0, gold = Math.round(st.gold);
      R.res.gold += gold;
      R.res.members.push({ charId: h.charId, hits: st.hits, gold, soul: Math.round(st.soul) + CFG.DUMMY_BASE_SOUL, frag: st.frag, bad: st.bad, hpLoss: st.hpLoss, hp: Math.round(h.hp), tier });
    }
    R.over = true;
  }

  /** 限时玩法结束后把结果写回这一局：符石、金币、生命，以及攒够碎片换来的三选一。返回 [{ m, tier }]。 */
  G.roomApply = function (run, S) {
    const R = S.room, mems = G.Run.members(run), out = [];
    if (!R.res) return out;
    R.res.members.forEach((r, i) => {
      const m = mems[i];
      m.soul += Math.round(r.soul * (1 + (m.st.m.soulMul || 0)));
      m.hp = Math.max(1, r.hp);
      if (r.tier > 0) out.push({ type: 'item', m, tier: r.tier });
    });
    if (R.res.gold) run.gold += Math.round(R.res.gold * (1 + (run.st.m.goldMul || 0)));
    return out;
  };
  /** 无头模拟用：让机器人替队长把一个限时房间玩完，返回房间状态。 */
  G.roomSim = function (run, kind, seed, opt) {
    const S = G.createRoom(run, kind, Object.assign({ seed, act: run.act }, opt || {}));
    S.heroes[0].ai = roomAI;
    const inp = { aim: null, aimId: 0, move: null, fire: false, alt: false, skills: [], ult: false, hold: {}, release: [] };
    for (let t = 0; t < 120 && !S.room.over; t += 1 / 60) { S.heroes[0].ai(S, inp, S.heroes[0]); G.step(S, inp, 1 / 60); S.fx.length = 0; }
    return S;
  };

  // ---------------------------------------------------------------- AI 队友在房间里怎么玩
  G.roomBot = roomAI;
  function roomAI(S, o, h) {
    const R = S.room, p = h;
    o.fire = false; o.alt = false; o.ult = false; o.skills.length = 0; o.move = null; o.aim = { x: p.x, d: p.d + 3 };
    if (R.kind === 'dummy') {
      const d = R.dummy, dx = d.x - p.x, dd = d.d - p.d, L = Math.hypot(dx, dd) || 1, B = G.CHARS[p.charId].basic;
      o.aim = { x: d.x + (R.rnd() - 0.5) * 0.6, d: d.d + (R.rnd() - 0.5) * 0.6 };
      o.fire = true;
      if (B.kind === 'melee') {
        // 近战：走到木桩跟前再挥；小可爱站在挥击范围里就停手
        const reach = B.range * 0.7 + d.r;
        if (L > reach) o.move = { x: dx / L, d: dd / L };
        else if (L < d.r + p.r + 0.25) o.move = { x: -dx / L, d: -dd / L };
        for (const c of R.decoys) {
          const cx = c.x - p.x, cd = c.d - p.d, cl = Math.hypot(cx, cd);
          if (cl - c.r < B.range && cl > 0.01 && (cx * dx + cd * dd) / (cl * L) > 0.5) { o.fire = false; break; }
        }
      } else {
        for (const c of R.decoys) {                                // 弹道上站着小可爱就不开火
          const cx = c.x - p.x, cd = c.d - p.d, t = (cx * dx + cd * dd) / L;
          if (t > 0 && t < L + 1 && Math.hypot(cx - dx / L * t, cd - dd / L * t) < c.r + 1) { o.fire = false; break; }
        }
        // 每个人从自己的方向绕着木桩走位（离 8 米左右），既不会扎堆挡住彼此的弹道，也不会一起被小可爱挡枪
        const ang = h.id * 1.571 + R.t * 0.25, tx = clampX(d.x + Math.cos(ang) * 8), td = clampD(d.d + Math.sin(ang) * 8), mx = tx - p.x, md = td - p.d, ml = Math.hypot(mx, md);
        if (ml > 1.2) o.move = { x: mx / ml, d: md / ml };
      }
    } else if (R.kind === 'trap') G.TRAPS.ai(S, o, h);      // 陷阱房：自己躲机关
    else if (R.kind === 'puzzle') G.PUZZLES.ai(S, o, h);   // 解密房：自己解自己的那一份
    else if (R.kind === 'safe' || R.kind === 'chest' || R.kind === 'rest') {      // 中转房：队友原地等，队长选好传送门才跟进
      if (R.follow && !h.isLeader) { const dx = R.follow.x - p.x, dd = R.follow.d - p.d, L = Math.hypot(dx, dd); if (L > 0.6) o.move = { x: dx / L, d: dd / L }; }
    }
    else if (!h.isLeader) {                               // 队长由玩家操控；队友跟着队长走，但各站各的位置（围着队长 2.6 米一人一个方向），不挤成一团
      const L = S.p, a = h.id * 2.094 + 0.6, mx = clampX(L.x + Math.cos(a) * 2.6) - p.x, md = clampD(L.d + Math.sin(a) * 2.6) - p.d, ml = Math.hypot(mx, md);
      if (ml > 0.8) o.move = { x: mx / ml, d: md / ml };
    }
  }
})(globalThis.G = globalThis.G || {});
