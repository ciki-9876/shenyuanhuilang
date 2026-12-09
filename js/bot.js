/* 深渊回廊 — 自动游玩的机器人。无头模拟（tools/sim.js）和浏览器调试都用它，不依赖 three.js 和 DOM。 */
(function (G) {
  'use strict';
  const CFG = G.CFG;

  /** 造一个机器人。skill: 1 = 百发百中；0.5 = 普通玩家（会打偏）；0.2 = 新手。 */
  G.makeBot = function (skill, seed) {
    const rnd = G.U.rng(seed || 99);
    let hold = 0, holdTarget = null, wasDanger = false, react = 0, stillT = 0, moveT = 1;
    return function (S, o, h) {
      o.fire = false; o.alt = false; o.ult = false; o.skills.length = 0; o.aim = null; o.move = null;
      if (S.over) return o;
      const p = h || S.p, dist = e => Math.hypot(e.x - p.x, e.d - p.d);          // h：操控哪一名队员（省略时是队长）
      // 目标：离得最近的敌人（首领、已破韧的优先）
      let best = null, bd = 1e9, near = 0, mid = 0, boss = false;
      for (const e of S.enemies) {
        if (e.dead) continue;
        const s = dist(e) - (e.tier === 'boss' ? 6 : 0) - (e.broken ? 3 : 0);
        if (s < bd) { bd = s; best = e; }
        if (dist(e) < 10) near++;
        if (dist(e) < 16) mid++;
        if (e.tier === 'boss') boss = true;
      }
      if (!best) { o.aim = { x: p.x, d: p.d + 6 }; return o; }
      // 普通人不会每帧换目标：锁定 0.25 秒再换
      if (!holdTarget || holdTarget.dead || hold <= 0) { holdTarget = best; hold = 0.25; }
      hold -= 1 / 60;
      const tg = holdTarget;
      // 准星压在目标身上；水平越低越容易压偏
      const off = rnd() < (1 - skill) * 0.55 ? Math.max(tg.r, 0.6) * 1.8 : 0, a = rnd() * 6.283;
      o.aim = { x: tg.x + Math.cos(a) * off, d: tg.d + Math.sin(a) * off };
      o.fire = true;
      // 走位（俯视角）：站在红圈里就出圈；弹道快打到就横移；被近战贴到出手范围就后撤。
      // 后撤方向是「7 米内每只近战怪按距离推开」+「轻轻拉回战场中下部」的合成，贴墙时会自动绕开，不会顶在墙角。
      // 水平越高反应越快、留的余量越大。
      const HW = CFG.ARENA.W / 2, AD = CFG.ARENA.D, margin = 0.3 + skill * 1.5;
      let danger = false, mx = 0, md = 0, fx = 0, fd = 0;
      for (const e of S.enemies) {
        if (e.dead) continue;
        const T = G.TYPES[e.type];
        if (T.range) continue;                                       // 远程怪不用躲，躲它的弹道就行
        const d = dist(e) || 0.01, reach = CFG.REACH + e.r;
        if (d < reach + margin) danger = true;
        const R = reach + 3.5;
        if (d < R) { const w = (R - d) / R; fx += (p.x - e.x) / d * w; fd += (p.d - e.d) / d * w; }
      }
      if (danger && !wasDanger) react = (1 - skill) * 0.8;           // 刚进入危险距离：反应需要一点时间（水平 0.5 ≈ 0.4 秒，0.9 ≈ 0.08 秒）
      wasDanger = danger;
      // 普通人不会一直风筝：打一阵、停下来输出几秒、再走位。红圈和弹道除外。
      if (stillT > 0) { stillT -= 1 / 60; if (stillT <= 0) moveT = 1.2 + rnd() * 1.5; }
      else { moveT -= 1 / 60; if (moveT <= 0) stillT = (0.4 + rnd()) * (1.6 - skill); }
      if (react > 0) react -= 1 / 60;
      else if (mx || md) o.move = { x: mx, d: md };
      else if (stillT <= 0) {
        fx += -p.x / HW * 0.25; fd += (AD * 0.42 - p.d) / AD * 0.35;
        if (!p.isLeader) { const L = S.p, lx = L.x - p.x, ld = L.d - p.d, ll = Math.hypot(lx, ld); if (ll > 7) { fx += lx / ll * 0.7; fd += ld / ll * 0.7; } }      // 队友：别离队长太远
        if (fx || fd) o.move = { x: fx, d: fd };
      }
      // 重击：留 1 点备用，其余用来蓄力打精英 / 首领或怪群
      if (p.charging) { if (p.charge >= 1) o.alt = false; else o.alt = true; }
      else if (p.sp >= 2 && (tg.tier !== 'normal' || S.enemies.length > 10)) o.alt = true;
      if (p.cd.q <= 0 && near >= 2) o.skills.push('q');
      if (p.cd.w <= 0 && (mid >= 6 || p.hp < p.maxHp * 0.45)) o.skills.push('w');
      if (p.cd.e <= 0 && S.enemies.length >= 3) o.skills.push('e');
      if (p.energy >= p.st.energyMax && (boss || S.enemies.length >= 5)) o.ult = true;
      return o;
    };
  };
})(globalThis.G = globalThis.G || {});
