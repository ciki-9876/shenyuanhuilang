/* 深渊回廊 — 图标：技能、圣物、遗物、装备全部用 SVG 现场绘制。
 * 同一套 24×24 字形 + 四种底座：技能是元素色圆角方块，圣物是金色菱形，遗物是品质色六边形，装备是品质色盾牌。 */
(function (G) {
  'use strict';
  const EL = G.EL, TIERS = G.ITEM_TIERS;
  const S = 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"';
  const F = 'fill="currentColor" stroke="none"';
  const GLYPH = {
    // 轻击
    bolt: `<path ${F} d="M13.5 2 5 13.5h5.5L9.5 22 19 9.5h-5.5z"/>`,
    shard: `<path ${F} d="M12 2l3.6 7.2L12 22 8.4 9.2z"/><path ${S} d="M4.5 7l2.6 2.2M19.5 7l-2.6 2.2M5 17l2.8-1.6M19 17l-2.8-1.6"/>`,
    flame: `<path ${F} d="M12 2c1.2 3.8 5.2 5.6 5.2 10.6A5.2 5.2 0 0 1 6.8 12.6c0-2 .9-3.3 2-4.2 0 1.9.9 2.9 1.9 2.9C10.9 8.4 10.4 5 12 2z"/>`,
    arrow: `<path ${S} d="M4 20 18.5 5.5"/><path ${F} d="M20.5 3.5 12.6 5.2l6.2 6.2z"/><path ${S} d="M4 20l1-4M4 20l4-1"/>`,
    // 重击
    lance: `<path ${S} d="M3 21 16 8"/><path ${F} d="M21 3l-7.5 2.2L18.8 10.5z"/><path ${S} d="M6.5 13.5l4 4"/>`,
    comet: `<circle ${F} cx="15" cy="15" r="5"/><path ${S} d="M11.5 11.5 4 4M13 8 9 3M8 13 3 9"/>`,
    magma: `<path ${S} d="M3 21 17 7"/><path ${F} d="M21 3l-6.5 1.6 4.9 4.9z"/><path ${F} d="M7 3c.6 1.8 2.4 2.6 2.4 4.8A2.4 2.4 0 0 1 4.6 7.8c0-1.2.6-1.8 1.2-2.4 0 .9.5 1.4.9 1.4C6.9 5.4 6.6 4 7 3z"/>`,
    pierce: `<path ${S} d="M3 21 21 3"/><path ${F} d="M21 3l-7 1.5L19.5 10z"/><path ${S} d="M6 14l4 4M9 11l4 4"/>`,
    // 横扫
    slash: `<path ${S} stroke-width="2.6" d="M4 17A11 11 0 0 1 20 17"/><path ${S} d="M4 17l3.5-1M20 17l-3.5-1M12 6V3.5"/>`,
    crescent: `<path ${S} stroke-width="2.4" d="M16 4a9 9 0 1 0 0 16a7 7 0 0 1 0-16z"/>`,
    blades: `<path ${S} d="M12 20V6M12 6L9 9M12 6l3 3M6 18c-2-3-2-7 0-10M18 18c2-3 2-7 0-10"/>`,
    tornado: `<path ${S} d="M4 5h16M6 9h13M8 13h10M10 17h7M12 21h4"/>`,
    // 新星 / 领域
    net: `<path ${S} d="M3 8l3-3 3 3 3-3 3 3 3-3 3 3M3 14l3-3 3 3 3-3 3 3 3-3 3 3M3 20l3-3 3 3 3-3 3 3 3-3 3 3"/>`,
    nova: `<circle ${S} r="3.2" cx="12" cy="12"/><path ${S} d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2 19 19M19 5l-2.8 2.8M7.8 16.2 5 19"/>`,
    core: `<circle ${F} cx="12" cy="12" r="4"/><circle ${S} cx="12" cy="12" r="8" stroke-dasharray="3 3"/>`,
    vortex: `<path ${S} d="M12 12c0-2 2-3 3.5-1.5S17 15 14 17s-7.5.5-8.5-3S8 6 12 5s8 2.5 8.5 6"/>`,
    // 弹射 / 弹幕
    chain: `<circle ${F} cx="4.5" cy="18.5" r="2.2"/><circle ${F} cx="12" cy="6" r="2.2"/><circle ${F} cx="19.5" cy="17" r="2.2"/><path ${S} d="M5.6 16.6 10.6 8M13.4 7.4l5 8"/>`,
    rain: `<path ${S} d="M6 3v7M12 5v9M18 3v7"/><path ${F} d="M6 12.5l-2 3h4zM12 16.5l-2 3h4zM18 12.5l-2 3h4z"/>`,
    meteors: `<circle ${F} cx="7" cy="15" r="2.6"/><circle ${F} cx="15" cy="18" r="2"/><circle ${F} cx="17" cy="8" r="1.8"/><path ${S} d="M4.5 12.5 2 8M13 15.5l-2.5-4M15.6 6.4 14 3"/>`,
    gale: `<path ${S} d="M3 9h10a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h7"/>`,
    // 奥义
    thunder: `<path ${S} d="M7 11a4 4 0 0 1 .8-7.9A5 5 0 0 1 17.5 4 3.6 3.6 0 0 1 17 11"/><path ${F} d="M12.5 11 8.5 17h3l-1.5 5 5-7h-3z"/>`,
    glacier: `<path ${F} d="M12 2l4.5 8L12 22 7.5 10z"/><circle ${S} cx="12" cy="10" r="8.5"/>`,
    sun: `<circle ${F} cx="12" cy="12" r="4.5"/><path ${S} d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>`,
    eye: `<path ${S} d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle ${F} cx="12" cy="12" r="3"/>`,
    // 烬 / 岚 / 凛 的新技能
    hammer: `<path ${F} d="M15.6 2.6 21 8l-3.5 3.5-5.4-5.4z"/><path ${S} d="M13.5 9.5 5 18"/><path ${S} d="M3.8 20.6 7.6 16.9"/>`,
    twinblade: `<path ${S} d="M5.5 18.5 16.5 5"/><path ${F} d="M19.5 2.5 14.8 7.2l2 2 4.7-4.7z"/><path ${S} d="M18.5 18.5 7.5 5"/><path ${F} d="M4.5 2.5 9.2 7.2l-2 2-4.7-4.7z"/>`,
    quake: `<path ${S} d="M12 2.5v8.5"/><path ${S} d="M9 8 12 11l3-3"/><path ${S} d="M2.5 18h5l1.5-3 2.5 4.5 1.5-2.5h6.5"/>`,
    blink: `<circle ${S} cx="13.5" cy="5.5" r="2.3"/><path ${S} d="M13.5 8v5l-3 3v3.5M13.5 13l3 3v3.5"/><path ${S} d="M3 20.5c1.4-6 3.8-9.2 7.2-10.4"/>`,
    link: `<path ${S} d="M10 14.5 8.7 15.8a3.6 3.6 0 0 1-5.1-5.1l2.6-2.6a3.6 3.6 0 0 1 5.1 0"/><path ${S} d="M14 9.5l1.3-1.3a3.6 3.6 0 0 1 5.1 5.1l-2.6 2.6a3.6 3.6 0 0 1-5.1 0"/>`,
    flurry: `<path ${S} d="M4.5 19.5 13 4.5M10 20.5 18.5 5.5M3 13 9.5 2.5"/>`,
    reap: `<path ${S} d="M20.5 4.5C12 4.5 6 8.5 6 14c0 2.4 1.7 4 4 4 4.6 0 8.5-4.2 8.5-9.5"/><path ${S} d="M5.5 19.5 18 6"/>`,
    healring: `<circle ${S} cx="12" cy="12" r="8.5"/><circle ${S} cx="12" cy="12" r="4.5"/><path ${S} d="M12 9.5v5M9.5 12h5"/>`,
    sanctum: `<circle ${S} cx="12" cy="12" r="9"/><path ${S} d="M12 4.5v15M5.2 8.2l13.6 7.6M18.8 8.2 5.2 15.8"/>`,
    ward: `<path ${S} d="M12 2.5 4 5.5v6c0 5 3.4 8.4 8 10 4.6-1.6 8-5 8-10v-6z"/><path ${S} d="M12 6.5v8M9 9.5l6 3M15 9.5l-6 3"/>`,
    meteor: `<circle ${F} cx="16" cy="8" r="4.2"/><path ${S} d="M12.6 11.4 3.5 20.5M15.5 12.5 8.5 19.5M19.5 11.5 13.5 17.5"/>`,
    grasp: `<path ${S} d="M3.5 6.5 9 11M3.5 6.5H7M3.5 6.5v3.5M20.5 6.5 15 11M20.5 6.5H17M20.5 6.5v3.5M3.5 17.5 9 13M3.5 17.5H7M3.5 17.5v-3.5M20.5 17.5 15 13M20.5 17.5H17M20.5 17.5v-3.5"/><circle ${F} cx="12" cy="12" r="1.8"/>`,
    huntmark: `<circle ${S} cx="12" cy="12" r="6.5"/><path ${S} d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/><path ${F} d="M12 9.6 14.4 12 12 14.4 9.6 12z"/>`,
    swift: `<path ${S} d="M2.5 7.5h7M2.5 12h6M2.5 16.5h8"/><path ${F} d="M21 4 11.5 12 21 20l-2.2-8z"/>`,
    bulwark: `<path ${S} d="M12 2.5 4 5.5v6c0 5 3.4 8.4 8 10 4.6-1.6 8-5 8-10v-6z"/><path ${F} d="M12 7c.7 2.2 2.9 3.1 2.9 5.9A2.9 2.9 0 0 1 9.1 12.9c0-1.1.5-1.9 1.2-2.4 0 1 .5 1.5 1 1.5.5-1.3.3-3 .7-5z"/>`,
    forge: `<path ${S} d="M3 7.5h11.5l4 3-4 1.5"/><path ${S} d="M9.5 12v6"/><path ${S} d="M5 19h9"/>`,
    shadow: `<path ${F} d="M12 2.8c3.4 0 5.8 2.3 5.8 5.4 0 2-1 3.4-1.9 4.7l.4 6.1H7.7l.4-6.1c-.9-1.3-1.9-2.7-1.9-4.7 0-3.1 2.4-5.4 5.8-5.4z"/>`,
    backstab: `<circle ${S} cx="8.5" cy="12" r="5"/><path ${F} d="M21.5 3.5 12.6 13.6l1.9 1.9L23.4 5.4z"/>`,
    mend: `<path ${S} d="M12 20.6S3.8 15.4 3.8 9.6A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 8.2 2.4c0 5.8-8.2 11-8.2 11z"/><path ${S} d="M12 9.6v4.6M9.7 11.9h4.6"/>`,
    // 通用圣物
    twin: `<circle ${S} cx="9" cy="12" r="6"/><circle ${S} cx="15" cy="12" r="6"/>`,
    flow: `<path ${S} d="M20 12a8 8 0 1 1-2.6-5.9"/><path ${F} d="M21 3v6h-6z"/>`,
    glow: `<path ${F} d="M4 16a8 8 0 0 1 16 0z"/><path ${S} d="M2 19h20M12 4v3M5.5 6.5l2 2M18.5 6.5l-2 2"/>`,
    echo: `<path ${S} d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.5 5.5a9 9 0 0 0 0 13M18.5 5.5a9 9 0 0 1 0 13"/><circle ${F} cx="12" cy="12" r="1.4"/>`,
    ember: `<path ${F} d="M10 7c.8 2.4 3.2 3.6 3.2 6.6A3.2 3.2 0 0 1 6.8 13.6c0-1.2.6-2 1.2-2.6 0 1.2.6 1.8 1.2 1.8C9.4 10.6 9.2 8.6 10 7z"/><circle ${F} cx="17" cy="6" r="1.3"/><circle ${F} cx="19" cy="11" r="1"/><circle ${F} cx="16" cy="17" r="1"/>`,
    shatter: `<circle ${S} cx="12" cy="12" r="8.5"/><path ${S} d="M12 3.5 10 9l4 2.5-3 3.5 2 5.5"/>`,
    // 遗物十种
    sharp: `<path ${F} d="M19.5 2.5 9 13l2 2L21.5 4.5z"/><path ${S} d="M7.5 12.5 4 16l4 4 3.5-3.5M3 21l2.5-2.5"/>`,
    haste: `<path ${S} stroke-width="2.4" d="M4 6l6 6-6 6M12 6l6 6-6 6"/>`,
    expand: `<path ${S} d="M4 4h5M4 4v5M4 4l5.5 5.5M20 4h-5M20 4v5M20 4l-5.5 5.5M4 20h5M4 20v-5M4 20l5.5-5.5M20 20h-5M20 20v-5M20 20l-5.5-5.5"/>`,
    breach: `<path ${S} d="M12 2.5 4 5.5v6c0 5 3.4 8.4 8 10 4.6-1.6 8-5 8-10v-6z"/><path ${S} d="M12 6l-2 4 4 2-2.5 5"/>`,
    star: `<path ${F} d="M12 2.5l2.8 6 6.5.7-4.9 4.4 1.4 6.4L12 16.6 6.2 20l1.4-6.4L2.7 9.2l6.5-.7z"/>`,
    energy: `<circle ${S} cx="12" cy="12" r="9"/><path ${F} d="M13.2 5.5 8 12.8h3.2L10.5 18.5 16 11h-3.2z"/>`,
    hunt: `<circle ${S} cx="12" cy="12" r="7.5"/><path ${S} d="M12 2v5M12 17v5M2 12h5M17 12h5"/><circle ${F} cx="12" cy="12" r="1.6"/>`,
    plus: `<circle ${S} cx="12" cy="12" r="9.5"/><path ${S} stroke-width="2.6" d="M12 5v14M5 12h14"/>`,
    drain: `<path ${F} d="M12 2.5c3.5 4.5 6 7.6 6 11a6 6 0 0 1-12 0c0-3.4 2.5-6.5 6-11z"/><path ${S} d="M9.5 14a2.6 2.6 0 0 0 2.5 2.6"/>`,
    // 装备六部位
    helmet: `<path ${S} d="M4 14a8 8 0 0 1 16 0v5h-5v-4H9v4H4z"/><path ${S} d="M12 6v5"/>`,
    gauntlet: `<path ${S} d="M7 21v-7l-2-3 1.5-1.5L9 12V5a1.5 1.5 0 0 1 3 0v5M12 10V4.5a1.5 1.5 0 0 1 3 0V10M15 10V6a1.5 1.5 0 0 1 3 0v9l-2 6z"/>`,
    armor: `<path ${S} d="M8 3 4 5.5 6 9l1.5-1V20h9V8L18 9l2-3.5L16 3c-.6 1.6-2 2.5-4 2.5S8.6 4.6 8 3z"/><path ${S} d="M12 5.5V20"/>`,
    boot: `<path ${S} d="M8 3v10l-4 3.5V20h15v-3c0-2-2-3-5-3.5V3z"/><path ${S} d="M4 17h15"/>`,
    amulet: `<path ${S} d="M6 3c0 5 2.5 8 6 9 3.5-1 6-4 6-9"/><path ${F} d="M12 11l3.5 4.2L12 21l-3.5-5.8z"/>`,
    ring: `<circle ${S} cx="12" cy="14.5" r="6.5"/><path ${F} d="M12 2.5 15 6l-3 3-3-3z"/>`,
  };
  const SKILL_GLYPH = {
    erin: { lmb: 'bolt', rmb: 'lance', q: 'slash', w: 'net', e: 'chain', r: 'thunder' },
    rin: { lmb: 'shard', rmb: 'link', q: 'healring', w: 'ward', e: 'rain', r: 'sanctum' },
    jin: { lmb: 'hammer', rmb: 'quake', q: 'bulwark', w: 'tornado', e: 'grasp', r: 'meteor' },
    lan: { lmb: 'twinblade', rmb: 'blink', q: 'huntmark', w: 'swift', e: 'flurry', r: 'reap' },
  };
  const UNI_GLYPH = { u_twin: 'twin', u_flow: 'flow', u_after: 'glow', u_echo: 'echo', u_ember: 'ember', u_break: 'shatter',
    u_skill: 'sharp', u_cd: 'haste', u_ultE: 'energy', u_ult: 'sun', u_dot: 'ember', u_stun: 'nova', u_lmb: 'arrow', u_rmb: 'lance', u_lv: 'plus',
    u_x_surge: 'haste', u_x_soul: 'shatter', u_x_twin: 'twin', u_x_blood: 'drain', u_x_glass: 'breach', u_x_time: 'flow', u_x_chain: 'chain', u_x_greed: 'star', u_x_unstable: 'echo', u_x_offer: 'lance' };
  const EQUIP_GLYPH = { head: 'helmet', hands: 'gauntlet', body: 'armor', feet: 'boot', sphere: 'amulet', rope: 'ring' };   // 装备部位键 → 字形名
  const ARCH_GLYPH = { dmg: 'sharp', cd: 'haste', range: 'expand', tough: 'breach', fx: 'star', energy: 'energy', twin: 'twin', elite: 'hunt', count: 'plus', kill: 'drain',
    mdmg: 'sharp', mcd: 'haste', mrange: 'expand', mtwin: 'twin', mcount: 'plus', menergy: 'energy',      // 异变遗物的六种原型
    forge: 'forge', quake: 'quake', bulwark: 'bulwark', grasp: 'grasp',                                // 烬
    backstab: 'backstab', shadow: 'shadow', huntmark: 'huntmark', swift: 'swift',                     // 岚
    mend: 'mend', link: 'link', ward: 'ward', sanctum: 'sanctum' };                                    // 凛

  function shade(hex, k) { const n = parseInt(hex.slice(1), 16); const c = v => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`; }
  function body(g, col) { return `<g transform="translate(12 12.6) scale(.7) translate(-12 -12)" color="rgba(0,0,0,.5)">${g}</g><g transform="translate(12 12) scale(.7) translate(-12 -12)" color="${col}">${g}</g>`; }
  const FRAME = {
    skill: c => `<rect x="1.5" y="1.5" width="21" height="21" rx="5.5" fill="${shade(c, 0.42)}" stroke="${c}" stroke-width="1.6"/><rect x="4" y="4" width="16" height="16" rx="3.5" fill="none" stroke="${shade(c, 1.3)}" stroke-opacity=".35"/>`,
    relic: c => `<path d="M12 1 23 12 12 23 1 12z" fill="#34101c" stroke="#ffcf73" stroke-width="1.6"/><path d="M12 4.2 19.8 12 12 19.8 4.2 12z" fill="none" stroke="${c}" stroke-opacity=".6"/>`,
    // 遗物：外框是品质色，内圈是它所属技能的元素色（通用遗物是紫色），一眼能分出「哪个技能的哪一类」
    item: (c, inner) => `<path d="M12 1.5 21.5 7v10L12 22.5 2.5 17V7z" fill="${shade(c, 0.3)}" stroke="${c}" stroke-width="1.6"/><path d="M12 4.4 18.7 8.2v7.6L12 19.6 5.3 15.8V8.2z" fill="none" stroke="${inner || c}" stroke-opacity=".7" stroke-width="1.1"/>`,
    equip: c => `<path d="M12 1.5 21 4.5v7c0 5.5-3.8 9-9 11-5.2-2-9-5.5-9-11v-7z" fill="${shade(c, 0.26)}" stroke="${c}" stroke-width="1.6"/>`,
  };

  /** 遗物图标右下角的小角标：这件遗物属于哪个技能（左键 / 右键画成小鼠标，Q / W / E 画成键帽）。 */
  function badge(slot) {
    if (!slot) return '';
    const ink = '#f4eeff', bg = '#140e20';
    if (slot === 'lmb' || slot === 'rmb') {
      const half = slot === 'lmb' ? 'M14.6 17.9v-1a3.7 3.7 0 0 1 3.7-3.7v4.7z' : 'M22 17.9v-1a3.7 3.7 0 0 0-3.7-3.7v4.7z';
      return `<g><rect x="14.6" y="13.2" width="7.4" height="9.2" rx="3.7" fill="${bg}" stroke="${ink}" stroke-width=".9"/><path d="${half}" fill="${ink}"/><path d="M18.3 13.2v4.7M14.6 17.9h7.4" stroke="${bg}" stroke-width=".7" fill="none"/></g>`;
    }
    return `<g><rect x="14" y="13.4" width="8.6" height="8.6" rx="2.2" fill="${bg}" stroke="${ink}" stroke-width=".9"/><text x="18.3" y="20.3" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="6.4" font-weight="900" fill="${ink}">${slot.toUpperCase()}</text></g>`;
  }

  /** kind: 'skill' | 'relic' | 'item' | 'equip'。key 的含义见各分支。返回一段 SVG 字符串。 */
  G.icon = function (kind, key, o) {
    o = o || {};
    let g, col, ink, inner, slot = null;
    if (kind === 'skill') {
      const c = o.charId || 'erin';
      g = SKILL_GLYPH[c][key]; col = EL[G.CHARS[c].el].color; ink = '#ffffff';
    } else if (kind === 'relic') {
      const uni = key.indexOf('u_') === 0, mut = key.indexOf('u_x_') === 0, c = o.charId || key.split('_')[0];
      g = uni ? UNI_GLYPH[key] : SKILL_GLYPH[c][key.split('_')[1]]; col = mut ? '#ff4d6d' : uni ? '#c9a8ff' : EL[G.CHARS[c].el].color; ink = mut ? '#ffd0d8' : '#ffe9a8';
    } else if (kind === 'item') {
      const uni = key.indexOf('u_') === 0, mut = /^.+_(lmb|rmb|q|w|e|r)_m/.test(key), arch = uni ? key : key.split('_')[2];
      g = ARCH_GLYPH[arch] || UNI_GLYPH[arch] || 'star'; col = TIERS[o.rar || 0].c; ink = mut ? '#ff8fa3' : shade(col, 1.25);
      inner = mut ? '#ff4d6d' : uni ? '#c9a8ff' : EL[G.CHARS[o.charId || key.split('_')[0]].el].color;
      slot = uni ? null : key.split('_')[1];
    } else {
      g = EQUIP_GLYPH[key] || key; col = TIERS[o.rar || 0].c; ink = shade(col, 1.25);
    }
    return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${FRAME[kind](col, inner)}${body(GLYPH[g] || GLYPH.star, ink)}${badge(slot)}</svg>`;
  };
})(globalThis.G = globalThis.G || {});
