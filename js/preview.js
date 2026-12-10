/* 深渊回廊 — 技能动态预览（局外角色页用）。俯视示意图：你在下方，敌人在前方走廊里，
 * 循环播放技能的形状和范围。只读技能数据，不参与战斗。 */
(function (G) {
  'use strict';
  const EL = G.EL;
  const P = [0, 0], E = [[0, -88], [-48, -128], [48, -138], [0, -168]];                        // 玩家与四个敌人的相对位置（像素）
  // 注意：P / E 都要是数组——at() 用 p[0] / p[1] 取值，写成对象会算出 NaN，玩家和所有以玩家为中心的特效都画不出来
  const UP = -Math.PI / 2;                                              // 画面里「正上方」= 敌人那一侧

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
      case 'melee': {                                         // 近战挥击：身前一小段弧
        const sw = 1.3, p = Math.min(1, k / 0.5), a = UP - sw / 2 + sw * p;
        x.globalAlpha = 0.8; x.fillStyle = glow;
        x.beginPath(); x.moveTo(px, py); x.arc(px, py, 96, a - 0.3, a + 0.3); x.closePath(); x.fill(); x.globalAlpha = 1;
        if (k > 0.2) hit[0] = 1;
        break;
      }
      case 'slam': {                                          // 裂地锤 / 陨星锻锤：落点砸出一圈
        const c0 = at(E[0]);
        if (k < 0.5) ring(x, c0, 18 + 40 * (k / 0.5), 2, glow, 0.5 + k * 0.4);
        else {
          const f = (k - 0.5) / 0.5;
          disc(x, c0, 62 * (1 - f * 0.3), glow, 0.35 * (1 - f));
          ring(x, c0, 62 * (0.4 + f * 0.9), 4 * (1 - f) + 1, glow, 1 - f);
          for (let i = 0; i < 4; i++) if (Math.hypot(E[i][0] - E[0][0], E[i][1] - E[0][1]) < 62) hit[i] = 1 - f;
        }
        break;
      }
      case 'blink': {                                         // 影袭：闪到目标背后
        const a = at(P), b = at(E[0]);
        if (k < 0.45) { ring(x, a, 16 + 26 * (k / 0.45), 2, glow, 1 - k / 0.45); disc(x, a, 12, col, 0.5); }
        else {
          const f = (k - 0.45) / 0.55;
          line(x, [b[0] + 14, b[1] - 22], [b[0] - 14, b[1] + 22], 4, glow, 1 - f);
          ring(x, b, 26 * (0.6 + f), 2, col, 1 - f); hit[0] = 1 - f;
        }
        break;
      }
      case 'link': {                                          // 寒霜锁链：沿敌群传导
        const n = Math.min(3, Math.floor(k * 9));
        for (let i = 0; i <= n && i < 3; i++) { zap(x, at(i ? E[i - 1] : P), at(E[i]), col, t + i); hit[i] = 1; }
        break;
      }
      case 'buff': {                                          // 熔火护体：身上罩一层
        const a = at(P);
        ring(x, a, 18 + 24 * Math.min(1, k / 0.4), 3, glow, 1 - k * 0.6);
        ring(x, a, 15, 2, col, 0.5 + 0.3 * Math.sin(t * 8));
        for (let i = 0; i < 6; i++) { const h = (t * 50 + i * 18) % 70; disc(x, [a[0] + Math.sin(i * 2.1 + t * 2) * 16, a[1] - h], 2.6, glow, 0.75); }
        break;
      }
      case 'spin': {                                          // 余烬旋风：贴身转圈
        const a = at(P), ang = UP - 1.05 + 2.1 * (0.5 + 0.5 * Math.sin(t * 5)), R = 92;
        x.globalAlpha = 0.55; x.fillStyle = glow;
        x.beginPath(); x.moveTo(a[0], a[1]); x.arc(a[0], a[1], R, ang, ang + 2.1); x.closePath(); x.fill(); x.globalAlpha = 1;
        ring(x, a, R, 2, col, 0.55);
        for (let i = 0; i < 4; i++) if (Math.hypot(E[i][0], E[i][1]) < R) hit[i] = 1;
        break;
      }
      case 'pull': {                                          // 熔核牵引：敌人被吸过来
        const a = at(P), f = Math.min(1, k * 1.5);
        for (let i = 0; i < 4; i++) {
          const p = at(E[i]), q = [p[0] + (a[0] - p[0]) * f, p[1] + (a[1] - p[1]) * f];
          line(x, p, q, 2, col, 0.75); disc(x, q, 7, col, 0.8);
        }
        ring(x, a, 96 * (1 - f) + 12, 3, glow, 1 - k);
        break;
      }
      case 'mark': {                                          // 风痕标记：圈出被标记的敌人
        const c0 = at(E[0]), R = 72;
        if (k < 0.45) ring(x, c0, R * (1.5 - k), 3, '#7fe6a8', 0.9);
        else { ring(x, c0, R, 2, '#7fe6a8', 0.85); ring(x, c0, R + 5 * Math.sin(t * 6), 1, '#7fe6a8', 0.5); }
        for (let i = 0; i < 4; i++) if (Math.hypot(E[i][0] - E[0][0], E[i][1] - E[0][1]) < R) hit[i] = 1;
        break;
      }
      case 'dash': {                                          // 疾风步：冲出去
        const a = at(P), f = Math.min(1, k / 0.4), b = [a[0], a[1] - 80 * f];
        for (let i = 0; i < 4; i++) line(x, [a[0] - 24 + i * 14, a[1] - 26], [a[0] - 34 + i * 14, a[1] - 74], 1.6, col, 0.55);
        x.globalAlpha = 0.55 * (1 - f * 0.4); x.fillStyle = col;
        x.beginPath(); x.ellipse(b[0], b[1], 10, 18, 0, 0, 6.283); x.fill(); x.globalAlpha = 1;
        line(x, a, b, 3, glow, 0.7);
        break;
      }
      case 'flurry': {                                        // 千刃乱舞：身边连斩
        const a = at(P);
        for (let i = 0; i < 3; i++) {
          const ang = UP - 1.7 + i * 1.5 + 0.5 * Math.sin(t * 9);
          line(x, [a[0] + Math.cos(ang) * 26, a[1] + Math.sin(ang) * 26], [a[0] + Math.cos(ang) * 76, a[1] + Math.sin(ang) * 76], 3, glow, 0.85);
        }
        ring(x, a, 78, 2, col, 0.45);
        break;
      }
      case 'reap': {                                          // 风暴收割：逐个瞬移斩击
        const n = Math.min(4, Math.floor(k * 8) + 1);
        for (let i = 0; i < n; i++) {
          const p = at(E[i]);
          line(x, [p[0] - 15, p[1] - 24], [p[0] + 15, p[1] + 24], 3.5, glow, 0.9);
          ring(x, p, 16, 1.5, col, 0.7); hit[i] = 1;
        }
        break;
      }
      case 'healring': {                                      // 冰愈之环：治疗领域
        const c0 = at(E[0]), R = 78;
        disc(x, c0, R * 0.7, '#7dffb0', 0.16);
        ring(x, c0, R, 2.5, '#8ff0c0', 0.85);
        ring(x, c0, R * 0.55, 1.5, '#d2ffe6', 0.5);
        for (let i = 0; i < 9; i++) { const h = (t * 34 + i * 14) % 76; disc(x, [c0[0] + Math.sin(i * 1.7 + t * 2) * R * 0.6, c0[1] + 22 - h], 2.6, '#b6ffd8', 0.8); }
        break;
      }
      case 'shield': {                                        // 霜华护盾：给自己套罩子
        const a = at(P);
        x.globalAlpha = 0.22; x.fillStyle = glow; x.beginPath(); x.arc(a[0], a[1], 24, 0, 6.283); x.fill(); x.globalAlpha = 1;
        ring(x, a, 23, 3, glow, 0.9);
        ring(x, a, 27 + 3 * Math.sin(t * 6), 1.5, col, 0.6);
        break;
      }
      case 'sanctum': {                                       // 极寒圣域：以自己为中心的冻结圈 + 脚下的治疗领域
        const a = at(P), R = 78;                               // 奥义半径 6 米，按治疗环的比例（6 米 = 78 像素）换算
        if (k < 0.35) ring(x, a, R * (0.2 + (k / 0.35) * 0.8), 4, glow, 0.9);
        else { disc(x, a, R * 0.9, glow, 0.1); ring(x, a, R, 2.5, glow, 0.75); }
        if (k >= 0.35) { disc(x, a, R * 0.7, '#7dffb0', 0.12); ring(x, a, R * 0.7, 1.5, '#8ff0c0', 0.6); }      // 留下的治疗领域
        for (let i = 0; i < 10; i++) { const h = (t * 34 + i * 14) % 70; disc(x, [a[0] + Math.sin(i * 1.7 + t * 2) * R * 0.6, a[1] + 22 - h], 2.4, '#cfeeff', 0.75); }
        if (k >= 0.35) for (let i = 0; i < 4; i++) if (Math.hypot(E[i][0], E[i][1]) <= R) hit[i] = 1;      // 只有贴得够近的敌人才会被冻住
        break;
      }
      default: {                                              // 兜底：别留白
        const a = at(P);
        ring(x, a, 16 + 46 * Math.min(1, k * 1.6), 3, glow, 0.9 - k * 0.6);
        ring(x, a, 12, 2, col, 0.6);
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
