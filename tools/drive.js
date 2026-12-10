(() => {
  const d = G.debug, m = d.mode, ui = document.querySelector('#ui');
  const cf = document.querySelector('#confirm:not(.hidden) [data-act=confirmno]');
  if (cf) { cf.click(); return 'confirm cancel'; }      // 游戏内确认框：回归时一律选「取消」，不放弃远征
  const click = sel => { const b = ui.querySelector(sel); if (b) { b.click(); return true; } return false; };
  if (m === 'battle') { const S = d.S; if (!S.over) { d.auto(true, 0.9); d.ff(300, 0.9); } if (S.over) d.finish(); return 'battle ' + (S.won ? 'won' : 'lost') + ' act' + (d.run.act + 1) + ' hp' + Math.round(d.run.hp); }
  if (m === 'room') {
    const S = d.S, R = S.room, panel = !!ui.querySelector('[data-act]');
    if (!panel) {                                   // 人在房间里：木桩房快进，奇遇 / 商店走到对象旁边按空格
      if (R.over) return 'room settling';
      if (R.kind === 'dummy') { d.auto(true); d.ff(40); return 'room dummy'; }
      if (R.kind === 'trap' || R.kind === 'puzzle') { d.auto(true); d.ff(60); return 'room ' + R.kind; }      // 限时玩法：让机器人替队长玩到结算
      if (R.kind === 'npc') { S.p.x = R.npc.x; S.p.d = R.npc.d - 2; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true })); return 'room npc'; }
      R._seen = R._seen || {};
      const st = R.stalls.find(s => !R._seen[s.i]);
      if (st) { R._seen[st.i] = 1; S.p.x = st.x; S.p.d = st.d - 2; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true })); return 'room stall ' + st.type; }
      return 'room shop STUCK';
    }
    if (click('[data-act=roomdone]')) return 'roomsum';
    if (click('[data-act=pick]')) return 'room reward';
    if (click('[data-act=skip]')) return 'room skip';
    if (click('[data-act=eventopt]')) return 'room eventopt ' + R.kind;
    if (R.kind === 'shop') {
      const gift = ui.querySelector('[data-act=gift]'); if (gift) { gift.click(); return 'room gift'; }
      const b = [...ui.querySelectorAll('[data-act=buy],[data-act=buyrelic],[data-act=buypotion]')].find(x => !x.querySelector('.price.off') && !x.classList.contains('off'));
      if (b) { const t = b.dataset.act; b.click(); return 'room ' + t; }
      R._seen = R._seen || {};
      if (R.stalls.some(s => !R._seen[s.i])) { click('[data-act=leave]'); return 'room back'; }
      click('[data-act=leaveroom]'); return 'room leaveroom';
    }
    if (click('[data-act=leave]')) return 'room leave';
    return 'room panel STUCK';
  }
  if (m === 'reward') { const c = document.querySelector('.card'); if (c) d.act('pick', c.dataset.arg); else d.act('skip'); return 'reward'; }
  if (m === 'relicpick') { const c = document.querySelector('.card'); if (c) d.act('pickrelic', c.dataset.arg); else d.act('skiprelic'); return 'relicpick'; }
  if (m === 'map') { const r = d.run, o = G.Run.options(r), hp = r.hp / r.hpMax; const n = o.find(x => x.type === 'rest' && hp < 0.6) || o.find(x => x.type === 'event') || o.find(x => x.type === 'shop') || o.find(x => x.type === 'battle') || o[0]; d.node(n.id); return 'map ' + n.type; }
  if (m === 'rest') { const l = document.querySelector('[data-act="leave"]'); if (l) l.click(); else d.act('rest', 'heal'); return 'rest'; }
  return 'end ' + m;
})()
