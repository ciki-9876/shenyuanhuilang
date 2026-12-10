/* 深渊回廊 — 屏幕叠加层：跳字、连击总数、命中星芒、火花、连锁闪电、准星。
 * 跳字本身全部来自 dmgtext.layout() 给出的绘制指令，这里只负责画。 */
(function (G) {
  'use strict';
  const D = G.dmg, U = G.U, V = G.V;
  const N = G.N = {};
  const FONT = '"Noto Sans SC","PingFang SC","Microsoft YaHei","Noto Sans CJK SC","Source Han Sans SC",sans-serif';
  let cv, ctx, W = 1, H = 1, dpr = 1, px = 1, lockId = 0, lockT = 0;

  N.init = function (canvas) { cv = canvas; ctx = cv.getContext('2d'); N.resize(); };
  N.resize = function () {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    px = Math.max(0.5, H / 900) * 0.8;      // 整体缩小一档：尸潮里同屏数字多，不能挡视线
  };

  function font(size) { ctx.font = `900 ${size.toFixed(1)}px ${FONT}`; }

  function drawNum(n) {
    const E = D.ELEMENTS[n.el] || D.ELEMENTS.phys;
    ctx.save();
    ctx.globalAlpha = U.clamp(n.alpha);
    ctx.translate(n.x, n.y);
    if (n.rot) ctx.rotate(n.rot);
    ctx.scale(n.scale, n.scale);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    font(n.size);
    if (n.glow) { ctx.shadowColor = E.fill[E.fill.length - 1]; ctx.shadowBlur = n.glow * 22 * px; }
    if (n.outline) { ctx.lineWidth = n.size * 0.2; ctx.strokeStyle = E.stroke; ctx.strokeText(n.text, 0, 0); }
    const g = ctx.createLinearGradient(0, -n.size * 0.5, 0, n.size * 0.5);
    E.fill.forEach((c, i) => g.addColorStop(i / (E.fill.length - 1), c));
    ctx.fillStyle = g;
    ctx.fillText(n.text, 0, 0);
    if (n.label) {
      ctx.shadowBlur = 0;
      font(n.size * 0.3);
      ctx.lineWidth = n.size * 0.08; ctx.strokeStyle = E.stroke;
      ctx.strokeText(n.label, 0, -n.size * 0.74);
      ctx.fillStyle = '#fff6a8';
      ctx.fillText(n.label, 0, -n.size * 0.74);
    }
    ctx.restore();
  }

  function drawTotal(t) {
    ctx.save();
    ctx.globalAlpha = U.clamp(t.alpha);
    ctx.translate(t.x, t.y);
    ctx.scale(t.scale, t.scale);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.strokeStyle = '#160d20';
    font(t.size * 0.3);
    ctx.lineWidth = 6 * px;
    const lab = '连击 ×' + t.count;
    ctx.strokeText(lab, 0, -t.size * 0.66);
    ctx.fillStyle = t.gold > 0.5 ? '#ffd76a' : '#cdb8ff';
    ctx.fillText(lab, 0, -t.size * 0.66);
    font(t.size);
    ctx.lineWidth = t.size * 0.18;
    ctx.strokeText(t.text, 0, 0);
    const g = ctx.createLinearGradient(0, -t.size * 0.5, 0, t.size * 0.5);
    if (t.gold > 0) { g.addColorStop(0, '#fff6a8'); g.addColorStop(0.5, '#ffb21a'); g.addColorStop(1, '#ff5a1f'); }
    else { g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#b9a2ff'); }
    ctx.fillStyle = g;
    ctx.fillText(t.text, 0, 0);
    ctx.restore();
  }

  function drawStar(s) {
    const E = D.ELEMENTS[s.el] || D.ELEMENTS.phys;
    const r = (7 + 30 * s.k) * px * (s.crit ? 1.7 : 1) * (s.heavy ? 1.5 : 1);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.globalAlpha = 1 - s.k;
    ctx.strokeStyle = s.crit ? '#ffe08a' : E.fill[0];
    ctx.lineWidth = (s.crit ? 3.2 : 2.2) * px;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 4 + 0.3, rr = i % 2 ? r * 0.5 : r;
      ctx.moveTo(Math.cos(a) * rr * 0.35, Math.sin(a) * rr * 0.35);
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawSpark(s) {
    const E = D.ELEMENTS[s.el] || D.ELEMENTS.phys;
    ctx.globalAlpha = U.clamp(s.life);
    ctx.strokeStyle = s.crit ? '#ffd76a' : E.fill[1];
    ctx.lineWidth = (s.crit ? 3 : 2) * px;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.x - Math.cos(s.ang) * 16 * px * s.life, s.y - Math.sin(s.ang) * 16 * px * s.life);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /** 连锁闪电：在世界坐标的相邻两点之间画锯齿线，每 1/24 秒换一次抖动形状。 */
  function drawBolt(b, time) {
    const a = b.life / b.max;
    if (a <= 0) return;
    const seed = Math.floor(time * 24) * 13 + b.seed;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < b.pts.length - 1; i++) {
      const p = V.project(b.pts[i][0], b.pts[i][1], -b.pts[i][2]), q = V.project(b.pts[i + 1][0], b.pts[i + 1][1], -b.pts[i + 1][2]);
      if (!p.ok || !q.ok) continue;
      const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
      const n = Math.max(4, Math.round(len / 26));
      ctx.moveTo(p.x, p.y);
      for (let k = 1; k < n; k++) {
        const t = k / n, j = (U.hash(seed + i * 97 + k, 3) - 0.5) * Math.min(34, len * 0.22) * px;
        ctx.lineTo(p.x + dx * t + nx * j, p.y + dy * t + ny * j);
      }
      ctx.lineTo(q.x, q.y);
    }
    const glow = G.EL[b.el] ? G.EL[b.el].glow : '#a46bff';
    ctx.shadowColor = glow; ctx.shadowBlur = 18 * px;
    ctx.strokeStyle = rgba(glow, a * 0.55); ctx.lineWidth = 9 * px;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = `rgba(245,235,255,${a.toFixed(3)})`; ctx.lineWidth = 2.6 * px;
    ctx.stroke();
    ctx.restore();
  }

  /** 弹道：从法杖晶体到命中点的一条光带，近处细、远处粗，按屏幕像素定宽。 */
  function drawTracer(t) {
    const p = V.project(t.a[0], t.a[1], -t.a[2]), q = V.project(t.b[0], t.b[1], -t.b[2]);
    if (!p.ok || !q.ok) return;
    const k = t.life / t.max;
    const w = (t.heavy ? 4 + 12 * t.charge : 2.2) * px * (0.6 + 0.4 * k);
    const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
    const w0 = w * (t.heavy ? 0.3 : 0.5), w1 = w * (t.heavy ? 1.7 : 1);
    const quad = () => {
      ctx.beginPath();
      ctx.moveTo(p.x + nx * w0, p.y + ny * w0); ctx.lineTo(q.x + nx * w1, q.y + ny * w1);
      ctx.lineTo(q.x - nx * w1, q.y - ny * w1); ctx.lineTo(p.x - nx * w0, p.y - ny * w0);
      ctx.closePath();
    };
    ctx.save();
    ctx.globalAlpha = Math.pow(k, 1.3);
    ctx.shadowColor = t.heavy ? '#ff9a3a' : '#7fdcff'; ctx.shadowBlur = (t.heavy ? 26 : 12) * px;
    ctx.fillStyle = t.heavy ? 'rgba(255,170,90,0.85)' : 'rgba(140,225,255,0.85)';
    quad(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(p.x + nx * w0 * 0.4, p.y + ny * w0 * 0.4); ctx.lineTo(q.x + nx * w1 * 0.4, q.y + ny * w1 * 0.4);
    ctx.lineTo(q.x - nx * w1 * 0.4, q.y - ny * w1 * 0.4); ctx.lineTo(p.x - nx * w0 * 0.4, p.y - ny * w0 * 0.4);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function rgba(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a.toFixed(3)})`; }

  /** 敌人头顶的韧性条、血条和异常标记：受过伤的、被准星指着的、精英和首领才画。 */
  let time0 = 0;
  function drawBars(S, time) {
    time0 = time || 0;
    for (const e of S.enemies) {
      if (e.dead) continue;
      if (e.tier === 'normal' && e.hp >= e.maxHp && e.id !== S.aimId && !e.stun && !e.dots.length) continue;
      const p = V.project(e.x, e.y + e.h + 0.3, e.d);
      if (!p.ok) continue;
      const ppu = Math.abs(V.project(e.x, e.y + e.h + 0.3, e.d + 1).y - p.y) || 1;      // 这个深度上 1 米对应多少像素
      const big = e.tier !== 'normal', w = U.clamp(e.r * 2.2 * ppu, 20, 160) * (big ? 1.25 : 1), h = (big ? 4.5 : 3) * px, x = p.x - w / 2, y = p.y - 8 * px;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(x - 1, y - 1, w + 2, h * 2 + 3);
      ctx.fillStyle = e.broken ? '#8a8f98' : '#f2f2f2';
      ctx.fillRect(x, y, w * Math.max(0, e.tough / e.tmax), h);
      ctx.fillStyle = '#e0364a';
      ctx.fillRect(x, y + h + 1, w * Math.max(0, e.hp / e.maxHp), h);
      let ix = x;
      for (const d of e.dots) { ctx.fillStyle = G.EL[G.DOT[d.type].el].color; ctx.fillRect(ix, y - 7 * px, 5 * px, 5 * px); ix += 7 * px; }
      if (S.preview && S.preview.indexOf(e) >= 0) {                 // 技能范围预览：头顶一个向下的箭头
        const t = 6 * px + Math.sin(time0 * 12) * 2 * px;
        ctx.fillStyle = '#ffd76a';
        ctx.beginPath(); ctx.moveTo(p.x - 5 * px, y - 16 * px - t); ctx.lineTo(p.x + 5 * px, y - 16 * px - t); ctx.lineTo(p.x, y - 9 * px - t); ctx.closePath(); ctx.fill();
      }
      if (e.stun > 0) {
        ctx.font = `900 ${(11 * px).toFixed(1)}px ${FONT}`;
        ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillStyle = e.frozen ? '#8fe0ff' : '#ffd76a';
        ctx.fillText(e.frozen ? '冻结' : e.broken ? '破韧' : '眩晕', ix, y - 1);
      }
    }
  }

  /** 锁定目标时：目标身上一圈脉冲高亮 + 菱形角标，准星换成旋转的四段弧。t：锁定强度 0–1。 */
  function drawTargetLock(S, time) {
    const e = S.enemies.find(x => x.id === S.aimId);
    if (!e || e.dead) return;
    if (!lockT || lockId !== S.aimId) { lockId = S.aimId; lockT = time; }
    const k = Math.min(1, (time - lockT) / 0.18);                      // 0 → 1，锁定动画
    const pulse = Math.min(1, (time - lockT) / 0.12);
    const p = V.project(e.x, e.y + e.h * 0.5, e.d);
    if (!p.ok) return;
    const ppu = Math.abs(V.project(e.x, e.y + e.h * 0.5, e.d + 1).y - p.y) || 1;
    const r = U.clamp(Math.max(e.r, e.h * 0.5) * 1.25 * ppu, 14, 110) * (1.55 - 0.45 * pulse) * (1 + Math.sin(time * 5) * 0.04);
    const col = e.broken || e.stun > 0 ? '#ffd76a' : '#8fe0ff';
    ctx.save();
    ctx.translate(p.x, p.y);
    // 外圈
    ctx.strokeStyle = col; ctx.globalAlpha = 0.9 * k;
    ctx.shadowColor = col; ctx.shadowBlur = 14 * px;
    ctx.lineWidth = 2 * px;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.2832); ctx.stroke();
    // 四段弧（缓慢旋转）
    ctx.lineWidth = 3.2 * px;
    for (let i = 0; i < 4; i++) {
      const a0 = time * 1.6 + i * Math.PI / 2 + 0.26;
      ctx.beginPath(); ctx.arc(0, 0, r * 1.12, a0, a0 + Math.PI / 2 - 0.52); ctx.stroke();
    }
    // 四个菱形角标（向外跳一下）
    ctx.rotate(Math.PI / 4);
    const off = r * 1.3 + (1 - pulse) * 22 * px;
    ctx.fillStyle = col;
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      ctx.save(); ctx.translate(Math.cos(a) * off, Math.sin(a) * off); ctx.rotate(Math.PI / 4);
      ctx.beginPath(); ctx.rect(-2.6 * px, -2.6 * px, 5.2 * px, 5.2 * px); ctx.fill(); ctx.restore();
    }
    ctx.restore();
    return k;
  }

  function drawAim(aim, charge, charging, time, lock) {
    if (lock > 0) { drawLockedCrosshair(aim, charge, charging, time, lock); return; }
    const r = 11 * px;
    ctx.save();
    ctx.translate(aim.x, aim.y);
    ctx.lineCap = 'round';
    const path = () => {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, 6.2832);
      for (const [x1, y1, x2, y2] of [[0, -r - 9 * px, 0, -r - 3 * px], [0, r + 3 * px, 0, r + 9 * px], [-r - 9 * px, 0, -r - 3 * px, 0], [r + 3 * px, 0, r + 9 * px, 0]]) { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
    };
    ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 4.6 * px; path(); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2 * px; path(); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 0, 1.8 * px, 0, 6.2832); ctx.fill();
    if (charging) {
      const full = charge >= 1;
      ctx.strokeStyle = full ? (Math.sin(time * 30) > 0 ? '#ffd76a' : '#ff7a3a') : '#ffb060';
      ctx.lineWidth = 4 * px;
      ctx.beginPath(); ctx.arc(0, 0, r + 11 * px, -Math.PI / 2, -Math.PI / 2 + charge * 6.2832); ctx.stroke();
    }
    ctx.restore();
  }

  /** 锁定状态下的准星：变亮、变大、四段弧旋转，带菱形刻度。 */
  function drawLockedCrosshair(aim, charge, charging, time, lock) {
    const r = 13 * px, col = '#8fe0ff';
    ctx.save();
    ctx.translate(aim.x, aim.y);
    ctx.globalAlpha = 0.35 + 0.65 * lock;
    ctx.strokeStyle = col; ctx.fillStyle = col;
    ctx.shadowColor = col; ctx.shadowBlur = 12 * px;
    ctx.lineWidth = 2.2 * px;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.42, 0, 6.2832); ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const a0 = -time * 2.2 + i * Math.PI / 2;
      ctx.beginPath(); ctx.arc(0, 0, r, a0, a0 + 0.9); ctx.stroke();
    }
    ctx.rotate(Math.PI / 4);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      ctx.save(); ctx.translate(Math.cos(a) * (r + 7 * px), Math.sin(a) * (r + 7 * px));
      ctx.beginPath(); ctx.rect(-1.8 * px, -1.8 * px, 3.6 * px, 3.6 * px); ctx.fill(); ctx.restore();
    }
    ctx.restore();
    ctx.save();
    ctx.translate(aim.x, aim.y);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 0, 2.1 * px, 0, 6.2832); ctx.fill();
    if (charging) {
      const full = charge >= 1;
      ctx.strokeStyle = full ? (Math.sin(time * 30) > 0 ? '#ffd76a' : '#ff7a3a') : '#ffb060';
      ctx.lineWidth = 4 * px;
      ctx.beginPath(); ctx.arc(0, 0, r + 12 * px, -Math.PI / 2, -Math.PI / 2 + charge * 6.2832); ctx.stroke();
    }
    ctx.restore();
  }

  /** 敌人的弹道：发光小球 + 拖尾。 */
  function drawEshots(S) {
    for (const s of S.eshots) {
      const p = V.project(s.x, s.y, s.d); if (!p.ok) continue;
      const q = V.project(s.x - s.vx * 0.06, s.y, s.d - s.vd * 0.06), col = G.EL[s.T.el].color, r = 5.5 * px;
      ctx.save(); ctx.lineCap = 'round';
      ctx.strokeStyle = col; ctx.globalAlpha = 0.5; ctx.lineWidth = r * 1.1; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.globalAlpha = 1; ctx.shadowColor = col; ctx.shadowBlur = 12 * px; ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.2832); ctx.fill();
      ctx.restore();
    }
  }

  /** 事件房 / 商店房：标题、倒计时、每个人头顶的成绩、互动提示，以及飘起来的收益。 */
  const gains = [];
  N.gain = function (f) { gains.push({ x: f.x, y: f.y, d: f.d, text: f.text, color: f.color, hero: f.hero, coin: !!f.coin, off: (gains.length % 3 - 1) * 16, t: performance.now() / 1000 }); };
  /** 一枚金币：金色圆片 + 深色边 + 内圈高光。 */
  function drawCoin(x, y, r) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fillStyle = '#f2b632'; ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.24); ctx.strokeStyle = '#8a5a10'; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, r * 0.52, 0, 6.283); ctx.lineWidth = Math.max(1, r * 0.18); ctx.strokeStyle = '#ffe9a8'; ctx.stroke();
  }
  /** 拾取飘字：从捡到的人头顶往上飘，先弹一下再淡出。带 coin 的是「金币图标 + 数值」（钱袋），其余只有文字。 */
  function drawGains(S) {
    const now = performance.now() / 1000;
    ctx.textBaseline = 'middle';
    for (let i = gains.length - 1; i >= 0; i--) {
      const g = gains[i], age = now - g.t;
      if (age > 1.1) { gains.splice(i, 1); continue; }
      const h = g.hero != null && S && S.heroes ? S.heroes[g.hero] : null;
      const q = V.project(h ? h.x : g.x, (h ? h.y + 2.3 : g.y) + age * 1.4, h ? h.d : g.d);
      if (!q.ok) continue;
      const pop = age < 0.1 ? 0.6 + age / 0.1 * 0.55 : age < 0.25 ? 1.15 - (age - 0.1) / 0.15 * 0.15 : 1;      // 弹出来再回落
      ctx.globalAlpha = Math.min(1, (1.1 - age) * 2);
      ctx.font = `900 ${(15 * px * pop).toFixed(1)}px ${FONT}`;
      const x = q.x + g.off;
      if (g.coin) {
        const tw = ctx.measureText(g.text).width, r = 7.5 * px * pop, left = x - (tw + r * 2 + 5) / 2;
        drawCoin(left + r, q.y, r);
        ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillText(g.text, left + r * 2 + 5 + 1, q.y + 1); ctx.fillStyle = g.color; ctx.fillText(g.text, left + r * 2 + 5, q.y);
      } else { ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillText(g.text, x + 1, q.y + 1); ctx.fillStyle = g.color; ctx.fillText(g.text, x, q.y); }
    }
    ctx.globalAlpha = 1;
  }
  /** 战斗房顶部的状态：第几波 / 倒计时 / 缩圈与逃生门，以及逃生门头顶的标签。 */
  function drawRing(S) {
    const R = S.ring, sp = S.spec, wv = S.wave;      // 注意：W 是画布宽度，别被局部变量盖掉
    if (sp.list) return;
    let title = '', sub = '', col = '#ffcf73';
    if (!R) {
      title = sp.type === 'boss' ? '首领战' : '第 ' + Math.max(1, wv.i) + ' / ' + sp.waves + ' 波';
    } else if (R.phase === 'countdown') { title = '深渊阴影 ' + Math.ceil(R.t) + ' 秒后降临'; col = '#ff6b7c'; }
    else if (!R.portal) { title = '阴影收紧中 · 第 ' + wv.i + ' 波'; col = '#ff6b7c'; }
    else { title = '逃生门已开启 · 第 ' + wv.i + ' 波'; col = '#8feaff'; }
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.font = `900 ${(20 * px).toFixed(1)}px ${FONT}`; ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(title, W / 2 + 1, 111);
    ctx.fillStyle = col; ctx.fillText(title, W / 2, 110);
    if (sub) { ctx.font = `700 ${(12 * px).toFixed(1)}px ${FONT}`; ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(sub, W / 2 + 1, 139); ctx.fillStyle = '#efe9dc'; ctx.fillText(sub, W / 2, 138); }
    if (R && R.phase !== 'countdown') {
      const q = V.project(R.cx, 2.6, R.cd);
      if (q.ok) { ctx.textBaseline = 'bottom'; ctx.font = `900 ${(14 * px).toFixed(1)}px ${FONT}`; const t = R.portal ? '逃生门' : '封印中'; ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillText(t, q.x + 1, q.y + 1); ctx.fillStyle = R.portal ? '#8feaff' : '#b0b0c0'; ctx.fillText(t, q.x, q.y); }
    }
    ctx.restore();
  }
  /** 翻牌配对的六种花色（画在翻开的牌上）：圆、方、三角、菱形、五角星、十字。 */
  function drawSym(c, k, x, y, r) {
    c.save(); c.translate(x, y); c.beginPath();
    if (k === 0) c.arc(0, 0, r, 0, 6.283);
    else if (k === 1) c.rect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7);
    else if (k === 2) { c.moveTo(0, -r); c.lineTo(r, r * 0.85); c.lineTo(-r, r * 0.85); c.closePath(); }
    else if (k === 3) { c.moveTo(0, -r * 1.15); c.lineTo(r * 0.8, 0); c.lineTo(0, r * 1.15); c.lineTo(-r * 0.8, 0); c.closePath(); }
    else if (k === 4) { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r * 1.1; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } c.closePath(); }
    else { c.rect(-r * 0.3, -r, r * 0.6, r * 2); c.rect(-r, -r * 0.3, r * 2, r * 0.6); }
    c.lineWidth = 2.5; c.strokeStyle = 'rgba(0,0,0,0.55)'; c.stroke(); c.fillStyle = 'rgba(255,255,255,0.92)'; c.fill();
    c.restore();
  }
  function drawRoom(S) {
    const R = S.room, now = performance.now() / 1000;
    let title = '', sub = '';
    if (R.kind === 'dummy') { title = '木桩试炼'; sub = '剩余 ' + Math.max(0, Math.ceil(R.dur - R.t)) + ' 秒'; }
    else if (R.kind === 'npc') { title = '奇遇'; sub = ''; }
    else if (R.kind === 'trap') { title = '陷阱躲避 · ' + G.TRAPS[R.variant].name; sub = '剩余 ' + Math.max(0, Math.ceil(R.dur - R.t)) + ' 秒'; }
    else if (R.kind === 'puzzle') { title = '解密 · ' + G.PUZZLES[R.variant].name; sub = '剩余 ' + Math.max(0, Math.ceil(R.dur - R.t)) + ' 秒 · ' + G.PUZZLES[R.variant].hint; }
    else if (R.kind === 'chest') { title = '宝箱'; sub = ''; }
    else if (R.kind === 'rest') { title = '休整'; sub = ''; }
    else { title = '安全屋' + (R.enc && G.SAFE_NAMES[R.enc] ? ' · ' + G.SAFE_NAMES[R.enc] : ''); sub = ''; }
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.font = `900 ${(24 * px).toFixed(1)}px ${FONT}`; ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(title, W / 2 + 1, 31);
    ctx.fillStyle = '#ffcf73'; ctx.fillText(title, W / 2, 30);
    ctx.font = `700 ${(13 * px).toFixed(1)}px ${FONT}`; ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(sub, W / 2 + 1, 65);
    ctx.fillStyle = '#efe9dc'; ctx.fillText(sub, W / 2, 64);
    if (R.kind === 'puzzle') for (const p of R.props) if (p.type === 'pcard' && (p.face || p.ok)) { const q = V.project(p.x, 0.5, p.d); if (q.ok) drawSym(ctx, p.sym, q.x, q.y, 7 * px); }      // 翻开的牌上画花色
    if (R.dur) {                                        // 限时玩法（木桩、陷阱、解密）都有倒计时条
      const w = Math.min(420, W * 0.36), x = W / 2 - w / 2, y = 88 * px;
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x - 1, y - 1, w + 2, 6 * px + 2);
      ctx.fillStyle = '#ffcf73'; ctx.fillRect(x, y, w * Math.max(0, 1 - R.t / R.dur), 6 * px);
    }
    ctx.textBaseline = 'bottom'; ctx.font = `700 ${(11 * px).toFixed(1)}px ${FONT}`;
    const labs = [];
    for (const h of S.heroes) {
      if (!h.alive || (R.kind === 'safe' && !h.isLeader)) continue;      // 安全屋里队友只显示名字
      const q = V.project(h.x, 2.45, h.d);
      if (!q.ok) continue;
      labs.push({ x: q.x, y: h.isLeader ? q.y : V.project(h.x, 2.35, h.d).y - 30 * px, txt: R.kind === 'dummy' ? `命中 ${h.stat.hits} · 碎片 ${h.stat.frag}` : R.kind === 'trap' ? `存活 ${h.stat.time.toFixed(0)} 秒 · 挨打 ${h.stat.hits}` : R.kind === 'puzzle' ? `完成 ${Math.round(h.stat.prog * 100)}%` + (h.stat.loss ? ` · 失误 −${h.stat.loss}` : '') : G.CHARS[h.charId].name + (h.isLeader ? '（你）' : ''), col: h.isLeader ? '#ffffff' : G.EL[h.el].color });
    }
    for (let i = 0; i < labs.length; i++) for (let j = 0; j < i; j++) if (Math.abs(labs[i].x - labs[j].x) < 120 && Math.abs(labs[i].y - labs[j].y) < 16) labs[i].y = labs[j].y - 17;      // 站得近时把标签错开
    for (const l of labs) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(l.txt, l.x + 1, l.y + 1);
      ctx.fillStyle = l.col; ctx.fillText(l.txt, l.x, l.y);
    }
    for (const q of R.props) {                          // 传送门：门上方写下一间房的图标和名字
      if (q.type !== 'portal') continue;
      const nd = q.nodeId && G.ROOM[q.nodeType], label = nd ? nd.icon + '  ' + nd.name : '安全屋';
      const hit = R.chosen === q, pj = V.project(q.x, 3.5, q.d);
      if (!pj.ok) continue;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.font = `900 ${(15 * px).toFixed(1)}px ${FONT}`;
      ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillText(label, pj.x + 1, pj.y + 1);
      ctx.fillStyle = hit ? '#ffcf73' : '#8feaff'; ctx.fillText(label, pj.x, pj.y);
      const pk = q.peeking && G.SAFE_NAMES[q.peeking];
      if (pk) { ctx.font = `700 ${(11 * px).toFixed(1)}px ${FONT}`; ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillText('之后：' + pk, pj.x + 1, pj.y + 16 * px + 1); ctx.fillStyle = '#c9b6ff'; ctx.fillText('之后：' + pk, pj.x, pj.y + 16 * px); }
    }
    const pp = R.kind === 'puzzle' ? G.PUZZLES.prompt(S) : null;
    if (pp) {                                           // 解密：队长身边有能按空格操作的东西
      const q = V.project(pp.x, pp.y, pp.d);
      if (q.ok) { ctx.font = `900 ${(15 * px).toFixed(1)}px ${FONT}`; ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillText('空格  ' + pp.label, q.x + 1, q.y + 1); ctx.fillStyle = '#8feaff'; ctx.fillText('空格  ' + pp.label, q.x, q.y); }
    }
    const it = G.roomInteract(S);
    if (it) {
      const q = V.project(it.x, it.h + 0.7, it.d);
      if (q.ok) { ctx.font = `900 ${(15 * px).toFixed(1)}px ${FONT}`; ctx.fillStyle = 'rgba(0,0,0,0.65)'; const say = '空格  ' + (it.type === 'npc' ? '交谈' : it.type === 'exit' ? '离开' : '交易'); ctx.fillText(say, q.x + 1, q.y + 1); ctx.fillStyle = '#8feaff'; ctx.fillText(say, q.x, q.y); }
    }
    drawGains(S);
    ctx.restore();
  }

  /** 队友头顶的名字和血条。 */
  function drawHeroes(S) {
    for (let i = 1; i < S.heroes.length; i++) {
      const h = S.heroes[i];
      if (!h.alive) continue;
      const p = V.project(h.x, 2.35, h.d);
      if (!p.ok) continue;
      const w = 46 * px, x = p.x - w / 2, y = p.y - 6 * px, name = G.CHARS[h.charId].name;
      ctx.font = `700 ${(11 * px).toFixed(1)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(name, p.x + 1, y - 1);
      ctx.fillStyle = G.EL[h.el].color; ctx.fillText(name, p.x, y - 2);
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - 1, y - 1, w + 2, 5 * px + 2);
      ctx.fillStyle = '#7fe3a6'; ctx.fillRect(x, y, w * Math.max(0, h.hp / h.maxHp), 5 * px);
    }
  }
  /** 角色的子弹：元素色的小光弹 + 拖尾。 */
  function drawPshots(S) {
    for (const s of S.pshots) {
      const p = V.project(s.x, s.y, s.d);
      if (!p.ok) continue;
      const q = V.project(s.x - s.vx * 0.02, s.y, s.d - s.vd * 0.02), col = G.EL[s.el].color, r = 4 * px;
      ctx.save(); ctx.lineCap = 'round';
      ctx.strokeStyle = col; ctx.globalAlpha = 0.55; ctx.lineWidth = r * 1.3; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.globalAlpha = 1; ctx.shadowColor = col; ctx.shadowBlur = 10 * px; ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.2832); ctx.fill();
      ctx.restore();
    }
  }

  /** 连锁类技能的预览：从角色到第一个目标、再到后续目标的一串虚线。 */
  function drawChainPreview(S, time) {
    const sh = S.aimShape, pts = [V.project(sh.px, 1.2, sh.pd)];
    for (const e of sh.hits) pts.push(V.project(e.x, e.y + e.h * 0.55, e.d));
    ctx.save();
    ctx.strokeStyle = G.EL[S.el].color; ctx.globalAlpha = 0.8; ctx.lineWidth = 2 * px;
    ctx.setLineDash([6 * px, 5 * px]); ctx.lineDashOffset = -time * 40 * px;
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    ctx.restore();
  }

  /** o: { hits, t, layer, ref, bolts, time, aim, aimOn, charge, charging }。返回 layout 的结果（震屏、顿帧标记）。 */
  N.draw = function (o) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const L = o.layer;
    const lay = D.layout(o.hits, o.t, L, { px, style: L >= 6 ? 'zh' : 'raw', cap: 10, tx: W * 0.84, ty: H * 0.36, ref: o.ref, simTime: o.simTime });
    for (const b of o.bolts) drawBolt(b, o.time);
    for (const t of V.tracers) drawTracer(t);
    if (o.S) drawBars(o.S, o.time);
    if (o.S && o.S.aimShape && o.S.aimShape.type === 'chain') drawChainPreview(o.S, o.time);
    if (o.S) drawEshots(o.S);
    if (o.S) { drawHeroes(o.S); drawPshots(o.S); }
    if (o.S && o.S.room) drawRoom(o.S);
    if (o.S && !o.S.room) { drawRing(o.S); drawGains(o.S); }
    if (lay.flash > 0.01) { ctx.fillStyle = `rgba(255,255,255,${(lay.flash * 0.13).toFixed(3)})`; ctx.fillRect(0, 0, W, H); }
    for (const s of lay.stars) drawStar(s);
    for (const s of lay.sparks) drawSpark(s);
    for (const n of lay.nums) drawNum(n);
    if (lay.total) drawTotal(lay.total);
    const lock = (o.S && o.aimOn) ? (drawTargetLock(o.S, o.time) || 0) : 0;
    if (o.aimOn) drawAim(o.aim, o.charge, o.charging, o.time, lock);
    return lay;
  };
})(globalThis.G = globalThis.G || {});
