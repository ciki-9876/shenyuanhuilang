/* 深渊回廊 — 跳字分层系统。画面状态 = f(命中列表, 时间, 层级)，没有 DOM、没有隐藏状态。
 *
 * 改编自「机制拆解」系列第 4 期「跳字老虎机」的 src/dmgtext.js
 * （作者：粑粑柑（梭哈ai版），仓库 holooooo/mechanics-breakdown，MIT 协议）。
 * 沿用它的八层方法论：每层只比上一层多一件事。
 * 相对原版的三处改动：
 *   1. 每条命中自带屏幕坐标 (x, y)，因为游戏里命中点分散在各个敌人身上；
 *   2. 顿帧时长按命中类型区分（轻击 / 法术 / 重击），避免连射时画面一直卡住；
 *   3. 字号按「伤害 ÷ 当前基础伤害」取对数，而不是按伤害的绝对值——本作伤害会随时间指数膨胀。
 *   4. 游戏里命中的时间戳是模拟时间（已经扣掉顿帧），layout 传 simTime:true 时不再二次扭曲。
 */
(function (G) {
  'use strict';
  const U = G.U;
  const clamp = U.clamp, easeOut = U.easeOut, smooth = U.smooth, easeOutBack = U.easeOutBack, hash = U.hash;

  const LEVELS = [
    { id: 0, key: 'show',   name: '能显示', add: '在命中点写出数字，0.8 秒后消失' },
    { id: 1, key: 'move',   name: '动起来', add: '上飘 + 淡出 + 随机横向偏移' },
    { id: 2, key: 'pop',    name: '弹出来', add: '回弹放大（easeOutBack）+ 粗描边 + 错开位置' },
    { id: 3, key: 'rank',   name: '分等级', add: '字号随伤害取对数；暴击变大、变色、倾斜、抖动' },
    { id: 4, key: 'impact', name: '打击感', add: '暴击顿帧 + 震屏 + 闪白 + 火花 + 抛物线飞出' },
    { id: 5, key: 'stack',  name: '攒起来', add: '连击合并成一个滚动总数，数字往上“数”' },
    { id: 6, key: 'grow',   name: '涨上去', add: '万 / 亿缩写' },
    { id: 7, key: 'tidy',   name: '收得住', add: '同屏上限：超出的数字淡出而不是消失' },
  ];

  // ---------------------------------------------------------------- 数字格式化
  const ZH = [[1e16, '京'], [1e12, '兆'], [1e8, '亿'], [1e4, '万']];
  function short(n, table, min) {
    for (const [v, u] of table) if (n >= v && n >= min) {
      const x = n / v, d = x >= 100 ? 0 : x >= 10 ? 1 : 2;
      return (d ? x.toFixed(d).replace(/\.?0+$/, '') : String(Math.round(x))) + u;
    }
    return String(Math.round(n));
  }
  /** fmt(12345678,'zh') -> '1235万'；'raw' -> '12345678' */
  function fmt(n, style) {
    n = Math.max(0, n);
    if (style === 'zh') return short(n, ZH, 1e5);
    return String(Math.round(n));
  }

  const ELEMENTS = {
    phys:   { fill: ['#ffffff', '#dfe6ee'], stroke: '#1a1f2b' },
    wind:   { fill: ['#eafff0', '#6fe0a0'], stroke: '#06280f' },
    quant:  { fill: ['#eef0ff', '#7f8cff'], stroke: '#0a0e3a' },
    imag:   { fill: ['#fff6c8', '#ffc94a'], stroke: '#3a2600' },
    ice:    { fill: ['#e9fbff', '#6fd3ff'], stroke: '#06283a' },
    elec:   { fill: ['#f1dcff', '#a46bff'], stroke: '#1d0a3a' },
    fire:   { fill: ['#ffd36b', '#ff5a1f'], stroke: '#3a0c00' },
    crit:   { fill: ['#fff6a8', '#ffb21a', '#ff3d1a'], stroke: '#2a0800' },
  };

  // ---------------------------------------------------------------- 命中记录
  /** 一条命中。o: { amount, crit, el, kind('hit'|'tick'), stop, heavy, x, y } */
  function makeHit(i, t, o) {
    return {
      i, t, eid: o.eid, wx: o.wx, wy: o.wy, wd: o.wd, amount: o.amount, crit: !!o.crit, el: o.crit && o.el === 'phys' ? 'crit' : o.el,
      kind: o.kind || 'hit', stop: o.stop || 0, heavy: !!o.heavy, x: o.x, y: o.y,
      jx: hash(i, 11) * 2 - 1, jy: hash(i, 13) * 2 - 1, slot: i % 4,
    };
  }
  /** 追加一条命中：编号、槽位、连击链（与上一条间隔 < 0.36 秒归为一链）。 */
  function append(hits, h) {
    const last = hits[hits.length - 1];
    h.i = hits.length; h.slot = h.i % 4;
    h.chain = last ? (h.t - last.t > 0.36 ? last.chain + 1 : last.chain) : 0;
    hits.push(h);
    return h;
  }
  /** 按时间排好序后调用：重新编号 + 连击链（间隔 < 0.36 秒归为一链）。 */
  function chainHits(hits) {
    hits.forEach((h, k) => { h.i = k; h.slot = k % 4; });
    let chain = -1, last = -9;
    for (const h of hits) { if (h.t - last > 0.36) chain++; h.chain = chain; last = h.t; }
    return hits;
  }

  // ---------------------------------------------------------------- 顿帧（时间扭曲）
  /** 画面时间 = 真实时间 − 已经发生的暴击顿帧。游戏主循环用它决定这一帧模拟推进多少。 */
  function warp(t, hits, L) {
    if (L < 4) return t;
    let w = t;
    for (const h of hits) { if (h.t >= t) break; if (h.crit) w -= Math.min(t - h.t, h.stop); }
    return w;
  }

  // ---------------------------------------------------------------- 主函数
  /**
   * layout(hits, t, L, opt) -> { nums, sparks, stars, shake:[dx,dy], flash, stopped, total }
   * opt: { px 缩放, style 数字格式, cap 同屏上限, tx/ty 连击总数的固定位置, ref 当前基础伤害 }
   */
  function layout(hits, t, L, opt) {
    opt = opt || {};
    const px = opt.px || 1, style = opt.style || (L >= 6 ? 'zh' : 'raw'), cap = opt.cap || 7;
    const tx = opt.tx || 0, ty = opt.ty || 0, ref = opt.ref || 100;
    const W = opt.simTime ? (x => x) : (x => warp(x, hits, L));
    const tw = W(t);
    const out = { nums: [], sparks: [], stars: [], shake: [0, 0], flash: 0, stopped: false, total: null };
    const past = [];
    for (const h of hits) { if (h.t > t) break; if (t - h.t < 2.6) past.push(h); }

    for (const h of past) {
      const age = tw - W(h.t);
      // 命中星芒：所有层都有，作为“命中”的参照
      if (age < 0.22) out.stars.push({ k: age / 0.22, crit: h.crit && L >= 3, x: h.x, y: h.y, el: h.el, heavy: h.heavy });
      if (L >= 4) {
        if (h.own !== false && h.crit && age < 0.32) {
          const a = Math.pow(1 - age / 0.32, 2) * 16 * px * (h.heavy ? 1.6 : 1);
          out.shake[0] += Math.sin(age * 95 + h.i) * a;
          out.shake[1] += Math.cos(age * 77 + h.i * 2) * a * 0.7;
        }
        if (h.own !== false && age < 0.09) out.flash = Math.max(out.flash, (h.crit ? 1 : 0.45) * (1 - age / 0.09));
        if (age < 0.45) {
          const n = h.crit ? 16 : h.kind === 'tick' ? 3 : 7;
          for (let k = 0; k < n; k++) {
            const ang = (hash(h.i * 31 + k, 5) * 2 - 1) * Math.PI * 0.9 - Math.PI / 2 + (h.i % 2 ? 0.4 : -0.4);
            const sp = (220 + 520 * hash(h.i * 31 + k, 9)) * (h.crit ? 1.35 : 0.8) * px;
            out.sparks.push({ x: h.x + Math.cos(ang) * sp * age, y: h.y + Math.sin(ang) * sp * age + 900 * px * age * age, life: 1 - age / 0.45, crit: h.crit, el: h.el, ang });
          }
        }
        if (!opt.simTime && h.own !== false && h.crit && age >= 0 && age < h.stop) out.stopped = true;
      } else if (L >= 3 && h.own !== false && h.crit && age < 0.12) {
        out.flash = Math.max(out.flash, 0.3 * (1 - age / 0.12));
      }
      const n = number(h, age, L, px, style, ref);
      if (n) out.nums.push(n);
    }

    // L5+：连击总数（滚动累加）
    if (L >= 5) out.total = totalAt(hits, t, tw, L, px, style, tx, ty, ref, W);

    // L7：连击里的普通数字并进总数（只留前 3 个）；再设同屏上限，保留暴击与最新的，其余淡出
    // L7：只做同屏上限——超出上限的数字淡出而不是消失（本作要求每一次伤害都看得到数字）
    if (L >= 7) {
      if (out.nums.length > cap) {
        const rank = out.nums.map((n, k) => ({ n, k, score: (n.crit ? 1e6 : 0) + n.amount / ref + n.birth * 10 }));
        rank.sort((a, b) => b.score - a.score);
        const keep = new Set(rank.slice(0, cap).map(r => r.k));
        out.nums = out.nums.filter((n, k) => keep.has(k) || (n.alpha *= 0.4, n.tiny = true, true));
      }
    }
    out.flash = clamp(out.flash);
    return out;
  }

  function number(h, age, L, px, style, ref) {
    if (age < 0) return null;
    const tick = h.kind === 'tick';
    if (h.kind === 'break' && age > 1.1) return null;
    if (L >= 5 && tick && age > 0.5) return null;
    const life = L === 0 ? 0.8 : h.crit && L >= 3 ? 1.25 : tick && L >= 5 ? 0.5 : 0.95;
    if (age > life) return null;
    const k = age / life, ox = h.x, oy = h.y;
    const n = {
      text: fmt(h.amount, style), amount: h.amount, crit: h.crit && L >= 3, el: L >= 3 ? h.el : 'phys', birth: h.t,
      x: ox, y: oy - 18 * px, scale: 1, alpha: 1, rot: 0, outline: L >= 2, glow: 0, label: null, size: 44 * px, tiny: false,
    };
    if (h.kind === 'break') { n.label = '破韧'; n.glow = 1; n.size = 46 * px; }   // 破韧伤害：任何层级都单独标出来
    if (L === 0) return n;                                         // 原地出现、原地消失

    // L1：上飘 + 淡出 + 横向随机
    n.x = ox + h.jx * 24 * px;
    n.y = oy - 18 * px - 44 * px * easeOut(k);
    n.alpha = 1 - smooth((k - 0.55) / 0.45);
    if (L === 1) return n;

    // L2：回弹放大 + 错开（4 个槽位轮换，避免叠字）
    n.scale = easeOutBack(age / 0.2, 2.6);
    n.x = ox + (h.jx * 26 + [-40, 34, -16, 48][h.slot]) * px;          // 四槽错开，保证同时命中时数字不叠在一起
    n.y = oy - (14 + [0, 18, 36, 10][h.slot] + h.jy * 12) * px - 40 * px * easeOut(k);
    n.size = 54 * px;
    if (L === 2) return n;

    // L3：字号随伤害取对数（相对当前基础伤害），暴击放大 + 倾斜 + 前 0.15 秒抖动 + 标签
    const mag = clamp(Math.log10(Math.max(0.1, h.amount / ref)) / 1.2 + 0.4, 0, 1.6);
    n.size = (26 + 14 * mag) * px * (tick && L >= 5 ? 0.62 : 1);
    if (n.crit) {
      n.size *= 1.5;
      n.rot = (h.jx >= 0 ? 1 : -1) * 0.12;
      const j = Math.max(0, 1 - age / 0.15) * 7 * px;
      n.x += Math.sin(age * 160) * j;
      n.y += Math.cos(age * 130) * j;
      n.label = '暴击';
      n.glow = 0.5;
      n.scale = easeOutBack(age / 0.24, 3.4);
    }
    if (L === 3) return n;

    // L4：暴击按抛物线飞出（初速度朝上 + 重力），普通字保持上飘
    if (n.crit) {
      const vx = (h.jx >= 0 ? 1 : -1) * (160 + 120 * Math.abs(h.jx)) * px, vy = -620 * px, g = 1250 * px;
      const a = Math.min(age, 0.62);
      n.x = ox + vx * a;
      n.y = oy - 24 * px + vy * a * 0.8 + 0.5 * g * a * a;
      n.glow = 1;
    }
    if (L >= 5 && tick) n.alpha *= 0.75;
    return n;
  }

  function totalAt(hits, t, tw, L, px, style, tx, ty, ref, W) {
    // 找到当前（或刚结束）的连击链
    let cur = null;
    for (const h of hits) { if (h.t > t) break; cur = h.chain; }
    if (cur == null) return null;
    const chain = hits.filter(h => h.chain === cur);
    if (chain.length < 3) return null;
    const done = chain.filter(h => h.t <= t), last = done[done.length - 1], end = chain[chain.length - 1];
    const sinceLast = tw - W(last.t);
    const prev = done.slice(0, -1).reduce((s, h) => s + h.amount, 0), sum = prev + last.amount;
    const shown = prev + (sum - prev) * easeOut(sinceLast / 0.14);     // 往上“数”
    const finished = last === end, after = finished ? t - end.t : 0;
    if (finished && after > 1.7) return null;
    const mag = clamp(Math.log10(Math.max(0.1, shown / ref)) / 2.4, 0, 1.8);
    let scale = 1 + 0.32 * Math.exp(-Math.max(0, sinceLast) * 13), y = ty, alpha = 1, gold = 0;
    if (finished && after > 0.25) {                                    // 收尾：重重一砸，再飘走
      const s = after - 0.25;
      scale = 1 + 0.55 * Math.exp(-Math.max(0, s) * 7) * Math.sin(Math.min(Math.max(0, s) * 22, Math.PI)) + 0.18 * smooth(s / 0.2);
      gold = smooth(s / 0.15);
      y -= 60 * px * smooth((after - 1.1) / 0.6);
      alpha = 1 - smooth((after - 1.2) / 0.5);
    }
    return {
      text: fmt(shown, style), value: shown, count: done.length, x: tx, y, scale, alpha, gold,
      size: (38 + 18 * mag) * px, slam: finished && after > 0.25 && after < 0.5 ? 1 - (after - 0.25) / 0.25 : 0,
    };
  }

  G.dmg = { LEVELS, ELEMENTS, fmt, makeHit, append, chainHits, warp, layout };
})(globalThis.G = globalThis.G || {});
