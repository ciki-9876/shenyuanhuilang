(() => {
  const d = G.debug, m = d.mode, ui = document.querySelector('#ui');
  const cf = document.querySelector('#confirm:not(.hidden) [data-act=confirmno]');
  if (cf) { cf.click(); return 'confirm cancel'; }      // 游戏内确认框：回归时一律选「取消」，不放弃远征
  const click = sel => { const b = ui.querySelector(sel); if (b) { b.click(); return true; } return false; };
  if (m === 'battle') { const S = d.S; if (!S.over) { d.auto(true, 0.9); d.ff(300, 0.9); } if (S.over) d.finish(); return 'battle ' + (S.won ? 'won' : 'lost') + ' act' + (d.run.act + 1) + ' hp' + Math.round(d.run.hp); }
  if (m === 'room') {
    const S = d.S, R = S.room, panel = !!ui.querySelector('[data-act]');
    if (!panel) {                                   // 人在房间里：木桩房快进，其余走到该去的地方
      if (R.over) return 'room settling';
      if (R.kind === 'dummy') { d.auto(true); d.ff(40); return 'room dummy'; }
      if (R.kind === 'trap' || R.kind === 'puzzle') { d.auto(true); d.ff(60); return 'room ' + R.kind; }
      R._seen = R._seen || {};
      if (R.kind === 'safe' || R.kind === 'chest' || R.kind === 'rest') {
        const t = R.props.find(p => (p.type === 'stall' || p.type === 'npc' || p.type === 'chest' || p.type === 'campfire') && !R._seen[p.id]);
        if (t && !(t.type === 'chest' && R.chest && R.chest.opened) && R.kind !== 'rest') { R._seen[t.id] = 1; S.p.x = t.x; S.p.d = t.d - 2; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true })); return 'safe ' + t.type + ' ' + (t.kind || t.ev || ''); }
        if (R.kind === 'rest' && !R._seen.fire) { R._seen.fire = 1; S.p.x = R.fire.x; S.p.d = R.fire.d - 2; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true })); return 'rest fire'; }
        // 走传送门：优先事件 / 战斗，血量低优先休整
        const hp = S.p.hp / S.p.maxHp, ports = R.props.filter(p => p.type === 'portal');
        const nd = id => G.Run.node(d.run, id) || { type: 'safe' };
        const pick = R.kind !== 'safe' ? ports[0] : (ports.find(p => nd(p.nodeId).type === 'rest' && hp < 0.6) || ports.find(p => nd(p.nodeId).type === 'event') || ports.find(p => nd(p.nodeId).type === 'battle') || ports[0]);
        if (!pick) return 'room STUCK no portal';
        S.p.x = pick.x; S.p.d = pick.d;
        return 'portal ' + (pick.nodeId ? nd(pick.nodeId).type : 'safe');
      }
      return 'room STUCK ' + R.kind;
    }
    if (click('[data-act=roomdone]')) return 'roomsum';
    if (click('[data-act=pick]')) return 'room reward';
    if (click('[data-act=skip]')) return 'room skip';
    if (click('[data-act=eventopt]')) return 'room eventopt ' + R.kind;
    if (R.kind === 'rest') {                                  // 休整面板：先冥想 / 回血，再关掉
      const b = ui.querySelector('[data-act=rest]'); if (b && !b.classList.contains('off')) { b.click(); return 'rest ' + b.dataset.arg; }
      if (click('[data-act=leave]')) return 'rest close';
    }
    if (R.kind === 'safe' && ui.querySelector('[data-act=leave]')) {      // 货架：能买就买，买完关掉；奇遇 NPC 还没说话就先关掉去找它
      const gift = ui.querySelector('[data-act=gift]'); if (gift) { gift.click(); return 'room gift'; }
      const b = [...ui.querySelectorAll('[data-act=buy],[data-act=buyrelic],[data-act=buypotion]')].find(x => !x.querySelector('.price.off') && !x.classList.contains('off'));
      if (b) { const t = b.dataset.act; b.click(); return 'room ' + t; }
      R._seen = R._seen || {};
      click('[data-act=leave]'); return 'room close';
    }
    if (click('[data-act=leave]')) return 'room leave';
    return 'room panel STUCK';
  }
  if (m === 'reward') { const c = document.querySelector('.card'); if (c) d.act('pick', c.dataset.arg); else d.act('skip'); return 'reward'; }
  if (m === 'relicpick') { const c = document.querySelector('.card'); if (c) d.act('pickrelic', c.dataset.arg); else d.act('skiprelic'); return 'relicpick'; }
  if (m === 'rest') { const l = document.querySelector('[data-act="leave"]'); if (l) l.click(); else d.act('rest', 'heal'); return 'rest'; }
  return 'end ' + m;
})()
