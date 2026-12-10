/* 深渊回廊 — 界面：主菜单、角色、装备、召唤、房间树地图、战斗抬头显示、宝箱 / 商店 / 休整 / 事件、结算。
 * 菜单类界面用模板字符串渲染进 #ui；按钮统一写 data-act / data-arg，点击后交给 main.js 处理。 */
(function (G) {
  'use strict';
  const U = G.U, CFG = G.CFG, CHARS = G.CHARS, RELIC = G.RELIC, ST = G.ST, Meta = G.Meta, Run = G.Run, EL = G.EL;
  const UI = G.UI = {};
  const $ = id => document.getElementById(id);
  /** 必要的规则说明收进问号图标，悬停才显示。 */
  const tip = text => `<span class="tip" title="${esc(text)}">?</span>`;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  UI.onAct = function () {};

  let root, toastTimer = 0, bannerTimer = 0, frostTimer = 0, cache = {}, hurtAt = -1e9;
  let selChar = null, selSlot = 'head', selRelic = null, showHelp = false, selSkill = 'lmb';
  let capture = null;             // 改键捕获：{ charId, slot }，正等着玩家按下一个键
  const KEY_BLOCK = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Escape', 'KeyP', 'KeyM', 'Digit0', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7'];   // 不能拿来施法的键（移动 / 暂停 / 静音 / 切层级）
  const RAR = ['r0', 'r1', 'r2', 'r3', 'r4'];

  // ---------------------------------------------------------------- 改键（角色详情里自定义键位）
  /** 正在等玩家按下一个键吗。main.js 的 keydown 最前面会问一次。 */
  UI.capturing = () => capture;
  /** 角色详情页当前选中的角色。 */
  UI.curChar = () => (selChar && Meta.save.chars[selChar] ? selChar : Meta.save.active);
  UI.beginCapture = (charId, slot) => { capture = { charId, slot }; };
  UI.cancelCapture = () => { capture = null; };
  /** 捕获到一次按键：合法就写进存档。返回 ok / cancel / forbidden / dup / none。 */
  UI.bindKey = function (code) {
    const cap = capture;
    if (!cap) return 'none';
    if (code === 'Escape') { capture = null; return 'cancel'; }
    if (KEY_BLOCK.indexOf(code) >= 0 || code.indexOf('Mouse') === 0) return 'forbidden';
    const cur = G.keysFor(Meta.save, cap.charId);
    for (const s of G.KEY_SLOTS) if (s !== cap.slot && cur[s] === code) return 'dup';
    if (!Meta.save.keys) Meta.save.keys = {};
    const k = Object.assign({}, Meta.save.keys[cap.charId] || {});
    k[cap.slot] = code;
    Meta.save.keys[cap.charId] = k;
    Meta.persist();
    capture = null;
    return 'ok';
  };

  // ---------------------------------------------------------------- 战斗抬头显示
  const ICON = {
    lmb: '<circle cx="12" cy="12" r="3"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>',
    rmb: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2L19 19M19 5l-2.8 2.8M7.8 16.2L5 19"/>',
    q: '<path d="M12 4a8 8 0 1 0 8 8"/><path d="M12 8a4 4 0 1 0 4 4"/><path d="M20 3v5h-5"/>',
    w: '<path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17"/><path d="M12 6l-2.5-2.5M12 6l2.5-2.5M12 18l-2.5 2.5M12 18l2.5 2.5"/>',
    e: '<path d="M13 2L5 13.5h6L10 22l9-12.5h-6L13 2z"/>',
    r: '<circle cx="9" cy="15" r="5"/><path d="M13 11l8-8M12 6l4-4M18 12l4-4"/>',
  };
  function set(id, prop, val) {
    const k = id + '.' + prop;
    if (cache[k] === val) return;
    cache[k] = val;
    const el = $(id);
    if (prop === 'text') el.textContent = val;
    else if (prop === 'html') el.innerHTML = val;
    else if (prop === 'hidden') el.classList.toggle('hidden', !!val);
    else if (prop === 'style') el.style.cssText = val;
    else if (prop === 'cls') el.className = val;
  }
  UI.init = function () {
    root = $('ui');
    const click = e => {
      const b = e.target.closest('[data-act]');
      if (b && !b.classList.contains('off')) UI.onAct(b.dataset.act, b.dataset.arg);
    };
    root.addEventListener('click', click);
    $('pause').addEventListener('click', click);
    $('confirm').addEventListener('click', click);
  };
  UI.onLayer = function () {};
  UI.setLayer = function () {};           // 层级说明块已移除，数字键 0–7 依然有效
  /** 进入战斗时按角色重建法术栏。 */
  UI.hudInit = function (S, label) {
    const C = CHARS[S.charId];
    const slots = ['lmb', 'rmb', 'q', 'w', 'e', 'r'].map(k => [k, G.keyOf(Meta.save, S.charId, k), G.skillOf(S.charId, k).name]);      // 键位名取该角色当前的键位（默认 Shift / 空格 / F / R，可在角色页改）
    $('skills').innerHTML = slots.map(([k, key, name]) => `<div class="slot" id="slot-${k}" title="${esc(skillTip(S.charId, k, k === 'r' ? 1 : S.p.skills[k]))}">${G.icon('skill', k, { charId: S.charId })}<b class="key">${key}</b><u id="lv-${k}">${k === 'r' ? 'R' : 'Lv.' + S.p.skills[k]}</u><s id="st-${k}"></s><i class="cd" id="cd-${k}"></i><span class="cdt" id="cdt-${k}"></span><em>${name}</em></div>`).join('');
    $('hud-room').textContent = label;
    cache = {};
  };
  UI.showHud = function (on) { $('hud').classList.toggle('hidden', !on); };
  UI.banner = function (text, kind) {
    const el = $('banner');
    el.textContent = text; el.className = 'show ' + (kind || '');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { el.className = ''; }, 1800);
  };
  UI.deny = function (k) {
    const el = $('slot-' + k);
    if (!el) return;
    el.classList.remove('deny'); void el.offsetWidth; el.classList.add('deny');
  };
  /** 受伤：屏幕边缘立刻红一下，约 0.45 秒褪去。 */
  UI.hurt = function () { hurtAt = performance.now(); };
  UI.frost = function () {
    const el = $('frost');
    el.style.opacity = '1';
    clearTimeout(frostTimer);
    frostTimer = setTimeout(() => { el.style.opacity = '0'; }, 450);
  };
  /** 新手提示条：显示 sec 秒后自动收起；传 null 立刻收起。 */
  let hintTimer = 0;
  UI.hint = function (text, sec) {
    const el = $('hint');
    clearTimeout(hintTimer);
    if (!text) { el.className = ''; return; }
    el.textContent = text; el.className = 'show';
    hintTimer = setTimeout(() => { el.className = ''; }, (sec || 9) * 1000);
  };
  UI.toast = function (text) {
    const el = $('toast');
    el.textContent = text; el.className = 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = ''; }, 2200);
  };
  UI.pause = function (on, S) {
    const el = $('pause');
    el.classList.toggle('hidden', !on);
    if (!on) return;
    const list = S ? ['lmb', 'rmb', 'q', 'w', 'e', 'r'].map(k => skillBlock(S.charId, k, k === 'r' ? 1 : S.p.skills[k])).join('') : '';
    el.innerHTML = `<div class="panel wide"><h2>已暂停</h2><div class="skill-grid">${list}</div><div class="row"><button class="btn" data-act="resume">继续</button><button class="btn ghost" data-act="abandon">放弃远征</button></div></div>`;
  };

  // ---------------------------------------------------------------- 游戏内确认框（替代 window.confirm）
  /** o: { title, text, yes, no }。点击「取消」或按 Esc 只关闭；点右侧的红色按钮由 main.js 的 confirmyes 执行回调。 */
  UI.confirm = function (o) {
    const el = $('confirm');
    el.innerHTML = `<div class="panel"><h2>${esc(o.title)}</h2><p class="lede">${esc(o.text)}</p><div class="row"><button class="btn" data-act="confirmno">${esc(o.no || '取消')}</button><button class="btn ghost danger" data-act="confirmyes">${esc(o.yes || '确定')}</button></div></div>`;
    el.classList.remove('hidden');
  };
  UI.confirmClose = function () { const el = $('confirm'); el.classList.add('hidden'); el.innerHTML = ''; };
  UI.update = function (S) {
    if (!S) return;
    const p = S.p, st = p.st;
    set('hp-fill', 'style', `width:${Math.max(0, p.hp / p.maxHp * 100).toFixed(1)}%`);
    set('hp-text', 'text', Math.ceil(p.hp) + ' / ' + p.maxHp + (p.shield > 0 ? '　护盾 ' + Math.ceil(p.shield) : ''));
    set('en-fill', 'style', `width:${Math.min(100, p.energy / st.energyMax * 100).toFixed(1)}%`);
    set('en-text', 'text', Math.floor(p.energy) + ' / ' + st.energyMax);
    set('hud-time', 'text', U.fmtTime(S.t));
    set('hud-kills', 'text', String(S.kills));
    for (const k of ['lmb', 'rmb', 'q', 'w', 'e', 'r']) set('st-' + k, 'text', p.itemN && p.itemN[k] ? '×' + p.itemN[k] : '');      // 这个技能上投了几件遗物
    set('hud-left', 'text', String(S.enemies.length + S.toSpawn + (S.elitesLeft || 0)));
    const low = Math.max(p.vuln > 0 ? 0.3 : 0, Math.min(1, 1 - p.hp / p.maxHp) * 0.5);      // 残血时边缘常驻淡红
    const flash = Math.max(0, 1 - (performance.now() - hurtAt) / 450);
    set('vignette', 'style', `opacity:${Math.max(low, flash).toFixed(2)}`);
    const sp = $('sp').children;
    for (let i = 0; i < 3; i++) { const on = i < p.sp; if (sp[i]._on !== on) { sp[i]._on = on; sp[i].className = on ? 'on' : ''; } }
    for (const k of 'qwe') {
      const cd = p.cd[k], max = p.cdMax[k] || 1, locked = !(p.skills[k] > 0);
      set('slot-' + k, 'cls', 'slot' + (locked ? ' locked' : cd > 0 ? ' cooling' : ' ready') + (S.aimKey === k ? ' aiming' : ''));
      set('cd-' + k, 'style', locked ? 'height:0' : `height:${(cd / max * 100).toFixed(0)}%`);
      set('cdt-' + k, 'text', locked ? '未解锁' : cd > 0 ? cd.toFixed(1) : '');
    }
    set('slot-rmb', 'cls', 'slot' + (p.charging ? ' charging' : p.sp < 1 ? ' cooling' : ' ready') + (S.aimKey === 'rmb' ? ' aiming' : ''));   // aiming：按住技能键，范围预览中
    set('slot-lmb', 'cls', 'slot ready');
    set('slot-r', 'cls', 'slot' + (p.energy >= st.energyMax ? ' ult' : ' cooling'));
    set('cd-r', 'style', `height:${Math.max(0, 100 - p.energy / st.energyMax * 100).toFixed(0)}%`);
    set('cdt-r', 'text', p.energy >= st.energyMax ? '就绪' : '');
    const boss = S.bossId ? S.enemies.find(e => e.id === S.bossId) : null;
    set('boss', 'hidden', !boss);
    if (boss) {
      set('boss-name', 'text', boss.name + (boss.enraged ? ' · 狂怒' : '') + (boss.broken ? ' · 破韧' : ''));
      set('boss-fill', 'style', `width:${Math.max(0, boss.hp / boss.maxHp * 100).toFixed(1)}%`);
      set('boss-tough', 'style', `width:${Math.max(0, boss.tough / boss.tmax * 100).toFixed(1)}%`);
      set('boss-text', 'text', G.dmg.fmt(boss.hp, 'zh') + ' / ' + G.dmg.fmt(boss.maxHp, 'zh') + '　韧性 ' + Math.ceil(boss.tough) + ' / ' + boss.tmax + '　弱点 ' + boss.weak.map(e => EL[e].name).join(' / '));
    }
    const buffs = [];
    if (p.atkBuff) buffs.push('攻击 +' + Math.round(p.atkBuff * 100) + '%');
    if (p.critBuff) buffs.push('暴击 +' + Math.round(p.critBuff * 100) + '%');
    if (p.elBuff) buffs.push(EL[S.el].name + '伤 +' + Math.round(p.elBuff * 100) + '%');
    if (p.afterUlt) buffs.push('伤害 +' + Math.round(p.afterUlt * 100) + '%');
    if (p.guard) buffs.push('减伤 +' + Math.round(p.guard * 100) + '%');
    if (p.vuln) buffs.push('易伤 ' + Math.round(p.vuln * 100) + '%');
    if (p.slow) buffs.push('减速 ' + Math.round(p.slow * 100) + '%');
    set('buffs', 'text', buffs.join(' · '));
    // 队友状态：名字 + 血条
    set('party', 'html', S.heroes.slice(1).map(h => `<div class="mate ${h.alive ? '' : 'down'}"><b>${CHARS[h.charId].name}</b><i><u style="width:${Math.max(0, h.hp / h.maxHp * 100).toFixed(0)}%"></u></i><span>${h.alive ? Math.ceil(h.hp) : '倒下'}</span></div>`).join(''));
  };

  // ---------------------------------------------------------------- 菜单类界面
  const skillName = (C, slot) => G.skillOf(C, slot).name;
  /** 角色详情里的键位区块：四个槽位各一个按钮，点一下进入「按下任意键…」，再按一个键就写进存档。 */
  function keybindHtml(id) {
    const cap = UI.capturing();
    const btns = G.KEY_SLOTS.map(k => {
      const on = cap && cap.charId === id && cap.slot === k;
      return `<button class="btn small ${on ? 'capturing' : ''}" data-act="rebind" data-arg="${k}"><b>${G.SLOT_NAME[k]}</b><kbd>${on ? '按下任意键…' : esc(G.keyOf(Meta.save, id, k))}</kbd></button>`;
    }).join('');
    return btns + `<button class="btn small ghost" data-act="rebindreset">恢复默认</button>`;
  }
  /** 一个技能的结构化说明：标题、等级、数值表、机制列表。 */
  function skillBlock(charId, slot, lv, relicRowHtml) {
    const f = G.skillInfo(charId, slot, lv);
    const key = G.keyOf(Meta.save, charId, slot);
    return `<div class="skill-card ${lv ? '' : 'off'}"><div class="sk-head"><i class="ico">${G.icon('skill', slot, { charId })}</i><b style="color:${EL[f.el].color}">${f.type} · ${esc(f.name)}</b><kbd>${esc(key)}</kbd><span>${lv ? 'Lv.' + lv : '未解锁'}</span></div>
      <table>${f.rows.map(r => `<tr><td>${r[0]}</td><td>${esc(r[1])}</td></tr>`).join('')}</table>
      <ul>${f.eff.map(e => `<li>${esc(e)}</li>`).join('')}</ul>${relicRowHtml || ''}</div>`;
  }
  /** 某个技能拿到的遗物图标（悬停看效果）。 */
  function relicRowHtml(charId, slot, m) {
    const items = Run.itemsOf(charId), out = [];
    for (const key of m.items) {
      const at = key.lastIndexOf('@'), id = key.slice(0, at), rar = +key.slice(at + 1), it = items.find(x => x.id === id);
      if (!it || it.slot !== slot) continue;
      const n = out.find(o => o.id === id); if (n) { n.n++; continue; }
      out.push({ id, rar, it, n: 1 });
    }
    if (!out.length) return '';
    return `<div class="relic-row">${out.map(o => `<i class="ico r${o.rar}" title="${esc(G.withKeys(charId, o.it.name + '（' + G.ITEM_TIERS[o.rar].n + '）：' + o.it.desc(o.rar), Meta.save))}">${G.icon('item', o.it.id, { rar: o.rar })}${o.n > 1 ? `<s>${o.n}</s>` : ''}</i>`).join('')}</div>`;
  }
  function skillTip(charId, slot, lv) {
    const f = G.skillInfo(charId, slot, lv);
    return `${f.type} · ${f.name}（${lv ? 'Lv.' + lv : '未解锁'} · ${G.keyOf(Meta.save, charId, slot)}）\n` + f.rows.map(r => r[0] + '：' + r[1]).join('\n') + '\n' + f.eff.join('；');
  }
  const resInner = () => { const s = Meta.save; return `<span>金币 <b>${s.gold}</b></span><span>经验 <b>${s.exp}</b></span><span>魂石 <b>${s.jade}</b></span>`; };
  const head = (title, inRun, raw) => `<div class="head"><h2>${raw ? title : esc(title)}</h2>${inRun ? '' : '<button class="link" data-act="go" data-arg="menu">返回主菜单</button>'}</div>`;
  const runStatus = run => `<div class="run-bar"><span>生命 <b>${Math.ceil(run.hp)} / ${run.hpMax}</b></span><span>符石 <b>${run.soul}</b></span><span>第 ${run.act + 1} 幕</span><span>已过 ${run.rooms} 间</span></div>`;
  const relicName = r => `${RELIC.sets[r.set].name}的${RELIC.slots.find(s => s[0] === r.slot)[1]}`;

  function helpHtml() {
    const cid = Meta.save.active, K = G.keysFor(Meta.save, cid);        // 玩法说明按当前出战角色的键位写
    const k1 = G.keyLabel(K.q), k2 = G.keyLabel(K.w), k3 = G.keyLabel(K.e), ku = G.keyLabel(K.r);
    return `<div class="help">
      <div><b>W A S D</b>移动，在战场范围内自由走位</div><div><b>左键</b>轻击，点一下一发，按住连射；准星压着敌人就直接打它，否则沿准星方向射击</div>
      <div><b>右键</b>重击，按住预览范围并蓄力、松手释放，消耗 1 技力</div><div><b>${k1} / ${k2} / ${k3}</b>法术，有冷却；按住预览范围、松开释放；速度越高冷却越短</div>
      <div><b>${ku}</b>奥义，命中、击杀、破韧都会回能量，攒满释放；按住预览、松开释放</div>
      <div><b>数字键 0–7</b>切换跳字层级</div><div><b>P / Esc</b>暂停　<b>M</b>静音</div>
      <p>只有命中敌人<b>弱点属性</b>才削韧。韧性打空即<b>破韧</b>：造成破韧伤害、眩晕，并附加元素异常（灼烧 / 触电 / 风化 / 冻结）。未破韧的敌人受到的伤害打九折。</p>
      <p>每打完一间房可以三选一拿强化。凑齐同一套路的 2 件 / 4 件有额外奖励。死亡或通关都会把金币、经验、魂石、装备带回主菜单。</p></div>`;
  }
  function menu() {
    const s = Meta.save, C = CHARS[s.active], cs = s.chars[s.active];
    return `<section class="screen"><div class="panel wide">
      <div class="eyebrow">俯视角尸潮 · 肉鸽远征</div>
      <h1>深渊回廊</h1>
      <div class="menu-row">
        <div class="hero-card"><div class="el" style="color:${EL[C.el].color}">${EL[C.el].name}</div><b>${C.name}</b><span>${C.title} · ${cs.lv} 级 · 魂印 ${cs.asc}</span></div>
        <div class="menu-btns">
          <button class="btn" data-act="start">开始远征</button>
          <button class="btn ghost" data-act="go" data-arg="chars">角色</button>
          <button class="btn ghost" data-act="go" data-arg="team">编队</button>
          <button class="btn ghost" data-act="go" data-arg="relics">装备</button>
          <button class="btn ghost" data-act="go" data-arg="gacha">召唤</button>
          <button class="btn ghost" data-act="go" data-arg="codex">怪物图鉴</button>
          <button class="btn ghost" data-act="go" data-arg="wavesim">波次模拟</button>
          <button class="btn ghost" data-act="help">玩法说明</button>
        </div>
      </div>
      ${showHelp ? helpHtml() : ''}
      <div class="foot"><span>远征 ${s.runs} 次 · 通关 ${s.wins} 次 · 最远第 ${s.bestAct} 幕</span><span><button class="link" data-act="mute">${s.mute ? '声音：关' : '声音：开'}</button>　<button class="link" data-act="reset">重置存档</button></span></div>
    </div></section>`;
  }

  function charDetail(id) {
    const s = Meta.save, C = CHARS[id], cs = s.chars[id];
    // 未解锁也能查看属性、技能、天赋、魂印，只是不能升级和出战
    const locked = !cs.owned;
    const st = ST.charStats(s, id);
    const rows = [['hp', '生命'], ['atk', '攻击'], ['def', '防御'], ['spd', '速度'], ['critRate', '暴击率'], ['critDmg', '暴击伤害'], ['breakEffect', '破韧增幅'], ['ehr', '效果命中'], ['eres', '效果抵抗'], ['err', '能量恢复效率']];
    const cost = Meta.levelCost(cs.lv), max = cs.lv >= CFG.MAX_LEVEL;
    return `<div class="char-head"><div><b style="color:${EL[C.el].color}">${C.name}</b><span>${C.title} · ${EL[C.el].name}属性 · ${cs.lv} / ${CFG.MAX_LEVEL} 级</span></div>
      ${locked ? '<div class="result-text">「' + C.name + '」尚未解锁：可以先查看属性和技能，解锁后才能升级和出战。<button class="link" data-act="go" data-arg="gacha">去召唤</button></div>' : ''}
      <div class="row"><button class="btn small ${max || locked ? 'off' : ''}" data-act="lvup" data-arg="1">升级</button><button class="btn small ghost ${max || locked ? 'off' : ''}" data-act="lvup" data-arg="max">升到不能再升</button>
      <button class="btn small ghost ${locked || cs.asc >= 6 || cs.eid < 1 ? 'off' : ''}" data-act="ascend">升阶（魂印 ${cs.asc}/6）</button>
      <button class="btn small ghost ${locked || s.active === id ? 'off' : ''}" data-act="setactive">${s.active === id ? '出战中' : '设为出战'}</button></div></div>
      <div class="hint">${max ? '已满级' : '下一级：经验 ' + cost.exp + ' · 金币 ' + cost.gold}　魂印碎片 ${cs.eid} 个（召唤到重复英灵时获得，每阶消耗 1 个）</div>
      <div class="stat-grid">${rows.map(r => `<div><span>${r[1]}</span><b>${G.fmtStat(r[0], st[r[0]])}</b></div>`).join('')}</div>
      <h3>键位（战斗里按住预览、松开释放）</h3>
      <div class="row keybind">${keybindHtml(id)}</div>
      <div class="hint">点一个键位再按一个键就能改；<b>Esc</b> 取消。W A S D、Esc、P、M、数字键 0–7 不能用来施法，同一个角色的四个键不能重复。</div>
      <h3>技能（点选查看数值与动态预览）</h3>
      <div class="skill-tabs">${['lmb', 'rmb', 'q', 'w', 'e', 'r'].map(k => `<button class="skill-tab ${k === selSkill ? 'cur' : ''}" data-act="selskill" data-arg="${k}"><i class="ico">${G.icon('skill', k, { charId: id })}</i><b>${G.SLOT_NAME[k]}</b><span>${G.skillOf(id, k).name}</span></button>`).join('')}</div>
      <div class="skill-view"><canvas id="preview" width="380" height="240"></canvas><div class="skill-info">${skillBlock(id, selSkill, 1)}</div></div>
      <h3>天赋（每 5 级解锁或升一档）</h3><div class="talents">${C.talents.map((t, i) => { const r = ST.talentRank(cs.lv, i); return `<div class="${r ? 'on' : ''}"><b>${t.name}　${r}/4</b><span>${r ? ST.talentText(t, r) : ST.talentText(t, 1) + '（' + (5 + i * 5) + ' 级解锁）'}</span></div>`; }).join('')}</div>
      <h3>魂印</h3><div class="talents">${C.eidolons.map((e, i) => `<div class="${cs.asc > i ? 'on' : ''}"><b>魂印 ${i + 1} · ${e.name}</b><span>${e.text}</span></div>`).join('')}</div>`;
  }
  function chars() {
    const s = Meta.save;
    if (!selChar || !s.chars[selChar]) selChar = s.active;
    const list = G.CHAR_IDS.map(id => {
      const c = CHARS[id], cs = s.chars[id];
      return `<button class="char-tab ${id === selChar ? 'cur' : ''}" data-act="selchar" data-arg="${id}"><i style="background:${EL[c.el].color}"></i><b>${c.name}</b><span>${cs.owned ? cs.lv + ' 级 · 魂印 ' + cs.asc : '未解锁'}</span></button>`;
    }).join('');
    return `<section class="screen"><div class="panel wide">${head('角色')}<div class="cols"><div class="col list">${list}</div><div class="col detail">${charDetail(selChar)}</div></div></div></section>`;
  }

  function relicDetail(rid, charId) {
    const r = Meta.relic(rid);
    if (!r) return '<div class="empty">选一件装备查看详情。</div>';
    const set = RELIC.sets[r.set], R = RELIC.rar[r.rar], eq = Meta.save.equip[charId] || {}, on = eq[r.slot] === r.id, max = r.lv >= R.max;
    const owner = Object.keys(Meta.save.equip).find(id => Object.values(Meta.save.equip[id]).includes(r.id));
    return `<div class="relic-title" style="color:${R.color}"><i class="ico">${G.icon('equip', r.slot, { rar: r.rar })}</i>${R.name} · ${relicName(r)}</div>
      <div class="hint">${RELIC.slots.find(s => s[0] === r.slot)[1]} · +${r.lv} / ${R.max}${owner ? ' · ' + CHARS[owner].name + ' 装备中' : ''}</div>
      <div class="relic-main"><span>${G.STAT[r.main.k][0]}</span><b>+${G.fmtStat(r.main.k, ST.relicMain(r))}</b></div>
      ${r.subs.map(s => `<div class="relic-sub"><span>${G.STAT[s.k][0]}</span><b>+${G.fmtStat(s.k, s.v)}</b></div>`).join('')}
      <div class="set"><b>${set.name}（${set.kind === 'cavern' ? '四件套' : '二件套'}）</b><span>2 件：${set.d2}</span>${set.d4 ? `<span>4 件：${set.d4}</span>` : ''}</div>
      <div class="row"><button class="btn small ${on ? 'off' : ''}" data-act="equip" data-arg="${r.id}">${on ? '已装备' : '装备'}</button>
      <button class="btn small ghost ${max ? 'off' : ''}" data-act="uprelic" data-arg="1">强化<kbd>${max ? '已满' : Meta.relicCost(r) + ' 金币'}</kbd></button>
      <button class="btn small ghost ${max ? 'off' : ''}" data-act="uprelic" data-arg="max">强化至满</button></div>`;
  }
  /** 当前已装备的装备提供的全部属性（含套装效果）。 */
  function equipStats(charId) {
    const eq = Meta.save.equip[charId] || {}, relics = Object.keys(eq).map(id => Meta.relic(eq[id])).filter(Boolean);
    if (!relics.length) return '<div class="empty">还没有装备任何装备。</div>';
    const rs = ST.relicStats(relics), m = rs.mods, lines = [];
    const add = (label, v, pct) => { if (v && Math.abs(v) > 1e-6) lines.push(`<div><span>${label}</span><b>+${pct ? (v * 100).toFixed(1).replace(/\.0$/, '') + '%' : Math.round(v * 10) / 10}</b></div>`); };
    add('生命', rs.flat.hp); add('攻击', rs.flat.atk); add('防御', rs.flat.def); add('速度', rs.flat.spd);
    add('生命%', m.hpPct, 1); add('攻击%', m.atkPct, 1); add('防御%', m.defPct, 1);
    add('暴击率', m.critRate, 1); add('暴击伤害', m.critDmg, 1); add('破韧增幅', m.breakEffect, 1); add('效果命中', m.ehr, 1); add('效果抵抗', m.eres, 1); add('能量恢复效率', m.err, 1); add('治疗量加成', m.heal, 1);
    for (const e of G.EL_KEYS) add(EL[e].name + '属性伤害', m.dmg[e], 1);
    const cnt = {};
    for (const r of relics) cnt[r.set] = (cnt[r.set] || 0) + 1;
    const sets = Object.keys(cnt).map(k => { const st = RELIC.sets[k], n = cnt[k]; return `<div class="set-on"><b>${st.name} ${n} 件</b>${n >= 2 ? `<span>2 件：${st.d2}</span>` : ''}${n >= 4 ? `<span>4 件：${st.d4}</span>` : ''}</div>`; }).join('');
    return `<div class="stat-list">${lines.join('') || '<div class="empty">只有固定主词条。</div>'}</div>${sets}`;
  }
  function relics() {
    const s = Meta.save, id = s.active, eq = s.equip[id] || {};
    const slots = RELIC.slots.map(([sl, name]) => {
      const r = eq[sl] ? Meta.relic(eq[sl]) : null;
      return `<button class="char-tab slot-tab ${sl === selSlot ? 'cur' : ''}" data-act="selslot" data-arg="${sl}">${r ? `<i class="ico">${G.icon('equip', sl, { rar: r.rar })}</i>` : '<i class="ico empty"></i>'}<b>${name}</b><span style="color:${r ? RELIC.rar[r.rar].color : '#777'}">${r ? RELIC.rar[r.rar].name + ' +' + r.lv : '空'}</span></button>`;
    }).join('');
    const inv = s.relics.filter(r => r.slot === selSlot).sort((a, b) => Meta.score(b) - Meta.score(a));
    const grid = inv.map(r => {
      const owner = Object.keys(s.equip).find(c => Object.values(s.equip[c]).includes(r.id));
      return `<button class="relic-cell ${r.id === selRelic ? 'cur' : ''}" data-act="selrelic" data-arg="${r.id}" style="border-color:${RELIC.rar[r.rar].color}"><i class="ico">${G.icon('equip', r.slot, { rar: r.rar })}</i><b>+${r.lv}</b><span>${RELIC.sets[r.set].name}</span>${owner ? `<em>${CHARS[owner].name}</em>` : ''}</button>`;
    }).join('') || '<div class="empty">这个部位还没有装备。<br>去打精英和首领，或去召唤。</div>';
    return `<section class="screen"><div class="panel wide">${head('装备 · ' + CHARS[id].name)}<div class="cols equip-cols"><div class="col list">${slots}<button class="btn small" data-act="autoequip">一键装备</button><h3>已装备提供的属性</h3><div class="equip-stats">${equipStats(id)}</div></div><div class="col grid">${grid}</div><div class="col detail">${relicDetail(selRelic, id)}</div></div></section>`;
  }
  function pullLine(p) {
    const C = p.id && CHARS[p.id];
    if (p.t === 'char') return `<div class="pull r4"><b>神话 · 英灵</b>${C.name}（${C.title}）缔约</div>`;
    if (p.t === 'eid') return `<div class="pull r4"><b>神话 · 魂印碎片</b>${C.name} ×1</div>`;
    const r = Meta.relic(p.id);
    return `<div class="pull ${RAR[r.rar]}"><b>${RELIC.rar[r.rar].name}装备</b>${relicName(r)}</div>`;
  }
  function gacha(d) {
    const s = Meta.save, Gc = G.GACHA;
    const res = d && d.results ? `<div class="pulls">${d.results.map(pullLine).join('')}</div>` : '';
    return `<section class="screen"><div class="panel wide">${head('召唤')}
      <div class="hint">已抽 ${s.pulls} 次 · 距必出神话还有 ${Gc.pity5 - s.pity5} 抽 · 距必出史诗还有 ${Gc.guarantee4 - s.pity4} 抽</div>
      <div class="row"><button class="btn ${s.jade >= Gc.cost ? '' : 'off'}" data-act="pull" data-arg="1">召唤一次<kbd>${Gc.cost} 魂石</kbd></button><button class="btn ${s.jade >= Gc.cost * 10 ? '' : 'off'}" data-act="pull" data-arg="10">召唤十次<kbd>${Gc.cost * 10} 魂石</kbd></button></div>${res}</div></section>`;
  }

  let codexSel = 'skeleton';
  function codex() {
    const f = G.monsterInfo(codexSel), pic = G.V && G.V.portrait ? G.V.portrait(codexSel) : '';
    // 左侧按种族分组：每个种族 11 种（基础型 + 10 种变体），强度 1–10
    const groups = Object.keys(G.RACE).map(r => [G.RACE[r].name, G.RACE[r].list]).concat([['精英与首领', ['brute', 'lord', 'golem', 'weaver']]]);
    const tab = t => { const m = G.monsterInfo(t); return `<button class="codex-tab ${t === codexSel ? 'cur' : ''}" data-act="selmonster" data-arg="${t}"><i style="background:${EL[m.el].color}"></i><b>${m.name}</b><span>${m.role} · 强度 ${m.rank}</span></button>`; };
    const tabs = groups.map(([name, ids]) => `<div class="codex-group">${name}</div>${ids.map(tab).join('')}`).join('');
    const col = EL[f.el].color;
    return `<section class="screen"><div class="panel wide">${head('怪物图鉴')}
      <div class="cols"><div class="col list codex-list">${tabs}</div>
      <div class="col detail"><div class="codex-head">${pic ? `<img src="${pic}" alt="">` : ''}<div><b style="color:${col}">${f.name}</b><span>${f.race} · ${f.role} · 强度 ${f.rank}/10（${f.rankLabel}）· ${EL[f.el].name}属性</span><span>出现关卡：${f.where}</span></div></div>
        <table class="codex-table">${f.rows.map(r => `<tr><td>${r[0]}</td><td>${esc(r[1])}</td></tr>`).join('')}</table>
        <h3>技能</h3><ul class="codex-mech codex-skill">${G.monsterSkills(codexSel).map(x => `<li><b>${esc(x[0])}</b>：${esc(x[1])}</li>`).join('')}</ul>
        <h3>机制</h3><ul class="codex-mech">${f.mech.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
        <p class="hint">数值里的「等级基础」随房间提升：生命和攻击按等级曲线增长，防御 = 200 + 10 × 等级。弱点每只随机，命中弱点属性才能削韧。</p></div></div></div></section>`;
  }
  // ---------------------------------------------------------------- 波次模拟（调试用，不上线）
  const wave = { tab: 'room', act: 0, layer: 0, type: 'battle', seed: 1, charId: null, lv: 17, custom: {} };
  UI.waveState = () => wave;
  /** 当前设置对应的房间规格。房间波次直接用正式的房间公式（Run.spec），自定义波次按清单刷。 */
  function waveSpec() {
    const A = CFG.ACTS[wave.act];
    if (wave.tab === 'custom') {
      const list = Object.keys(wave.custom).filter(t => wave.custom[t] > 0).map(t => [t, wave.custom[t]]);
      return { type: 'battle', level: A.lv[0], depth: 0, count: list.reduce((n, x) => n + x[1], 0), interval: 0.6, cap: 60, list };
    }
    return Run.spec({ act: wave.act }, { type: wave.type, layer: wave.layer });
  }
  UI.waveSpec = waveSpec;
  function wavesim() {
    const w = wave, A = CFG.ACTS[w.act], charId = w.charId || Meta.save.active, spec = waveSpec(), list = G.planWave(spec, w.seed), cnt = {}, ecnt = {};
    for (const x of list) { cnt[x.type] = (cnt[x.type] || 0) + 1; if (x.elite) ecnt[x.type] = (ecnt[x.type] || 0) + 1; }
    const btn = (act, arg, label, cur) => `<button class="btn small ghost ${cur ? 'off' : ''}" data-act="${act}" data-arg="${arg}">${label}</button>`;
    const types = Object.keys(G.TYPES);
    const custom = `<h3>怪物数量</h3><div class="wave-custom">${types.map(t => { const T = G.TYPES[t], n = w.custom[t] || 0; return `<div class="wave-chip ${n ? 'on' : ''}"><button data-act="wavec" data-arg="${t}:-1">−</button><span><i style="background:${EL[T.el].color}"></i>${T.name}<em>${T.role} ${T.rank}</em></span><b>${n}</b><button data-act="wavec" data-arg="${t}:1">+</button></div>`; }).join('')}</div><div class="row">${btn('wavec', 'clear', '清空')}</div>`;
    const room = `<h3>幕</h3><div class="row">${CFG.ACTS.map((a, i) => btn('wave', 'act:' + i, a.name.split(' · ')[0], i === w.act)).join('')}</div>
      <h3>层</h3><div class="row">${btn('wave', 'layer:-5', '−5')}${btn('wave', 'layer:-1', '−1')}<b class="wave-num">第 ${w.layer + 1} / 15 层</b>${btn('wave', 'layer:1', '+1')}${btn('wave', 'layer:5', '+5')}</div>
      <h3>房间类型</h3><div class="row">${[['battle', '战斗'], ['elite', '精英'], ['boss', '首领']].map(([k, n]) => btn('wave', 'type:' + k, n, k === w.type)).join('')}</div>
      <h3>随机种子</h3><div class="row">${btn('wave', 'seed:1', '换一个')}<b class="wave-num">${w.seed}</b></div>`;
    const order = Object.keys(cnt).sort((a, b) => types.indexOf(a) - types.indexOf(b));
    const rows = order.map(t => { const m = G.monsterInfo(t); return `<div class="wave-row"><i style="background:${EL[m.el].color}"></i><b>${m.name}</b><span>${m.race} · ${m.role} · 强度 ${m.rank}</span><em>× ${cnt[t]}${ecnt[t] ? `（其中精英 ${ecnt[t]}）` : ''}</em></div>`; }).join('') || '<div class="empty">这一波没有怪物。点左边的加号添加。</div>';
    const title = w.tab === 'room' ? `${A.name} · 第 ${w.layer + 1} 层 · ${G.ROOM[w.type].name}` : '自定义波次';
    const note = w.tab === 'room' ? `敌人等级 ${spec.level}。按正式刷怪逻辑预览，换种子会换一批怪。` + (w.type === 'boss' ? `首领加 ${spec.addWaves} 波援军（每波 ${spec.adds} 只），全部刷完后倒计时、缩圈，击杀首领才开逃生门。` : `小怪 ${spec.count} 只加精英 ${spec.elites} 只，分 ${spec.waves} 波刷；全部刷完后倒计时 10 秒、缩圈、出现逃生门。`) : `敌人等级 ${spec.level}。按清单顺序每 0.6 秒刷一只，清场即胜（不缩圈）。`;
    return `<section class="screen"><div class="panel wide">${head('波次模拟')}
      <div class="cols wave-cols"><div class="col wave-ctrl">
        <div class="row">${btn('wave', 'tab:room', '按房间', w.tab === 'room')}${btn('wave', 'tab:custom', '自定义', w.tab === 'custom')}</div>
        ${w.tab === 'room' ? room : custom}
        <h3>角色</h3><div class="row">${Object.keys(CHARS).map(id => btn('wave', 'char:' + id, CHARS[id].name, id === charId)).join('')}</div>
        <h3>等级</h3><div class="row">${btn('wave', 'lv:-10', '−10')}${btn('wave', 'lv:-1', '−1')}<b class="wave-num">${w.lv} 级</b>${btn('wave', 'lv:1', '+1')}${btn('wave', 'lv:10', '+10')}</div>
        <div class="row"><button class="btn" data-act="wavestart">开打这一波</button></div>
      </div><div class="col detail"><h3>${title}</h3><p class="hint">${note}</p><div class="wave-total">共 <b>${list.length}</b> 只</div>${rows}</div></div></div></section>`;
  }
  /** 已获道具：队伍里每个人各自一份（圣物、遗物、技能等级、符石）。 */
  function boons(d) {
    const run = d.run, mems = Run.members(run);
    const block = m => {
      const cid = m.charId, rel = Run.relicsOf(cid), items = Run.itemsOf(cid), C = CHARS[cid];
      const lv = ['lmb', 'rmb', 'q', 'w', 'e'].map(k => `<span>${G.SLOT_NAME[k]}「${skillName(cid, k)}」<b>${m.skills[k] ? 'Lv.' + m.skills[k] : '未解锁'}</b></span>`).join('');
      const rlist = m.relics.map(id => rel.find(r => r.id === id)).filter(Boolean).map(r => `<div class="boon-row r4"><i class="ico">${G.icon('relic', r.id, { charId: cid })}</i><b>${esc(r.name)}</b><span>${esc(G.withKeys(cid, r.desc, Meta.save))}</span></div>`).join('') || '<div class="empty">还没有圣物。</div>';
      const seen = {}, ilist = m.items.map(key => { const at = key.lastIndexOf('@'), id = key.slice(0, at), it = items.find(x => x.id === id), rar = +key.slice(at + 1), n = seen[id] = (seen[id] || 0) + 1; return it ? `<div class="boon-row r${rar}"><i class="ico">${G.icon('item', it.id, { rar })}</i><b>${esc(G.withKeys(cid, it.name, Meta.save))}${n > 1 ? ' ×' + n : ''}</b><span>${esc(G.withKeys(cid, it.desc(rar), Meta.save))}</span></div>` : ''; }).join('') || '<div class="empty">还没有遗物。</div>';
      return `<h3>${C.name}${m === run ? '（队长）' : ''} · 符石 ${m.soul}</h3><div class="run-bar">${lv}</div>
        <div class="cols"><div class="col list"><h3>圣物 ${m.relics.length}</h3>${rlist}</div><div class="col detail"><h3>遗物 ${m.items.length}</h3>${ilist}</div></div>`;
    };
    return `<section class="screen"><div class="panel wide">${head('已获道具', true)}${mems.map(block).join('')}
      <div class="row"><button class="btn" data-act="leave">关闭</button></div></div></section>`;
  }
  /** 编队：选谁当 AI 队友（最多 3 个）。队长是「角色」页里设为出战的那个。 */
  function team() {
    const s = Meta.save, t = s.team || [];
    const cards = Object.keys(CHARS).map(id => {
      const C = CHARS[id], cs = s.chars[id], lead = id === s.active, on = t.includes(id);
      return `<button class="char-tab team-tab ${on || lead ? 'cur' : ''} ${!cs.owned || lead ? 'off' : ''}" data-act="teamtoggle" data-arg="${id}"><i style="background:${EL[C.el].color}"></i><b>${C.name}${lead ? '（队长）' : ''}</b><span>${cs.owned ? cs.lv + ' 级 · 魂印 ' + cs.asc : '未解锁'}${!lead && on ? ' · 已编入' : ''}</span></button>`;
    }).join('');
    return `<section class="screen"><div class="panel">${head('编队')}
      <div class="col-btns">${cards}</div></div></section>`;
  }
  /** 遗物卡：品质色、名称、效果、对应的技能与等级变化。 */
  function itemCard(o, m, act, arg, extra) {
    const it = o.item, T = G.ITEM_TIERS[o.rar], sl = it.slot, cid = m.charId;
    const own = Run.stacks(m, it.id), tag = (sl ? (sl === 'r' ? `奥义「${G.skillLabel(cid, 'r', Meta.save)}」` : `${G.SLOT_NAME[sl]}「${G.skillLabel(cid, sl, Meta.save)}」${m.skills[sl] ? `Lv.${m.skills[sl]} → ${m.skills[sl] + 1}` : '未解锁 → 解锁'}`) : '通用遗物') + (own ? ` · 已有 ${own} 层，再拿数值叠加` : '');
    const tags = (sl && sl === Run.plan(m)[0] ? '<span class="tag hot">主技能</span>' : '') + (sl && sl !== 'r' && !m.skills[sl] ? '<span class="tag">能解锁</span>' : '');
    return `<button class="card ${it.mut ? 'mut' : ''}" style="border-color:${it.mut ? '' : T.c}" data-act="${act}" data-arg="${arg}"><div class="card-top"><i class="ico">${G.icon('item', it.id, { rar: o.rar })}</i><div><div class="rar" style="color:${T.c}">${T.n}遗物</div><b>${esc(G.withKeys(cid, it.name, Meta.save))}</b></div></div><p>${esc(G.withKeys(cid, it.desc(o.rar), Meta.save))}</p><div class="build">${tag}</div>${tags ? `<div class="tags">${tags}</div>` : ''}<div class="delta">买了之后：${esc(Run.itemDelta(m, m, it, o.rar))}</div>${extra || ''}</button>`;
  }
  function relicCard(r, m) {
    const sl = r.slot, cid = m.charId;
    const tag = sl ? (sl === 'r' ? `强化奥义「${G.skillLabel(cid, 'r', Meta.save)}」` : `强化${G.SLOT_NAME[sl]}「${G.skillLabel(cid, sl, Meta.save)}」${m.skills[sl] ? `Lv.${m.skills[sl]} → ${m.skills[sl] + 1}` : '未解锁 → 解锁'}`) : '通用圣物';
    return `<button class="card r4 ${r.id.indexOf('u_x_') === 0 ? 'mut' : ''}" data-act="pickrelic" data-arg="${r.id}"><div class="card-top"><i class="ico">${G.icon('relic', r.id, { charId: cid })}</i><div><div class="rar">圣物</div><b>${esc(r.name)}</b></div></div><p>${esc(G.withKeys(cid, r.desc, Meta.save))}</p><div class="build">${tag}</div></button>`;
  }
  /** 三选一弹窗右上角的角色形象：这一轮是谁在挑道具就画谁。 */
  function pickPortrait(m) {
    const cid = m && m.charId, src = cid && G.V && G.V.heroPortrait ? G.V.heroPortrait(cid) : '';
    return src ? `<img class="pick-portrait" src="${src}" alt="${esc(CHARS[cid].name)}" title="${esc(CHARS[cid].name)}">` : '';
  }
  function reward(d) {
    const R = d.R, gains = [`符石 +${R.soul}`, `金币 +${Math.round(R.gold)}`, `经验 +${Math.round(R.exp)}`, R.jade ? `魂石 +${R.jade}` : '', d.got && d.got.length ? '装备：' + d.got.map(relicName).join('、') : ''].filter(Boolean);
    const cards = d.offers.map(o => itemCard(o, d.m || d.run, 'pick', o.key)).join('') || '<div class="empty">已经没有可拿的遗物了，折成 40 符石。</div>';
    return `<section class="screen"><div class="panel wide">${head(d.title, true)}${pickPortrait(d.m || d.run)}
      <div class="gains">${gains.map(g => `<span>${esc(g)}</span>`).join('')}</div>${d.mates ? `<div class="result-text">队友自己挑了：${esc(d.mates)}</div>` : ''}<div class="cards">${cards}</div>
      <div class="foot"><span>${d.offers.length ? '' : ''}</span>${d.offers.length ? '<button class="link" data-act="skip">不拿，直接离开</button>' : '<button class="btn" data-act="skip">继续</button>'}</div></div></section>`;
  }
  function relicpick(d) {
    const cards = d.offers.map(r => relicCard(r, d.m || d.run)).join('') || '<div class="empty">已经没有可拿的圣物了。</div>';
    return `<section class="screen"><div class="panel wide">${head(d.title || '选择圣物', true)}${pickPortrait(d.m || d.run)}${runStatus(d.run)}
      ${d.mates ? `<div class="result-text">队友自己挑了：${esc(d.mates)}</div>` : ''}
      <div class="cards">${cards}</div>${d.offers.length ? '' : '<div class="row"><button class="btn" data-act="skiprelic">继续</button></div>'}</div></section>`;
  }
  /** 货架上一件东西的卡片：强化道具、生命恢复、局外货币、局外装备。 */
  function shopCard(e, i, m, run) {
    const price = `<div class="price ${m.soul >= e.price ? '' : 'off'}">${e.price} 符石</div>`;
    if (e.kind === 'item') {
      const it = Run.shelfItem(run, e, m.charId), T = G.ITEM_TIERS[e.rar];
      if (!it) return '';
      const own = Run.stacks(m, it.id);
      return `<button class="card" style="border-color:${T.c}" data-act="buy" data-arg="${i}"><div class="card-top"><i class="ico">${G.icon('item', it.id, { rar: e.rar })}</i><div><div class="rar" style="color:${T.c}">${T.n}遗物</div><b>${esc(G.withKeys(m.charId, it.name, Meta.save))}</b></div></div><p>${esc(G.withKeys(m.charId, it.desc(e.rar), Meta.save))}</p><div class="build">${it.slot ? G.SLOT_NAME[it.slot] : '通用'}${own ? ' · 已有 ' + own + ' 层' : ''}</div>${price}</button>`;
    }
    if (e.kind === 'heal') return `<button class="card" data-act="buy" data-arg="${i}"><div class="gift"><b>回复 ${Math.round(e.pct * 100)}% 生命</b><span>买给 ${esc(CHARS[m.charId].name)}</span></div>${price}</button>`;
    const nm = { gold: '金币', jade: '魂石', exp: '经验' }[e.kind];
    if (nm) return `<button class="card" data-act="buy" data-arg="${i}"><div class="gift"><b>${nm} +${e.amount}</b><span>局外货币</span></div>${price}</button>`;
    if (e.kind === 'gear') { const R = RELIC.rar[e.rar]; return `<button class="card" data-act="buy" data-arg="${i}"><div class="gift"><b style="color:${R.color}">${R.name}装备</b><span>局外装备</span></div>${price}</button>`; }
    return '';
  }
  /** 安全屋里的摊位：常规商人（共享货架）、黑市（异变遗物 + 异变圣物）、福星（免费赠礼）。 */
  function roomshop(d) {
    const run = d.run, sh = d.shop, mi = d.m || 0, m = Run.member(run, mi), mems = Run.members(run), nm = CHARS[m.charId].name;
    const names = { regular: '商人', black: '黑市商人', fortune: '福星商人' };
    const tabs = mems.length > 1 ? `<div class="row">${mems.map((x, i) => `<button class="btn small ghost ${i === mi ? 'off' : ''}" data-act="shopm" data-arg="${i}">${CHARS[x.charId].name}<kbd>符石 ${x.soul}</kbd></button>`).join('')}</div>` : '';
    let body = '';
    if (sh.type === 'regular') {
      body = `<div class="shelf">${sh.shelf.map((e, i) => shopCard(e, i, m, run)).join('') || '<div class="empty">卖空了。</div>'}</div>
        <div class="row"><button class="btn ghost ${m.soul >= sh.reroll ? '' : 'off'}" data-act="reroll">刷新货架<kbd>${sh.reroll} 符石</kbd></button></div>`;
    } else if (sh.type === 'black') {
      const rel = sh.relics.map((r, i) => `<button class="card r4 mut" data-act="buyrelic" data-arg="${i}"><div class="card-top"><i class="ico">${G.icon('relic', r.id, { charId: m.charId })}</i><div><div class="rar">异变圣物</div><b>${esc(r.name)}</b></div></div><p>${esc(G.withKeys(m.charId, r.desc, Meta.save))}</p><div class="price ${m.soul >= sh.relicPrices[i] ? '' : 'off'}">${sh.relicPrices[i]} 符石</div></button>`).join('');
      body = `<div class="cards">${sh.items.map((o, i) => itemCard(o, m, 'buy', i, `<div class="price ${m.soul >= sh.prices[i] ? '' : 'off'}">${sh.prices[i]} 符石</div>`)).join('') || '<div class="empty">异变遗物卖空了。</div>'}</div>
        <h3>异变圣物</h3><div class="cards">${rel || '<div class="empty">异变圣物卖空了。</div>'}</div>`;
    } else {
      body = sh.taken ? '<div class="empty">这位福星已经送过你东西了。</div>' : `<div class="cards">${sh.gifts.map((g, i) => `<button class="card" data-act="gift" data-arg="${i}"><div class="gift"><b>${esc(g.label)}</b><span>${esc(g.sub)}</span></div></button>`).join('')}</div>`;
    }
    return `<section class="screen"><div class="panel wide">${head(names[sh.type] + ' · ' + nm + tip(sh.type === 'regular' ? '所有角色共享这一份货架，买一件少一件；买给谁就在上面切。同一件遗物最多叠 ' + CFG.ITEM_STACK_MAX + ' 层；越买越贵' : ''), true, true)}<div class="run-bar"><span>生命 <b>${Math.ceil(m.hp)} / ${m.hpMax}</b></span><span>符石 <b>${m.soul}</b></span></div>${tabs}${body}
      <div class="row"><button class="btn" data-act="leave">关闭</button></div>${d.text ? `<div class="result-text">${esc(d.text)}</div>` : ''}</div></section>`;
  }

  /** 木桩试炼结算：每个人的命中、金币、符石、碎片和损失。 */
  function roomsum(d) {
    const r = d.res;
    if (r.kind === 'trap') {                             // 陷阱躲避：每人按自己的存活时长结算
      const CH = ['队员', '存活', '挨打', '符石', '碎片', '损失', '额外奖励'], V = G.TRAPS[r.variant];
      const rows = r.members.map(x => `<tr><td>${CHARS[x.charId].name}</td><td>${x.time.toFixed(1)} 秒${x.out ? '（出局）' : ''}</td><td>${x.hits}</td><td>+${x.soul}</td><td>${x.frag}</td><td>${x.hpLoss ? '−' + x.hpLoss + ' 生命' + (x.soulLoss ? '、−' + x.soulLoss + ' 符石' : '') : '无'}</td><td>${x.tier === 2 ? '精英品质三选一' : x.tier === 1 ? '普通品质三选一' : '—'}</td></tr>`).join('');
      return `<section class="screen"><div class="panel wide">${head(V.name + ' · 结算', true)}<p class="lede">每活 ${CFG.TRAP_FRAG_EVERY} 秒得 1 片道具碎片；攒到 ${CFG.TRAP_FRAG_TIER1} 片给一次普通品质三选一，活满 ${CFG.TRAP_TIME} 秒且挨打不超过 ${CFG.TRAP_CLEAN_HITS} 次给精英品质三选一。碰到机关扣生命、扣这一间已攒的一成符石；生命归零算出局，结束后以 ${Math.round(CFG.TRAP_REVIVE * 100)}% 生命起身。</p>
        <table class="codex-table"><tr>${CH.map(h => `<th>${h}</th>`).join('')}</tr>${rows}</table>
        <div class="row"><button class="btn" data-act="roomdone">继续</button></div></div></section>`;
    }
    if (r.kind === 'puzzle') {                           // 解密：每人按自己的完成度结算
      const CH = ['队员', '完成度', '用时', '奖励系数', '符石', '碎片', '失误损失', '额外奖励'], V = G.PUZZLES[r.variant];
      const rows = r.members.map(x => `<tr><td>${CHARS[x.charId].name}</td><td>${Math.round(x.prog * 100)}%</td><td>${x.time == null ? '未解完' : x.time + ' 秒'}</td><td>×${x.mul}</td><td>+${x.soul}</td><td>${x.frag}</td><td>${x.loss ? '−' + x.loss + ' 符石' : '无'}</td><td>${x.tier === 2 ? '精英品质三选一' : x.tier === 1 ? '普通品质三选一' : '—'}</td></tr>`).join('');
      return `<section class="screen"><div class="panel wide">${head(V.name + ' · 结算', true)}
        <table class="codex-table"><tr>${CH.map(h => `<th>${h}</th>`).join('')}</tr>${rows}</table>
        <div class="row"><button class="btn" data-act="roomdone">继续</button></div></div></section>`;
    }
    const CH = ['队员', '命中', '金币', '符石', '碎片', '损失', '额外奖励'];
    const rows = r.members.map(x => `<tr><td>${CHARS[x.charId].name}</td><td>${x.hits}</td><td>+${x.gold}</td><td>+${x.soul}</td><td>${x.frag}</td><td>${x.bad ? '−' + x.hpLoss + ' 生命（打中小可爱 ' + x.bad + ' 次）' : '无'}</td><td>${x.tier === 2 ? '精英品质三选一' : x.tier === 1 ? '普通品质三选一' : '—'}</td></tr>`).join('');
    return `<section class="screen"><div class="panel wide">${head('木桩试炼 · 结算', true)}<p class="lede">打木桩掉金币和符石；每 ${CFG.DUMMY_FRAG_EVERY} 次标准命中掉一片道具碎片（出手快的角色单发按比例折算），碎片攒到 ${CFG.DUMMY_FRAG_TIER1} / ${CFG.DUMMY_FRAG_TIER2} 片，结算时多一次普通 / 精英品质的三选一。打中小可爱会扣金币、掉生命。</p>
      <table class="codex-table"><tr>${CH.map(h => `<th>${h}</th>`).join('')}</tr>${rows}</table>
      <div class="row"><button class="btn" data-act="roomdone">继续</button></div></div></section>`;
  }
  function shop(d) { return roomshop(d); }      // 货架只以安全屋摊位的形式出现
  function rest(d) {
    return `<section class="screen"><div class="panel">${head('休整', true)}${runStatus(d.run)}
      <div class="row"><button class="btn ${d.text ? 'off' : ''}" data-act="rest" data-arg="heal">休整<kbd>回复 40% 生命</kbd></button><button class="btn ghost ${d.text ? 'off' : ''}" data-act="rest" data-arg="meditate">冥想<kbd>每人 +${CFG.REST_SOUL} 符石</kbd></button></div>
      ${d.text ? `<div class="result-text">${esc(d.text)}</div><div class="row"><button class="btn" data-act="leave">继续</button></div>` : ''}</div></section>`;
  }
  function event(d) {
    const ev = d.ev;
    return `<section class="screen"><div class="panel">${head('事件 · ' + ev.name, true)}${runStatus(d.run)}<p class="lede">${esc(ev.text)}</p>
      ${d.text ? `<div class="result-text">${esc(d.text)}</div><div class="row"><button class="btn" data-act="leave">继续</button></div>`
        : `<div class="col-btns">${ev.options.map(o => `<button class="btn ghost" data-act="eventopt" data-arg="${o.id}">${esc(o.label)}<kbd>${esc(o.sub)}</kbd></button>`).join('')}</div>`}</div></section>`;
  }
  /** 试玩记录（?playtest 或 G.debug.playtest(true)）：这一局的时间都花在哪。 */
  function ptBlock(p) {
    if (!p) return '';
    const mm = s => Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒';
    const rows = [['战斗', mm(p.t.battle)], ['安全屋', mm(p.t.safe)], ['三选一', mm(p.t.pick)], ['每次安全屋', p.safeMed + ' 秒（中位，最长 ' + p.safeMax + '）'], ['每次三选一', p.pickMed + ' 秒（中位，最长 ' + p.pickMax + '）'], ['开货架 / 买下', p.shop + ' / ' + p.buys], ['三选一（你 / 队友）', p.picks + ' / ' + p.matePicks], ['保底赠礼', p.pity], ['阵亡', p.deaths.map(x => '第 ' + (x.act + 1) + ' 幕 ' + ((G.ROOM[x.type] || {}).name || x.type)).join('、') || '—']];
    return `<h3>试玩记录</h3><div class="stats">${rows.map(r => `<div><span>${r[0]}</span><b>${esc(String(r[1]))}</b></div>`).join('')}</div>`;
  }
  function result(d) {
    const run = d.run, act = Math.min(3, run.act + (run.won ? 0 : 1));
    const rows = [['结果', run.won ? '通关' : '阵亡'], ['到达', '第 ' + act + ' 幕'], ['房间', run.rooms], ['首领', run.bosses], ['圣物', Run.members(run).reduce((n, m) => n + m.relics.length, 0)], ['遗物', Run.members(run).reduce((n, m) => n + m.items.length, 0)], ['装备', '+' + run.total.relics], ['金币', '+' + d.gold], ['经验', '+' + d.exp], ['魂石', '+' + d.jade]];
    return `<section class="screen"><div class="panel">${head(run.won ? '远征完成' : '远征失败', true)}
            <div class="stats">${rows.map(r => `<div><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}</div>${ptBlock(d.pt)}
      <div class="row"><button class="btn" data-act="go" data-arg="menu">回主菜单</button></div></div></section>`;
  }

  /** ESC 菜单：四个 tab（技能 / 伤害统计 / 基础属性 / 局外养成），任何界面都能开。 */
  UI.menu = function (on, ctx) {
    const el = $('pause');
    el.classList.toggle('hidden', !on);
    if (!on) return;
    const run = ctx.run, mems = Run.members(run), hi = Math.min(ctx.hero || 0, mems.length - 1), m = mems[hi], cid = m.charId, cs = ctx.save.chars[cid] || {};
    const TABS = [['skill', '技能'], ['dmg', '伤害统计'], ['attr', '基础属性'], ['meta', '局外养成']];
    const tabs = TABS.map(([k, n]) => `<button class="btn small ${ctx.tab === k ? '' : 'ghost'}" data-act="menutab" data-arg="${k}">${n}</button>`).join('');
    const chars = mems.map((x, i) => `<button class="btn small ${i === hi ? '' : 'ghost'}" data-act="menuhero" data-arg="${i}">${CHARS[x.charId].name}</button>`).join('');
    let body = '';
    if (ctx.tab === 'dmg') {
      const st = ctx.stat && ctx.stat[hi];
      const rows = ['lmb', 'rmb', 'q', 'w', 'e', 'r'].map(k => {
        const d = st ? (st.dmg[k] || 0) : 0, hh = st ? (st.heal[k] || 0) : 0, c1 = st ? (st.cc[k] || 0) : 0, c2 = st && st.ccT ? (st.ccT[k] || 0) : 0;
        return `<tr><td>${esc(G.skillLabel(cid, k, Meta.save))}</td><td>${Math.round(d)}</td><td>${Math.round(hh)}</td><td>${c1 ? c1 + ' 次 · ' + c2.toFixed(1) + ' 秒' : '—'}</td></tr>`;
      }).join('');
      body = `<table class="codex-table"><tr><th>技能</th><th>伤害</th><th>治疗</th><th>控制</th></tr>${rows}</table>`;
    } else if (ctx.tab === 'attr') {
      const st = m.st || {}, keys = ['hp', 'atk', 'def', 'spd', 'critRate', 'critDmg', 'breakEffect', 'ehr', 'err', 'heal', 'dmgRed'];
      const rows = keys.map(k => `<tr><td>${G.STAT[k][0]}</td><td>${k === 'hp' ? Math.round(m.hpMax) : G.fmtStat(k, st[k] || 0)}</td></tr>`).join('');
      body = `<table class="codex-table"><tr><th>属性</th><th>数值</th></tr>${rows}</table>`;
    } else if (ctx.tab === 'meta') {
      const eq = ctx.save.equip[cid] || {}, rel = RELIC.slots.map(([slot, name]) => {
        const r = Meta.relic(eq[slot]), set = r && RELIC.sets[r.set];
        return `<div class="meta-row"><span>${name}</span><b style="color:${r ? RELIC.rar[r.rar].color : 'inherit'}">${r ? set.name + ' · ' + RELIC.rar[r.rar].name + ' +' + r.lv : '空'}</b></div>`;
      }).join('');
      const eid = CHARS[cid].eidolons.map((e, i) => `<div class="meta-row ${(cs.asc || 0) > i ? '' : 'off'}"><span>${i + 1} · ${esc(e.name)}</span><b>${esc(e.text)}</b></div>`).join('');
      body = `<div class="cols"><div class="col list"><h3>装备</h3>${rel}</div><div class="col detail"><h3>魂印 ${cs.asc || 0} / 6</h3>${eid}</div></div>`;
    } else {
      body = `<div class="skill-grid">${['lmb', 'rmb', 'q', 'w', 'e', 'r'].map(k => skillBlock(cid, k, k === 'r' ? 1 : m.skills[k], relicRowHtml(cid, k, m))).join('')}</div>`;
    }
    el.innerHTML = `<div class="panel wide"><div class="row">${tabs}</div><div class="row">${chars}</div>${body}
      <div class="row"><button class="btn" data-act="resume">继续</button><button class="btn ghost" data-act="abandon">放弃远征</button><button class="btn ghost" data-act="go" data-arg="menu">回主菜单</button></div></div>`;
  };

  const SCREENS = { menu, chars, relics, gacha, codex, wavesim, team, boons, reward, relicpick, shop, rest, event, result, roomsum };
  /** 渲染一个菜单类界面。 */
  UI.render = function (name, d) {
    d = d || {};
    root.innerHTML = SCREENS[name](d);
    root.scrollTop = 0;
    // 资源栏常驻右上角：菜单类界面都显示
    const rb = $('res');
    rb.innerHTML = resInner();
    rb.classList.toggle('hidden', !['menu', 'chars', 'relics', 'gacha', 'codex', 'wavesim', 'team'].includes(name));
  };
  UI.select = function (what, v) {
    if (what === 'char') selChar = v;
    else if (what === 'slot') { selSlot = v; selRelic = null; }
    else if (what === 'relic') selRelic = +v;
    else if (what === 'skill') selSkill = v;
    else if (what === 'monster') codexSel = v;
    else if (what === 'wave') {
      const i = v.indexOf(':'), k = v.slice(0, i), x = v.slice(i + 1);
      if (k === 'layer') wave.layer = U.clamp(wave.layer + +x, 0, 14);
      else if (k === 'lv') wave.lv = U.clamp(wave.lv + +x, 1, CFG.MAX_LEVEL);
      else if (k === 'seed') wave.seed = 1 + Math.floor(Math.random() * 1e6);
      else if (k === 'act') wave.act = +x;
      else if (k === 'type' || k === 'tab' || k === 'char') wave[k] = x;
    } else if (what === 'wavec') {
      if (v === 'clear') wave.custom = {};
      else { const i = v.lastIndexOf(':'), t = v.slice(0, i); wave.custom[t] = Math.max(0, (wave.custom[t] || 0) + +v.slice(i + 1)); }
    }
  };
  UI.toggleHelp = function () { showHelp = !showHelp; };
  /** 每帧调用：角色页的技能预览在画布上循环播放。 */
  UI.tick = function (time) {
    const cv = $('preview');
    if (cv && G.preview) G.preview(cv, selChar || Meta.save.active, selSkill, time);
  };
})(globalThis.G = globalThis.G || {});
