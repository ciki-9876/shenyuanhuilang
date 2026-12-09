/* 深渊回廊 — 数学小工具、确定性哈希、可播种随机数。不依赖 three.js 和 DOM。 */
(function (G) {
  'use strict';
  const U = G.U = {};

  U.clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  U.lerp = (a, b, k) => a + (b - a) * k;
  U.smooth = x => { x = U.clamp(x); return x * x * (3 - 2 * x); };
  U.easeOut = x => 1 - Math.pow(1 - U.clamp(x), 3);
  U.easeOutBack = (x, k = 2.2) => { x = U.clamp(x); const c3 = k + 1; return 1 + c3 * Math.pow(x - 1, 3) + k * Math.pow(x - 1, 2); };

  /** 确定性哈希：同一个 (i, s) 永远得到同一个 [0,1)。跳字的偏移、抖动都用它，保证可复现。 */
  U.hash = function (i, s = 0) {
    let x = (i * 374761393 + s * 668265263) | 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    x ^= x >>> 16;
    return (x >>> 0) / 4294967296;
  };

  /** 可播种随机数（mulberry32）。同一个种子永远打出同一局。 */
  U.rng = function (seed) {
    let a = seed >>> 0;
    const f = () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.range = (lo, hi) => lo + f() * (hi - lo);
    f.int = n => Math.floor(f() * n);
    /** 按权重抽一个：items = [[值, 权重], ...] */
    f.weighted = items => {
      let total = 0;
      for (const it of items) total += it[1];
      let x = f() * total;
      for (const it of items) { x -= it[1]; if (x <= 0) return it[0]; }
      return items[items.length - 1][0];
    };
    return f;
  };

  U.fmtTime = function (sec) {
    sec = Math.max(0, Math.floor(sec));
    const m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  };
})(globalThis.G = globalThis.G || {});
