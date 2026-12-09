/* 深渊回廊 — WebAudio 合成的音效，没有任何音频文件。首次点击 / 按键后才创建 AudioContext。 */
(function (G) {
  'use strict';
  const A = G.A = { on: true, ctx: null, master: null, silent: false };      // silent：调试快进期间不发声（不构造任何音频节点）

  function ensure() {
    if (A.ctx || !A.on) return A.ctx;
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      A.ctx = new C();
      A.master = A.ctx.createGain();
      A.master.gain.value = 0.32;
      A.master.connect(A.ctx.destination);
    } catch (e) { A.on = false; }
    return A.ctx;
  }
  A.unlock = function () { const c = ensure(); if (c && c.state === 'suspended') c.resume(); };

  function tone(type, f0, f1, dur, vol, delay) {
    const c = ensure();
    if (!c) return;
    const t = c.currentTime + (delay || 0), o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(A.master);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, freq) {
    const c = ensure();
    if (!c) return;
    const n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol;
    s.connect(f); f.connect(g); g.connect(A.master);
    s.start();
  }

  A.play = function (name, k) {
    if (!A.on || A.silent) return;
    switch (name) {
      case 'bolt': tone('square', 880, 260, 0.07, 0.09); break;
      case 'heavy': noise(0.3, 0.05, 500 + 900 * (k || 0)); tone('sine', 160, 40, 0.3, 0.04); break;      // 施法：音量为原始音量的 10%
      case 'hit': noise(0.04, 0.12, 2400); break;
      case 'crit': tone('triangle', 1320, 1320, 0.12, 0.16); tone('triangle', 1980, 1980, 0.16, 0.1, 0.03); break;
      case 'kill': tone('sine', 220, 60, 0.16, 0.22); noise(0.12, 0.18, 900); break;
      case 'break': noise(0.25, 0.4, 5000); tone('triangle', 660, 1320, 0.2, 0.2); tone('sine', 110, 50, 0.3, 0.35); break;
      case 'q': noise(0.35, 0.035, 1800); tone('sawtooth', 300, 900, 0.25, 0.008); break;                  // 施法：音量为原始音量的 10%
      case 'w': [1047, 1319, 1568, 2093].forEach((f, i) => tone('sine', f, f, 0.3, 0.01, i * 0.05)); break;     // 施法：音量为原始音量的 10%
      case 'e': tone('sawtooth', 1800, 200, 0.18, 0.014); noise(0.15, 0.02, 6000); break;                 // 施法：音量为原始音量的 10%
      case 'r': noise(0.6, 0.05, 300); tone('sine', 90, 30, 0.6, 0.05); break;                              // 施法：音量为原始音量的 10%
      // —— 命中音效：每种技能一种 ——
      case 'hit_sweep': noise(0.12, 0.3, 2600); tone('triangle', 320, 140, 0.12, 0.18); break;
      case 'hit_nova': noise(0.2, 0.26, 5200); tone('sine', 1400, 500, 0.22, 0.12); break;
      case 'hit_chain': tone('sawtooth', 1300, 320, 0.08, 0.12); noise(0.05, 0.1, 6000); break;
      case 'hit_volley': tone('sine', 240, 110, 0.09, 0.16); noise(0.06, 0.12, 1500); break;
      case 'hit_blast': noise(0.16, 0.26, 1800); tone('sine', 200, 70, 0.16, 0.2); break;
      case 'hit_meteor': case 'hit_vortex': noise(0.5, 0.5, 420); tone('sine', 110, 34, 0.5, 0.5); break;
      case 'dot': tone('square', 520, 380, 0.04, 0.04); break;
      case 'hurt': tone('sawtooth', 140, 70, 0.22, 0.25); break;
      case 'deny': tone('square', 180, 150, 0.08, 0.08); break;
      case 'boss': tone('sawtooth', 70, 50, 0.9, 0.3); tone('sawtooth', 105, 75, 0.9, 0.2); break;
      case 'heal': tone('sine', 660, 990, 0.25, 0.15); break;
      case 'over': tone('sine', 300, 40, 1.2, 0.4); break;
    }
  };
  A.setMute = function (mute) {
    A.on = !mute;
    if (A.master) A.master.gain.value = A.on ? 0.32 : 0;
  };
})(globalThis.G = globalThis.G || {});
