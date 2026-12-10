/* 深渊回廊 — 事件房玩法：解密（5 种）。纯逻辑，不依赖 three.js 和 DOM。
 *
 * 每人一个自己的「解题台」（一块小格子地），全队同时各解各的；每人按自己的完成度结算。
 * 完成度是分阶段的，可以量化：
 *   符文踏板：过了几轮（当前轮走到第几步按比例折算）
 *   推石归位：归位了几块石块
 *   翻牌配对：配成了几对
 *   折光引线：光束照过了几面镜子（照到水晶算完成）
 *   点灯锁阵：亮了几盏灯
 * 操作：WASD 走到格子上触发；翻牌和转镜子是走到旁边按空格。
 * 失误（踩错符文、把石块推进死角、翻错牌、转错镜子、点错灯）扣这一间攒下的符石。
 */
(function (G) {
  'use strict';
  const CFG = G.CFG, CELL = 1.5, P = G.PUZZLES = {};
  const DIR = { r: [1, 0], u: [0, 1], l: [-1, 0], d: [0, -1] };
  const TURN = { 0: { r: 'u', u: 'l', l: 'd', d: 'r' }, 1: { r: 'd', d: 'l', l: 'u', u: 'r' } };      // 镜子两种朝向（0 = /，1 = \）把光束转向哪边

  function prop(R, type, x, d, r, extra) {
    const p = Object.assign({ id: 'p' + (R.props.length + 1), type, x, d, r, h: 1, y: 0, hitT: 0, ph: 0, vis: true, lit: 0 }, extra || {});
    R.props.push(p);
    return p;
  }
  const cx = (st, i) => st.x0 + (i - (st.n - 1) / 2) * CELL, cd = (st, j) => st.d0 + (j - (st.n - 1) / 2) * CELL;
  const inGrid = (st, i, j) => i >= 0 && j >= 0 && i < st.n && j < st.n;
  const cellOf = (st, x, d) => [Math.round((x - st.x0) / CELL + (st.n - 1) / 2), Math.round((d - st.d0) / CELL + (st.n - 1) / 2)];
  const lane = (v, c0) => c0 + (Math.round((v - c0) / CELL - 0.5) + 0.5) * CELL;      // 离 v 最近的一条格子缝
  const nearest = (list, h, r) => { let best = null, bd = r; for (const c of list) { const d = Math.hypot(c.x - h.x, c.d - h.d); if (d < bd) { bd = d; best = c; } } return best; };
  function goTo(o, h, x, d, stop) { const dx = x - h.x, dd = d - h.d, L = Math.hypot(dx, dd); if (L > (stop || 0.15)) o.move = { x: dx / L, d: dd / L }; }
  function lose(S, st, x, d, text, pen) { st.loss += pen; S.fx.push({ type: 'gain', hero: st.h.id, x, y: 1.5, d, text: text + '  −' + pen + ' 符石', color: '#ff6b7c' }); }
  /** AI 的「想一想」：目标换了就先愣 sec 秒再动，免得比真人快太多。返回 true 表示还在想。 */
  function pause(st, key, sec) { if (st.tgt !== key) { st.tgt = key; st.until = st.R.t + sec; } return st.R.t < st.until; }
  /**
   * 沿格子之间的缝走到目标格（不会踩到别的格子）：在横缝上对准目标的列，再从缝里走进去。
   * side：指定从目标格的哪一侧（-1 下 / +1 上）进；不传就走离自己近的那一侧。
   */
  function laneTo(o, h, st, tx, td, side) {
    if (st.entering) {                                             // 正在从缝里走进目标格：走到底
      if (Math.hypot(h.x - st.ex, h.d - st.ed) < 0.08) st.entering = false; else { goTo(o, h, st.ex, st.ed, 0.04); return; }
    }
    const Lx = lane(h.x, st.x0), Ld = lane(h.d, st.d0), onV = Math.abs(h.x - Lx) < 0.15, onH = Math.abs(h.d - Ld) < 0.15;
    const Td = side ? td + side * CELL / 2 : (Math.abs(h.d - (td - CELL / 2)) < Math.abs(h.d - (td + CELL / 2)) ? td - CELL / 2 : td + CELL / 2);
    if (onH && Math.abs(h.d - Td) < 0.15) {
      if (Math.abs(h.x - tx) < 0.15) { st.entering = true; st.ex = tx; st.ed = td; goTo(o, h, tx, td, 0.04); } else goTo(o, h, tx, h.d, 0.1);
      return;
    }
    if (onV) { goTo(o, h, h.x, Td, 0.1); return; }                  // 在竖缝上：顺着缝走到那条横缝
    if (onH) { goTo(o, h, Lx, h.d, 0.05); return; }                 // 在别的横缝上：先横着走到最近的竖缝
    if (Math.abs(h.x - Lx) < Math.abs(h.d - Ld)) goTo(o, h, Lx, h.d, 0.05); else goTo(o, h, h.x, Ld, 0.05);      // 在格子里面：先退到最近的缝上
  }

  /** 在格子区外面沿着外沿走到入口 (ex, ed)，不穿过格子区。返回 true 表示到了。边：0 上 / 1 右 / 2 下 / 3 左。 */
  function toEntry(o, h, st, ex, ed) {
    const far = st.half + 0.8;
    if (Math.hypot(h.x - ex, h.d - ed) < 0.15) return true;
    const side = (x, d) => { const dx = x - st.x0, dd = d - st.d0; return Math.abs(dd) / far >= Math.abs(dx) / far ? (dd > 0 ? 0 : 2) : (dx > 0 ? 1 : 3); };
    const hs = side(h.x, h.d), ts = side(ex, ed), cw = (ts - hs + 4) % 4, ccw = (hs - ts + 4) % 4;
    if (!cw && !ccw) { goTo(o, h, ex, ed, 0.1); return false; }                                                               // 同一条边：直接走过去（两点都在这条外沿上）
    const corner = k => [(k === 0 || k === 1) ? st.x0 + far : st.x0 - far, (k === 0 || k === 3) ? st.d0 + far : st.d0 - far];      // 边 k 和它下一条边之间的角
    let k = cw <= ccw ? hs : (hs + 3) % 4, c = corner(k);                                                                     // 走哪边近，就先到两条边之间的那个角
    if (Math.hypot(h.x - c[0], h.d - c[1]) < 0.15) {                                                                          // 已经站在这个角上：算作到了下一条边
      const ns = cw <= ccw ? (hs + 1) % 4 : (hs + 3) % 4;
      if (ns === ts) { goTo(o, h, ex, ed, 0.1); return false; }
      c = corner(ns);
    }
    goTo(o, h, c[0], c[1], 0.1);
    return false;
  }

  // ---------------------------------------------------------------- 1. 符文踏板
  P.runes = {
    name: '符文踏板', n: 3, hint: '看符文亮起的顺序，按同样的顺序踩上去',
    init(S, R, st) {
      st.pads = [];
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) st.pads.push(prop(R, 'ptile', cx(st, i), cd(st, j), 0.6, { owner: st.h.id, idx: j * 3 + i, col: 0x7a5af0 }));
      st.round = 0; this.next(S, st);
    },
    next(S, st) {                                             // 下一轮：多亮一块
      st.seq = []; for (let k = 0; k < 3 + st.round; k++) st.seq.push(Math.floor(st.rnd() * 9));
      st.step = 0; st.phase = 'show'; st.t = 0.8; st.showI = -1; st.on = this.under(st);
      for (const p of st.pads) { p.lit = 0; p.bad = 0; }
    },
    under(st) { for (const p of st.pads) if (Math.hypot(st.h.x - p.x, st.h.d - p.d) < 0.45) return p.idx; return -1; },
    tick(S, R, st, dt) {
      for (const p of st.pads) p.lit = Math.max(0, p.lit - dt * 2.2);
      if (st.done) return;
      st.t -= dt;
      if (st.phase === 'show') {                              // 依次点亮给玩家看
        if (st.t > 0) return;
        st.showI++;
        if (st.showI >= st.seq.length) { st.phase = 'input'; st.on = this.under(st); }
        else { st.pads[st.seq[st.showI]].lit = 1; st.t = 0.55; }
        return;
      }
      if (st.phase === 'wait' || st.phase === 'fail') { if (st.t <= 0) this.next(S, st); return; }
      const cur = this.under(st);                             // 踩到哪块
      if (cur === st.on) return;
      st.on = cur;
      if (cur < 0) return;
      const p = st.pads[cur];
      if (cur === st.seq[st.step]) {
        p.lit = 1; st.step++;
        if (st.step >= st.seq.length) { st.round++; if (st.round >= 3) st.done = true; else { st.phase = 'wait'; st.t = 0.7; } }
      } else { p.bad = 1; p.lit = 1; st.phase = 'fail'; st.t = 0.9; lose(S, st, p.x, p.d, '踩错了', CFG.PUZ_PEN.runes); }
    },
    progress(st) { return Math.min(1, (st.round + (st.phase === 'input' ? st.step / st.seq.length : 0)) / 3); },
    ai(S, o, h, st) { if (st.done || st.phase !== 'input') return; const p = st.pads[st.seq[st.step]]; if (!pause(st, 'r' + st.round + ':' + st.step, 0.5)) laneTo(o, h, st, p.x, p.d); },
    use() { return false; },
  };

  // ---------------------------------------------------------------- 2. 推石归位
  P.sokoban = {
    name: '推石归位', n: 5, hint: '把三块石块推进金色的圈里',
    init(S, R, st) {
      st.n = 5; st.blocks = []; st.targets = [];
      const fi = st.rnd() < 0.5, fj = st.rnd() < 0.5, f = (v, fl) => (fl ? 4 - v : v);      // 随机镜像一下，起点和目标都跟着翻
      [[1, 1, 1, 4], [2, 3, 2, 0], [3, 2, 3, 4]].forEach(([bi, bj, ti, tj]) => {
        const b = [f(bi, fi), f(bj, fj)], t = [f(ti, fi), f(tj, fj)];
        st.targets.push(prop(R, 'ppad', cx(st, t[0]), cd(st, t[1]), 0.6, { owner: st.h.id }));
        st.blocks.push(prop(R, 'pblock', cx(st, b[0]), cd(st, b[1]), 0.6, { owner: st.h.id, i: b[0], j: b[1], ti: t[0], tj: t[1], si: b[0], sj: b[1], stuckT: 0 }));
      });
    },
    blockAt(st, i, j) { return st.blocks.find(b => b.i === i && b.j === j) || null; },
    tick(S, R, st, dt) {
      const h = st.h;
      for (const b of st.blocks) {
        const on = b.i === b.ti && b.j === b.tj;
        b.lit = on ? 1 : 0; b.x += (cx(st, b.i) - b.x) * Math.min(1, dt * 14); b.d += (cd(st, b.j) - b.d) * Math.min(1, dt * 14);
        if (!on && (b.i === 0 || b.i === st.n - 1) && (b.j === 0 || b.j === st.n - 1)) {      // 推进了死角：1.2 秒后退回起点
          b.stuckT += dt;
          if (b.stuckT > 1.2) { b.i = b.si; b.j = b.sj; b.stuckT = 0; lose(S, st, b.x, b.d, '石块卡住了，退回原位', CFG.PUZ_PEN.sokoban); }
        } else b.stuckT = 0;
      }
      if (st.done) return;
      if (st.blocks.every(b => b.i === b.ti && b.j === b.tj)) { st.done = true; return; }
      // 人走到石块跟前（离石块中心 0.6 米以内）就顺着靠近的方向推；推不动就被挡在石块边上
      const b = st.blocks.find(b => Math.abs(h.x - b.x) < 0.6 && Math.abs(h.d - b.d) < 0.6);
      if (!b) return;
      const dx = h.x - b.x, dd = h.d - b.d, di = Math.abs(dx) > Math.abs(dd) ? -Math.sign(dx) : 0, dj = di ? 0 : -Math.sign(dd);      // 人在石块的哪一侧，就往对面推
      if (inGrid(st, b.i + di, b.j + dj) && !this.blockAt(st, b.i + di, b.j + dj)) { b.i += di; b.j += dj; st.pushes = (st.pushes || 0) + 1; }
      else if (di) h.x = b.x - di * 0.62; else h.d = b.d - dj * 0.62;
    },
    progress(st) { return st.blocks.filter(b => b.i === b.ti && b.j === b.tj).length / 3; },
    ai(S, o, h, st) {
      if (st.done) return;
      const pushes = st.pushes || 0;
      if (st.pushing) {                                          // 正在顶石块：顶到动了一下为止，然后停下来想一想
        if (pushes !== st.pushAt) { st.pushing = false; st.tb = null; return; }
        goTo(o, h, st.tb.x, st.tb.d, 0.05); return;
      }
      if (st.entering) {                                         // 正在沿格子缝走进「石块后面」那一格
        if (Math.hypot(h.x - st.ex, h.d - st.ed) < 0.12) { st.entering = false; st.pushing = true; st.pushAt = pushes; goTo(o, h, st.tb.x, st.tb.d, 0.05); return; }
        laneTo(o, h, st, st.ex, st.ed, st.side); return;
      }
      for (let k = 0; k < st.blocks.length; k++) {
        const b = st.blocks[k], di = b.ti - b.i, dj = b.tj - b.j;
        if ((!di && !dj) || b.stuckT > 0) continue;
        for (const ax of (di && dj ? [0, 1] : di ? [0] : [1])) {                               // 两条轴都要挪时先沿 i 轴推（ax = 0），否则沿唯一那条
          const sg = ax ? Math.sign(dj) : Math.sign(di), bi = ax ? b.i : b.i - sg, bj = ax ? b.j - sg : b.j;
          if (!inGrid(st, bi, bj) || this.blockAt(st, bi, bj) || this.blockAt(st, ax ? b.i : b.i + sg, ax ? b.j + sg : b.j)) continue;      // 后面站不了人、或前面被别的石块挡住：换一条轴
          if (pause(st, 'b' + k + ':' + ax + ':' + pushes, 0.7)) return;
          st.tb = b; st.side = ax ? -sg : 0;                                                      // 从远离石块的那一侧走进后面那一格
          laneTo(o, h, st, cx(st, bi), cd(st, bj), st.side);
          return;
        }
      }
    },
    use() { return false; },
  };

  // ---------------------------------------------------------------- 3. 翻牌配对
  P.pairs = {
    name: '翻牌配对', n: 4, rows: 3, hint: '走到牌旁边按空格翻开，两张一样就配成一对',
    init(S, R, st) {
      st.n = 4; st.rows = 3;
      const syms = []; for (let k = 0; k < 6; k++) syms.push(k, k);
      for (let k = syms.length - 1; k > 0; k--) { const t = Math.floor(st.rnd() * (k + 1)), tmp = syms[k]; syms[k] = syms[t]; syms[t] = tmp; }
      st.cards = [];
      for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) st.cards.push(prop(R, 'pcard', cx(st, i), cd(st, j), 0.55, { owner: st.h.id, idx: j * 4 + i, sym: syms[j * 4 + i], face: 0, ok: 0 }));
      st.open = []; st.hold = 0; st.seen = {}; st.aim = null;
    },
    flip(S, st, c) {
      if (c.ok || c.face || st.open.length >= 2 || st.hold > 0) return false;
      c.face = 1; st.seen[c.idx] = c.sym; st.open.push(c);
      if (st.open.length === 2) {
        if (st.open[0].sym === st.open[1].sym) { for (const o of st.open) o.ok = 1; st.open = []; if (st.cards.every(k => k.ok)) st.done = true; }
        else { st.hold = 0.7; lose(S, st, c.x, c.d, '没配上', CFG.PUZ_PEN.pairs); }
      }
      return true;
    },
    tick(S, R, st, dt) { if (st.hold > 0) { st.hold -= dt; if (st.hold <= 0) { for (const o of st.open) o.face = 0; st.open = []; } } },
    progress(st) { return st.cards.filter(c => c.ok).length / 12; },
    unknown(st) { let bd = 1e9, t = null; for (const c of st.cards) if (!c.ok && !c.face && st.seen[c.idx] == null) { const d = Math.hypot(c.x - st.h.x, c.d - st.h.d); if (d < bd) { bd = d; t = c; } } return t; },
    pick(st) {                                                                                // 下一张翻哪张
      const open = st.open[0];
      if (open) return st.cards.find(c => c !== open && !c.ok && !c.face && st.seen[c.idx] === open.sym) || this.unknown(st);      // 刚翻开一张：去找记得的配对
      const by = {};                                                                          // 两张都见过又没配上的
      for (const c of st.cards) if (!c.ok && !c.face && st.seen[c.idx] != null) (by[st.seen[c.idx]] = by[st.seen[c.idx]] || []).push(c);
      for (const k in by) if (by[k].length >= 2) return by[k][0];
      return this.unknown(st);
    },
    ai(S, o, h, st) {
      if (st.done || st.open.length >= 2 || st.hold > 0) return;
      let t = st.aim;                                                                         // 认准一张牌走过去，不中途换目标
      if (!t || t.ok || t.face || (t !== st.open[0] && st.seen[t.idx] != null)) t = st.aim = this.pick(st);
      if (!t) return;
      if (Math.hypot(t.x - h.x, t.d - h.d) < 1.25) { if (!pause(st, 'c' + t.idx + ':' + st.open.length, 0.9)) { this.flip(S, st, t); st.aim = null; } }
      else goTo(o, h, t.x, t.d, 1.0);
    },
    use(S, st) { const c = nearest(st.cards.filter(c => !c.ok && !c.face), st.h, 1.3); return c ? this.flip(S, st, c) : false; },
  };

  // ---------------------------------------------------------------- 4. 折光引线
  P.mirror = {
    name: '折光引线', n: 5, hint: '走到镜子旁边按空格转动它，让光束一路照到水晶',
    init(S, R, st) {
      st.n = 5;
      prop(R, 'pemitter', cx(st, -1), cd(st, 2), 0.5, { owner: st.h.id });
      st.crystal = prop(R, 'pcrystal', cx(st, 4), cd(st, 2), 0.5, { owner: st.h.id });
      st.mirrors = [[1, 2, 0], [1, 4, 1], [4, 4, 1]].map(([i, j, want]) => prop(R, 'pmirror', cx(st, i), cd(st, j), 0.5, { owner: st.h.id, i, j, want, rot: 1 - want }));      // 开局三面都是反的
      st.segs = []; this.trace(S, st);
    },
    trace(S, st) {                                          // 从发射器沿光路走一遍：照过几面镜子、最后停在哪
      let i = -1, j = 2, dir = 'r', passed = 0, hit = false;
      const pts = [[cx(st, -1), cd(st, 2)]];
      for (let guard = 0; guard < 30; guard++) {
        i += DIR[dir][0]; j += DIR[dir][1];
        pts.push([cx(st, i), cd(st, j)]);
        if (i >= st.n || i < -1 || j < 0 || j >= st.n) break;
        const m = st.mirrors.find(m => m.i === i && m.j === j);
        if (m) { if (m.rot !== m.want) break; passed++; dir = TURN[m.rot][dir]; }
        if (i === 4 && j === 2) { hit = true; break; }
      }
      st.passed = passed; st.crystal.lit = hit ? 1 : 0;
      st.mirrors.forEach((m, k) => { m.lit = k < passed ? 1 : 0; });
      for (const p of st.segs) p.dead = true;
      st.segs = [];
      for (let k = 0; k + 1 < pts.length; k++) st.segs.push(prop(S.room, 'pbeam', (pts[k][0] + pts[k + 1][0]) / 2, (pts[k][1] + pts[k + 1][1]) / 2, 0, { owner: st.h.id, len: Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]), ang: Math.atan2(pts[k + 1][1] - pts[k][1], pts[k + 1][0] - pts[k][0]) }));
      S.room.props = S.room.props.filter(p => !p.dead);
      if (hit) st.done = true;
    },
    turn(S, st, m) { m.rot = 1 - m.rot; lose(S, st, m.x, m.d, '转了镜子', CFG.PUZ_PEN.mirror); this.trace(S, st); },
    tick() {},
    progress(st) { return st.crystal.lit ? 1 : st.passed / 3; },
    ai(S, o, h, st) {
      if (st.done) return;
      const m = st.mirrors[st.passed];                     // 光束停在第几面镜子前，就去转它
      if (!m) return;
      if (Math.hypot(m.x - h.x, m.d - h.d) < 1.2) { if (!pause(st, 'm' + st.passed, 1.8)) this.turn(S, st, m); } else goTo(o, h, m.x, m.d, 0.9);
    },
    use(S, st) { const m = nearest(st.mirrors, st.h, 1.3); if (!m) return false; this.turn(S, st, m); return true; },
  };

  // ---------------------------------------------------------------- 5. 点灯锁阵
  P.lamps = {
    name: '点灯锁阵', n: 3, hint: '踩一盏灯，它和上下左右四盏都会明暗翻转；把九盏全点亮',
    init(S, R, st) {
      st.lamps = [];
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) st.lamps.push(prop(R, 'plamp', cx(st, i), cd(st, j), 0.6, { owner: st.h.id, idx: j * 3 + i, on: 1 }));
      st.sol = []; while (st.sol.length < 3) { const k = Math.floor(st.rnd() * 9); if (!st.sol.includes(k)) st.sol.push(k); }      // 从全亮出发按这 3 盏各一次：所以再各踩一次就全亮
      for (const k of st.sol) this.toggle(st, k);
      st.pressed = {}; st.on = this.under(st); this.sync(st);
    },
    toggle(st, k) { const i = k % 3, j = Math.floor(k / 3); for (const [a, b] of [[i, j], [i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (a >= 0 && a < 3 && b >= 0 && b < 3) st.lamps[b * 3 + a].on ^= 1; },
    under(st) { for (const l of st.lamps) if (Math.hypot(st.h.x - l.x, st.h.d - l.d) < 0.4) return l.idx; return -1; },
    sync(st) { st.lit = st.lamps.filter(l => l.on).length; for (const l of st.lamps) l.lit = l.on ? 1 : 0; if (st.lit === 9) st.done = true; },
    tick(S, R, st) {
      if (st.done) return;
      const cur = this.under(st);
      if (cur === st.on) return;
      st.on = cur;
      if (cur < 0) return;
      this.toggle(st, cur); st.pressed[cur] = (st.pressed[cur] || 0) + 1; st.presses = (st.presses || 0) + 1;
      if (!st.sol.includes(cur)) lose(S, st, st.lamps[cur].x, st.lamps[cur].d, '点错了灯', CFG.PUZ_PEN.lamps);
      this.sync(st);
    },
    progress(st) { return st.lit / 9; },
    ai(S, o, h, st) {
      if (st.done) return;
      const next = st.sol.find(k => (st.pressed[k] || 0) % 2 === 0);
      if (next == null || pause(st, 'l' + next + ':' + (st.pressed[next] || 0), 1.5)) return;
      const l = st.lamps[next], i = next % 3, j = Math.floor(next / 3), far = st.half + 0.8, out = st.half + 0.6;
      const inside = Math.abs(h.x - st.x0) <= out && Math.abs(h.d - st.d0) <= out;
      if (st.mode === 'enter' && (st.presses || 0) !== st.entN) { st.mode = null; st.go = 0; }               // 踩到灯了：重新打算
      if (st.mode !== 'enter' && inside) {                         // 1. 还在格子区里：斜着退到最近的格子缝交点，再顺着缝走到外面
        if (st.mode !== 'leave') { st.mode = 'leave'; st.left = false; st.kx = lane(h.x, st.x0); st.kd = lane(h.d, st.d0); }
        if (!st.left && Math.hypot(h.x - st.kx, h.d - st.kd) > 0.1) { goTo(o, h, st.kx, st.kd, 0.05); return; }
        st.left = true;                                            // 到交点了：往外走，出去之前不回头
        if (Math.abs(h.d - st.d0) > Math.abs(h.x - st.x0)) goTo(o, h, h.x, h.d > st.d0 ? st.d0 + far : st.d0 - far, 0.05); else goTo(o, h, h.x > st.x0 ? st.x0 + far : st.x0 - far, h.d, 0.05);
        return;
      }
      // 2. 在外面：走到这一盏的入口外侧（从它靠外的那一边进去；正中间那盏从格子缝交点斜着进）
      if (st.mode !== 'enter') {
        st.mode = 'enter'; st.go = 0; st.entN = st.presses || 0;
        if (j === 0) { st.ex = l.x; st.ed = st.d0 - far; } else if (j === 2) { st.ex = l.x; st.ed = st.d0 + far; } else if (i === 0) { st.ex = st.x0 - far; st.ed = l.d; } else if (i === 2) { st.ex = st.x0 + far; st.ed = l.d; }
        else { st.ex = h.x > st.x0 ? st.x0 + 0.75 : st.x0 - 0.75; st.ed = h.d > st.d0 ? st.d0 + far : st.d0 - far; }
      }
      if (!st.go) { if (!toEntry(o, h, st, st.ex, st.ed)) return; st.go = 1; }      // 沿着外沿走到入口（不穿过格子区）
      if (i === 1 && j === 1 && st.go < 2) {                       // 3. 正中间那盏：先顺着竖缝走到交点，再斜着走进去
        const kd = h.d > st.d0 ? st.d0 + 0.75 : st.d0 - 0.75;
        if (Math.abs(h.d - kd) > 0.1) { goTo(o, h, st.ex, kd, 0.05); return; }
        st.go = 2;
      }
      goTo(o, h, l.x, l.d, 0.05);                                  // 走进去踩它
    },
    use() { return false; },
  };

  P.list = ['runes', 'sokoban', 'pairs', 'mirror', 'lamps'];
  P.pick = R => P.list[Math.floor(R.rnd() * P.list.length)];

  /** 开局：每人一个解题台，站到自己那块地的下面。 */
  P.start = function (S) {
    const R = S.room, n = S.heroes.length, V = P[R.variant];
    S.heroes.forEach((h, i) => {
      const st = { h, type: R.variant, x0: (i - (n - 1) / 2) * 9, d0: 16, n: V.n, half: V.n * CELL / 2, rnd: R.rnd, R, prog: 0, loss: 0, done: false };
      h.station = st; h.stat = { time: 0, prog: 0, loss: 0 };
      prop(R, 'pbase', st.x0, st.d0, 0, { owner: st.h.id, w: st.n * CELL, h: (V.rows || V.n) * CELL });      // 解题台的底板（只是给画面看的）
      V.init(S, R, st);
      h.x = st.x0; h.d = st.d0 - st.half - 1.2;
    });
  };
  /** 推进一帧：每个解题台各自更新，记下完成度；到时间或全员解完就结算。 */
  P.tick = function (S, dt) {
    const R = S.room;
    R.t += dt;
    let all = true;
    for (const h of S.heroes) {
      const st = h.station, V = P[st.type];
      V.tick(S, R, st, dt);
      st.prog = V.progress(st); h.stat.prog = st.prog; h.stat.time = Math.min(R.t, R.dur); h.stat.loss = st.loss;
      if (st.prog >= 1) { if (st.finishT == null) st.finishT = R.t; st.done = true; }      // 完成度满了就算解完，记下用时（越短奖励越高）
      if (!st.done) all = false;
    }
    if (all && R.doneAt == null) R.doneAt = R.t;
    if (R.t >= R.dur || (R.doneAt != null && R.t - R.doneAt > 1)) P.end(S);
  };
  P.end = function (S) {
    const R = S.room, k = 1 + 0.6 * R.act;
    R.res = { kind: 'puzzle', variant: R.variant, members: S.heroes.map(h => {
      const st = h.station, tf = st.finishT != null ? 1 + CFG.PUZ_TIME_BONUS * Math.max(0, 1 - st.finishT / R.dur) : 1;      // 用时系数：提前解完按比例加奖励
      const frag = Math.min(CFG.PUZ_FRAG_MAX, Math.round(CFG.PUZ_FRAG_MAX * st.prog * tf));
      return { charId: h.charId, prog: st.prog, loss: st.loss, time: st.finishT == null ? null : +st.finishT.toFixed(1), mul: +tf.toFixed(2), soul: Math.max(0, Math.round(CFG.PUZ_SOUL * k * st.prog * tf) + CFG.PUZ_BASE_SOUL - st.loss), frag, hp: Math.round(h.hp),
        tier: frag >= CFG.PUZ_FRAG_TIER2 ? 2 : frag >= CFG.PUZ_FRAG_TIER1 ? 1 : 0 };
    }) };
    R.over = true;
  };
  /** 队友怎么解：每个谜题自己的解法。 */
  P.ai = function (S, o, h) { if (h.station && !S.room.over) P[h.station.type].ai(S, o, h, h.station); };
  /** 队长身边现在能按空格操作的东西（给界面画提示用）：返回 { x, d, y, label }（y 是提示画在多高） 或 null。 */
  P.prompt = function (S) {
    const st = S.p.station;
    if (!st || S.room.over) return null;
    if (st.type === 'pairs') { const c = nearest(st.cards.filter(c => !c.ok && !c.face), st.h, 1.3); return c ? { x: c.x, d: c.d, y: 1.0, label: '翻开' } : null; }
    if (st.type === 'mirror') { const m = nearest(st.mirrors, st.h, 1.3); return m ? { x: m.x, d: m.d, y: 0.5, label: '转动' } : null; }
    return null;
  };
  /** 队长按空格：对身边能操作的东西（牌、镜子）用一下。 */
  P.use = function (S) { const st = S.p.station; return st && !S.room.over ? P[st.type].use(S, st) : false; };
})(globalThis.G = globalThis.G || {});
