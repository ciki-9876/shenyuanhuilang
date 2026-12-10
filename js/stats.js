/* 深渊回廊 — 属性与公式：伤害、破韧、持续伤害、冷却、角色面板、装备词条汇总。
 * 不依赖 three.js 和 DOM。公式出处见 data.js 文件头。 */
(function (G) {
  'use strict';
  const CFG = G.CFG, EL = G.EL, CHARS = G.CHARS, RELIC = G.RELIC;
  const ST = G.ST = {};

  // ---------------------------------------------------------------- 修正值（天赋 / 魂印 / 强化都往这里加）
  const MOD_KEYS = ['hpPct', 'atkPct', 'defPct', 'spdFlat', 'spdPct', 'critRate', 'critDmg', 'breakEffect', 'ehr', 'eres', 'err', 'heal', 'dmgRed', 'allDmg',
    'basicDmg', 'basicRate', 'basicExtraMult', 'basicDot', 'basicCritVsCc', 'skillDmg', 'skillCharge', 'skillCrit', 'skillCritDmg', 'skillAlwaysCrit', 'skillBeams', 'skillDot',
    'qRange', 'qHits', 'qCd', 'qStun', 'wCd', 'wGuard', 'wFreeze', 'eJumps', 'eCd', 'eCount', 'eFreeze', 'eDot',
    // 局内道具（圣物 / 遗物）用的键：只作用于技能，不碰角色面板
    'lmbDmg', 'lmbCd', 'rmbDmg', 'rmbCd', 'qDmg', 'wDmg', 'eDmg', 'rmbRange', 'eRange', 'lmbTough', 'rmbTough', 'qTough', 'wTough', 'eTough',
    'lmbFx', 'rmbFx', 'qFx', 'wFx', 'eFx', 'lmbEnergy', 'rmbEnergy', 'qEnergy', 'wEnergy', 'eEnergy', 'lmbTwin', 'rmbTwin', 'qTwin', 'wTwin', 'eTwin',
    'lmbElite', 'rmbElite', 'qElite', 'wElite', 'eElite', 'lmbCount', 'rmbCount', 'qCount', 'wCount', 'lmbKill', 'rmbKill', 'qKill', 'wKill', 'eKill', 'lmbPierce',
    'lmbCore', 'lmbBlast', 'lmbNth', 'lmbNthMult', 'lmbNthFreeze', 'lmbFan', 'lmbCdr', 'rmbThunder', 'rmbThunderMult', 'rmbFreeze', 'rmbMeteor', 'rmbKnock', 'rmbAlwaysCrit', 'rmbToLmb',
    'qField', 'qFieldMult', 'qFieldSlow', 'qFieldKnock', 'qRepeat', 'wWaves', 'wDur', 'wVuln', 'wSplit', 'wSplitMult', 'wLong', 'wRange', 'eDouble', 'eNoFalloff', 'eRain', 'eStacks',
    'castDouble', 'ultRefresh', 'dotDur', 'breakBlast', 'levelBonus',
    // 星魂用的键
    'startEnergy', 'startSP', 'startShield', 'chainVuln', 'autoChain', 'cdOnStunHit', 'cdHaste', 'freezeSpread', 'lmbHasteVsCc', 'shatterOnWake',
    'dotSpreadOnKill', 'rmbVsDot', 'rmbHasteVsDot', 'killSP', 'ultDetonate', 'hasteAfterSkill', 'dotSlow', 'healOnCast',
    'ultMult', 'ultRadius', 'ultEnergy', 'ultCdCut', 'dmgAfterUlt', 'cdMul', 'cdCutOnBreak', 'breakDmg', 'vsStunned', 'vsShear', 'dotDmg', 'dotStacks', 'dotStacksOn', 'dotVuln', 'freezeDur', 'defShredOnBreak',
    'healOnBreak', 'healOnKill', 'atkOnHit', 'killExplode', 'killChain', 'energyOnDot', 'spRegen', 'revive',
    'lmbRange', 'ultCost', 'ultTough',
    // 异变圣物 / 遗物（黑市）：负面效果和额外机制
    'lmbHpCost', 'rmbHpCost', 'qHpCost', 'wHpCost', 'eHpCost', 'rHpCost', 'castHpCost', 'castVuln', 'energyMaxPct', 'vsNormal', 'healDown', 'lowHpPenalty',
    'dmgTaken', 'castDoubleAll', 'lifesteal', 'vulnAfterUlt', 'ultOnKill', 'goldMul', 'soulMul', 'roomHpLoss', 'lmbFizzle', 'rmbSpCost', 'ultFx', 'ultRefund', 'ultTwin', 'ultElite', 'ultKill', 'ultMulti', 'ultMultiMult', 'ultField', 'ultFieldMult', 'ultEcho', 'ultEchoMult',
    // 近战肉搏（烬）：重锤、砸地、护体、旋风、牵引
    'nthMult', 'nthEvery', 'nthLava', 'nthLavaMult', 'nthSp', 'slamWave', 'slamWaveMult', 'qShield', 'qDur', 'qHeal', 'qThorns', 'spinDur', 'spinDot', 'pullRange', 'pullStun', 'dotShield', 'ultFieldDur', 'ultFieldGuard',
    // 近战刺客（岚）：背击、影袭、标记、疾风步、乱舞、收割
    'backPct', 'backCrit', 'markVuln', 'markDur', 'blinkFree', 'blinkReset', 'blinkCrit', 'dashEcho', 'flurryDetMul', 'reapSp',
    // 边奶边输出（凛）：治疗、护盾、链接、愈域
    'shieldPct', 'lmbHeal', 'healOverflow', 'linkJumps', 'linkCleanse', 'qFreeze', 'shieldAbs', 'shieldBreak', 'eHeal', 'eCleanse', 'sanctumFreeze', 'sanctumHeal'];   // 奥义的套路
  ST.newMods = function () {
    const m = { dmg: {} };
    for (const e of G.EL_KEYS) m.dmg[e] = 0;
    for (const k of MOD_KEYS) m[k] = 0;
    return m;
  };
  /** 把 src 里的修正叠加到 dst 上。 */
  ST.addMods = function (dst, src) {
    for (const k in src) {
      if (k === 'dmg') { for (const e in src.dmg) dst.dmg[e] += src.dmg[e]; }
      else if (k !== 'flag') dst[k] = (dst[k] || 0) + src[k];
    }
    return dst;
  };

  // ---------------------------------------------------------------- 公式
  /** 防御倍率 = 100% − 防御 / (防御 + 200 + 10 × 攻击者等级)。 */
  ST.defMult = function (attackerLv, def) {
    def = Math.max(0, def);
    return 1 - def / (def + 200 + 10 * attackerLv);
  };
  /** 抗性倍率 = 100% − (抗性 − 抗性穿透)，抗性夹在 −100% 到 90% 之间。 */
  ST.resMult = function (res, pen) {
    return 1 - Math.max(-1, Math.min(0.9, res - (pen || 0)));
  };
  ST.lm = lv => G.LM[Math.max(1, Math.min(80, Math.round(lv))) - 1];
  ST.toughMult = tmax => 0.5 + tmax / 40;
  /** 法术实际冷却 = 基础冷却 × 100 / 速度。 */
  ST.cd = function (base, spd) { return base * 100 / Math.max(1, spd); };
  /** 等级曲线：锚点对应 1,10,20,…,80 级，之间按指数插值。 */
  ST.curve = function (table, L) {
    const x = Math.max(0, Math.min(8, (L - 1) / 10)), i = Math.min(7, Math.floor(x));
    return table[i] * Math.pow(table[i + 1] / table[i], x - i);
  };
  /** 负面效果命中概率 = 基础概率 × (1 + 效果命中) × (1 − 效果抵抗)。 */
  ST.debuffChance = function (base, ehr, eres) { return Math.max(0, Math.min(1, base * (1 + ehr) * (1 - eres))); };

  /**
   * 常规伤害。src = 攻击方面板，dst = 受击方面板，o = { mult, el, rnd, boost, vuln, canCrit, forceCrit, critAdd, critDmgAdd, stat, flat, defShred }
   * 伤害 = (倍率 × 属性 + 固定值) × 增伤 × 防御 × 抗性 × 暴击 × 易伤 × 减伤 × 韧性（未破韧 ×0.9）
   */
  ST.damage = function (src, dst, o) {
    const base = o.mult * (o.stat ? src[o.stat] : src.atk) + (o.flat || 0);
    const boost = 1 + ((src.dmg && src.dmg[o.el]) || 0) + (src.allDmg || 0) + (o.boost || 0);
    const def = ST.defMult(src.level, dst.def * (1 - Math.max(o.defShred || 0, dst.defShred || 0)));
    const res = ST.resMult(dst.res ? (dst.res[o.el] || 0) : 0, o.resPen || 0);
    const crit = o.forceCrit ? 1 + src.critDmg + (o.critDmgAdd || 0) : (o.canCrit !== false && o.rnd() < src.critRate + (o.critAdd || 0) ? 1 + src.critDmg + (o.critDmgAdd || 0) : 1);
    const vuln = 1 + (dst.vuln || 0) + (o.vuln || 0);
    const dr = 1 - (dst.dmgRed || 0);
    const tough = dst.tough && !dst.broken ? 0.9 : 1;
    return { amount: Math.max(1, Math.round(base * boost * def * res * crit * vuln * dr * tough)), crit: crit > 1 };
  };

  /** 破韧伤害 = 元素系数 × 等级倍率 × (0.5 + 韧性上限 / 40) × (1 + 破韧增幅) × 防御 × 抗性 × 易伤 × 减伤 × 0.9。 */
  ST.breakDamage = function (src, dst, el, tmax, boost) {
    const base = ST.lm(src.level) * ST.toughMult(tmax) * EL[el].brk;
    return Math.max(1, Math.round(base * (1 + src.breakEffect) * (1 + (boost || 0)) * ST.defMult(src.level, dst.def * (1 - (dst.defShred || 0))) * ST.resMult(dst.res[el] || 0) * (1 + (dst.vuln || 0)) * (1 - (dst.dmgRed || 0)) * 0.9));
  };

  /** 持续伤害：灼烧 1×、触电 2×、风化 1×层数、裂伤按目标生命上限（均乘等级倍率）。 */
  ST.dotDamage = function (src, dst, type, stacks, boost) {
    const lm = ST.lm(src.level);
    let base;
    if (type === 'bleed') base = Math.min((dst.tier === 'normal' ? 0.16 : 0.07) * dst.maxHp, 2 * lm * ST.toughMult(dst.tmax));
    else if (type === 'shock') base = 2 * lm;
    else if (type === 'shear') base = lm * stacks;
    else if (type === 'entangle') base = 0.6 * stacks * lm * ST.toughMult(dst.tmax);
    else base = lm;
    const el = G.DOT[type].el;
    return Math.max(1, Math.round(base * (1 + src.breakEffect) * (1 + (boost || 0)) * ST.defMult(src.level, dst.def * (1 - (dst.defShred || 0))) * ST.resMult(dst.res[el] || 0) * (1 + (dst.vuln || 0)) * (1 - (dst.dmgRed || 0)) * (dst.broken ? 1 : 0.9)));
  };

  // ---------------------------------------------------------------- 角色面板
  /** 天赋档位：每 5 级一次，第 i 个天赋在 5 + 5i 级解锁，之后每 20 级升一档，共 4 档。 */
  ST.talentRank = function (lv, i) { return Math.max(0, Math.min(4, Math.floor((lv - 5 - i * 5) / 20) + 1)); };
  ST.talentText = function (t, r) { return t.text.replace('{v}', String(Math.round(t.step * r * 10) / 10)); };

  /** 装备主词条当前数值。 */
  ST.relicMain = function (r) { return r.main.b * RELIC.rar[r.rar].f * (1 + r.lv / 5); };

  function addRelicStat(flat, mods, k, v) {
    if (k === 'hpFlat') flat.hp += v;
    else if (k === 'atkFlat') flat.atk += v;
    else if (k === 'defFlat') flat.def += v;
    else if (k === 'spdFlat') flat.spd += v;
    else if (k.startsWith('dmg_')) mods.dmg[k.slice(4)] += v;
    else mods[k] += v;
  }
  /** 汇总一组装备的词条与套装效果。 */
  ST.relicStats = function (relics) {
    const flat = { hp: 0, atk: 0, def: 0, spd: 0 }, mods = ST.newMods(), flags = {}, conds = [], count = {};
    for (const r of relics) {
      addRelicStat(flat, mods, r.main.k, ST.relicMain(r));
      for (const s of r.subs) addRelicStat(flat, mods, s.k, s.v);
      count[r.set] = (count[r.set] || 0) + 1;
    }
    const add = b => {
      for (const k in b) { if (k === 'flag') flags[b[k]] = true; else if (k.startsWith('dmg_')) mods.dmg[k.slice(4)] += b[k]; else mods[k] += b[k]; }
    };
    for (const id in count) {
      const set = RELIC.sets[id], n = count[id];
      if (set.kind === 'cavern') { if (n >= 2) add(set.b2); if (n >= 4) add(set.b4); }
      else if (n >= 2) { add(set.b2); conds.push(set.cond); }
    }
    return { flat, mods, flags, conds };
  };

  /**
   * 角色最终面板。save = 存档，charId = 角色，mods = 局内强化带来的修正。
   * 生命 / 攻击 / 防御 = (基础值 + 固定加成) × (1 + 百分比)；速度 = 基础 × (1 + 速度%) + 固定速度。
   */
  ST.charStats = function (save, charId, mods) {
    const C = CHARS[charId], cs = save.chars[charId], lv = cs.lv;
    const m = ST.newMods();
    if (mods) ST.addMods(m, mods);
    for (let i = 0; i < 4; i++) { const r = ST.talentRank(lv, i); if (r > 0) C.talents[i].apply(m, r); }
    for (let i = 0; i < 6; i++) if (cs.asc > i) C.eidolons[i].apply(m);
    const eq = save.equip[charId] || {};
    const relics = Object.keys(eq).map(id => save.relics.find(r => r.id === eq[id])).filter(Boolean);
    const rs = ST.relicStats(relics);
    ST.addMods(m, rs.mods);
    const base = { hp: C.base.hp + C.grow.hp * (lv - 1), atk: C.base.atk + C.grow.atk * (lv - 1), def: C.base.def + C.grow.def * (lv - 1), spd: C.base.spd };
    const s = {
      level: lv, charId,
      hp: (base.hp + rs.flat.hp) * (1 + m.hpPct), atk: (base.atk + rs.flat.atk) * (1 + m.atkPct), def: (base.def + rs.flat.def) * (1 + m.defPct),
      spd: base.spd * (1 + m.spdPct) + m.spdFlat + rs.flat.spd,
      critRate: CFG.CRIT_BASE + m.critRate, critDmg: CFG.CRIT_DMG_BASE + m.critDmg, breakEffect: m.breakEffect, ehr: m.ehr, eres: m.eres, err: 1 + m.err,
      heal: m.heal, dmgRed: m.dmgRed, allDmg: m.allDmg, dmg: Object.assign({}, m.dmg),
      energyMax: Math.max(40, Math.round(C.energyMax * (1 - Math.min(0.6, m.ultCost) + (m.energyMaxPct || 0))) - m.ultEnergy), flags: rs.flags, m,      // ultCost：奥义能量上限按比例降低（急速）
    };
    // 位面饰品套装的额外条件加成
    for (const c of rs.conds) {
      if (s.spd < c.spd) continue;
      if (c.atkPct) s.atk *= 1 + c.atkPct;
      if (c.breakEffect) s.breakEffect += c.breakEffect;
    }
    s.hp = Math.round(s.hp); s.atk = Math.round(s.atk); s.def = Math.round(s.def); s.spd = Math.round(s.spd * 10) / 10;
    return s;
  };
})(globalThis.G = globalThis.G || {});
