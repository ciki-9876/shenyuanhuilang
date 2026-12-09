/* 深渊回廊 — 全部数值与文案。调数值只改这个文件，改完用 `node tools/sim.js` 跑一轮。
 *
 * 战斗属性体系复刻《崩坏：星穹铁道》，公式出处：
 *   - Prydwen《Damage Formula》：伤害 = 基础伤害 × 增伤 × 防御 × 抗性 × 易伤 × 减伤 × 削弱；
 *     防御倍率 = 100% − 防御 / (防御 + 200 + 10 × 攻击者等级)；敌人各属性基础抗性 20%，弱点属性 0%，抗性属性 40%。
 *   - 星铁 Wiki「Toughness」：破韧基础伤害 = 元素系数 × 等级倍率 × (0.5 + 韧性上限 / 40)，
 *     破韧后 150% 基础概率附加元素异常；未破韧时受到的所有伤害 ×0.9。
 * 本作的改动：速度不决定行动顺序，而是决定法术冷却（实际冷却 = 基础冷却 × 100 / 速度）；
 *           敌人被破韧后受到「破韧伤害 + 眩晕」。
 */
(function (G) {
  'use strict';

  const CFG = G.CFG = {
    SEED: 20261208,
    W: 12, H: 7, LEN: 80, EYE: 1.65, CAM_PITCH: -0.07, REACH: 2.0, ATTACK_SLOTS: 3,               // 同时能出手的敌人数（第二幕 +1，第三幕 +2）
    // 俯视角战场：x ∈ [-宽/2, 宽/2]，d ∈ [0, 深]；d 越大越靠屏幕上方，角色从下方出发
    ARENA: { W: 36, D: 32 }, PLAYER_START: 4, PLAYER_MV: 6.5, PLAYER_R: 0.5,
    MONSTER_MV: 1.25,                 // 怪物移动速度的整体倍率：俯视角下角色能走位，怪太慢就完全没有威胁（第一幕逐步提高，见 logic.js 的 mvScale）
    BOOM_FUSE: 0.8,                   // 自爆怪死后多久爆炸（秒）：太短的话近战打死它就一定被炸到
    PICK_R: 0.9,                    // 准星离敌人多近算「压着」
    BASIC_RANGE: 18,                // 轻击射程
    BASIC_SPEED: 70,                // 轻击子弹的飞行速度（米/秒）
    DUMMY_TIME: 30,                  // 木桩试炼的时长（秒）
    DUMMY_DECOYS: 3,                 // 木桩试炼里同时出现的小可爱数量
    DUMMY_REF: 0.33, DUMMY_GOLD: 1.5, DUMMY_SOUL: 0.6,    // 每打中木桩一次掉多少金币 / 符石
    DUMMY_FRAG_EVERY: 6,              // 每打中多少次掉一片道具碎片
    DUMMY_FRAG_TIER1: 6, DUMMY_FRAG_TIER2: 14,      // 碎片达到多少，结算时给一次普通 / 精英品质的三选一
    DUMMY_BASE_SOUL: 20,              // 只要参加就有的保底符石
    DECOY_GOLD: 15, DECOY_HP: 0.02,   // 打中小可爱的惩罚：扣金币、扣生命上限的比例
    EVENT_NPC: 0.25,                  // 事件房里出现 NPC 奇遇的概率（其余是玩法房）
    STALL_BLACK: 0.15, STALL_FORTUNE: 0.1, STALL_SECOND: 0.4,      // 商店房里黑市 / 福星 / 第二个常规摊位的出现概率
    TEAM_AI_SKILL: 0.75,            // AI 队友的操作水平（1 = 百发百中，0.5 = 普通玩家）
    TEAM_COUNT: 0.6,                // 队伍每多一个人，普通房间的怪物数量增加多少（按单人数量算）
    TEAM_HP: 0.5,                   // 队伍每多一个人，普通怪的生命增加多少
    TEAM_BOSS: 1.0,                 // 队伍每多一个人，精英 / 首领的生命增加多少
    TEAM_ATK: 0.25,                 // 队伍每多一个人，怪物的攻击增加多少
    HEAVY_LEN: [9, 18],             // 重击光束长度：蓄力 0 → 1
    MAX_LEVEL: 80,
    CRIT_BASE: 0.05, CRIT_DMG_BASE: 0.5,          // 基础暴击率 5%，基础暴击伤害 50%
    SP_MAX: 3, SP_REGEN: 5,                        // 技力上限 / 每点恢复的基础秒数
    SKILL_CHARGE: 0.9,                            // 重击蓄满所需秒数
    ENERGY: { basic: 1, skill: 6, cast: 6, kill: 4, break: 10 },
    STOP_BOLT: 0.018, STOP_SKILL: 0.05, STOP_HEAVY: 0.075,
    BREAK_STUN: { normal: 2.5, elite: 2.2, boss: 2.2 },   // 破韧眩晕时长（秒）
    BOSS_CC: 0.4,                                  // 首领被冻结 / 眩晕的时长系数
    HP1: 200, ATK1: 60,                            // 1 级普通敌人的生命 / 攻击
    // 等级曲线：对应 1,10,20,...,80 级，之间按指数插值
    CURVE_HP: [1, 2.2, 5, 9, 15, 25, 40, 62, 95],
    CURVE_ATK: [1, 1.8, 3, 5, 8, 12, 18, 26, 36],
    ACTS: [
      { name: '第一幕 · 荒废回廊', lv: [12, 20], bossLv: 22, boss: 'lord' },
      { name: '第二幕 · 熔火深窟', lv: [30, 40], bossLv: 44, boss: 'golem' },
      { name: '第三幕 · 以太之庭', lv: [52, 62], bossLv: 70, boss: 'weaver' },
    ],
    LAYERS: 16,                      // 房间树层数：15 层 + 首领
    ROOM: {
      battle: { count: 5, perLayer: 0.7, perAct: 2, interval: 0.85, cap: 24 },
      elite: { count: 4, perLayer: 1, interval: 1.0, cap: 18 },
      boss: { addsEvery: 12, adds: 2 },
    },
  };

  // ---------------------------------------------------------------- 元素
  const EL = G.EL = {
    phys: { name: '物理', color: '#e9e6dc', glow: '#cfd6e0', brk: 2, dot: 'bleed' },
    fire: { name: '火', color: '#ff7a45', glow: '#ff5a1f', brk: 2, dot: 'burn' },
    ice: { name: '冰', color: '#8fe0ff', glow: '#6fd3ff', brk: 1, dot: 'freeze' },
    elec: { name: '雷', color: '#c39bff', glow: '#a46bff', brk: 1, dot: 'shock' },
    wind: { name: '风', color: '#7fe6a8', glow: '#5fd34a', brk: 1.5, dot: 'shear' },
    quant: { name: '虚空', color: '#7f8cff', glow: '#5a6bff', brk: 0.5, dot: 'entangle' },
    imag: { name: '以太', color: '#ffd76a', glow: '#ffb21a', brk: 0.5, dot: 'imprison' },
  };
  G.EL_KEYS = Object.keys(EL);
  G.PLAY_EL = ['elec', 'ice', 'fire', 'wind'];          // 可操控角色使用的元素，敌人弱点只从这四个里抽
  G.DOT = {
    bleed: { name: '裂伤', el: 'phys' }, burn: { name: '灼烧', el: 'fire' }, shock: { name: '触电', el: 'elec' }, shear: { name: '风化', el: 'wind' },
    freeze: { name: '冻结', el: 'ice' }, entangle: { name: '纠缠', el: 'quant' }, imprison: { name: '禁锢', el: 'imag' },
  };

  /** 破韧等级倍率（1–80 级），逐级取自星铁 Wiki。 */
  G.LM = [54.0, 58.0, 62.0, 67.5264, 70.5094, 73.5228, 76.566, 79.6385, 82.7395, 85.8684, 91.4944, 97.068, 102.5892, 108.0579, 113.4743, 118.8383, 124.1499, 129.4091, 134.6159, 139.7703, 149.3323, 158.8011, 168.1768, 177.4594, 186.6489, 195.7452, 204.7484, 213.6585, 222.4754, 231.1992, 246.4276, 261.181, 275.4733, 289.3179, 302.7275, 315.7144, 328.2905, 340.4671, 352.2554, 363.6658, 408.124, 451.7883, 494.6798, 536.8188, 578.2249, 618.9172, 658.9138, 698.2325, 736.8905, 774.9041, 871.0599, 964.8705, 1056.4206, 1145.791, 1233.0585, 1318.2965, 1401.575, 1482.9608, 1562.5178, 1640.3068, 1752.3215, 1861.9011, 1969.1242, 2074.0659, 2176.7983, 2277.3904, 2375.9085, 2472.416, 2566.9739, 2659.6406, 2780.3044, 2898.6022, 3014.6029, 3128.3729, 3239.9758, 3349.473, 3456.9236, 3562.3843, 3665.9099, 3767.5533];

  // ---------------------------------------------------------------- 属性名
  const STAT = G.STAT = {
    hp: ['生命', 'int'], atk: ['攻击', 'int'], def: ['防御', 'int'], spd: ['速度', 'int'],
    critRate: ['暴击率', 'pct'], critDmg: ['暴击伤害', 'pct'], breakEffect: ['破韧增幅', 'pct'], ehr: ['效果命中', 'pct'], eres: ['效果抵抗', 'pct'],
    err: ['能量恢复效率', 'pct'], heal: ['治疗量加成', 'pct'], dmgRed: ['伤害减免', 'pct'], vuln: ['易伤', 'pct'],
    hpFlat: ['生命', 'int'], atkFlat: ['攻击', 'int'], defFlat: ['防御', 'int'], spdFlat: ['速度', 'int'],
    hpPct: ['生命%', 'pct'], atkPct: ['攻击%', 'pct'], defPct: ['防御%', 'pct'],
  };
  for (const e of G.EL_KEYS) STAT['dmg_' + e] = [EL[e].name + '属性伤害提高', 'pct'];
  G.fmtStat = function (k, v) {
    if (G.STAT[k][1] === 'pct') return (v * 100).toFixed(1).replace(/\.0$/, '') + '%';
    return String(Math.round(v * 10) / 10);
  };

  // ---------------------------------------------------------------- 角色
  const T = (name, text, step, apply) => ({ name, text, step, apply });
  const E = (name, text, apply) => ({ name, text, apply });

  const CHARS = G.CHARS = {
    erin: {
      id: 'erin', name: '艾琳', title: '唤雷者', el: 'elec', starter: true,
      desc: '弹射与连锁并重的雷系术士，擅长同时压制一整群敌人。',
      base: { hp: 320, atk: 115, def: 80, spd: 105 }, grow: { hp: 40, atk: 12.5, def: 6.5 }, energyMax: 130,
      basic: { name: '雷弹', mult: 2.48, tough: 2, every: 0.33 },
      skill: { name: '蓄雷枪', mult: [1.5, 3.2], tough: [6, 14], energy: 6 },
      skills: {
        q: { name: '雷环', fx: 'sweep', mult: 2.6, tough: 10, cd: 6, range: 11, half: 0.95, knock: 8, cc: { type: 'stun', chance: 0.25, dur: 1 }, tip: '横扫身前 11 米并击退，25% 基础概率眩晕' },
        w: { name: '电网', fx: 'nova', mult: 1.5, tough: 8, cd: 14, radius: 10, cc: { type: 'stun', chance: 0.6, dur: 1.2 }, tip: '电击周围 10 米，60% 基础概率眩晕' },
        e: { name: '连锁闪电', fx: 'chain', mult: 2.2, tough: 6, cd: 9, cast: 14, jumps: 8, falloff: 0.88, radius: 8, dot: 0.5, tip: '从准星目标（没压着就沿准星方向）起弹射 8 次，50% 基础概率触电' },
      },
      ult: { name: '天雷', fx: 'meteor', mult: 6.5, tough: 30, cast: 16, radius: 7, delay: 0.6, tip: '落雷轰击准星位置' },
      talents: [
        T('静电', '轻击命中时 {v}% 基础概率使目标触电', 15, (m, r) => { m.basicDot += 0.15 * r; }),
        T('过载', '连锁闪电弹射次数 +{v}', 1, (m, r) => { m.eJumps += r; }),
        T('蓄势', '重击蓄力速度提高 {v}%', 15, (m, r) => { m.skillCharge += 0.15 * r; }),
        T('雷暴', '破韧增幅提高 {v}%', 12, (m, r) => { m.breakEffect += 0.12 * r; }),
      ],
      eidolons: [
        E('起手式', '开战时自带 60 点能量和 3 点技力', m => { m.startEnergy += 60; m.startSP += 3; }),
        E('感电', '连锁闪电每弹到一个敌人，该敌人 5 秒内受到的伤害提高 4%，最多叠加 6 层', m => { m.chainVuln += 0.04; }),
        E('过载', '轻击每命中 10 次，自动触发一次连锁闪电（不进入冷却）', m => { m.autoChain += 10; }),
        E('雷云', '施放奥义后，所有法术冷却缩短 50%', m => { m.ultCdCut += 0.5; }),
        E('共鸣', '法术命中被眩晕或冻结的敌人时，该法术冷却缩短 0.3 秒', m => { m.cdOnStunHit += 0.3; }),
        E('万雷', '奥义能量上限降低 40%；施放奥义后 6 秒内，法术冷却流逝速度翻倍', m => { m.ultEnergy += 0.4 * CHARS.erin.energyMax; m.cdHaste += 1; }),
      ],
    },

    rin: {
      id: 'rin', name: '凛', title: '霜猎手', el: 'ice',
      desc: '靠冻结和破韧打出爆发，冰锥雨覆盖全场。',
      base: { hp: 300, atk: 120, def: 72, spd: 108 }, grow: { hp: 38, atk: 13, def: 6 }, energyMax: 120,
      basic: { name: '冰棱', mult: 0.58, tough: 2, every: 0.105, slow: 0.25 },
      skill: { name: '冰枪', mult: [1.6, 3.4], tough: [6, 14], energy: 6 },
      skills: {
        q: { name: '冰环', fx: 'sweep', mult: 2.4, tough: 10, cd: 6, range: 11, half: 0.95, knock: 4, cc: { type: 'freeze', chance: 0.5, dur: 1.5 }, tip: '横扫身前，50% 基础概率冻结 1.5 秒' },
        w: { name: '霜星', fx: 'nova', mult: 1.4, tough: 8, cd: 14, radius: 10, cc: { type: 'freeze', chance: 1, dur: 3 }, tip: '冻结周围 10 米 3 秒' },
        e: { name: '冰锥雨', fx: 'volley', mult: 0.9, tough: 3, cd: 9, count: 12, cast: 14, area: 6, radius: 1.6, tip: '在准星处降下 12 根冰锥，每根造成小范围伤害' },
      },
      ult: { name: '极寒陨星', fx: 'meteor', mult: 6, tough: 30, cast: 16, radius: 7, delay: 0.6, cc: { type: 'freeze', chance: 1, dur: 2 }, tip: '陨冰砸向准星位置并冻结 2 秒' },
      talents: [
        T('寒霜', '对被冻结或眩晕的敌人伤害提高 {v}%', 12, (m, r) => { m.vsStunned += 0.12 * r; }),
        T('脆化', '破韧后目标防御降低 {v}%，持续 5 秒', 10, (m, r) => { m.defShredOnBreak += 0.1 * r; }),
        T('永冻', '冻结与眩晕时长提高 {v}%', 15, (m, r) => { m.freezeDur += 0.15 * r; }),
        T('冰心', '暴击率提高 {v}%', 6, (m, r) => { m.critRate += 0.06 * r; }),
      ],
      eidolons: [
        E('霜甲', '开战时获得相当于 30% 生命上限的护盾，护盾优先抵挡伤害', m => { m.startShield += 0.3; }),
        E('寒潮', '被冻结或眩晕的敌人被击杀时，冻结扩散到周围 4 米内的敌人（1.5 秒）', m => { m.freezeSpread += 1; }),
        E('冰棱', '对被冻结或眩晕的敌人，轻击攻击间隔缩短 30%', m => { m.lmbHasteVsCc += 0.3; }),
        E('极寒', '冻结与眩晕时长提高 50%，霜星冷却缩短 30%', m => { m.freezeDur += 0.5; m.wCd += 0.3; }),
        E('冰爆', '敌人从冻结或眩晕中醒来时，受到一次 300% 攻击力的冰属性伤害', m => { m.shatterOnWake += 3; }),
        E('绝对零度', '奥义能量上限降低 30%；施放奥义后，所有敌人被冻结 2 秒', m => { m.ultEnergy += 0.3 * CHARS.rin.energyMax; m.ultFreezeAll += 2; }),
      ],
    },

    jin: {
      id: 'jin', name: '烬', title: '熔火匠', el: 'fire',
      desc: '叠灼烧、炸团，敌人越多越强。',
      base: { hp: 360, atk: 108, def: 90, spd: 98 }, grow: { hp: 46, atk: 11.6, def: 7.4 }, energyMax: 140,
      basic: { name: '火球', mult: 0.7, tough: 2, every: 0.12, dot: 0.15 },
      skill: { name: '炎枪', mult: [1.7, 3.6], tough: [7, 15], energy: 6, dot: 0.6 },
      skills: {
        q: { name: '炎环', fx: 'sweep', mult: 2.8, tough: 10, cd: 6.5, range: 11, half: 0.95, knock: 5, dot: 0.6, tip: '横扫身前，60% 基础概率灼烧' },
        w: { name: '熔核', fx: 'vortex', mult: 3, tough: 12, cd: 13, cast: 16, radius: 6, pull: 5, delay: 0.8, dot: 0.8, tip: '把敌人吸向一点后引爆' },
        e: { name: '流星火雨', fx: 'volley', mult: 1, tough: 3, cd: 9, count: 10, cast: 14, area: 6, radius: 1.8, dot: 0.3, tip: '在准星处降下 10 颗火流星，每颗造成小范围伤害' },
      },
      ult: { name: '陨星', fx: 'meteor', mult: 8, tough: 34, cast: 16, radius: 7.5, delay: 0.7, dot: 1, tip: '巨型陨星砸向准星位置，必定灼烧' },
      talents: [
        T('引燃', '持续伤害提高 {v}%', 18, (m, r) => { m.dotDmg += 0.18 * r; }),
        T('余烬', '击杀敌人时引发爆炸，对周围造成攻击力 {v}% 的伤害', 60, (m, r) => { m.killExplode += 0.6 * r; }),
        T('熔甲', '受到伤害后攻击力提高 {v}%，持续 3 秒', 6, (m, r) => { m.atkOnHit += 0.06 * r; }),
        T('狂热', '能量恢复效率提高 {v}%', 8, (m, r) => { m.err += 0.08 * r; }),
      ],
      eidolons: [
        E('余烬', '灼烧持续时间延长 100%，且施加时额外叠 1 层', m => { m.dotDur += 1; m.dotStacksOn += 1; }),
        E('爆燃', '击杀被灼烧的敌人时引发爆炸，并把灼烧扩散到周围 4 米内的敌人', m => { m.killExplode += 1; m.dotSpreadOnKill += 1; }),
        E('熔炉', '灼烧每次结算为烬回复 1 点能量', m => { m.energyOnDot += 1; }),
        E('烈焰之种', '对灼烧中的敌人，重击蓄力速度提高 100%、伤害提高 40%', m => { m.rmbVsDot += 0.4; m.rmbHasteVsDot += 1; }),
        E('薪火', '击杀被灼烧的敌人时，回复 4% 生命并获得 1 点技力', m => { m.healOnKill += 0.04; m.killSP += 1; }),
        E('焚世', '奥义能量上限降低 40%；奥义命中时立即引爆目标身上的灼烧，每层结算 3 次', m => { m.ultEnergy += 0.4 * CHARS.jin.energyMax; m.ultDetonate += 3; }),
      ],
    },

    lan: {
      id: 'lan', name: '岚', title: '游侠', el: 'wind',
      desc: '出手极快，靠风化叠层和击退掌控距离。',
      base: { hp: 290, atk: 110, def: 70, spd: 115 }, grow: { hp: 36, atk: 11.8, def: 5.8 }, energyMax: 110,
      basic: { name: '风矢', mult: 0.5, tough: 1.5, every: 0.085 },
      skill: { name: '贯风箭', mult: [1.4, 3], tough: [5, 12], energy: 5 },
      skills: {
        q: { name: '回风斩', fx: 'sweep', mult: 1.5, tough: 7, cd: 5.5, range: 11, half: 0.95, knock: 10, hits: 2, tip: '连续横扫身前两次并大幅击退' },
        w: { name: '飓风', fx: 'vortex', mult: 2.4, tough: 10, cd: 13, cast: 16, radius: 6.5, pull: 6, delay: 0.9, dot: 0.5, tip: '把敌人卷向一点后撕碎' },
        e: { name: '风刃链', fx: 'chain', mult: 2, tough: 6, cd: 8.5, cast: 14, jumps: 9, falloff: 0.9, radius: 9, dot: 0.6, tip: '从准星目标（没压着就沿准星方向）起弹射 9 次，60% 基础概率附加风化' },
      },
      ult: { name: '风暴眼', fx: 'meteor', mult: 5.5, tough: 28, cast: 16, radius: 8, delay: 0.5, dot: 1, tip: '风暴在准星位置炸开，必定附加风化' },
      talents: [
        T('疾风', '速度提高 {v}', 4, (m, r) => { m.spdFlat += 4 * r; }),
        T('连斩', '每第 5 发轻击伤害提高 {v}%', 50, (m, r) => { m.basicExtraMult += 0.5 * r; }),
        T('裂风', '风化层数上限提高 {v}', 1, (m, r) => { m.dotStacks += r; }),
        T('追猎', '对破韧（眩晕中）的敌人伤害提高 {v}%', 12, (m, r) => { m.vsStunned += 0.12 * r; }),
      ],
      eidolons: [
        E('追风', '施放法术后 2.5 秒内，轻击攻击间隔缩短 40%', m => { m.hasteAfterSkill += 0.4; }),
        E('回流', '击破敌人后，所有法术冷却缩短 3 秒', m => { m.cdCutOnBreak += 3; }),
        E('裂空', '风化层数上限提高 3；风化每层使目标移动速度降低 5%', m => { m.dotStacks += 3; m.dotSlow += 0.05; }),
        E('风佑', '每次施放法术，回复 3% 生命', m => { m.healOnCast += 0.03; }),
        E('千刃', '风刃链弹射次数翻倍', m => { m.eDouble += 1; }),
        E('风暴之眼', '施放奥义后立即刷新所有法术冷却', m => { m.ultRefresh += 1; }),
      ],
    },
  };
  G.CHAR_IDS = Object.keys(CHARS);

  // ---------------------------------------------------------------- 局内：圣物
  // 圣物：每个角色 5 个，对应轻击 / 重击 / Q / W / E 五个技能。拿到后该技能解锁并 +1 级，
  // 效果是传说级的机制强化或机制变更——圣物基本决定本局的流派。每个圣物一局只能拿一次。
  const R = (id, slot, name, desc, apply) => ({ id, slot, name, desc, apply, mut: id.indexOf('u_x_') === 0 });
  G.RELICS = {
    erin: [
      R('erin_lmb', 'lmb', '雷核弹', '轻击命中后在目标处留下雷核，1 秒后引爆，对周围敌人造成 60% 攻击力的伤害', m => { m.lmbCore += 0.6; }),
      R('erin_rmb', 'rmb', '天罚', '重击蓄满时不再穿透，改为在命中点降下 3 道落雷，每道造成 180% 攻击力的伤害并眩晕 1 秒', m => { m.rmbThunder += 3; m.rmbThunderMult += 1.8; }),
      R('erin_q', 'q', '雷暴领域', '雷环变为持续 4 秒的雷暴领域：每 0.5 秒对身前范围内的敌人造成 45% 攻击力的伤害并减速 30%', m => { m.qField += 4; m.qFieldMult += 0.45; m.qFieldSlow += 0.3; }),
      R('erin_w', 'w', '雷狱', '电网连续电击 3 波，每波间隔 0.6 秒，每波都能眩晕', m => { m.wWaves += 3; }),
      R('erin_e', 'e', '万钧', '连锁闪电弹射次数翻倍，且伤害不再随弹射衰减', m => { m.eDouble += 1; m.eNoFalloff += 1; }),
      R('erin_r', 'r', '天谴', '天雷变为连环落雷：0.35 秒后在落点周围再落下 2 道，每道造成 60% 攻击力的伤害', m => { m.ultMulti += 2; m.ultMultiMult += 0.6; }),
    ],
    rin: [
      R('rin_lmb', 'lmb', '碎冰棱', '轻击每第 4 发必定冻结目标 1.5 秒，并造成 3 倍伤害', m => { m.lmbNth += 4; m.lmbNthMult += 2; m.lmbNthFreeze += 1.5; }),
      R('rin_rmb', 'rmb', '冰川之枪', '重击蓄满时，命中路径上的所有敌人都会被冻结 2 秒', m => { m.rmbFreeze += 2; }),
      R('rin_q', 'q', '极寒光环', '冰环变为持续 5 秒的极寒光环：每 0.5 秒对身前范围内的敌人造成 40% 攻击力的伤害并减速 50%', m => { m.qField += 5; m.qFieldMult += 0.4; m.qFieldSlow += 0.5; }),
      R('rin_w', 'w', '绝对零度', '霜星冻结时间延长 3 秒，被冻结的敌人受到的伤害提高 30%，持续 4 秒', m => { m.wDur += 3; m.wVuln += 0.3; }),
      R('rin_e', 'e', '暴风雪', '冰锥雨变为持续 3 秒的暴风雪：每 0.5 秒降下一波冰锥', m => { m.eRain += 3; }),
      R('rin_r', 'r', '永冬', '极寒陨星落地后留下 4 秒的冰封领域：每 0.5 秒对范围内敌人造成 40% 攻击力的伤害并减速 50%', m => { m.ultField += 4; m.ultFieldMult += 0.4; }),
    ],
    jin: [
      R('jin_lmb', 'lmb', '熔火弹', '轻击命中时发生爆炸，对周围敌人造成 50% 攻击力的伤害，并必定灼烧', m => { m.lmbBlast += 0.5; m.lmbDot += 1; }),
      R('jin_rmb', 'rmb', '陨火长枪', '重击命中后 0.8 秒，在命中点落下陨石，对范围内敌人造成 220% 攻击力的伤害', m => { m.rmbMeteor += 2.2; }),
      R('jin_q', 'q', '烈焰风暴', '炎环连续横扫 3 次，每次都能点燃敌人', m => { m.qRepeat += 3; }),
      R('jin_w', 'w', '裂变熔核', '熔核引爆后分裂成 3 个小熔核，每个对范围内敌人造成 120% 攻击力的伤害', m => { m.wSplit += 3; m.wSplitMult += 1.2; }),
      R('jin_e', 'e', '火雨', '流星火雨变为持续 4 秒的火雨：每 0.4 秒降下一波流星', m => { m.eRain += 4; }),
      R('jin_r', 'r', '熔毁', '陨星命中后，范围内敌人身上的灼烧立刻结算 2 次', m => { m.ultDetonate += 2; }),
    ],
    lan: [
      R('lan_lmb', 'lmb', '疾风连矢', '轻击每次射出 3 支风矢', m => { m.lmbFan += 2; }),
      R('lan_rmb', 'rmb', '破空箭', '重击蓄满时必定暴击，暴击伤害提高 80%，并击退路径上的所有敌人', m => { m.rmbAlwaysCrit += 1; m.rmbCritDmg += 0.8; m.rmbKnock += 6; }),
      R('lan_q', 'q', '龙卷', '回风斩变为持续 4 秒的龙卷：每 0.5 秒对身前范围内的敌人造成 40% 攻击力的伤害并击退', m => { m.qField += 4; m.qFieldMult += 0.4; m.qFieldKnock += 2; }),
      R('lan_w', 'w', '风眼', '飓风持续时间延长 3 秒，吸附范围扩大 50%', m => { m.wLong += 3; m.wRange += 0.5; }),
      R('lan_e', 'e', '千刃', '风刃链弹射次数翻倍，每次弹射额外附加 2 层风化', m => { m.eDouble += 1; m.eStacks += 2; }),
      R('lan_r', 'r', '风眼', '风暴眼落地后把周围敌人吸向中心，1 秒后以 50% 伤害再炸一次', m => { m.ultEcho += 1; m.ultEchoMult += 0.5; }),
    ],
  };
  // 通用圣物：强度略低于专属，但人人可用（需要你有对应的技能才生效）
  G.RELICS_UNIVERSAL = [
    R('u_twin', null, '双生', '每个法术有 25% 概率额外施放一次', m => { m.castDouble += 0.25; }),
    R('u_flow', null, '回流', '施放奥义后，所有法术冷却立即刷新', m => { m.ultRefresh += 1; }),
    R('u_after', null, '余晖', '重击命中后 3 秒内，轻击伤害提高 60%', m => { m.rmbToLmb += 0.6; }),
    R('u_echo', null, '回响', '轻击每命中 12 次，所有法术冷却缩短 1 秒', m => { m.lmbCdr += 1; }),
    R('u_ember', null, '余烬', '敌人身上的持续伤害持续时间延长 100%', m => { m.dotDur += 1; }),
    R('u_break', null, '崩解', '破韧时额外引发一次爆炸，对周围敌人造成 150% 破韧伤害并眩晕 1 秒', m => { m.breakBlast += 1.5; }),
  ];

  // ---------------------------------------------------------------- 异变圣物 / 遗物（黑市专属）
  // 正收益远强于常规道具，附带负面效果。负面效果只作用在技能相关的修正键上，不改角色面板。
  G.MUT_RELICS = [
    R('u_x_surge', null, '异变·狂涌', '所有法术冷却缩短 35%；但每次施放法术损失 2% 生命上限', m => { m.cdMul += 0.35; m.castHpCost += 0.02; }),
    R('u_x_soul', null, '异变·裂魂', '造成的伤害提高 45%；但受到的伤害提高 20%', m => { m.skillDmg += 0.45; m.lmbDmg += 0.45; m.rmbDmg += 0.45; m.ultMult += 0.45; m.dmgTaken += 0.2; }),
    R('u_x_twin', null, '异变·双生魔核', '每个法术必定额外施放一次；但奥义能量上限提高 50%', m => { m.castDoubleAll += 1; m.energyMaxPct += 0.5; }),
    R('u_x_blood', null, '异变·嗜血', '造成伤害的 3% 转化为治疗；但技力恢复速度减半', m => { m.lifesteal += 0.03; m.spRegen -= 0.5; }),
    R('u_x_glass', null, '异变·琉璃', '伤害提高 80%；但受到的伤害提高 35%', m => { m.skillDmg += 0.8; m.lmbDmg += 0.8; m.rmbDmg += 0.8; m.ultMult += 0.8; m.dmgTaken += 0.35; }),
    R('u_x_time', null, '异变·时蚀', '奥义能量上限降低 50%；但施放奥义后 8 秒内受到的伤害提高 25%', m => { m.ultCost += 0.5; m.vulnAfterUlt += 0.25; }),
    R('u_x_chain', null, '异变·连锁反应', '击杀敌人时 30% 概率免费触发一次奥义；但奥义伤害降低 30%', m => { m.ultOnKill += 0.3; m.ultMult -= 0.3; }),
    R('u_x_greed', null, '异变·贪婪', '金币和符石获取翻倍；但每间战斗房开始时损失 5% 生命上限', m => { m.goldMul += 1; m.soulMul += 1; m.roomHpLoss += 0.05; }),
    R('u_x_unstable', null, '异变·不稳', '轻击每次额外射出 2 发；但有 12% 概率哑火（这一发打空）', m => { m.lmbFan += 2; m.lmbFizzle += 0.12; }),
    R('u_x_offer', null, '异变·献祭', '重击伤害提高 120%；但每次重击消耗 2 点技力', m => { m.rmbDmg += 1.2; m.rmbSpCost += 1; }),
  ];

  // ---------------------------------------------------------------- 局内：遗物
  // 遗物：纯数值 + 简单机制，只作用于技能（不改攻击力、暴击率、生命上限这些局外面板）。
  // 每个技能的 10 种遗物 × 5 档品质；另有 10 种通用遗物。
  G.ITEM_TIERS = [
    { n: '普通', c: '#9aa0a6', v: 1 }, { n: '稀有', c: '#4f9bff', v: 1.45 }, { n: '史诗', c: '#b46bff', v: 2 }, { n: '传说', c: '#ffc94a', v: 2.7 }, { n: '神话', c: '#ff4d4d', v: 3.6 },
  ];
  const pct = (x, d = 0) => Math.round(x * 100 * 10 ** d) / 10 ** d;
  const cnt = v => Math.max(1, Math.ceil(v - 1e-9));
  const ARCH = [
    { k: 'dmg', n: '锋锐', b: 0.12, f: (v, s) => s === 'r' ? `奥义伤害提高 ${pct(v)}%` : `伤害提高 ${pct(v)}%`, a: (m, s, v) => { if (s === 'r') m.ultMult += v; else m[s + 'Dmg'] += v; } },
    { k: 'cd', n: '急速', b: 0.08, f: (v, s) => s === 'r' ? `奥义能量上限降低 ${pct(v)}%` : s === 'lmb' ? `攻击间隔缩短 ${pct(v)}%` : s === 'rmb' ? `蓄力时间缩短 ${pct(v)}%` : `冷却缩短 ${pct(v)}%`, a: (m, s, v) => { if (s === 'r') m.ultCost += v; else m[s + 'Cd'] += v; } },
    { k: 'range', n: '广域', b: 0.12, f: (v, s) => s === 'r' ? `奥义范围扩大 ${pct(v)}%` : s === 'lmb' ? `轻击射程提高 ${pct(v)}%` : s === 'rmb' ? `光束宽度扩大 ${pct(v)}%` : `范围扩大 ${pct(v)}%`, a: (m, s, v) => { if (s === 'lmb') m.lmbRange += v; else if (s === 'r') m.ultRadius += v; else m[s + 'Range'] += v; } },
    { k: 'tough', n: '破势', b: 0.25, f: (v, s) => s === 'r' ? `奥义削韧提高 ${pct(v)}%` : `削韧提高 ${pct(v)}%`, a: (m, s, v) => { if (s === 'r') m.ultTough += v; else m[s + 'Tough'] += v; } },
    { k: 'fx', n: '精通', b: 0.2, f: (v, s) => s === 'r' ? `奥义的控制与异常概率提高 ${pct(v)}%` : s === 'lmb' || s === 'rmb' ? `附加异常的概率提高 ${pct(v)}%` : `控制与异常的概率和时长提高 ${pct(v)}%`, a: (m, s, v) => { if (s === 'r') m.ultFx += v; else m[s + 'Fx'] += v; } },
    { k: 'energy', n: '回能', b: 0.5, f: (v, s) => s === 'r' ? `施放奥义后返还 ${Math.round(v * 24)} 点能量` : `每次命中回复 ${cnt(v)} 点能量`, a: (m, s, v) => { if (s === 'r') m.ultRefund += Math.round(v * 24); else m[s + 'Energy'] += cnt(v); } },
    { k: 'twin', n: '双生', b: 0.06, f: (v, s) => s === 'r' ? `有 ${pct(v)}% 概率不消耗能量再放一次奥义` : `有 ${pct(v)}% 概率额外触发一次`, a: (m, s, v) => { if (s === 'r') m.ultTwin += v; else m[s + 'Twin'] += v; } },
    { k: 'elite', n: '猎首', b: 0.15, f: (v, s) => s === 'r' ? `奥义对精英与首领伤害提高 ${pct(v)}%` : `对精英与首领伤害提高 ${pct(v)}%`, a: (m, s, v) => { if (s === 'r') m.ultElite += v; else m[s + 'Elite'] += v; } },
    { k: 'count', n: '增殖', b: 0.6, f: (v, s) => s === 'r' ? `奥义额外落下 ${cnt(v)} 道（每道 50% 伤害）` : ({ lmb: `每次额外射出 ${cnt(v)} 支`, rmb: `蓄满时额外发射 ${cnt(v)} 道`, q: `额外命中 ${cnt(v)} 次`, w: `额外触发 ${cnt(v)} 次`, e: `数量增加 ${cnt(v)}` })[s], a: (m, s, v) => { if (s === 'r') m.ultMulti += cnt(v); else m[s + 'Count'] += cnt(v); } },
    { k: 'kill', n: '汲取', b: 0.006, f: (v, s) => s === 'r' ? `奥义击杀敌人时回复 ${pct(v, 1)}% 生命` : `击杀敌人时回复 ${pct(v, 1)}% 生命`, a: (m, s, v) => { if (s === 'r') m.ultKill += v; else m[s + 'Kill'] += v; } },
  ];
  const UNI = [
    { id: 'u_skill', name: '法术精通', b: 0.1, f: v => `所有法术伤害提高 ${pct(v)}%`, a: (m, v) => { m.skillDmg += v; } },
    { id: 'u_cd', name: '咒文急速', b: 0.06, f: v => `所有法术冷却缩短 ${pct(v)}%`, a: (m, v) => { m.cdMul += v; } },
    { id: 'u_ultE', name: '奥术充能', b: 6, f: v => `奥义能量上限降低 ${Math.round(v)}`, a: (m, v) => { m.ultEnergy += Math.round(v); } },
    { id: 'u_ult', name: '奥义威能', b: 0.15, f: v => `奥义伤害提高 ${pct(v)}%`, a: (m, v) => { m.ultMult += v; } },
    { id: 'u_dot', name: '蚀骨', b: 0.15, f: v => `持续伤害提高 ${pct(v)}%`, a: (m, v) => { m.dotDmg += v; } },
    { id: 'u_break', name: '崩裂', b: 0.15, f: v => `破韧伤害提高 ${pct(v)}%`, a: (m, v) => { m.breakDmg += v; } },
    { id: 'u_stun', name: '震慑', b: 0.12, f: v => `眩晕与冻结时长提高 ${pct(v)}%`, a: (m, v) => { m.freezeDur += v; } },
    { id: 'u_lmb', name: '连射', b: 0.1, f: v => `轻击伤害提高 ${pct(v)}%`, a: (m, v) => { m.lmbDmg += v; } },
    { id: 'u_rmb', name: '重击精通', b: 0.12, f: v => `重击伤害提高 ${pct(v)}%`, a: (m, v) => { m.rmbDmg += v; } },
    { id: 'u_lv', name: '熟能生巧', b: 0.02, f: v => `技能每级加成提高 ${pct(v, 1)} 个百分点`, a: (m, v) => { m.levelBonus += v; } },
  ];
  // 异变遗物的六种原型：正收益约为常规遗物的 2–3 倍，各带一个负面效果。v 是「基础值 × 品质倍率」。
  const MUT_BASE = { mdmg: 0.26, mcd: 0.2, mrange: 0.24, mtwin: 0.14, mcount: 1.5, menergy: 2.5 };
  const MUT_ARCH = [
    { k: 'mdmg', n: '锋锐', pos: (v, s, n) => `「${n}」伤害提高 ${pct(v)}%`, neg: (v, s) => `每次${s === 'lmb' ? '射击' : '施放'}损失 ${pct(v * (s === 'lmb' ? 0.012 : 0.04), 1)}% 生命上限`,
      a: (m, s, v) => { if (s === 'r') m.ultMult += v; else m[s + 'Dmg'] += v; m[s + 'HpCost'] += v * 0.04; } },
    { k: 'mcd', n: '急速', pos: (v, s, n) => `「${n}」冷却缩短 ${pct(v)}%`, neg: (v, s, n) => `「${n}」伤害降低 10%`,
      a: (m, s, v) => { if (s === 'r') { m.ultCost += v; m.ultMult -= 0.1; } else { m[s + 'Cd'] += v; m[s + 'Dmg'] -= 0.1; } } },
    { k: 'mrange', n: '广域', pos: (v, s, n) => s === 'lmb' ? `「${n}」射程提高 ${pct(v)}%` : `「${n}」范围扩大 ${pct(v)}%`, neg: (v, s, n) => s === 'r' ? '奥义能量上限提高 8%' : `「${n}」冷却延长 12%`,
      a: (m, s, v) => { if (s === 'lmb') m.lmbRange += v; else if (s === 'r') { m.ultRadius += v; m.ultCost -= 0.08; } else { m[s + 'Range'] += v; m[s + 'Cd'] -= 0.12; } } },
    { k: 'mtwin', n: '双生', pos: (v, s, n) => `「${n}」有 ${pct(v)}% 概率额外触发一次`, neg: (v, s) => `每次${s === 'lmb' ? '射击' : '施放'}损失 ${s === 'lmb' ? '0.45' : '1.5'}% 生命上限`,
      a: (m, s, v) => { if (s === 'r') m.ultTwin += v; else m[s + 'Twin'] += v; m[s + 'HpCost'] += 0.015; } },
    { k: 'mcount', n: '增殖', pos: (v, s) => ({ lmb: `每次额外射出 ${cnt(v)} 支`, rmb: `蓄满时额外发射 ${cnt(v)} 道`, q: `额外命中 ${cnt(v)} 次`, w: `额外触发 ${cnt(v)} 次`, e: `数量增加 ${cnt(v)}`, r: `奥义额外落下 ${cnt(v)} 道` })[s], neg: (v, s, n) => `「${n}」伤害降低 10%`,
      a: (m, s, v) => { if (s === 'r') { m.ultMulti += cnt(v); m.ultMult -= 0.1; } else { m[s + 'Count'] += cnt(v); m[s + 'Dmg'] -= 0.1; } } },
    { k: 'menergy', n: '回能', pos: (v, s, n) => s === 'r' ? `施放「${n}」后返还 ${cnt(v)} 点能量` : `「${n}」每次命中回复 ${cnt(v)} 点能量`, neg: () => '奥义能量上限提高 10%',
      a: (m, s, v) => { if (s === 'r') m.ultRefund += cnt(v); else m[s + 'Energy'] += cnt(v); m.energyMaxPct += 0.1; } },
  ];
  /** 某个角色能在黑市买到的异变遗物：每个角色 12 种（5 个技能 + 奥义的「锋锐」，再加 6 种其他原型）。 */
  G.mutItemsFor = function (charId) {
    const out = [], pairs = [['lmb', 'mdmg'], ['rmb', 'mdmg'], ['q', 'mdmg'], ['w', 'mdmg'], ['e', 'mdmg'], ['r', 'mdmg'], ['lmb', 'mcount'], ['rmb', 'mcd'], ['q', 'mrange'], ['w', 'mtwin'], ['e', 'menergy'], ['r', 'mcd']];
    for (const [slot, k] of pairs) {
      const A = MUT_ARCH.find(x => x.k === k), K = G.skillOf(charId, slot), b = MUT_BASE[k];
      out.push({ id: charId + '_' + slot + '_' + k, slot, mut: true, name: '异变·' + K.name + '·' + A.n, desc: rar => A.pos(b * G.ITEM_TIERS[rar].v, slot, K.name) + '；但' + A.neg(b * G.ITEM_TIERS[rar].v, slot, K.name), apply: (m, rar) => A.a(m, slot, b * G.ITEM_TIERS[rar].v) });
    }
    return out;
  };
  /** 某个角色能在黑市买到的异变圣物：10 种通用异变圣物里还没拿过的。 */
  G.mutRelicsFor = function (charId, owned) { return G.MUT_RELICS.filter(r => !(owned || []).includes(r.id)); };
  /** 某个角色能拿到的全部遗物：轻击 / 重击 / 3 个法术 / 奥义共 6 个技能 × 10 种 + 10 种通用。desc(rar) / apply(m, rar) 按品质给数值。 */
  G.itemsFor = function (charId) {
    const C = CHARS[charId], out = [];
    for (const slot of ['lmb', 'rmb', 'q', 'w', 'e', 'r']) {
      const K = G.skillOf(charId, slot);                 // 奥义在 C.ult 里，不在 C.skills 里
      for (const A of ARCH) {
        out.push({ id: charId + '_' + slot + '_' + A.k, slot, name: K.name + '·' + A.n, desc: rar => A.f(A.b * G.ITEM_TIERS[rar].v, slot), apply: (m, rar) => A.a(m, slot, A.b * G.ITEM_TIERS[rar].v) });
      }
    }
    for (const U of UNI) out.push({ id: U.id, slot: null, name: U.name, desc: rar => U.f(U.b * G.ITEM_TIERS[rar].v), apply: (m, rar) => U.a(m, U.b * G.ITEM_TIERS[rar].v) });
    return out;
  };
  // 内部槽位 id 仍是 q / w / e（大量修正键按它命名）；实际按键和显示名以这里为准：法术是 Q / E / F，W 留给移动
  G.SLOT_NAME = { lmb: '轻击', rmb: '重击', q: '法术 Q', w: '法术 E', e: '法术 F', r: '奥义' };
  G.KEY_NAME = { lmb: '左键', rmb: '右键', q: 'Q', w: 'E', e: 'F', r: 'R' };
  /** 技能名 + 快捷键，如「雷环（Q）」。 */
  G.skillLabel = function (charId, slot) { return G.skillOf(charId, slot).name + '（' + G.KEY_NAME[slot] + '）'; };
  /** 把一段描述里出现的技能名都补上快捷键（长的名字先替换，避免「冰锥雨」被「冰锥」抢先）。 */
  G.withKeys = function (charId, text) {
    if (!text) return text;
    const names = ['lmb', 'rmb', 'q', 'w', 'e', 'r'].map(k => [G.skillOf(charId, k).name, G.skillLabel(charId, k)]).sort((a, b) => b[0].length - a[0].length);
    for (const [n, l] of names) if (n && text.indexOf(n) >= 0) text = text.split(n).join(l);
    return text;
  };
  G.skillOf = function (charId, slot) { const C = CHARS[charId]; return slot === 'lmb' ? C.basic : slot === 'rmb' ? C.skill : slot === 'r' ? C.ult : C.skills[slot]; };
  /** 技能的机制与数值说明（结构化）。lv 为技能等级，0 = 未解锁。返回 { name, type, el, lv, rows: [[标签, 值]], eff: [机制说明], fx } */
  G.skillInfo = function (charId, slot, lv) {
    const C = CHARS[charId], K = G.skillOf(charId, slot), rows = [], eff = [], P = x => Math.round(x * 100) + '%';
    const dotName = EL[C.el].dot ? G.DOT[EL[C.el].dot].name : '';
    if (slot === 'lmb') {
      rows.push(['伤害', P(K.mult) + ' 攻击力'], ['攻击间隔', K.every + ' 秒'], ['削韧', String(K.tough)], ['回能', '每次命中 +' + CFG.ENERGY.basic]);
      eff.push('按住连射，松开停止；单体');
      if (K.dot) eff.push('命中时 ' + P(K.dot) + ' 基础概率附加' + dotName);
      if (K.slow) eff.push('命中使目标减速 ' + P(K.slow) + '，持续 1.5 秒');
    } else if (slot === 'rmb') {
      rows.push(['伤害', P(K.mult[0]) + ' – ' + P(K.mult[1]) + ' 攻击力（随蓄力）'], ['蓄力时间', CFG.SKILL_CHARGE + ' 秒'], ['削韧', K.tough[0] + ' – ' + K.tough[1]], ['消耗', '1 技力'], ['回能', '+' + (K.energy || CFG.ENERGY.skill)]);
      eff.push('按住蓄力、松手释放；穿透路径上的所有敌人，蓄得越久越宽、越痛，蓄满有额外效果');
      if (K.dot) eff.push('命中时 ' + P(K.dot) + ' 基础概率附加' + dotName);
    } else if (slot === 'r') {
      rows.push(['伤害', P(K.mult) + ' 攻击力'], ['范围', '半径 ' + K.radius + ' 米'], ['削韧', String(K.tough)], ['能量上限', String(C.energyMax)], ['落下延迟', K.delay + ' 秒']);
      eff.push(K.tip, '命中、击杀、破韧都会回能量，攒满后按 R 释放');
    } else {
      rows.push(['伤害', P(K.mult) + ' 攻击力' + (K.hits ? ' × ' + K.hits + ' 段' : '')], ['冷却', K.cd + ' 秒（实际 = 基础 × 100 / 速度）'], ['削韧', String(K.tough)], ['回能', '+' + CFG.ENERGY.cast]);
      if (K.range) rows.push(['范围', '身前 ' + K.range + ' 米']);
      if (K.radius) rows.push(['范围', '半径 ' + K.radius + ' 米']);
      if (K.jumps) rows.push(['弹射', K.jumps + ' 次，每次 ×' + K.falloff]);
      if (K.count) rows.push(['数量', K.count + ' 发']);
      if (K.knock) rows.push(['击退', K.knock + ' 米']);
      eff.push(K.tip);
    }
    if (slot !== 'r') eff.push('技能等级：每升 1 级，伤害 +' + Math.round(G.SKILL_LV_DMG * 100) + '%（可被遗物提高）、削韧 +' + Math.round(G.SKILL_LV_TOUGH * 100) + '%');
    return { name: K.name, type: G.SLOT_NAME[slot], el: C.el, lv, rows, eff, fx: slot === 'lmb' ? 'bolt' : slot === 'rmb' ? 'beam' : K.fx };
  };
  /** 技能等级带来的通用加成：1 级以上每级 +6% 伤害、+5% 削韧（局内道具可以再提高这个加成）。 */
  G.SKILL_LV_DMG = 0.06; G.SKILL_LV_TOUGH = 0.05;

  // ---------------------------------------------------------------- 怪物：种族、变体、投放、图鉴
  // 四个种族（骷髅 / 食尸鬼 / 幽灵 / 蝙蝠），每个种族 11 种：1 种基础型 + 10 种变体。
  // rank 是强度定位：1 最弱，10 最强（基础型是 4）。变体只改基础型的几个数值，再加一个招牌机制和一套造型。
  const RACE = G.RACE = {
    skeleton: { name: '骷髅', from: 0, w: 5, list: [] },
    ghoul: { name: '食尸鬼', from: 6, w: 3, list: [] },
    wraith: { name: '幽灵', from: 12, w: 3.5, list: [] },
    bat: { name: '蝙蝠', from: 18, w: 3, list: [] },
  };
  // 基础型。hp / atk 是「1 级普通敌人」的倍率；mv 是移动速度（米/秒，按速度属性缩放）；amp / wob 是走位飘忽程度；
  // knock 是击退抗性（0 = 能被完全击退，1 = 击退无效）；r / h 是身体半径和高度；y 是离地高度（飞行怪）。
  const BASE = {
    skeleton: { name: '骷髅兵', role: '基础', rank: 4, hp: 0.9, atk: 0.28, mv: 3.2, spd: 100, tough: 30, r: 0.5, h: 1.9, y: 0, atkEvery: 1.3, amp: 0.6, wob: 1.3, knock: 0, fly: false, el: 'phys', color: 0xd8d2c0, color2: 0x2a2630, eye: 0x66ffcc, score: 20,
      mech: ['最基础的敌人，成群出现。直线逼近，进入身前后每 1.3 秒出手一次。'] },
    ghoul: { name: '食尸鬼', role: '基础', rank: 4, hp: 1.6, atk: 0.36, mv: 2.4, spd: 90, tough: 45, r: 0.7, h: 2.0, y: 0, atkEvery: 1.5, amp: 0.4, wob: 0.9, knock: 0.2, fly: false, el: 'phys', color: 0x5c7d45, color2: 0x33482a, eye: 0xffe14d, score: 35,
      mech: ['血厚、出手重，但走得慢；只会被击退一部分。'] },
    wraith: { name: '幽灵', role: '基础', rank: 4, hp: 0.75, atk: 0.28, mv: 4.2, spd: 108, tough: 30, r: 0.55, h: 1.9, y: 0.5, atkEvery: 1.1, amp: 1.6, wob: 1.8, knock: 0, fly: true, el: 'imag', color: 0x1c3a4a, color2: 0x0c1a22, eye: 0x9ff6ff, score: 30,
      mech: ['半透明的飞行单位，会上下飘动、走位飘忽。'] },
    bat: { name: '蝙蝠', role: '基础', rank: 4, hp: 0.4, atk: 0.18, mv: 5, spd: 110, tough: 15, r: 0.45, h: 0.7, y: 2.4, atkEvery: 1.2, amp: 1.6, wob: 2.6, knock: 0, fly: true, el: 'wind', color: 0x4a3570, color2: 0x2a1d45, eye: 0xff3344, score: 10,
      mech: ['高速、左右大幅摆动，很难打中；血量低但成群出现。'] },
  };
  // 变体表：[id, 名字, 定位, 强度, 数值与机制, 图鉴文案]。数值写的是最终值（不是倍率）。
  // 机制键：range / shot 远程弹道；cast 延迟落点；dash 冲锋；blink 闪烁；boom 死亡爆炸；split 死亡分裂；
  //         落点和爆炸的 dmg 是「等级基础攻击」的倍率（普通出手的倍率是 atk 字段）。
  //         heal 治疗光环；aura 攻击光环；ward 减伤光环；spawn 召唤；onHit 命中特效（lifesteal / slow / dot / drain）；enrage 残血狂暴；pack 成群出现。
  const SUB = [
    // ---- 骷髅：骨白、群居、物理
    ['sk_mob', '骷髅残兵', '杂兵', 1, { hp: 0.5, atk: 0.18, mv: 3.0, tough: 20, sc: 0.85, color: 0xcfc8b4, eye: 0x88ddaa, score: 10 }, '最弱的骷髅，一碰就碎，成群出现。'],
    ['sk_shield', '骷髅盾卫', '盾卫', 3, { hp: 1.2, atk: 0.2, mv: 2.6, atkEvery: 1.5, tough: 50, defMul: 1.5, knock: 0.6, sc: 1.05, gear: ['shield'], color: 0xbdb7a6, color2: 0x4a4654, score: 30 }, '举着大盾：防御是普通骷髅的 1.5 倍，几乎推不动，但出手慢、伤害低。'],
    ['sk_spear', '骷髅长矛手', '长柄', 3, { hp: 0.8, atk: 0.34, mv: 2.9, atkEvery: 1.4, reach: 1.6, gear: ['spear'], score: 28 }, '长矛比别的骷髅先够到你：出手距离多 1.6 米。'],
    ['sk_archer', '骷髅弓手', '射手', 4, { hp: 0.6, atk: 0.22, mv: 3.0, atkEvery: 1.8, tough: 20, range: 11, shot: 15, gear: ['bow'], color2: 0x5a4630, score: 30 }, '站到 11 米外放箭。箭有飞行时间，走开就能躲。'],
    ['sk_boom', '骷髅爆骨者', '自爆', 4, { hp: 0.65, atk: 0.1, mv: 4.0, tough: 20, boom: { r: 2.6, dmg: 0.3 }, color: 0xe0b0a0, color2: 0x5a1a10, eye: 0xff7a2a, score: 30 }, '被打死后原地爆炸（0.8 秒引信），波及 2.6 米。打死它就赶紧走开。'],
    ['sk_assassin', '骷髅刺客', '刺客', 5, { hp: 0.55, atk: 0.4, mv: 5.2, atkEvery: 1.0, tough: 25, dash: { every: 4, speed: 13, dur: 0.5 }, gear: ['blades'], color: 0x8a8494, color2: 0x16141c, eye: 0xff3344, score: 50 }, '跑得快，每 4 秒朝你猛冲一段。血很薄。'],
    ['sk_bomber', '骷髅掷弹兵', '爆破', 5, { hp: 0.8, atk: 0.42, mv: 2.8, atkEvery: 2.2, range: 9, cast: { r: 2.3, delay: 0.9, every: 2.8, dmg: 0.3 }, gear: ['bomb'], color2: 0x3a2a1a, score: 45 }, '在 9 米外朝你脚下扔骨弹：0.9 秒后炸开，走出红圈就没事。'],
    ['sk_mage', '骷髅法师', '法师', 6, { hp: 0.7, atk: 0.5, mv: 2.6, atkEvery: 2.4, range: 13, cast: { r: 2.6, delay: 1.1, every: 3.2, dmg: 0.35 }, gear: ['staff', 'hood'], color2: 0x5a2a8a, eye: 0xc39bff, score: 55 }, '站得最远的施法者：朝你脚下放法阵，1.1 秒后落雷，伤害很高。'],
    ['sk_priest', '骷髅祭司', '辅助', 6, { hp: 0.9, atk: 0.14, mv: 2.6, atkEvery: 2.4, tough: 35, range: 9, shot: 12, heal: { r: 6, pct: 0.07, every: 3 }, gear: ['staff'], color2: 0x8a6a2a, eye: 0xffd76a, score: 55 }, '每 3 秒给 6 米内的同伴回 7% 生命。自己很弱，先杀它。'],
    ['sk_warlord', '骷髅督军', '头领', 8, { hp: 3.2, atk: 0.5, mv: 2.9, atkEvery: 1.5, tough: 90, defMul: 1.3, knock: 0.7, sc: 1.35, aura: { r: 6, atk: 0.2 }, gear: ['cape', 'crown'], color2: 0x6a1020, eye: 0xff2233, score: 150 }, '骷髅里的头领：血厚难缠，6 米内的同伴攻击提高 20%。'],
    // ---- 食尸鬼：迟缓、厚重、物理
    ['gh_baby', '食尸鬼幼体', '杂兵', 1, { hp: 0.5, atk: 0.16, mv: 3.6, atkEvery: 1.2, tough: 15, sc: 0.6, score: 12 }, '刚孵出来的幼体：个头小、血少，但跑得比成年食尸鬼快。'],
    ['gh_ripper', '食尸鬼撕裂者', '狂攻', 4, { hp: 1.3, atk: 0.32, mv: 2.9, atkEvery: 0.85, tough: 40, gear: ['blades'], score: 40 }, '双爪乱抓：出手间隔只有 0.85 秒。'],
    ['gh_thrower', '食尸鬼投石手', '射手', 4, { hp: 1.1, atk: 0.38, mv: 2.4, atkEvery: 2.2, tough: 35, range: 10, shot: 12, gear: ['rock'], score: 40 }, '在 10 米外扔石头，石头飞得慢，容易躲。'],
    ['gh_eater', '食尸鬼吞噬者', '吸血', 5, { hp: 1.8, atk: 0.34, mv: 2.5, atkEvery: 1.4, onHit: { lifesteal: 0.6 }, color2: 0x5a1a1a, score: 55 }, '每咬一口，自己回 60% 的伤害。拖着不打会越打越厚。'],
    ['gh_bloat', '食尸鬼肥仔', '自爆', 5, { hp: 2.7, atk: 0.2, mv: 1.9, atkEvery: 1.8, tough: 55, sc: 1.25, boom: { r: 3.2, dmg: 0.5, dot: 0.03, dotDur: 4 }, color: 0x9a9a4a, eye: 0xb6ff5a, score: 55 }, '被打死后胀爆（0.8 秒引信）：3.2 米内吃一发大伤害，并中毒 4 秒。'],
    ['gh_venom', '食尸鬼毒囊', '毒', 5, { hp: 1.4, atk: 0.26, mv: 2.4, onHit: { dot: 0.03, dotDur: 4 }, color: 0x6a8a5a, color2: 0x3a2a4a, eye: 0xc39bff, score: 50 }, '咬到就中毒：4 秒内每秒掉 3% 生命上限（不重复叠加）。'],
    ['gh_stalker', '食尸鬼潜行者', '刺客', 6, { hp: 1.0, atk: 0.44, mv: 2.7, atkEvery: 1.3, tough: 35, dash: { every: 5, speed: 14, dur: 0.55 }, color: 0x3a5a3a, color2: 0x16201a, eye: 0xff5a3a, score: 65 }, '平时走得慢，每 5 秒扑过来一段，伤害高。'],
    ['gh_butcher', '食尸鬼屠夫', '重击', 7, { hp: 3.0, atk: 0.62, mv: 2.0, atkEvery: 2.0, tough: 70, defMul: 1.4, knock: 0.6, sc: 1.3, gear: ['cleaver'], color: 0x6a5a4a, score: 110 }, '拎着砍刀：走得慢、出手慢，但一刀很重，防御也高。'],
    ['gh_mother', '食尸鬼母体', '召唤', 7, { hp: 2.4, atk: 0.2, mv: 1.8, atkEvery: 1.8, tough: 60, sc: 1.25, spawn: { type: 'gh_baby', n: 2, every: 6, max: 6 }, color: 0x7a8a5a, eye: 0xffb0d0, score: 110 }, '每 6 秒孵出 2 只幼体（场上最多 6 只）。不先杀它，杂兵会越打越多。'],
    ['gh_tyrant', '食尸鬼暴君', '霸主', 9, { hp: 5.0, atk: 0.68, mv: 2.2, atkEvery: 1.7, tough: 108, defMul: 1.5, knock: 0.8, sc: 1.6, enrage: { hp: 0.4, atk: 1.3 }, gear: ['spikes'], color: 0x2e4a2a, color2: 0x141a12, eye: 0xff2233, score: 220 }, '食尸鬼里的霸主：血量掉到四成后狂暴，攻击再提高 30%。'],
    // ---- 幽灵：飞行、飘忽、以太
    ['wr_echo', '幽灵残响', '杂兵', 1, { hp: 0.4, atk: 0.17, mv: 3.8, atkEvery: 1.2, tough: 15, sc: 0.75, score: 12 }, '最弱的幽灵，镜影和君主死后留下的也是它。'],
    ['wr_shriek', '幽灵尖啸者', '射手', 4, { hp: 0.6, atk: 0.26, mv: 3.8, atkEvery: 1.9, tough: 25, range: 10, shot: 16, color: 0x2a5a6a, score: 35 }, '在 10 米外放出声波弹，飞得很快。'],
    ['wr_binder', '幽灵缚灵者', '控制', 4, { hp: 0.8, atk: 0.22, mv: 4.0, atkEvery: 1.3, onHit: { slow: 0.3, slowDur: 2 }, color2: 0x0a3a34, eye: 0x7fffd0, score: 40 }, '碰到你就会缠住你：移动速度降低 30%，持续 2 秒。'],
    ['wr_blink', '幽灵闪烁者', '刺客', 5, { hp: 0.7, atk: 0.34, mv: 4.2, blink: { every: 4 }, color: 0x3a2a6a, eye: 0xffffff, score: 55 }, '每 4 秒瞬移到你身边。远程技能容易打空。'],
    ['wr_mirror', '幽灵镜影', '分裂', 5, { hp: 0.9, atk: 0.24, mv: 4.0, atkEvery: 1.2, split: { type: 'wr_echo', n: 2 }, color: 0x4a6a7a, score: 50 }, '被打死后裂成 2 只幽灵残响。'],
    ['wr_leech', '幽灵吸能者', '吸能', 6, { hp: 0.8, atk: 0.2, mv: 4.4, onHit: { drain: 1 }, color: 0x4a2a6a, color2: 0x1a0c2a, eye: 0xc39bff, score: 60 }, '每碰到你一次，吸走 1 点技力。'],
    ['wr_dirge', '幽灵哀歌者', '辅助', 6, { hp: 1.0, atk: 0.18, mv: 3.6, atkEvery: 1.4, tough: 40, ward: { r: 6, red: 0.25 }, color2: 0x4a3a12, eye: 0xffd76a, score: 65 }, '6 米内的同伴受到的伤害降低 25%。先杀它。'],
    ['wr_hexer', '幽灵咒术师', '法师', 7, { hp: 0.9, atk: 0.45, mv: 3.6, atkEvery: 2.4, tough: 35, range: 12, cast: { r: 3, delay: 1.3, every: 3.5, dmg: 0.3, vuln: 0.15, vulnDur: 5 }, gear: ['staff'], color: 0x3a1a4a, score: 90 }, '在 12 米外放咒印：1.3 秒后炸开，并让你受到的伤害提高 15%，持续 5 秒。'],
    ['wr_reaper', '幽灵收割者', '头领', 8, { hp: 2.2, atk: 0.55, mv: 4.6, atkEvery: 1.3, tough: 70, sc: 1.35, onHit: { lifesteal: 0.3 }, gear: ['scythe'], color: 0x101820, color2: 0x2a0a0a, eye: 0xff2233, score: 150 }, '又快又痛，砍中还会回血。'],
    ['wr_lord', '幽灵君主', '君王', 10, { hp: 4.5, atk: 0.6, mv: 3.4, atkEvery: 1.4, tough: 100, defMul: 1.3, sc: 1.6, ward: { r: 7, red: 0.2 }, spawn: { type: 'wr_echo', n: 2, every: 8, max: 6 }, gear: ['crown'], color: 0x1a1040, color2: 0x4a3a8a, eye: 0xffd76a, score: 300 }, '幽灵里的君王：给 7 米内的同伴减伤 20%，每 8 秒召唤 2 只残响。'],
    // ---- 蝙蝠：高速、群飞、风
    ['bt_baby', '蝙蝠幼崽', '杂兵', 1, { hp: 0.2, atk: 0.1, mv: 4.5, atkEvery: 1.3, tough: 8, sc: 0.6, score: 5 }, '最小的蝙蝠，一碰就死。'],
    ['bt_swarm', '蝙蝠群', '成群', 2, { hp: 0.2, atk: 0.1, mv: 4.5, atkEvery: 1.3, tough: 8, sc: 0.6, pack: ['bt_baby', 5], score: 25 }, '一来就是 5 只幼崽。'],
    ['bt_vamp', '吸血蝠', '吸血', 4, { hp: 0.5, atk: 0.2, onHit: { lifesteal: 0.8 }, color: 0x6a2a4a, eye: 0xff2233, score: 25 }, '咬你一口，自己回 80% 的伤害。'],
    ['bt_venom', '毒蝠', '毒', 4, { hp: 0.45, atk: 0.16, mv: 4.8, onHit: { dot: 0.02, dotDur: 4 }, color: 0x4a6a40, color2: 0x1e2e1a, eye: 0xb6ff5a, score: 25 }, '咬到就中毒：4 秒内每秒掉 2% 生命上限。'],
    ['bt_boom', '爆裂蝠', '自爆', 5, { hp: 0.4, atk: 0.12, mv: 6, tough: 12, boom: { r: 2.4, dmg: 0.35 }, color: 0x8a4a2a, color2: 0x3a1a0a, eye: 0xffa040, score: 35 }, '飞得最快，被打死后原地爆炸（0.8 秒引信）。'],
    ['bt_sonic', '音波蝠', '射手', 5, { hp: 0.55, atk: 0.24, mv: 4.6, atkEvery: 1.9, tough: 18, range: 9, shot: 18, color: 0x5a4a8a, eye: 0x9ff6ff, score: 35 }, '在 9 米外放声波弹，飞得很快。'],
    ['bt_blade', '夜刃蝠', '刺客', 6, { hp: 0.7, atk: 0.36, mv: 5.5, atkEvery: 1.0, tough: 22, dash: { every: 3.5, speed: 16, dur: 0.45 }, color: 0x1a2a4a, color2: 0x0a1020, eye: 0x8fd8ff, score: 60 }, '每 3.5 秒俯冲一段，又快又痛。'],
    ['bt_ward', '护盾蝠', '辅助', 6, { hp: 0.8, atk: 0.14, mv: 4.4, atkEvery: 1.4, tough: 25, ward: { r: 6, red: 0.25 }, color: 0x8a7ab0, color2: 0x3a2a5a, eye: 0xffe9a8, score: 60 }, '6 米内的同伴受到的伤害降低 25%。先杀它。'],
    ['bt_fiend', '蝠翼魔', '头领', 8, { hp: 2.4, atk: 0.45, mv: 3.6, atkEvery: 1.5, tough: 60, r: 0.9, h: 1.2, sc: 1.9, knock: 0.3, color: 0x3a2a5a, score: 140 }, '大号蝙蝠：血厚、推得动、出手重。'],
    ['bt_king', '蝠王', '君王', 10, { hp: 4.0, atk: 0.5, mv: 4.4, atkEvery: 1.3, tough: 90, r: 0.85, h: 1.1, sc: 1.7, spawn: { type: 'bt_baby', n: 3, every: 7, max: 9 }, aura: { r: 7, atk: 0.15 }, gear: ['crown'], color: 0x2a1a4a, color2: 0x6a0f1c, eye: 0xffd76a, score: 300 }, '蝙蝠里的王：7 米内的同伴攻击提高 15%，每 7 秒召唤 3 只幼崽。'],
  ];
  const TYPES = G.TYPES = {};
  for (const race of Object.keys(BASE)) {
    TYPES[race] = Object.assign({ id: race, tier: 'normal', race, sc: 1, vw: BASE[race].r * 1.3 }, BASE[race]);
    RACE[race].list.push(race);
  }
  for (const [id, name, role, rank, o, mech] of SUB) {
    const race = { sk: 'skeleton', gh: 'ghoul', wr: 'wraith', bt: 'bat' }[id.split('_')[0]];      // id 前缀 → 种族
    TYPES[id] = Object.assign({ id, tier: 'normal', race, sc: 1 }, BASE[race], o, { name, role, rank, mech: [mech] });      // 名字 / 定位 / 强度以变体表为准，数值先继承基础型再被 o 覆盖
    TYPES[id].vw = TYPES[id].r * 1.3;
    RACE[race].list.push(id);
  }
  // 精英和首领
  Object.assign(TYPES, {
    brute: { id: 'brute', name: '石像巨像', tier: 'elite', role: '精英', rank: 7, hp: 5.5, atk: 0.5, mv: 1.6, spd: 85, tough: 120, r: 1.15, h: 3.0, y: 0, reach: 1, atkEvery: 2.0, amp: 0.25, wob: 0.5, knock: 0.7, fly: false, el: 'phys', color: 0x5a5560, color2: 0x35313a, eye: 0xff8a2a, score: 120, vw: 1.75, dash: { every: 7, speed: 13, dur: 0.5 },
      mech: ['精英。血量约为普通怪的 5.5 倍，韧性 120；大部分击退无效。每 7 秒朝你扑击一次。'] },
    lord: { id: 'lord', name: '血族领主', tier: 'boss', role: '首领', rank: 8, hp: 20, atk: 0.55, mv: 1.1, spd: 100, tough: 300, r: 1.7, h: 4.4, y: 0, reach: 5, atkEvery: 2.2, amp: 0.5, wob: 0.4, knock: 1, fly: false, el: 'imag', color: 0x241428, color2: 0x5a0f1c, eye: 0xff2233, score: 1000, skill: 'summon', add: 'gh_baby', vw: 1.9, dash: { every: 6, speed: 14, dur: 0.6 },
      mech: ['第一幕首领。半血后狂怒（攻击 +25%、速度 +20%），每 6 秒朝你扑击一次，每 12 秒召唤 2 只食尸鬼幼体。'] },
    golem: { id: 'golem', name: '熔核巨像', tier: 'boss', role: '首领', rank: 9, hp: 34, atk: 0.62, mv: 1.0, spd: 90, tough: 360, r: 1.9, h: 4.8, y: 0, reach: 5, atkEvery: 2.4, amp: 0.3, wob: 0.3, knock: 1, fly: false, el: 'fire', color: 0x3a2420, color2: 0x7a2a12, eye: 0xffa040, score: 1500, skill: 'curse', add: 'bt_baby', vw: 2.1, dash: { every: 7, speed: 12, dur: 0.7 },
      mech: ['第二幕首领。半血后狂怒；每 7 秒朝你扑击一次；每 10 秒施放「熔火诅咒」，使你受到的伤害提高 15%（可用效果抵抗抵挡）；每 12 秒召唤 2 只蝙蝠幼崽。'] },
    weaver: { id: 'weaver', name: '以太织命者', tier: 'boss', role: '首领', rank: 10, hp: 40, atk: 0.75, mv: 1.2, spd: 110, tough: 420, r: 1.7, h: 4.6, y: 0.4, reach: 5, atkEvery: 2.0, amp: 0.8, wob: 0.4, knock: 1, fly: false, el: 'quant', color: 0x1a1c3a, color2: 0x3a2a6a, eye: 0x8f9cff, score: 2500, skill: 'summon', add: 'wr_echo', vw: 1.9, dash: { every: 5.5, speed: 15, dur: 0.55 },
      mech: ['第三幕首领。半血后狂怒；每 5.5 秒朝你扑击一次，每 12 秒召唤 2 只幽灵残响。'] },
  });
  // 投放：from = 从全局第几间房开始出现（0 = 第一幕第 1 间；一幕 15 间）。
  // 规则：种族门槛（蝙蝠这种高难种族靠后）× 强度门槛（越强越晚）。第一幕前两间只有骷髅兵。
  const RANK_FROM = { 1: 2, 2: 2, 3: 6, 4: 6, 5: 10, 6: 14, 7: 18, 8: 24, 9: 31, 10: 37 };
  G.MONSTER_FROM = {};
  // 基础型（id 就是种族名）只看种族门槛；变体还要过强度门槛。所以第一幕前两间只有骷髅兵。
  for (const id of Object.keys(TYPES)) if (TYPES[id].tier === 'normal') G.MONSTER_FROM[id] = Math.max(RACE[TYPES[id].race].from, id === TYPES[id].race ? 0 : RANK_FROM[TYPES[id].rank]);
  G.MONSTER_TIER = { brute: '精英', lord: '首领', golem: '首领', weaver: '首领' };
  /** 强度 1–10 的文字标签。 */
  G.rankLabel = function (rank) { return rank <= 2 ? '弱' : rank <= 4 ? '普通' : rank <= 6 ? '强' : rank <= 8 ? '头领级' : '君王级'; };
  /** 图鉴条目：属性表 + 机制说明 + 出现关卡。 */
  G.monsterInfo = function (type) {
    const T = TYPES[type], rows = [
      ['生命', '等级基础 × ' + T.hp], ['攻击', '等级基础 × ' + T.atk + ' / 次'], ['防御', '200 + 10 × 等级' + (T.defMul ? '（× ' + T.defMul + '）' : '')], ['速度', String(T.spd)],
      ['韧性', String(T.tough)], ['效果抵抗', T.tier === 'normal' ? '0%' : T.tier === 'elite' ? '20%' : '40%'],
      ['抗性', '弱点属性 0%，其余 20%'], ['弱点', '每只随机 2 个（精英 / 首领 3 个）'],
      ['移动速度', T.mv + ' × 速度 / 100'], ['出手间隔', T.atkEvery + ' 秒' + (T.range ? '（远程，射程 ' + T.range + ' 米）' : '')], ['属性', EL[T.el].name],
    ];
    let where;
    if (type === 'brute') where = '精英房间';
    else if (T.tier === 'boss') where = ['第一幕', '第二幕', '第三幕'][CFG.ACTS.findIndex(a => a.boss === type)] + '最后一间';
    else { const f = G.MONSTER_FROM[type] || 0; where = '第 ' + (Math.floor(f / 15) + 1) + ' 幕第 ' + (f % 15 + 1) + ' 间起'; }
    return { type, name: T.name, tier: T.tier === 'normal' ? '普通' : G.MONSTER_TIER[type], race: T.race ? RACE[T.race].name : '—', role: T.role, rank: T.rank, rankLabel: G.rankLabel(T.rank), el: T.el, rows, mech: T.mech || [], where, T };
  };

  /** 图鉴里的「技能」：直接按怪物数据生成机制和数值，不手写。返回 [[技能名, 说明], ...]。 */
  G.monsterSkills = function (type) {
    const T = TYPES[type], out = [], L = '等级基础攻击', pc = x => Math.round(x * 1000) / 10 + '%', nm = id => TYPES[id].name;
    if (!T) return out;
    if (T.range && T.shot) out.push(['远程攻击', `停在 ${T.range} 米外，每 ${T.atkEvery} 秒发射一枚速度 ${T.shot} 米/秒的弹道，命中造成 ${T.atk} 倍${L}的伤害；会预判目标走位。`]);
    else if (!T.range) out.push(['近战攻击', `每 ${T.atkEvery} 秒出手一次（0.55 秒前摇），命中造成 ${T.atk} 倍${L}的伤害。`]);
    if (T.cast) out.push(['延迟落点', `每 ${T.cast.every} 秒在目标脚下放出半径 ${T.cast.r} 米的法阵，${T.cast.delay} 秒后爆炸，造成 ${T.cast.dmg} 倍${L}的伤害` + (T.cast.vuln ? `，并使目标受到的伤害提高 ${pc(T.cast.vuln)}，持续 ${T.cast.vulnDur} 秒` : '') + '。']);
    if (T.dash) out.push(['冲锋', `每 ${T.dash.every} 秒朝目标猛冲一段：速度 ${T.dash.speed} 米/秒，持续 ${T.dash.dur} 秒（约 ${Math.round(T.dash.speed * T.dash.dur)} 米）。`]);
    if (T.blink) out.push(['闪烁', `每 ${T.blink.every} 秒瞬移到目标身边 2.6 米处。`]);
    if (T.boom) out.push(['死亡爆炸', `死亡 ${CFG.BOOM_FUSE} 秒后原地爆炸，半径 ${T.boom.r} 米，造成 ${T.boom.dmg} 倍${L}的伤害` + (T.boom.dot ? `，并使目标中毒：每秒损失 ${pc(T.boom.dot)} 生命上限，持续 ${T.boom.dotDur} 秒` : '') + '。']);
    if (T.split) out.push(['分裂', `死亡时分裂成 ${T.split.n} 只${nm(T.split.type)}。`]);
    if (T.heal) out.push(['治疗光环', `每 ${T.heal.every} 秒为 ${T.heal.r} 米内的同伴回复 ${pc(T.heal.pct)} 生命上限。`]);
    if (T.aura) out.push(['攻击光环', `${T.aura.r} 米内的同伴攻击提高 ${pc(T.aura.atk)}。`]);
    if (T.ward) out.push(['减伤光环', `${T.ward.r} 米内的同伴受到的伤害降低 ${pc(T.ward.red)}。`]);
    if (T.spawn) out.push(['召唤', `每 ${T.spawn.every} 秒召唤 ${T.spawn.n} 只${nm(T.spawn.type)}（自己召唤的最多 ${T.spawn.max} 只）。`]);
    if (T.onHit) {
      const H = T.onHit, parts = [];
      if (H.lifesteal) parts.push(`回复本次伤害 ${pc(H.lifesteal)} 的生命`);
      if (H.slow) parts.push(`目标移动速度降低 ${pc(H.slow)}，持续 ${H.slowDur || 2} 秒`);
      if (H.dot) parts.push(`目标中毒：每秒损失 ${pc(H.dot)} 生命上限，持续 ${H.dotDur || 4} 秒`);
      if (H.drain) parts.push(`吸走目标 ${H.drain} 点技力`);
      out.push(['命中特效', '命中时：' + parts.join('；') + '。']);
    }
    if (T.enrage) out.push(['残血狂暴', `生命低于 ${pc(T.enrage.hp)} 时攻击提高 ${pc(T.enrage.atk - 1)}。`]);
    if (T.pack) out.push(['成群出现', `每次出现 ${T.pack[1]} 只。`]);
    if (T.tier === 'boss') {
      out.push(['狂怒', '生命低于 50% 时攻击提高 25%、速度提高 20%。']);
      if (T.skill === 'summon') out.push(['召唤', `每 12 秒召唤 2 只${nm(T.add)}。`]);
      if (T.skill === 'curse') out.push(['熔火诅咒', '每 10 秒施放：使目标受到的伤害提高 15%，持续 6 秒（可用效果抵抗抵挡）。']);
    }
    return out;
  };

  // ---------------------------------------------------------------- 敌人
  // hp / atk 是「1 级普通敌人」的倍率；韧性为韧性上限；atk 是每次出手的倍率（乘以等级攻击）；
  // vw 是模型的大致半宽（含手臂、翅膀、披风），用来保证敌人整个身体都在镜头里；
  // mv 是移动速度（单位/秒，按速度属性缩放）；reach 是额外的停步距离（首领个子高，要站远一点才不会被镜头切掉）。
  // 精英和首领在上面的怪物区里已经定义好

  // ---------------------------------------------------------------- 装备（装备）
  // 部位与主词条复刻星铁：头部固定生命、手部固定攻击，躯干出双暴 / 治疗 / 效果命中，脚部出速度，
  // 位面球出属性伤害，连结绳出破韧增幅 / 能量恢复效率。主词条 0 级数值取星铁 5 星，+15 时为 4 倍。
  G.RELIC = {
    slots: [['head', '头盔'], ['hands', '护手'], ['body', '胸甲'], ['feet', '战靴'], ['sphere', '护符'], ['rope', '戒指']],
    rar: [
      { name: '普通', color: '#9aa0a6', max: 3, sub: 1, f: 0.45 },
      { name: '稀有', color: '#4f9bff', max: 6, sub: 2, f: 0.6 },
      { name: '史诗', color: '#b46bff', max: 9, sub: 3, f: 0.75 },
      { name: '传说', color: '#ffc94a', max: 12, sub: 4, f: 1 },
      { name: '神话', color: '#ff4d4d', max: 15, sub: 5, f: 1.25 },
    ],
    main: {
      head: [['hpFlat', 112.9]],
      hands: [['atkFlat', 56.4]],
      body: [['critRate', 0.081], ['critDmg', 0.162], ['heal', 0.069], ['ehr', 0.081], ['hpPct', 0.086], ['atkPct', 0.086], ['defPct', 0.108]],
      feet: [['spdFlat', 4.032], ['hpPct', 0.086], ['atkPct', 0.086], ['defPct', 0.108]],
      sphere: [['dmg_phys', 0.069], ['dmg_fire', 0.069], ['dmg_ice', 0.069], ['dmg_elec', 0.069], ['dmg_wind', 0.069], ['dmg_quant', 0.069], ['dmg_imag', 0.069], ['hpPct', 0.086], ['atkPct', 0.086], ['defPct', 0.108]],
      rope: [['breakEffect', 0.102], ['err', 0.034], ['hpPct', 0.086], ['atkPct', 0.086], ['defPct', 0.108]],
    },
    sub: { hpFlat: 42.34, atkFlat: 21.17, defFlat: 16.94, spdFlat: 2.0, critRate: 0.0324, critDmg: 0.0648, breakEffect: 0.0583, ehr: 0.0324, eres: 0.0324, hpPct: 0.0432, atkPct: 0.0432, defPct: 0.054 },
    sets: {
      thunder: { name: '雷鸣四重奏', kind: 'cavern', d2: '雷属性伤害提高 10%', d4: '施放法术后攻击力提高 20%，持续 3 秒', b2: { dmg_elec: 0.1 }, b4: { flag: 'thunder4' } },
      frost: { name: '霜猎', kind: 'cavern', d2: '冰属性伤害提高 10%', d4: '破韧增幅提高 20%；破韧敌人后暴击率提高 15%，持续 3 秒', b2: { dmg_ice: 0.1 }, b4: { breakEffect: 0.2, flag: 'frost4' } },
      ember: { name: '熔炉', kind: 'cavern', d2: '火属性伤害提高 10%', d4: '重击伤害提高 20%；施放重击后火属性伤害提高 10%，持续 3 秒', b2: { dmg_fire: 0.1 }, b4: { skillDmg: 0.2, flag: 'ember4' } },
      gale: { name: '疾风', kind: 'cavern', d2: '风属性伤害提高 10%', d4: '轻击伤害提高 20%', b2: { dmg_wind: 0.1 }, b4: { basicDmg: 0.2 } },
      brawler: { name: '角斗士', kind: 'cavern', d2: '攻击力提高 12%', d4: '速度提高 6，轻击伤害提高 12%', b2: { atkPct: 0.12 }, b4: { spdFlat: 6, basicDmg: 0.12 } },
      scholar: { name: '破阵', kind: 'cavern', d2: '破韧增幅提高 16%', d4: '破韧增幅再提高 16%，对破韧的敌人伤害提高 20%', b2: { breakEffect: 0.16 }, b4: { breakEffect: 0.16, vsStunned: 0.2 } },
      station: { name: '旅者营地', kind: 'planar', d2: '攻击力提高 12%；速度达到 120 时额外提高 12%', b2: { atkPct: 0.12 }, cond: { spd: 120, atkPct: 0.12 } },
      orbit: { name: '守夜人', kind: 'planar', d2: '破韧增幅提高 16%；速度达到 145 时额外提高 16%', b2: { breakEffect: 0.16 }, cond: { spd: 145, breakEffect: 0.16 } },
    },
  };

  // ---------------------------------------------------------------- 召唤、房间、奖励
  G.GACHA = { cost: 160, legend: 0.025, epic: 0.12, rare: 0.455, pity5: 50, guarantee4: 10 };

  G.ROOM = {
    battle: { name: '战斗', icon: '⚔', desc: '一队敌人。通关后开启宝箱。' },
    elite: { name: '精英', icon: '✦', desc: '有强敌坐镇。宝箱品质更高，并掉落装备。' },
    shop: { name: '商店', icon: '◈', desc: '用符石购买强化、药剂和装备。' },
    rest: { name: '休整', icon: '☾', desc: '回复生命，或静心冥想获得一个通用强化。' },
    event: { name: '事件', icon: '?', desc: '未知的遭遇。' },
    chest: { name: '宝箱', icon: '▣', desc: '直接获得一个高品质强化。' },
    boss: { name: '首领', icon: '☠', desc: '镇守这一幕的尽头。' },
  };

  G.EVENTS = [
    { id: 'gamble', name: '赌局', text: '一个蒙面人摆开三张牌：「押上三成气血，我给你一件好东西。」（全队生效）', options: [
      { id: 'pay', label: '押上 30% 当前生命', sub: '每人 40 符石 + 一次史诗以上的三选一' },
      { id: 'leave', label: '转身离开', sub: '什么也不发生' }] },
    { id: 'altar', name: '祭坛', text: '石台上刻着古老的献祭纹路，符石在凹槽里微微发亮。（全队生效）', options: [
      { id: 'pay', label: '献上 60 符石', sub: '全队回复 15% 生命 + 一次史诗以上的三选一' },
      { id: 'leave', label: '离开', sub: '什么也不发生' }] },
    { id: 'lost', name: '迷途', text: '岔路尽头是一片浓雾。往回走也许安全，也许更糟。（全队生效）', options: [
      { id: 'go', label: '走进雾里', sub: '一半机会：回复 30% 生命 + 50 符石；一半机会：失去 15% 生命 + 80 符石' },
      { id: 'wait', label: '原地等雾散', sub: '什么也不发生' }] },
    { id: 'smith', name: '铁匠', text: '一个矮壮的铁匠正在收拾工具：「装备拿来，我给你锤几下。」（全队生效）', options: [
      { id: 'go', label: '把装备递过去', sub: '随机强化队长的一件装备 3 次，每人再得 60 符石' },
      { id: 'leave', label: '不麻烦他了', sub: '什么也不发生' }] },
    { id: 'traveler', name: '旅人', text: '一位旅人向你道谢，留下了一袋魂石和一包杂物。（全队生效）', options: [
      { id: 'go', label: '收下', sub: '80 魂石 + 每人一次普通三选一' },
      { id: 'leave', label: '婉拒', sub: '什么也不发生' }] },
  ];
})(globalThis.G = globalThis.G || {});
