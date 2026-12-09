/* 深渊回廊 — 技能动态预览（局外角色页用）。俯视示意图：你在下方，敌人在前方走廊里，
 * 循环播放技能的形状和范围。只读技能数据，不参与战斗。 */
(function (G) {
  'use strict';
  const EL = G.EL;
  const P = { x: 0, y: 0 }, E = [[0, -88], [-48, -128], [48, -138], [0, -168]];      // 玩家与四个敌人的相对位置（像素）

  function line(x, a, b, w, col, alpha) { x.globalAlpha = alpha; x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); x.globalAlpha = 1; }
  function disc(x, p, r, col, alpha) { x.globalAlpha = alpha; x.fillStyle = col; x.beginPath(); x.arc(p[0], p[1], r, 0, 6.2832); x.fill(); x.globalAlpha = 1; }
  function ring(x, p, r, w, col, alpha) { x.globalAlpha = alpha; x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.arc(p[0], p[1], r, 0, 6.2832); x.stroke(); x.globalAlpha = 1; }
  function zap(x, a, b, col, t) {
    x.strokeStyle = col; x.lineWidth = 2.5; x.beginPath(); x.moveTo(a[0], a[1]);
    for (let i = 1; i < 6; i++) { const k = i / 6, j = Math.sin(t * 40 + i * 2.1) * 7; x.lineTo(a[0] + (b[0] - a[0]) * k - (b[1] - a[1]) / 100 * j, a[1] + (b[1] - a[1]) * k + (b[0] - a[0]) / 100 * j); }
    x.lineTo(b[0], b[1]); x.stroke();
  }

  /** 在 canvas 上画第 t 秒的画面。 */
  G.preview = function (cv, charId, slot, t) {
    const info = G.skillInfo(charId, slot, 1), col = EL[info.el].color, glow = EL[info.el].glow;
    const W = cv.width, H = cv.height, x = cv.getContext('2d'), T = 2.6, k = (t % T) / T;        // 每 2.6 秒循环一次
    x.clearRect(0, 0, W, H);
    x.fillStyle = '#0d0a14'; x.fillRect(0, 0, W, H);
    // 走廊
    x.fillStyle = '#1b1526'; x.fillRect(W / 2 - 84, 0, 168, H);
    x.strokeStyle = 'rgba(255,255,255,0.07)'; x.lineWidth = 1;
    for (let i = 0; i < 12; i++) { x.beginPath(); x.moveTo(W / 2 - 84, i * 26); x.lineTo(W / 2 + 84, i * 26); x.stroke(); }
    const px = W / 2, py = H - 26, at = (p, pull) => [px + p[0] * (pull || 1), py + p[1] * (pull || 1)];
    const hit = {};                                     // 记录本帧哪些敌人被打中，用来闪一下
    switch (info.fx) {
      case 'bolt': {
        const n = Math.floor(k * 8), f = (k * 8) % 1;
        for (let i = 0; i < n; i++) hit[0] = 0.4;
        if (f < 0.7) { const a = at(P), b = at(E[0]); line(x, a, [a[0] + (b[0] - a[0]) * f / 0.7, a[1] + (b[1] - a[1]) * f / 0.7], 3, col, 1); }
        hit[0] = 1;
        break;
      }
      case 'beam': {
        const ch = Math.min(1, k / 0.45), fire = k >= 0.5 && k < 0.72;
        if (k < 0.5) { ring(x, at(P), 8 + ch * 8, 2, glow, 0.8); }
        if (fire) { const a = at(P), b = at([0, -260]); line(x, a, b, 4 + ch * 12, glow, 0.55); line(x, a, b, 2 + ch * 4, '#fff', 0.9); for (let i = 0; i < 4; i++) hit[i] = 1; }
        break;
      }
      case 'sweep': {
        const a0 = k < 0.3 ? (k / 0.3) : 9;
        if (k < 0.3) { x.globalAlpha = 0.5 * (1 - k / 0.3) + 0.2; x.fillStyle = glow; x.beginPath(); x.moveTo(px, py); x.arc(px, py, 120, Math.PI * (1.1 + a0 * 0.8), Math.PI * (1.1 + a0 * 0.8 + 0.9)); x.closePath(); x.fill(); x.globalAlpha = 1; }
        for (let i = 0; i < 4; i++) if (E[i][1] > -120) hit[i] = k < 0.3 ? 1 : 0;
        break;
      }
      case 'nova': {
        const r = k * 260;
        if (k < 0.6) { ring(x, at(P), r, 6 * (1 - k) + 1, glow, 1 - k); ring(x, at(P), r * 0.7, 2, col, 0.5 * (1 - k)); }
        for (let i = 0; i < 4; i++) { const d = Math.hypot(E[i][0], E[i][1]); if (r > d && k < 0.6) hit[i] = 1; }
        break;
      }
      case 'chain': {
        const n = Math.min(3, Math.floor(k * 12));
        for (let i = 0; i <= n && i < 3; i++) { zap(x, at(i ? E[i - 1] : P), at(E[i]), col, t + i); hit[i] = 1; }
        break;
      }
      case 'meteor': case 'vortex': {
        const c = at(E[0], info.fx === 'vortex' ? 1 - Math.min(1, k / 0.45) * 0.6 : 1), go = k >= 0.5;
        if (!go) { ring(x, c, 34, 2, glow, 0.4 + k); if (info.fx === 'vortex') for (let i = 1; i < 4; i++) line(x, at(E[i]), c, 1, col, 0.4); }
        else { const f = (k - 0.5) / 0.5; disc(x, c, 34 * (0.6 + f * 0.5), glow, 0.6 * (1 - f)); ring(x, c, 34 * (1 + f * 0.6), 3, col, 1 - f); for (let i = 0; i < 4; i++) hit[i] = 1 - f; }
        break;
      }
      case 'volley': {
        const n = Math.floor(k * 12);
        for (let i = 0; i < n; i++) { const p = at(E[i % 4]), f = (k * 12 - i) / 3; if (f < 1) { line(x, [p[0] + 20, p[1] - 40], p, 2, col, 1 - f * 0.5); disc(x, p, 9 * (1 - f) + 3, glow, 0.6 * (1 - f)); } hit[i % 4] = 1; }
        break;
      }
    }
    // 敌人与玩家
    for (let i = 0; i < 4; i++) { const p = at(E[i]); disc(x, p, 9, '#3a3148', 1); ring(x, p, 9, 1.5, '#8a7fa0', 1); if (hit[i]) disc(x, p, 9, col, 0.75 * hit[i]); }
    disc(x, at(P), 10, col, 1); ring(x, at(P), 13, 2, '#fff', 0.7);
    // 说明
    x.fillStyle = 'rgba(255,255,255,0.75)'; x.font = '12px sans-serif'; x.textAlign = 'left';
    x.fillText(info.type + ' · ' + info.name + '（俯视示意）', 10, 18);
  };
})(globalThis.G = globalThis.G || {});
