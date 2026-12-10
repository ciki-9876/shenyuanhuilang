/* 深渊回廊 — 自动游玩的机器人。无头模拟（tools/sim.js）和浏览器调试都用它，不依赖 three.js 和 DOM。
 * 四种打法各有各的 AI：艾琳站桩风筝（远程）、烬贴脸肉搏、岚绕背刺杀、凛站中距离边奶边打。 */
(function (G) {
  'use strict';
  const CFG = G.CFG;

  /** 首领模组怎么应对。返回一个移动方向（单位向量），这一帧没有需要应对的就返回 null。
   *  点名 / 分散：出圈；分摊：队友被点名就走进去；内外圈：看是内圈还是外环；冲锋：垂直于预警线躲出去；连线：跑远到断线。 */
  function hazardMove(S, p, margin) {
    if (!S.hazards || !S.hazards.length) return null;
    let vx = 0, vd = 0, urgent = false;
    for (const z of S.hazards) {
      const dx = p.x - z.x, dd = p.d - z.d, L = Math.hypot(dx, dd) || 0.001;
      if (z.kind === 'mark' || z.kind === 'spread') {
        if (L < z.r + margin) {
          if (L > 0.3) { vx += dx / L; vd += dd / L; }                    // 圈已经锁定：朝圈外跑
          else if (z.e && !z.e.dead) { const ex = p.x - z.e.x, ed = p.d - z.e.d, EL = Math.hypot(ex, ed) || 1; vx += ex / EL; vd += ed / EL; }      // 圈还跟着自己：先定一个方向（背离首领）跑开，锁定后才出得去
          else { vx += 0; vd += -1; }
          urgent = true;
        }
        // 圈是跟着人走的：自己被点名就朝离队友远的方向跑，队友被点名就主动让开
        const o = z.hero != null ? S.heroes[z.hero] : null;
        if (o && o.alive && o !== p) {
          const ox = p.x - o.x, od = p.d - o.d, OL = Math.hypot(ox, od) || 0.001;
          if (OL < z.r + 2.5) { vx += ox / OL * 1.5; vd += od / OL * 1.5; urgent = true; }
        } else if (o === p && z.lockAt != null && S.t < z.lockAt) {
          let ax = 0, ad = 0;
          for (const q of S.heroes) if (q !== p && q.alive) { const qx = p.x - q.x, qd = p.d - q.d, QL = Math.hypot(qx, qd) || 0.001; if (QL < 10) { ax += qx / QL; ad += qd / QL; } }
          if (ax || ad) { const AL = Math.hypot(ax, ad) || 1; vx += ax / AL; vd += ad / AL; urgent = true; }
        }
      } else if (z.kind === 'soak') {
        if (z.hero === p.id) continue;                                    // 自己被点名：站着等队友来分摊
        if (L > z.r - 0.8) { vx -= dx / L; vd -= dd / L; urgent = true; }  // 队友被点名：走进去分摊
      } else if (z.kind === 'inout') {
        if (z.inner) { if (L < z.rIn + margin + 0.8) { vx += dx / L; vd += dd / L; urgent = true; } }                      // 内圈危险：站出去
        else if (L > z.rIn - margin - 0.8 && L < z.rOut + 1) { vx -= dx / L; vd -= dd / L; urgent = true; }               // 外环危险：站进来
      } else if (z.kind === 'charge') {
        const along = dx * z.dx + dd * z.dd, side = dx * z.dd - dd * z.dx;   // 沿冲锋方向走了多远、横向偏了多少
        if (along > -1.5 && along < z.len + 1 && Math.abs(side) < z.w + margin + p.r) {
          const s = side >= 0 ? 1 : -1; vx += z.dd * s; vd -= z.dx * s; urgent = true;    // 垂直于冲锋方向躲出去
        }
      } else if (z.kind === 'tether') {
        if (z.hero !== p.id || !z.e || z.e.dead) continue;
        const bx = p.x - z.e.x, bd = p.d - z.e.d, BL = Math.hypot(bx, bd) || 0.001;
        if (BL < z.breakAt + 1) { vx += bx / BL; vd += bd / BL; urgent = true; }
      }
    }
    if (!urgent) return null;
    const L = Math.hypot(vx, vd);
    return L > 0.01 ? { x: vx / L, d: vd / L } : { x: 0, d: -1 };
  }

  /** 造一个机器人。skill: 1 = 百发百中；0.5 = 普通玩家（会打偏）；0.2 = 新手。 */
  G.makeBot = function (skill, seed) {
    const rnd = G.U.rng(seed || 99);
    let hold = 0, holdTarget = null, wasDanger = false, react = 0, stillT = 0, moveT = 1, flee = 0;      // flee：门出来之后的决定，0 = 再贪一会儿，1 = 直接逃生
    return function (S, o, h) {
      o.fire = false; o.alt = false; o.ult = false; o.skills.length = 0; o.aim = null; o.move = null;
      if (S.over) return o;
      const tail = () => {
        const ring = S.ring, it = G.AI ? G.AI.intent(S, p) : null;      // 决策层（js/ai.js）说现在该干什么：escape / loot / fight / follow
        if (p.escaped) { o.move = null; return o; }
        if (it && it.mode === 'escape' && ring && ring.phase !== 'countdown') {
          const pd = Math.hypot(ring.cx - p.x, ring.cd - p.d) || 0.001;
          if (ring.portal) { if (pd > 0.5) o.move = { x: (ring.cx - p.x) / pd, d: (ring.cd - p.d) / pd }; }      // 门开了：直接进门
          else if (ring.r - pd < 2.5) o.move = { x: (ring.cx - p.x) / pd, d: (ring.cd - p.d) / pd };            // 门还没开：至少别站在阴影里
          return o;
        }
        if (it && it.mode === 'loot' && it.bag) {                                                                 // 队长去捡最近的那个
          const d = Math.hypot(it.bag.x - p.x, it.bag.d - p.d) || 0.001;
          if (d > 0.5) o.move = { x: (it.bag.x - p.x) / d, d: (it.bag.d - p.d) / d };
          return o;
        }
        const L = S.p, lx = L.x - p.x, ld = L.d - p.d, ll = Math.hypot(lx, ld) || 0.001;
        if (it && it.mode === 'follow' && !p.isLeader && ll > CFG.AI.FOLLOW_D) {                                  // 队友：离队长太远就靠过去
          o.move = { x: lx / ll, d: ld / ll };
          return o;
        }
        if (ring && ring.phase !== 'countdown') {                                                                  // 打架的时候也别被阴影碰到
          const pd = Math.hypot(ring.cx - p.x, ring.cd - p.d) || 0.001;
          if (ring.r - pd < 2.5) o.move = { x: (ring.cx - p.x) / pd, d: (ring.cd - p.d) / pd };
        }
        return o;
      };
      const p = h || S.p, dist = e => Math.hypot(e.x - p.x, e.d - p.d);          // h：操控哪一名队员（省略时是队长）
      const B = G.CHARS[p.charId].basic;
      const style = B.kind === 'melee' ? (p.charId === 'lan' ? 'assassin' : 'brawl') : (p.charId === 'rin' ? 'healer' : 'ranged');
      const melee = style === 'brawl' || style === 'assassin';
      // 目标：离得最近的敌人（首领、已破韧的优先；刺客再偏向被标记和残血的）
      let best = null, bd = 1e9, near = 0, mid = 0, boss = false, c3 = 0, c8 = 0, c14 = 0, marked = 0;
      for (const e of S.enemies) {
        if (e.dead) continue;
        const d = dist(e);
        let s = d - (e.tier === 'boss' ? 6 : 0) - (e.broken ? 3 : 0);
        if (style === 'assassin') s -= (e.markT > 0 ? 4 : 0) + (1 - e.hp / e.maxHp) * 3;
        if (s < bd) { bd = s; best = e; }
        if (d < 10) near++;
        if (d < 16) mid++;
        if (d < 3.6) c3++;
        if (d < 8) c8++;
        if (d < 14) c14++;
        if (e.markT > 0) marked++;
        if (e.tier === 'boss') boss = true;
      }
      if (!best) { o.aim = { x: p.x, d: p.d + 6 }; return tail(); }
      // 普通人不会每帧换目标：锁定 0.25 秒再换
      if (!holdTarget || holdTarget.dead || hold <= 0) { holdTarget = best; hold = 0.25; }
      hold -= 1 / 60;
      const tg = holdTarget;
      // 准星压在目标身上；水平越低越容易压偏
      const off = rnd() < (1 - skill) * 0.55 ? Math.max(tg.r, 0.6) * 1.8 : 0, a = rnd() * 6.283;
      o.aim = { x: tg.x + Math.cos(a) * off, d: tg.d + Math.sin(a) * off };
      o.fire = true;
      const HW = CFG.ARENA.W / 2, AD = CFG.ARENA.D, margin = 0.3 + skill * 1.5;
      let lowAlly = null, lowR = 2;
      for (const x of S.heroes) { if (!x.alive) continue; const r = x.hp / x.maxHp; if (r < lowR) { lowR = r; lowAlly = x; } }

      const hz = hazardMove(S, p, margin);          // 首领模组的应对优先于平时怎么走位
      if (hz) o.move = hz;
      else if (melee) {
        // 近战：贴上去打，不后撤（后撤只会把怪放跑）；站在红圈里才出圈；刺客绕到目标背后
        const reach = (B.range || 2) * 0.75 + tg.r, L = dist(tg) || 0.01;
        let mx = 0, md = 0;
        if (L > reach) { mx = (tg.x - p.x) / L; md = (tg.d - p.d) / L; }
        else if (style === 'assassin') {
          const bx = tg.x - (tg.fx || 0) * (tg.r + p.r + 0.2), bdd = tg.d - (tg.fd || 0) * (tg.r + p.r + 0.2), bl = Math.hypot(bx - p.x, bdd - p.d) || 1;
          if (bl > 0.3) { mx = (bx - p.x) / bl; md = (bdd - p.d) / bl; }
        }
        for (const z of S.zones) {
          if (S.t >= z.t) continue;
          const dx = p.x - z.x, dd = p.d - z.d, L2 = Math.hypot(dx, dd);
          if (L2 < z.r + 0.6) { mx = L2 > 0.05 ? dx / L2 : 0; md = L2 > 0.05 ? dd / L2 : -1; if (style === 'assassin' && p.cd.w <= 0) o.skills.push('w'); }      // 刺客：疾风步直接穿出圈
        }
        if (mx || md) o.move = { x: mx, d: md };
      } else {
        // 走位（俯视角）：站在红圈里就出圈；弹道快打到就横移；被近战贴到出手范围就后撤。
        // 后撤方向是「7 米内每只近战怪按距离推开」+「轻轻拉回战场中下部」的合成，贴墙时会自动绕开，不会顶在墙角。
        // 水平越高反应越快、留的余量越大。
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
        // 奶妈：队友危险时靠过去（治疗环和护盾都有距离）
        if (style === 'healer' && lowAlly && lowAlly !== p && lowR < 0.6) {
          const lx = lowAlly.x - p.x, ld = lowAlly.d - p.d, ll = Math.hypot(lx, ld);
          if (ll > 6) o.move = { x: lx / ll, d: ld / ll };
        }
      }

      // 重击与法术：什么时候放，按打法决定
      if (style === 'ranged') {
        if (p.charging) { if (p.charge >= 1) o.alt = false; else o.alt = true; }
        else if (p.sp >= 2 && (tg.tier !== 'normal' || S.enemies.length > 10)) o.alt = true;
        if (p.cd.q <= 0 && near >= 2) o.skills.push('q');
        if (p.cd.w <= 0 && (mid >= 6 || p.hp < p.maxHp * 0.45)) o.skills.push('w');
        if (p.cd.e <= 0 && S.enemies.length >= 3) o.skills.push('e');
        if (p.energy >= p.st.energyMax && (boss || S.enemies.length >= 5)) o.ult = true;
      } else if (style === 'brawl') {
        // 烬：裂地锤砸怪堆；残血或被围就开护体；周围够多就旋风 / 牵引；奥义留给首领或大群
        if (p.charging) { if (p.charge >= 0.7) o.alt = false; else o.alt = true; }
        else if (p.sp >= 1 && dist(tg) < 6.5 && (tg.tier !== 'normal' || c3 >= 2)) o.alt = true;
        if (p.cd.q <= 0 && (p.hp < p.maxHp * 0.75 || c3 >= 2)) o.skills.push('q');
        if (p.cd.w <= 0 && c3 >= 2) o.skills.push('w');
        if (p.cd.e <= 0 && c14 >= 3) o.skills.push('e');
        if (p.energy >= p.st.energyMax && (boss || c8 >= 4)) o.ult = true;
      } else if (style === 'assassin') {
        // 岚：先标记，再影袭到背后；被拉开就疾风步追；贴到怪堆里就乱舞；奥义等标记铺开
        if (p.charging) { if (p.charge >= 0.8) o.alt = false; else o.alt = true; }
        else if (p.sp >= 1 && dist(tg) > 2.4 && dist(tg) < 7) o.alt = true;
        if (p.cd.q <= 0 && (c14 >= 2 || boss)) o.skills.push('q');
        if (p.cd.w <= 0 && (p.hp < p.maxHp * 0.5 || dist(tg) > 5)) o.skills.push('w');
        if (p.cd.e <= 0 && c3 >= 2) o.skills.push('e');
        if (p.energy >= p.st.energyMax && (marked >= 2 || boss)) o.ult = true;
      } else {
        // 凛：队友血线一掉就放治疗环和护盾；链枪和冰棱雨照常打；奥义留给团血危险或大群
        if (p.charging) { if (p.charge >= 1) o.alt = false; else o.alt = true; }
        else if (p.sp >= 2 && (tg.tier !== 'normal' || S.enemies.length >= 3)) o.alt = true;
        if (p.cd.q <= 0 && lowR < 0.7) o.skills.push('q');
        if (p.cd.w <= 0 && lowR < 0.6) o.skills.push('w');
        if (p.cd.e <= 0 && S.enemies.length >= 3) o.skills.push('e');
        if (p.energy >= p.st.energyMax && (lowR < 0.5 || S.enemies.length >= 6)) o.ult = true;
      }
      // 首领在读条：把能放的技能都砸上去抢破韧（读条结束前打断不掉就是全场重伤）
      if (S.hazards && S.hazards.some(z => z.kind === 'cast')) for (const k of ['q', 'w', 'e']) if (p.cd[k] <= 0 && p.skills[k] > 0 && !o.skills.includes(k)) o.skills.push(k);
      return tail();
    };
  };
})(globalThis.G = globalThis.G || {});
