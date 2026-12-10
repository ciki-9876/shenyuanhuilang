/* 深渊回廊 — 事件房玩法：陷阱躲避（5 种）。纯逻辑，不依赖 three.js 和 DOM。
 *
 * 房间复用战斗状态（S.heroes、S.room），没有敌人：每种陷阱有自己的 tick（推进机关）和 hit（判定碰撞），
 * 队友用各自的 ai 躲机关。每人按自己的存活时长结算：活满 40 秒碎片最多，中途出局的拿得少。
 * 碰到机关：扣生命、扣这一间已经攒下的符石、被弹开并减速。生命归零算出局（这一间不再动），结束后以 25% 生命起身。
 *
 * 五种：摆锤阵、传送带 + 弹板、旋转横杆、滚石、毒雾 + 激光柱。
 * （原计划的「缩圈毒雾」和战斗房的缩圈重复了，这里改成「毒雾 + 激光柱」，去掉了缩圈。）
 */
(function (G) {
  'use strict';
  const U = G.U, CFG = G.CFG, AR = CFG.ARENA, HW = AR.W / 2;
  const clampX = x => U.clamp(x, -HW + 0.6, HW - 0.6), clampD = d => U.clamp(d, 0.6, AR.D - 0.6);
  const T = G.TRAPS = {};

  function prop(R, type, x, d, r, extra) {
    const p = Object.assign({ id: 'p' + (R.props.length + 1), type, x, d, r, h: 1, y: 0, hitT: 0, ph: R.rnd() * 6.283, vis: true }, extra || {});
    R.props.push(p);
    return p;
  }
  /** 开局：每人一份统计，站到下方一排。 */
  function start(S) {
    const n = S.heroes.length;
    S.heroes.forEach((h, i) => { h.stat = { time: 0, hits: 0, out: false, soul: 0, hpLoss: 0, soulLoss: 0 }; h.invT = 0; h.fogT = 0; h.aiAt = null; h.lapseAt = 0; h.x = (i - (n - 1) / 2) * 3; h.d = 5; h.homeX = (i - (n - 1) / 2) * 7; h.homeD = 14; });      // homeX / homeD：各自偏好的落脚点，免得全挤到同一个安全角落
  }
  /** 碰到机关。kx / kd 是弹开的方向。返回是否真的打中（无敌帧内不重复打）。 */
  function hit(S, h, dmg, kx, kd) {
    if (!h.alive || h.invT > 0) return false;
    const st = h.stat, amt = Math.round(h.maxHp * dmg), lost = Math.floor(st.soul * CFG.TRAP_SOUL_LOSS);
    h.hp -= amt; S.taken += amt; st.hits++; st.hpLoss += amt; st.soul -= lost; st.soulLoss += lost;
    h.invT = CFG.TRAP_INV; h.slow = 0.3; h.slowT = CFG.TRAP_SLOW_T;
    const L = Math.hypot(kx, kd) || 1;
    h.x = clampX(h.x + kx / L * CFG.TRAP_KNOCK); h.d = clampD(h.d + kd / L * CFG.TRAP_KNOCK);
    S.fx.push({ type: 'hurt', amount: amt, hero: h.id, trap: true });
    S.fx.push({ type: 'gain', hero: h.id, x: h.x, y: 2.3, d: h.d, text: '−' + amt + ' 生命' + (lost ? '  −' + lost + ' 符石' : ''), color: '#ff6b7c' });
    if (h.hp <= 0) out(S, h);
    return true;
  }
  function out(S, h) { h.hp = 0; h.alive = false; h.stat.out = true; S.fx.push({ type: 'down', hero: h.id }); }
  function steer(o, x, d) { const L = Math.hypot(x, d); if (L > 0.05) o.move = { x: x / L, d: d / L }; }
  /** 往最近的安全方向躲：dirs 是候选方向（单位向量），score 越小越安全。 */
  function dodge(o, h, dirs, score) {
    let best = -1, bs = 1e9;
    for (let i = 0; i < dirs.length; i++) {
      const nx = clampX(h.x + dirs[i][0] * 1.2), nd = clampD(h.d + dirs[i][1] * 1.2), moved = Math.hypot(nx - h.x, nd - h.d) > 0.5 ? 0 : 3;      // 撞墙的方向不算
      const s = score(nx, nd) + moved + Math.hypot(nx - h.homeX, nd - h.homeD) * 0.025;      // 离自己偏好的落脚点太远扣一点
      if (s < bs) { bs = s; best = i; }
    }
    o.move = best < 0 ? null : { x: dirs[best][0], d: dirs[best][1] };
  }
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.707, 0.707], [-0.707, 0.707], [0.707, -0.707], [-0.707, -0.707]];

  // ---------------------------------------------------------------- 1. 摆锤阵
  /** 一只摆锤的危险程度：它这一排（沿着摆动方向看过去）现在或 0.45 秒后会不会低下来扫到 (x, d)。 */
  function pendDanger(p, x, d) {
    const lane = p.axis === 'x' ? Math.abs(d - p.d) : Math.abs(x - p.x);
    if (lane > p.r + 0.5 + (p.axis === 'd' ? 1.2 : 0.6)) return 0;   // 不在这一排（竖摆的整排在漂移，多留一点余量）
    const a2 = Math.sin(p.ph + p.sp * 0.45) * p.amp, off2 = Math.sin(a2) * p.L, y2 = p.top - Math.cos(a2) * p.L;
    if (Math.min(p.y, y2) - p.r > 1.9) return 0;                     // 0.45 秒内都不会低下来：这排现在安全
    const along = p.axis === 'x' ? Math.min(Math.abs(x - p.x), Math.abs(x - (p.c + off2))) : Math.min(Math.abs(d - p.d), Math.abs(d - (p.d0 + off2)));
    return along < p.L * 0.66 ? 1 : 0;                              // 在摆锤扫得到的范围内
  }
  T.pendulum = {
    name: '摆锤阵',
    init(S, R) {
      R.pends = [];
      const lanes = [6, 12.5, 19, 25.5];
      for (let i = 0; i < 4; i++) {                                 // 4 排横着摆的：每排前后慢慢漂移，排与排之间留一条会移动的安全缝
        const L = 4.5 + R.rnd() * 2.5;
        R.pends.push(prop(R, 'pend', 0, lanes[i], 1.0, { axis: 'x', L, top: L + 2.0, c: R.rnd.range(-7, 7), d0: lanes[i], sp: (1.8 + R.rnd() * 1.2) * (i % 2 ? 1 : -1), amp: 0.95 + R.rnd() * 0.25, drift: 0.35 + R.rnd() * 0.3, ang: 0 }));
      }
      for (const c of [-8, 8]) {                                    // 2 只竖着摆的：从上到下扫过中间几条安全缝，得看准时机让开
        R.pends.push(prop(R, 'pend', c, 16, 1.0, { axis: 'd', L: 9, top: 11, c, c0: c, d0: 16, sp: (1.5 + R.rnd() * 0.5) * (c > 0 ? 1 : -1), amp: 1.0, drift: 0, ang: 0 }));
      }
    },
    tick(S, R, dt) {
      for (const p of R.pends) {
        p.ph += p.sp * dt; p.ang = Math.sin(p.ph) * p.amp;
        const off = Math.sin(p.ang) * p.L;
        p.y = p.top - Math.cos(p.ang) * p.L;                         // 摆到最低点时球底离地 0.9 米（蹭到头），摆到两端时高过头顶
        if (p.axis === 'x') { p.d = p.d0 + Math.sin(R.t * p.drift + p.c) * 0.6; p.x = p.c + off; }
        else { p.x = p.c0 + Math.sin(R.t * 0.35 + p.c0) * 6; p.d = p.d0 + off; }      // 竖摆的两只整排左右漂移
      }
    },
    hit(S, R) {
      for (const h of S.heroes) {
        if (!h.alive || h.invT > 0) continue;
        for (const p of R.pends) { if (p.y - p.r > 1.9) continue; if (Math.hypot(h.x - p.x, h.d - p.d) < p.r + h.r) { hit(S, h, CFG.TRAP_DMG.pendulum, h.x - p.x, h.d - p.d); break; } }
      }
    },
    ai(S, o, h) {
      dodge(o, h, DIRS, (x, d) => {
        let s = 0;
        for (const p of S.room.pends) s += pendDanger(p, x, d) * 4;
        return s;
      });
    },
  };

  // ---------------------------------------------------------------- 2. 传送带 + 弹板
  T.belt = {
    name: '传送带 + 弹板',
    init(S, R) {
      R.belts = [8, 13.5, 19, 24.5].map((d, i) => prop(R, 'belt', 0, d, 0, { dir: i % 2 ? -1 : 1, half: 1.2, sp: 2.6 + 0.5 * R.act }));
      R.bumpers = [];
      for (let i = 0; i < 12; i++) {
        const onBelt = i < 6, d0 = [10.75, 16.25, 21.75, 10.75, 16.25, 21.75][i - 6];
        const x0 = onBelt ? R.rnd.range(-14, 14) : R.rnd.range(-12, 12);
        R.bumpers.push(prop(R, 'bumper', x0, onBelt ? R.belts[i % 4].d : d0, 0.9, { belt: onBelt ? i % 4 : -1, sp: (onBelt ? 5 : 4) + R.rnd() * 3, d0, x0 }));
      }
    },
    tick(S, R, dt) {
      for (const h of S.heroes) if (h.alive) for (const b of R.belts) if (Math.abs(h.d - b.d) < b.half) h.x = clampX(h.x + b.dir * b.sp * dt);      // 站在传送带上会被带走
      for (const p of R.bumpers) {
        if (p.belt >= 0) { p.x += R.belts[p.belt].dir * p.sp * dt; if (p.x > HW - 1) p.x = -HW + 1; else if (p.x < -HW + 1) p.x = HW - 1; }      // 弹板顺着传送带滑，滑出边界从另一头回来
        else { p.ph += p.sp * 0.7 * dt; p.d = p.d0 + Math.sin(p.ph) * 1.7; p.x = p.x0 + Math.sin(p.ph * 0.3 + p.x0) * 5; }      // 缝隙里的弹板：上下巡逻，同时沿着缝隙左右扫                                                                        // 缝隙里的弹板上下巡逻
      }
    },
    hit(S, R) {
      for (const h of S.heroes) {
        if (!h.alive || h.invT > 0) continue;
        for (const p of R.bumpers) if (Math.hypot(h.x - p.x, h.d - p.d) < p.r + h.r) { hit(S, h, CFG.TRAP_DMG.belt, h.x - p.x, h.d - p.d); break; }
      }
    },
    ai(S, o, h) {
      dodge(o, h, DIRS, (x, d) => {
        let s = 0;
        for (const p of S.room.bumpers) {
          const L = Math.hypot(x - p.x, d - p.d), ahead = p.belt < 0 ? Math.hypot(x - (p.x0 + Math.sin(p.ph * 0.3 + p.x0 + 0.3 * 0.3) * 5), d - p.d0) : L;      // 缝隙里的弹板在左右扫：看它 0.5 秒后会在哪
          if (Math.min(L, ahead) < p.r + h.r + 0.9) s += 6; else if (Math.min(L, ahead) < 4) s += (4 - Math.min(L, ahead)) * 0.5;
        }
        for (const b of S.room.belts) if (Math.abs(d - b.d) < b.half) s += 0.4;      // 能不站传送带就不站
        return s;
      });
    },
  };

  // ---------------------------------------------------------------- 3. 旋转横杆
  T.spinner = {
    name: '旋转横杆',
    init(S, R) {
      const k = 1 + 0.15 * R.act;
      R.spins = [
        prop(R, 'spin', 0, 15, 4.5, { len: 4.5, arms: 2, sp: 2.0 * k, ang: 0 }),
        prop(R, 'spin', 0, 15, 10, { len: 10, arms: 1, sp: -0.9 * k, ang: 1 }),
        prop(R, 'spin', -11, 25, 5, { len: 5, arms: 2, sp: 1.4 * k, ang: 2 }),
        prop(R, 'spin', 11, 7, 5, { len: 5, arms: 2, sp: -1.4 * k, ang: 0.5 }),
      ];
    },
    tick(S, R, dt) {
      for (const p of R.spins) p.ang += p.sp * dt;
      for (const h of S.heroes) for (const p of R.spins) {              // 中心轴是实心的：人被挤到 1.4 米外，贴着站不再安全
        const dx = h.x - p.x, dd = h.d - p.d, L = Math.hypot(dx, dd);
        if (L < 1.4) { const k = (1.4 - L) / (L || 1); h.x = clampX(h.x + (L ? dx : 1) * k); h.d = clampD(h.d + dd * k); }
      }
    },
    hit(S, R) {
      for (const h of S.heroes) {
        if (!h.alive || h.invT > 0) continue;
        for (const p of R.spins) {
          const dx = h.x - p.x, dd = h.d - p.d, L = Math.hypot(dx, dd);
          if (L > p.len + h.r) continue;                               // 够不着
          const a = Math.atan2(dd, dx);
          let best = 9;
          for (let k = 0; k < p.arms; k++) { let da = a - (p.ang + k * 6.283 / p.arms); da = Math.atan2(Math.sin(da), Math.cos(da)); if (Math.abs(da) < best) best = Math.abs(da); }
          if (best * L < 0.4 + h.r) { const dir = p.sp > 0 ? 1 : -1; hit(S, h, CFG.TRAP_DMG.spinner, -dd * dir, dx * dir); break; }      // 顺着横杆扫的方向把人带走
        }
      }
    },
    ai(S, o, h) {
      dodge(o, h, DIRS, (x, d) => {
        let s = 0;
        for (const p of S.room.spins) {
          const L = Math.hypot(x - p.x, d - p.d);
          if (L > p.len + 1.2) continue;
          if (L < 2.2) s += 5;                                        // 离中心轴太近：横杆在这里转得最快，躲不开
          if (p.len > 6) { if (L > 5.6 && L < 7.4) s -= 1.5; else if (L < 5.2) s += 2; }      // 长横杆的盘子里：站在离中心 6–7 米的那一圈最稳（跑得过外圈长杆，又够不着内圈短杆）
          const a = Math.atan2(d - p.d, x - p.x);
          for (let k = 0; k < p.arms; k++) {
            let da = a - (p.ang + k * 6.283 / p.arms); da = Math.atan2(Math.sin(da), Math.cos(da));
            const arc = Math.abs(da) * L;
            if (arc < 1.4) s += 6;
            const closing = da * p.sp < 0 ? 1 : -1;                    // 横杆在朝我扫过来（1）还是在远离（-1）
            if (closing > 0 && arc < Math.abs(p.sp) * L * 1.3 + 1.4) s += 3;
          }
        }
        for (const o of S.heroes) if (o !== h && o.alive && Math.hypot(x - o.x, d - o.d) < 1.6) s += 1.5;      // 别和队友挤在一起
        return s;
      });
    },
  };

  // ---------------------------------------------------------------- 4. 滚石
  T.boulder = {
    name: '滚石',
    init(S, R) { R.next = 0.8; R.rocks = []; },
    tick(S, R, dt) {
      R.next -= dt;
      if (R.next <= 0) {
        R.next = Math.max(0.7, 1.5 - 0.25 * R.act) + R.rnd() * 0.8;
        const horiz = R.rnd() < 0.3, dir = R.rnd() < 0.5 ? 1 : -1;
        R.rocks.push(prop(R, 'boulder', horiz ? -dir * (HW + 2) : R.rnd.range(-HW + 3, HW - 3), horiz ? R.rnd.range(4, AR.D - 4) : AR.D + 2, 1.5, { st: 'warn', t: 1.1, horiz, dir }));
      }
      for (const p of R.rocks) {
        p.t -= dt;
        if (p.st === 'warn') { if (p.t <= 0) p.st = 'roll'; }
        else if (p.horiz) { p.x += p.dir * 13 * dt; if (Math.abs(p.x) > HW + 2) p.st = 'gone'; }
        else { p.d -= 13 * dt; if (p.d < -2) p.st = 'gone'; }
      }
      R.props = R.props.filter(p => p.st !== 'gone'); R.rocks = R.props;
    },
    hit(S, R) {
      for (const h of S.heroes) {
        if (!h.alive || h.invT > 0) continue;
        for (const p of R.rocks) if (p.st === 'roll' && Math.hypot(h.x - p.x, h.d - p.d) < p.r + h.r) { hit(S, h, CFG.TRAP_DMG.boulder, p.horiz ? p.dir : 0, p.horiz ? 0 : -1); break; }
      }
    },
    ai(S, o, h) {
      dodge(o, h, DIRS, (x, d) => {
        let s = 0;
        for (const p of S.room.rocks) {
          const side = p.horiz ? Math.abs(d - p.d) : Math.abs(x - p.x);
          if (side > p.r + h.r + 0.7) continue;
          const ahead = p.horiz ? (x - p.x) * p.dir : p.d - d;         // 石头还没滚到我这里
          if (p.st === 'warn' || ahead > -1) s += 5;
        }
        return s;
      });
    },
  };

  // ---------------------------------------------------------------- 5. 毒雾 + 激光柱
  T.fog = {
    name: '毒雾 + 激光柱',
    init(S, R) {
      R.fogs = [];
      const fx = [-10, 10, -6, 8], fd = [9, 11, 21, 23];
      for (let i = 0; i < 4; i++) R.fogs.push(prop(R, 'fog', fx[i] + R.rnd.range(-2, 2), fd[i] + R.rnd.range(-1.5, 1.5), 3.4, { st: 'off', t: 1 + i * 1.1, per: 7 + R.rnd() * 2, on: 4 }));
      R.lasers = []; R.nextL = 2.5;
    },
    tick(S, R, dt) {
      for (const p of R.fogs) { p.t -= dt; if (p.t <= 0) { if (p.st === 'off') { p.st = 'on'; p.t = p.on; } else { p.st = 'off'; p.t = p.per - p.on; } } }
      R.nextL -= dt;
      if (R.nextL <= 0) {
        R.nextL = Math.max(1.0, 1.7 - 0.2 * R.act) + R.rnd() * 1.2;
        const horiz = R.rnd() < 0.5;
        R.lasers.push(prop(R, 'laser', horiz ? 0 : R.rnd.range(-HW + 3, HW - 3), horiz ? R.rnd.range(4, AR.D - 4) : AR.D / 2, 0.7, { st: 'warn', t: 1.0, horiz }));
      }
      for (const p of R.lasers) { p.t -= dt; if (p.st === 'warn' && p.t <= 0) { p.st = 'fire'; p.t = 0.8; } else if (p.st === 'fire' && p.t <= 0) p.st = 'gone'; }
      R.props = R.props.filter(p => p.st !== 'gone'); R.lasers = R.props.filter(p => p.type === 'laser');
    },
    hit(S, R, dt) {
      for (const h of S.heroes) {                                    // 毒雾：站在里面每 0.5 秒掉 3% 生命上限（每秒 6%），没有无敌帧
        if (!h.alive) continue;
        for (const p of R.fogs) {
          if (p.st !== 'on' || Math.hypot(h.x - p.x, h.d - p.d) >= p.r) continue;
          h.fogT -= dt;
          if (h.fogT <= 0) {
            h.fogT = 0.5;
            const amt = Math.round(h.maxHp * CFG.TRAP_FOG_DPS * 0.5);
            h.hp -= amt; S.taken += amt; h.stat.hpLoss += amt;
            S.fx.push({ type: 'hurt', amount: amt, hero: h.id, trap: true });
            if (h.hp <= 0) out(S, h);
          }
          break;
        }
      }
      for (const h of S.heroes) {                                    // 激光柱：先出细线预警 1 秒，再亮 0.8 秒
        if (!h.alive || h.invT > 0) continue;
        for (const p of R.lasers) {
          if (p.st !== 'fire') continue;
          const side = p.horiz ? Math.abs(h.d - p.d) : Math.abs(h.x - p.x);
          if (side < p.r + h.r) { hit(S, h, CFG.TRAP_DMG.laser, p.horiz ? 0 : (h.x > p.x ? 1 : -1), p.horiz ? (h.d > p.d ? 1 : -1) : 0); break; }
        }
      }
    },
    ai(S, o, h) {
      dodge(o, h, DIRS, (x, d) => {
        let s = 0;
        for (const p of S.room.fogs) {
          const L = Math.hypot(x - p.x, d - p.d);
          if (p.st === 'on' ? L < p.r + 0.6 : (p.t < 1.2 && L < p.r + 0.6)) s += 6;      // 已经毒了，或 1.2 秒内要冒出来
        }
        for (const p of S.room.lasers) if ((p.horiz ? Math.abs(d - p.d) : Math.abs(x - p.x)) < p.r + h.r + 0.7) s += 5;
        return s;
      });
    },
  };

  T.list = ['pendulum', 'belt', 'spinner', 'boulder', 'fog'];
  T.pick = R => T.list[Math.floor(R.rnd() * T.list.length)];
  T.start = start;

  /** 推进一帧：累计存活时长和符石 → 机关动起来 → 判定碰撞 → 到时间或全员出局就结算。 */
  T.tick = function (S, dt) {
    const R = S.room, V = T[R.variant];
    R.t += dt;
    for (const h of S.heroes) {
      if (h.invT > 0) h.invT -= dt;
      if (!h.alive) continue;
      h.stat.time = Math.min(R.t, R.dur); h.stat.soul += CFG.TRAP_SOUL * (1 + 0.6 * R.act) * dt;
    }
    V.tick(S, R, dt); V.hit(S, R, dt);
    if (R.t >= R.dur || !S.heroes.some(h => h.alive)) T.end(S);
  };
  T.end = function (S) {
    const R = S.room;
    R.res = { kind: 'trap', variant: R.variant, members: S.heroes.map(h => {
      const st = h.stat, frag = Math.floor(st.time / CFG.TRAP_FRAG_EVERY);
      return { charId: h.charId, time: st.time, hits: st.hits, out: st.out, soul: Math.round(st.soul) + CFG.TRAP_BASE_SOUL, frag,
        hpLoss: st.hpLoss, soulLoss: st.soulLoss, hp: h.alive ? Math.round(h.hp) : Math.round(h.maxHp * CFG.TRAP_REVIVE),
        tier: frag >= CFG.TRAP_FRAG_TIER2 && st.hits <= CFG.TRAP_CLEAN_HITS ? 2 : frag >= CFG.TRAP_FRAG_TIER1 ? 1 : 0 };      // 活满且几乎没挨打才有精英品质
    }) };
    R.over = true;
  };
  /** 队友怎么躲：每个机关自己的评估函数。 */
  T.ai = function (S, o, h) {
    const R = S.room;
    if (R.t < (h.lapseAt || 0)) { o.move = null; return; }
    if (R.t - (h.aiAt == null ? -9 : h.aiAt) < (R.variant === 'spinner' ? 0 : CFG.TRAP_AI_REACT)) { o.move = h.aiMove || null; return; }      // 反应需要一点时间：两次判断之间沿用上一次的方向（旋转横杆要一直盯着，每帧都判）
    T[R.variant].ai(S, o, h); h.aiAt = R.t; h.aiMove = o.move;
    if (R.rnd() < CFG.TRAP_AI_LAPSE * (R.variant === 'spinner' ? 0.4 : 1)) h.lapseAt = R.t + CFG.TRAP_AI_LAPSE_T;      // 偶尔走神：愣在原地一会儿（旋转横杆里走神太致命，少走一点）
  };
})(globalThis.G = globalThis.G || {});
