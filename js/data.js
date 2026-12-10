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
    DUMMY_MELEE_BONUS: 1.5,         // 近战打木桩的补偿倍率：近战要贴上去、还会被小可爱挡住，比远程吃亏
    MELEE_GUARD: 0.45,               // 近战角色常驻减伤的默认值：远程能风筝，近战只能站在怪堆里（还会被怪挡住走不出红圈）。角色可以在 basic.guard 里单独覆盖
    DUMMY_FRAG_EVERY: 6,              // 每打中多少次掉一片道具碎片
    DUMMY_FRAG_TIER1: 6, DUMMY_FRAG_TIER2: 14,      // 碎片达到多少，结算时给一次普通 / 精英品质的三选一
    DUMMY_BASE_SOUL: 20,              // 只要参加就有的保底符石
    DECOY_GOLD: 15, DECOY_HP: 0.02,   // 打中小可爱的惩罚：扣金币、扣生命上限的比例
    // 安全屋（每个房间之后都进）：常规商人必出；奇遇 NPC 每章固定出现 SAFE_NPC_PER_ACT 次
    SAFE_NPC_PER_ACT: 10,              // 每章奇遇 NPC 出现的次数（需求是 8–12 个，取 10）
    SAFE_NPC_MIX: [['black', 22], ['fortune', 4], ['healer', 26], ['smith', 22], ['lost', 21], ['gamble', 2], ['altar', 1], ['traveler', 2]],      // 奇遇 NPC 的种类和权重（直接送 / 换道具的只占 9%：每章约 0.9 次，免得道具来得太密）
    SAFE_HEAL: 0.35,                   // 医师：全队回复多少生命
    // 局内道具的投放（第十一版批 3）
    ITEM_STACK_MAX: 2,                 // 同一件遗物最多叠几层（数值叠加）
    PITY_ROOMS: 2,                     // 连续几间房没拿到强化道具，下一次进安全屋时商人白送一件
    REST_SOUL: 150,                    // 休整时冥想：每人捡到多少符石（第十一版起冥想不再直接给遗物，道具统一在安全屋买）
    // 安全屋的货架（所有人共享一份，买一件少一件）：强化道具至少 SHOP.count[0] 件、其中至少 univMin 件通用
    SHOP: {
      price: [[20, 30], [150, 250], [500, 800], [1500, 2500], [4000, 6000]],      // 普通 / 稀有 / 史诗 / 传说 / 神话 的价格区间
      actMul: 1.3, perPiece: 0.06,     // 每深入一幕 ×1.3；这个队员每多 1 件道具再涨 6%
      count: [5, 8], univMin: 2,        // 强化道具的件数区间 / 至少几件通用
      heal: [60, 140],                  // 生命恢复的价格区间（回复 35% 生命）
      gold: [120, 200], jade: [140, 220], exp: [100, 160], expChance: 0.35,      // 局外货币：花符石换金币 / 魂石 / 经验
      gear: [[120, 180], [400, 600], [1200, 1800], [3000, 4200]],      // 局外装备：按品质
      healChance: 0.6, goldChance: 0.5, jadeChance: 0.35, gearChance: 0.4, reroll: 60,
    },      // 常规商人定价：第 1/2/3 件是 base × (1 + step × 序号)；这个队员每多 1 件道具再涨 perPiece；每深入一幕 ×actMul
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
    // 第十一版战斗房：小怪 + 精英（10:1）逐波刷；刷完倒计时 → 缩圈 → 逃生门；击杀掉钱袋
    // 队友的决策层（js/ai.js）：四个候选（逃生 / 捡钱 / 打架 / 跟队）各打一分，挑最高的执行
    AI: {
      ARB: 0.5,                       // 多久重新仲裁一次（秒）
      STICK: 0.06,                    // 当前策略的粘性：上下浮动不跨档就不换，避免来回横跳
      NEAR_R: 7,                      // 「身边」的半径（米）：精英算 3 只小怪，首领算 6 只
      NEAR_CROWD: 4,                  // 身边折算后超过这么多只，就算被围
      EDGE_DANGER: 2, EDGE_LOOT: 3,   // 离阴影不到几米算贴脸（逃生）；不到几米就别贪钱袋
      HP_PANIC: 0.45, HP_LOW: 0.35,   // 生命低于这个比例就逃 / 打架降分
      TCLOSE_DANGER: 6,               // 圈还剩几秒收到底就开始撤
      LOOT_R: 14,                     // 钱袋打分的作用半径（米）
      FOLLOW_D: 5,                    // 队友离队长超过几米就往回靠
      EMPTY_ESCAPE: 0.7,              // 场上清空、门开着时的逃生分
    },
    // 事件房的玩法分布：木桩试炼 / 陷阱躲避 / 解密（奇遇 NPC 在安全屋里，不占事件房）
    EVENT_MIX: [['dummy', 25], ['trap', 40], ['puzzle', 35]],
    // 陷阱躲避（js/traps.js）：活满 TRAP_TIME 秒碎片最多，中途出局的拿得少
    TRAP_TIME: 40, TRAP_INV: 0.9, TRAP_SLOW_T: 1.5, TRAP_KNOCK: 2.2,      // 碰到机关后的无敌时间 / 减速时间 / 弹开距离
    TRAP_SOUL: 2, TRAP_BASE_SOUL: 20, TRAP_SOUL_LOSS: 0.1, TRAP_REVIVE: 0.25,      // 每秒攒的符石 / 保底 / 被打一次扣掉已攒的几成 / 出局后起身的生命比例
    TRAP_FRAG_EVERY: 5, TRAP_FRAG_TIER1: 5, TRAP_FRAG_TIER2: 8, TRAP_CLEAN_HITS: 1,      // 每活 5 秒 1 片碎片；5 片普通三选一；8 片（活满）且挨打不超过 1 次才有精英三选一
    TRAP_AI_REACT: 0.3, TRAP_AI_LAPSE: 0.05, TRAP_AI_LAPSE_T: 0.8,      // 两次判断的间隔 / 每次判断有多大概率走神 / 走神多久                                                   // AI 队友两次判断之间的间隔（秒）：不是每帧都反应得过来
    TRAP_FOG_DPS: 0.06,                                                    // 毒雾：每秒掉 6% 生命上限
    TRAP_DMG: { pendulum: 0.12, belt: 0.12, spinner: 0.08, boulder: 0.16, laser: 0.14 },      // 各种机关一下打掉多少生命上限
    // 解密（js/puzzles.js）：45 秒内尽量解，每人按自己的完成度结算
    PUZ_TIME: 45, PUZ_SOUL: 100, PUZ_BASE_SOUL: 20, PUZ_FRAG_MAX: 8, PUZ_FRAG_TIER1: 4, PUZ_FRAG_TIER2: 8,      // 满完成度 100 符石 + 8 片碎片；4 片普通三选一，8 片（解完）精英三选一
    PUZ_TIME_BONUS: 0.5,           // 解密：每提前 1% 的时间解完，奖励多 0.5%（0 秒解完 = 1.5 倍）
    PUZ_PEN: { runes: 5, sokoban: 5, pairs: 3, mirror: 2, lamps: 4 },      // 各种失误扣多少符石
    MOB_HP: 0.15, MOB_ATK: 0.55,    // 小怪生命 / 攻击倍率（数量是旧版的 5 倍以上：单只必须很脆、打人也不疼，否则一百只围上来谁都得死）
    ELITE_HP: 1.0, ELITE_ATK: 0.9, ELITE_SC: 1.25,       // 高强度变体被当成精英时的生命 / 攻击 / 体型加成
    ELITE_BASE_HP: 0.6,             // 石像巨像这类「天生精英」的生命倍率（房间里精英多了，单只不能像以前那么厚）
    WAVES: 5, WAVE_INTERVAL: 0.3, WAVE_MAX_T: 12, WAVE_REMAIN: 0.3,      // 每间房最多几波；波内刷怪间隔；上一波刷完最多等多久；上一波剩多少就刷下一波
    RING_COUNT: 3,                  // 所有波次刷完后的倒计时（秒）
    RING_TIME: 40, RING_TIME_BOSS: 140, RING_END: 3.5, RING_END_BOSS: 8,     // 缩圈时长 / 最终半径（首领房更慢、收得更小）
    RING_DPS: 0.10, RING_TICK: 0.5, // 深渊阴影：每秒掉 10% 生命上限，每 0.5 秒结算一次
    BOSS_HP: [1.3, 0.8, 0.8],       // 三幕首领的生命倍率（首领房是限时缩圈的攻防战：第一幕太脆、还没缩圈就倒了，所以加厚一点）
    BOSS_MOD_GAP: 1.25,            // 首领模组的间隔倍率（>1 = 放得慢一点）
    PORTAL_R: 1.6,                  // 逃生门半径：所有存活队员都站进来，这一关就结束
    BAG: { mob: [1, 2, 6], elite: [5, 15, 45], boss: [70, 240, 620], chance: 0.45, pick: 1.5, leaderFirst: 6 },      // 钱袋：第一幕只够买普通档，第二幕几百，第三幕上千      // 钱袋：三幕里每只怪掉的符石 / 小怪掉落概率 / 拾取半径 / 队长离钱袋这么近时队友不捡（留给队长）
    TEAM_ROOM: 0.2,                // 队伍每多一个人，战斗房的怪物数量增加多少（按单人数量算，最多 100 只）
    ROOM: {
      battle: { base: 20, perLayer: 2.5, perAct: 10, max: 100, maxElites: 10, interval: 0.3, cap: 50 },
      elite: { mobShare: 0.5, eliteShare: 0.2 },       // 精英房：一半小怪，精英占 20%（最多 10 只）
      boss: { addsEvery: 12, adds: 2, waves: 3 },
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
  const pctOf = x => Math.round(x * 100);                 // 0.6 → 60，写提示文案用
  // 近战常驻减伤：远程能风筝，近战只能站在怪堆里（还会被怪挡住走不出红圈），所以按角色各补一档
  const GUARD = { jin: 0.5, lan: 0.45 };

  // 轻击的 every 是出手间隔（近战至少 1 秒、远程至少 0.4 秒）。pace = 放慢前的间隔 ÷ 现在的间隔：
  // 按「次」结算的东西靠它折算——触发次数乘 pace（每 N 击变成每 N×pace 击），幅度除以 pace（回能、治疗、削韧、概率）。
  // 这样每秒的回能 / 治疗 / 削韧 / 触发次数都和放慢之前一样，只是出手次数变少、每一下变重。
  // 放慢前的间隔按 60 帧取整算：0.09 秒实际是 6 帧 = 0.1 秒，0.42 秒是 26 帧 = 0.433 秒，
  // 再按实测校一遍：出手变重以后一锤清空一片、下一击容易落空，木桩和刷怪两种场景的输出会差一成以上，
  // 所以 pace 不是纯按间隔算出来的：先按间隔配平，再按整局模拟的通关率往回校一档（岚和烬偏强、艾琳偏弱）。
  const CHARS = G.CHARS = {
    erin: {
      id: 'erin', name: '艾琳', title: '唤雷者', el: 'elec', starter: true,
      desc: '弹射与连锁并重的雷系术士，擅长同时压制一整群敌人。',
      base: { hp: 320, atk: 115, def: 80, spd: 105 }, grow: { hp: 40, atk: 12.5, def: 6.5 }, energyMax: 130,
      basic: { name: '雷弹', mult: 4.0, tough: 3.2, every: 0.4, pace: 0.62, energy: 1.61 },
      skill: { name: '蓄雷枪', mult: [1.5, 3.2], tough: [6, 14], energy: 6 },
      skills: {
        q: { name: '雷环', fx: 'sweep', mult: 2.6, tough: 10, cd: 6, range: 11, half: 0.95, knock: 8, cc: { type: 'stun', chance: 0.25, dur: 1 }, tip: '横扫身前 11 米并击退，25% 基础概率眩晕' },
        w: { name: '电网', fx: 'nova', mult: 1.5, tough: 8, cd: 14, radius: 10, cc: { type: 'stun', chance: 0.6, dur: 1.2 }, tip: '电击周围 10 米，60% 基础概率眩晕' },
        e: { name: '连锁闪电', fx: 'chain', mult: 2.2, tough: 6, cd: 9, cast: 14, jumps: 8, falloff: 0.88, radius: 8, dot: 0.5, tip: '从准星目标（没压着就沿准星方向）起弹射 8 次，50% 基础概率触电' },
      },
      ult: { name: '天雷', fx: 'meteor', mult: 6.5, tough: 30, cast: 16, radius: 7, delay: 0.6, tip: '落雷轰击准星位置' },
      talents: [
        T('静电', '轻击命中时 {v}% 基础概率使目标触电', 9, (m, r) => { m.basicDot += 0.09 * r; }),      // 出手放慢后按节奏折算（原 15%）
        T('过载', '连锁闪电弹射次数 +{v}', 1, (m, r) => { m.eJumps += r; }),
        T('蓄势', '重击蓄力速度提高 {v}%', 15, (m, r) => { m.skillCharge += 0.15 * r; }),
        T('雷暴', '破韧增幅提高 {v}%', 12, (m, r) => { m.breakEffect += 0.12 * r; }),
      ],
      eidolons: [
        E('起手式', '开战时自带 60 点能量和 3 点技力', m => { m.startEnergy += 60; m.startSP += 3; }),
        E('感电', '连锁闪电每弹到一个敌人，该敌人 5 秒内受到的伤害提高 4%，最多叠加 6 层', m => { m.chainVuln += 0.04; }),
        E('过载', '轻击每命中 6 次，自动触发一次连锁闪电（不进入冷却）', m => { m.autoChain += 6; }),      // 出手放慢后按节奏折算（原 10 次）
        E('雷云', '施放奥义后，所有法术冷却缩短 50%', m => { m.ultCdCut += 0.5; }),
        E('共鸣', '法术命中被眩晕或冻结的敌人时，该法术冷却缩短 0.3 秒', m => { m.cdOnStunHit += 0.3; }),
        E('万雷', '奥义能量上限降低 40%；施放奥义后 6 秒内，法术冷却流逝速度翻倍', m => { m.ultEnergy += 0.4 * CHARS.erin.energyMax; m.cdHaste += 1; }),
      ],
    },

    rin: {
      id: 'rin', name: '凛', title: '霜猎手', el: 'ice',
      desc: '边奶边输出：持续输出的同时治疗队友，队友越危险她越强。',
      base: { hp: 300, atk: 120, def: 72, spd: 108 }, grow: { hp: 38, atk: 13, def: 6 }, energyMax: 120,
      basic: { name: '冰晶霰弹', kind: 'bolt', mult: 1.92, tough: 4.8, every: 0.4, pace: 0.417, energy: 2.4, slow: 0.2, heal: 0.00048,
        tip: '远程子弹。每次命中为自己和生命最低的队友各回复 0.05% 生命上限' },
      skill: { name: '寒霜锁链', kind: 'link', mult: [1.6, 3.2], tough: [6, 14], energy: 6, jumps: 4, falloff: 0.85, radius: 7, shield: 0.001,
        tip: '链式冰枪：命中第一个敌人后沿敌群传导 4 次，每次传导为生命最低的队友加 0.1% 生命上限的护盾' },
      skills: {
        q: { name: '冰愈之环', fx: 'healring', mult: 0, tough: 0, cd: 16, cast: 14, area: 6, dur: 5, heal: 0.003, slow: 0.4, tip: '在准星处放一个半径 6 米的冰环 5 秒：环内队友每秒回复 0.3% 生命上限，环内敌人减速 40%' },
        w: { name: '霜华护盾', fx: 'shield', mult: 0, tough: 0, cd: 12, cast: 14, dur: 6, absorb: 0.15, dmg: 0.15, tip: '给生命最低的队友（没有就自己）套 6 秒护盾，护盾量相当于其 15% 生命上限；护盾期间该队友造成的伤害提高 15%' },
        e: { name: '冰棱雨', fx: 'volley', mult: 0.9, tough: 3, cd: 9, count: 12, cast: 14, area: 6, radius: 1.6, heal: 0.0005, tip: '在准星处降下 12 根冰锥，每根命中时为范围内血量最低的队友回复 0.05% 生命上限' },
      },
      ult: { name: '极寒圣域', fx: 'sanctum', mult: 2.5, tough: 20, cast: 16, radius: 6, freeze: 1.5, heal: 0.035, field: 6, fieldHeal: 0.003, tip: '以自己为中心冻结 6 米内的敌人 1.5 秒（想冻住怪就得贴上去），全队回复 3.5% 生命上限，并在脚下留下 6 秒治疗领域（每秒 0.3%）' },
      talents: [
        T('寒霜', '对被冻结或眩晕的敌人伤害提高 {v}%', 12, (m, r) => { m.vsStunned += 0.12 * r; }),
        T('愈疗', '治疗量提高 {v}%', 15, (m, r) => { m.heal += 0.15 * r; }),
        T('永冻', '冻结与眩晕时长提高 {v}%', 15, (m, r) => { m.freezeDur += 0.15 * r; }),
        T('冰心', '暴击率提高 {v}%', 6, (m, r) => { m.critRate += 0.06 * r; }),
      ],
      eidolons: [
        E('霜甲', '开战时获得相当于 30% 生命上限的护盾，护盾优先抵挡伤害', m => { m.startShield += 0.3; }),
        E('寒潮', '被冻结或眩晕的敌人被击杀时，冻结扩散到周围 4 米内的敌人（1.5 秒）', m => { m.freezeSpread += 1; }),
        E('溢流', '治疗溢出时，溢出量的 100% 变成护盾', m => { m.healOverflow += 1; }),
        E('极寒', '冻结与眩晕时长提高 50%，冰愈之环冷却缩短 30%', m => { m.freezeDur += 0.5; m.qCd += 0.3; }),
        E('冰爆', '敌人从冻结或眩晕中醒来时，受到一次 300% 攻击力的冰属性伤害', m => { m.shatterOnWake += 3; }),
        E('绝对零度', '奥义能量上限降低 30%；极寒圣域的冻结范围翻倍', m => { m.ultEnergy += 0.3 * CHARS.rin.energyMax; m.ultRadius += 1; }),
      ],
    },

    jin: {
      id: 'jin', name: '烬', title: '熔火匠', el: 'fire',
      desc: '近战肉搏：贴上去叠灼烧，靠护盾和吸血站住，再一锤砸穿怪群。',
      base: { hp: 400, atk: 108, def: 98, spd: 98 }, grow: { hp: 50, atk: 11.6, def: 7.8 }, energyMax: 140,
      basic: { name: '熔锤连击', kind: 'melee', range: 2.6, half: 0.85, mult: 3.7, tough: 5.9, every: 1.0, pace: 0.514, energy: 1.95, nth: 3, nthMult: 2.6, nthRange: 3.4, nthDot: 1, nthKnock: 2, guard: GUARD.jin,
        tip: '近战挥击：打身前扇形，不发射子弹。每第 3 击是重锤：范围更大、必定灼烧并击退。近战角色常驻 ' + pctOf(GUARD.jin) + '% 减伤' },
      skill: { name: '裂地锤', kind: 'slam', mult: [3.0, 5.5], tough: [8, 18], energy: 6, r0: 2.2, r1: 3.6, reach: 6, cc: { type: 'stun', chance: 1, dur: 1 }, knock: 2.5,
        tip: '蓄力时预览一个圆：蓄得越久落点越远、范围越大。松开砸地，眩晕并击退' },
      skills: {
        q: { name: '熔火护体', fx: 'buff', mult: 0, tough: 0, cd: 14, dur: 6, shield: 0.25, guard: 0.25, healOnHit: 0.012, dot: 1, tip: '自身增益：获得 25% 生命上限的护盾和 25% 减伤，持续 6 秒；期间近战命中回复生命并叠灼烧' },
        w: { name: '余烬旋风', fx: 'spin', mult: 0.55, tough: 2, cd: 10, dur: 1.2, radius: 3.6, tick: 0.2, knock: 1, dot: 0.5, tip: '贴身旋转 1.2 秒：每 0.2 秒对周围造成伤害并击退，期间可以走动' },
        e: { name: '熔核牵引', fx: 'pull', mult: 0.8, tough: 4, cd: 11, radius: 9, detonate: 1, tip: '把 9 米内的敌人拉到自己身前，并立刻让它们身上的灼烧结算一次' },
      },
      ult: { name: '陨星锻锤', fx: 'slam', mult: 7, tough: 32, cast: 8, radius: 5, delay: 0.5, field: 5, fieldMult: 0.4, dot: 1, tip: '跃起砸向准星（只能砸到 8 米内），留下 5 秒熔岩地带' },
      talents: [
        T('锻打', '重锤（每第 3 击）的伤害提高 {v}%', 25, (m, r) => { m.nthMult += 0.25 * r; }),
        T('熔甲', '熔火护体的护盾量提高 {v}%', 8, (m, r) => { m.qShield += 0.08 * r; }),
        T('引燃', '持续伤害提高 {v}%', 18, (m, r) => { m.dotDmg += 0.18 * r; }),
        T('余烬', '击杀敌人时引发爆炸，对周围造成攻击力 {v}% 的伤害', 60, (m, r) => { m.killExplode += 0.6 * r; }),
      ],
      eidolons: [
        E('锻炉', '开战时自带 40 点能量和 3 点技力', m => { m.startEnergy += 40; m.startSP += 3; }),
        E('灼甲', '敌人身上每层灼烧为烬提供 2% 生命上限的护盾（最多 10 层）', m => { m.dotShield += 0.02; }),
        E('连锤', '重锤不再需要第 3 击：每第 2 击就是重锤', m => { m.nthEvery = 2; }),
        E('熔火之心', '熔火护体期间，每次命中额外回复 2% 生命上限', m => { m.qHeal += 0.01; }),      // 出手放慢后按节奏折算（原 1%）
        E('薪火', '击杀被灼烧的敌人时，回复 4% 生命并获得 1 点技力', m => { m.healOnKill += 0.04; m.killSP += 1; }),
        E('焚世', '奥义能量上限降低 40%；陨星锻锤的熔岩地带持续时间 +5 秒', m => { m.ultEnergy += 0.4 * CHARS.jin.energyMax; m.ultFieldDur += 5; }),
      ],
    },

    lan: {
      id: 'lan', name: '岚', title: '游侠', el: 'wind',
      desc: '近战刺客：标记目标、影袭到背后连刺，引爆风化后一击收割。',
      base: { hp: 390, atk: 110, def: 96, spd: 115 }, grow: { hp: 50, atk: 11.8, def: 7.8 }, energyMax: 110,
      basic: { name: '双刃连刺', kind: 'melee', range: 2.3, half: 0.9, mult: 5.4, tough: 11.5, every: 1.0, pace: 0.13, energy: 7.7, back: 1, nth: 4, nthDot: 1, nthCrit: 1, heal: 0.0192, guard: GUARD.lan,
        tip: '极短距离的近战连刺，每次命中回复 1.9% 生命上限。近战角色常驻 ' + pctOf(GUARD.lan) + '% 减伤。从目标背后命中必定暴击；每第 4 击必定暴击' },
      skill: { name: '影袭', kind: 'blink', mult: [2.2, 3.4], tough: [5, 10], energy: 5, reach: 7, stacks: 2, guard: 0.4, guardDur: 2,
        tip: '位移技：瞬移到准星所指敌人的背后（最远 7 米），落地一击并叠 2 层风化；落地后 2 秒内受到的伤害降低 40%' },
      skills: {
        q: { name: '风痕标记', fx: 'mark', mult: 0, tough: 0, cd: 12, cast: 14, area: 5, dur: 6, vuln: 0.25, tip: '标记准星半径 5 米内的敌人 6 秒：被标记的敌人受到的伤害提高 25%' },
        w: { name: '疾风步', fx: 'dash', mult: 0, tough: 0, cd: 8, dist: 4.5, dur: 3, haste: 0.6, guard: 0.35, tip: '朝移动方向（没按方向就朝准星）冲刺 4.5 米，之后 3 秒内攻速 +60%、必定暴击、受到的伤害降低 35%' },
        e: { name: '千刃乱舞', fx: 'flurry', mult: 0.5, tough: 2, cd: 11, radius: 3, hits: 6, gap: 0.25, detonate: 1, tip: '自身周围 3 米内连斩 6 次，最后一击引爆目标身上的风化' },
      },
      ult: { name: '风暴收割', fx: 'reap', mult: 3.2, tough: 10, cast: 16, max: 8, tip: '对所有被标记的敌人各瞬移斩击一次（最多 8 个），每击杀一个刷新 Q 和 E' },
      talents: [
        T('疾风', '速度提高 {v}', 4, (m, r) => { m.spdFlat += 4 * r; }),
        T('背刺', '背击的暴击伤害提高 {v}%', 30, (m, r) => { m.backCrit += 0.3 * r; }),
        T('裂风', '风化层数上限提高 {v}', 1, (m, r) => { m.dotStacks += r; }),
        T('追猎', '对破韧（眩晕中）的敌人伤害提高 {v}%', 12, (m, r) => { m.vsStunned += 0.12 * r; }),
      ],
      eidolons: [
        E('追风', '疾风步冷却缩短 30%', m => { m.wCd += 0.3; }),
        E('回流', '击破敌人后，所有法术冷却缩短 3 秒', m => { m.cdCutOnBreak += 3; }),
        E('裂空', '风化层数上限提高 3；风化每层使目标移动速度降低 5%', m => { m.dotStacks += 3; m.dotSlow += 0.05; }),
        E('残影', '影袭落地后 2 秒内必定暴击', m => { m.blinkCrit += 2; }),
        E('千刃', '千刃乱舞的斩击次数 +3', m => { m.eCount += 3; }),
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
      R('rin_lmb', 'lmb', '霜华回响', '轻击的治疗量提高 100%，溢出部分转化为护盾', m => { m.lmbHeal += 1; m.healOverflow += 1; }),
      R('rin_rmb', 'rmb', '冰封链接', '寒霜锁链的传导次数 +3；每次传导为生命最低的队友净化持续伤害', m => { m.linkJumps += 3; m.linkCleanse += 1; }),
      R('rin_q', 'q', '极寒愈域', '冰愈之环的范围扩大 30%、持续时间 +2 秒；环内的敌人每跳 20% 基础概率被冻结', m => { m.qRange += 0.3; m.qDur += 2; m.qFreeze += 0.2; }),
      R('rin_w', 'w', '永冻护甲', '霜华护盾的吸收量提高 50%；护盾破裂时冻结周围 4 米内的敌人 1.5 秒', m => { m.shieldAbs += 0.5; m.shieldBreak += 1.5; }),
      R('rin_e', 'e', '暴雪疗愈', '冰棱雨每根冰锥的治疗量提高 100%，并为范围内队友净化持续伤害', m => { m.eHeal += 1; m.eCleanse += 1; }),
      R('rin_r', 'r', '绝对零度', '极寒圣域的冻结时间 +2 秒，全队回复量 +15%', m => { m.sanctumFreeze += 2; m.sanctumHeal += 0.15; }),
    ],
    jin: [
      R('jin_lmb', 'lmb', '锻锤余震', '重锤砸地留下 2 秒熔岩，范围内的敌人每秒受到 60% 攻击力的伤害并灼烧', m => { m.nthLava += 2; m.nthLavaMult += 0.6; }),
      R('jin_rmb', 'rmb', '裂地余波', '裂地锤砸地后向四周扩散 3 道冲击波，每道造成 40% 攻击力的伤害', m => { m.slamWave += 3; m.slamWaveMult += 0.4; }),
      R('jin_q', 'q', '不灭熔炉', '熔火护体持续时间 +3 秒、护盾量 +15%；期间每次被击中反弹 1 层灼烧', m => { m.qDur += 3; m.qShield += 0.15; m.qThorns += 1; }),
      R('jin_w', 'w', '旋风余烬', '余烬旋风持续时间 +0.8 秒，每一击必定叠 1 层灼烧', m => { m.spinDur += 0.8; m.spinDot += 1; }),
      R('jin_e', 'e', '熔核坍缩', '熔核牵引的范围 +3 米，被拉过来的敌人眩晕 1 秒', m => { m.pullRange += 3; m.pullStun += 1; }),
      R('jin_r', 'r', '陨星余温', '陨星锻锤的熔岩地带持续时间 +4 秒，范围内的队友获得 15% 减伤', m => { m.ultFieldDur += 4; m.ultFieldGuard += 0.15; }),
    ],
    lan: [
      R('lan_lmb', 'lmb', '背刺本能', '背击的暴击伤害提高 60%；每第 4 击回复 0.5 点技力', m => { m.backCrit += 0.6; m.nthSp += 0.5; }),
      R('lan_rmb', 'rmb', '连环影袭', '影袭不再消耗技力，但伤害降低 30%；击杀后立即可以再次影袭', m => { m.blinkFree += 1; m.rmbDmg -= 0.3; m.blinkReset += 1; }),
      R('lan_q', 'q', '猎杀印记', '被标记的敌人受到的伤害由 25% 提高到 45%，标记持续时间 +3 秒', m => { m.markVuln += 0.2; m.markDur += 3; }),
      R('lan_w', 'w', '残影', '疾风步在起点留下残影，1 秒后爆炸并标记周围 4 米内的敌人', m => { m.dashEcho += 1; }),
      R('lan_e', 'e', '千刃回旋', '千刃乱舞最后一击引爆风化时，结算次数翻倍', m => { m.flurryDetMul += 1; }),
      R('lan_r', 'r', '风暴之眼', '风暴收割每击杀一个敌人，全队获得 2 点技力', m => { m.reapSp += 2; }),
    ],
  };
  // 通用圣物：强度略低于专属，但人人可用（需要你有对应的技能才生效）
  G.RELICS_UNIVERSAL = [
    R('u_twin', null, '双生', '每个法术有 25% 概率额外施放一次', m => { m.castDouble += 0.25; }),
    R('u_flow', null, '回流', '施放奥义后，所有法术冷却立即刷新', m => { m.ultRefresh += 1; }),
    R('u_after', null, '余晖', '重击命中后 3 秒内，轻击伤害提高 60%', m => { m.rmbToLmb += 0.6; }),
    R('u_echo', null, '回响', '轻击每命中 12 次，所有法术冷却缩短 1 秒（出手慢的角色按节奏折算次数）', m => { m.lmbCdr += 1; }),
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
    R('u_x_unstable', null, '异变·不稳', '轻击每次额外射出 2 发（近战角色改为挥砍范围扩大）；但有 12% 概率哑火（这一发打空）', m => { m.lmbFan += 2; m.lmbFizzle += 0.12; }),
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
    { k: 'fx', n: '精通', b: 0.2, f: (v, s, k) => s === 'r' ? `奥义的控制与异常概率提高 ${pct(v)}%` : s === 'lmb' ? `附加异常的概率提高 ${pct(Math.min(1, v / k))}%` : s === 'rmb' ? `附加异常的概率提高 ${pct(v)}%` : `控制与异常的概率和时长提高 ${pct(v)}%`, a: (m, s, v, k) => { if (s === 'r') m.ultFx += v; else m[s + 'Fx'] += s === 'lmb' ? Math.min(1, v / k) : v; } },      // 轻击按节奏折算
    { k: 'energy', n: '回能', b: 0.5, f: (v, s) => s === 'r' ? `施放奥义后返还 ${Math.round(v * 24)} 点能量` : `每次命中回复 ${cnt(v)} 点能量`, a: (m, s, v) => { if (s === 'r') m.ultRefund += Math.round(v * 24); else m[s + 'Energy'] += cnt(v); } },
    { k: 'twin', n: '双生', b: 0.06, f: (v, s, k) => s === 'r' ? `有 ${pct(v)}% 概率不消耗能量再放一次奥义` : `有 ${pct(s === 'lmb' ? Math.min(0.75, v / k) : v)}% 概率额外触发一次`, a: (m, s, v, k) => { if (s === 'r') m.ultTwin += v; else m[s + 'Twin'] += s === 'lmb' ? Math.min(0.75, v / k) : v; } },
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
    { k: 'mdmg', n: '锋锐', pos: (v, s, n) => `「${n}」伤害提高 ${pct(v)}%`, neg: (v, s, n, k) => `每次${s === 'lmb' ? '射击' : '施放'}损失 ${pct(v * (s === 'lmb' ? 0.012 / k : 0.04), 1)}% 生命上限`,
      a: (m, s, v, k) => { if (s === 'r') m.ultMult += v; else m[s + 'Dmg'] += v; m[s + 'HpCost'] += s === 'lmb' ? v * 0.04 / k : v * 0.04; } },
    { k: 'mcd', n: '急速', pos: (v, s, n) => `「${n}」冷却缩短 ${pct(v)}%`, neg: (v, s, n) => `「${n}」伤害降低 10%`,
      a: (m, s, v) => { if (s === 'r') { m.ultCost += v; m.ultMult -= 0.1; } else { m[s + 'Cd'] += v; m[s + 'Dmg'] -= 0.1; } } },
    { k: 'mrange', n: '广域', pos: (v, s, n) => s === 'lmb' ? `「${n}」射程提高 ${pct(v)}%` : `「${n}」范围扩大 ${pct(v)}%`, neg: (v, s, n) => s === 'r' ? '奥义能量上限提高 8%' : `「${n}」冷却延长 12%`,
      a: (m, s, v) => { if (s === 'lmb') m.lmbRange += v; else if (s === 'r') { m.ultRadius += v; m.ultCost -= 0.08; } else { m[s + 'Range'] += v; m[s + 'Cd'] -= 0.12; } } },
    { k: 'mtwin', n: '双生', pos: (v, s, n, k) => `「${n}」有 ${pct(s === 'lmb' ? Math.min(0.75, v / k) : v)}% 概率额外触发一次`, neg: (v, s, n, k) => `每次${s === 'lmb' ? '射击' : '施放'}损失 ${s === 'lmb' ? Math.round(0.45 / k * 10) / 10 : '1.5'}% 生命上限`,
      a: (m, s, v, k) => { if (s === 'r') m.ultTwin += v; else m[s + 'Twin'] += s === 'lmb' ? Math.min(0.75, v / k) : v; m[s + 'HpCost'] += s === 'lmb' ? 0.015 / k : 0.015; } },
    { k: 'mcount', n: '增殖', pos: (v, s) => ({ lmb: `每次额外射出 ${cnt(v)} 支`, rmb: `蓄满时额外发射 ${cnt(v)} 道`, q: `额外命中 ${cnt(v)} 次`, w: `额外触发 ${cnt(v)} 次`, e: `数量增加 ${cnt(v)}`, r: `奥义额外落下 ${cnt(v)} 道` })[s], neg: (v, s, n) => `「${n}」伤害降低 10%`,
      a: (m, s, v) => { if (s === 'r') { m.ultMulti += cnt(v); m.ultMult -= 0.1; } else { m[s + 'Count'] += cnt(v); m[s + 'Dmg'] -= 0.1; } } },
    { k: 'menergy', n: '回能', pos: (v, s, n) => s === 'r' ? `施放「${n}」后返还 ${cnt(v)} 点能量` : `「${n}」每次命中回复 ${cnt(v)} 点能量`, neg: () => '奥义能量上限提高 10%',
      a: (m, s, v) => { if (s === 'r') m.ultRefund += cnt(v); else m[s + 'Energy'] += cnt(v); m.energyMaxPct += 0.1; } },
  ];
  /** 某个角色能在黑市买到的异变遗物：每个角色 12 种（5 个技能 + 奥义的「锋锐」，再加 6 种其他原型）。 */
  G.mutItemsFor = function (charId) {
    const pace = CHARS[charId].basic.pace || 1, out = [], pairs = [['lmb', 'mdmg'], ['rmb', 'mdmg'], ['q', 'mdmg'], ['w', 'mdmg'], ['e', 'mdmg'], ['r', 'mdmg'], ['lmb', 'mcount'], ['rmb', 'mcd'], ['q', 'mrange'], ['w', 'mtwin'], ['e', 'menergy'], ['r', 'mcd']];
    for (const [slot, k] of pairs) {
      const A = MUT_ARCH.find(x => x.k === k), K = G.skillOf(charId, slot), b = MUT_BASE[k];
      out.push({ id: charId + '_' + slot + '_' + k, slot, mut: true, name: '异变·' + K.name + '·' + A.n, desc: rar => A.pos(b * G.ITEM_TIERS[rar].v, slot, K.name, pace) + '；但' + A.neg(b * G.ITEM_TIERS[rar].v, slot, K.name, pace), apply: (m, rar) => A.a(m, slot, b * G.ITEM_TIERS[rar].v, pace) });
    }
    return out;
  };
  /** 某个角色能在黑市买到的异变圣物：10 种通用异变圣物里还没拿过的。 */
  G.mutRelicsFor = function (charId, owned) { return G.MUT_RELICS.filter(r => !(owned || []).includes(r.id)); };
  // 角色专属的遗物原型：通用十种是「伤害 / 冷却 / 范围」这套，对近战和奶妈来说常常是白板，所以每个套路另配四种。
  // 写法：[槽位, 原型键, 名字, 基础值, 说明, 作用]。数值 = 基础值 × 品质倍率。
  const EXTRA = {
    jin: [
      ['lmb', 'forge', '锻锤', 0.25, v => '重锤（每第 3 击）的伤害提高 ' + pct(v) + '%', (m, v) => { m.nthMult += v; }],
      ['rmb', 'quake', '震地', 0.12, v => '裂地锤的范围扩大 ' + pct(v) + '%', (m, v) => { m.rmbRange += v; }],
      ['q', 'bulwark', '坚壁', 0.08, v => '熔火护体的护盾量提高 ' + pct(v) + '%', (m, v) => { m.qShield += v; }],
      ['e', 'grasp', '牵引', 0.6, v => '熔核牵引的范围扩大 ' + (Math.round(v * 10) / 10) + ' 米', (m, v) => { m.pullRange += v; }],
    ],
    lan: [
      ['lmb', 'backstab', '背刺', 0.25, v => '背击的暴击伤害提高 ' + pct(v) + '%', (m, v) => { m.backCrit += v; }],
      ['rmb', 'shadow', '影步', 0.12, v => '影袭的位移距离提高 ' + pct(v) + '%', (m, v) => { m.rmbRange += v; }],
      ['q', 'huntmark', '猎印', 0.05, v => '风痕标记的易伤提高 ' + pct(v) + ' 个百分点', (m, v) => { m.markVuln += v; }],
      ['w', 'swift', '迅影', 0.08, v => '疾风步的冷却缩短 ' + pct(v) + '%', (m, v) => { m.wCd += v; }],
    ],
    rin: [
      ['lmb', 'mend', '愈疗', 0.3, v => '轻击的治疗量提高 ' + pct(v) + '%', (m, v) => { m.lmbHeal += v; }],
      ['rmb', 'link', '链接', 0.5, v => '寒霜锁链的传导次数 +' + cnt(v), (m, v) => { m.linkJumps += cnt(v); }],
      ['w', 'ward', '霜护', 0.2, v => '霜华护盾的吸收量提高 ' + pct(v) + '%', (m, v) => { m.shieldAbs += v; }],
      ['r', 'sanctum', '圣域', 0.06, v => '极寒圣域的全队回复量提高 ' + pct(v) + ' 个百分点', (m, v) => { m.sanctumHeal += v; }],
    ],
  };
  // 多词条遗物用的组合和打折（见 G.itemsFor 末尾）：
  // 单条 100%，两条各 50%（合计 100%），三条各 34%（合计 102%）：总强度和单条持平，只是拆成了多条
  G.ITEM_MULT = { 1: 1, 2: 0.5, 3: 0.34 };
  G.ITEM_COMBOS = [['dmg', 'count'], ['dmg', 'cd'], ['cd', 'energy'], ['range', 'fx'], ['tough', 'dmg'], ['elite', 'dmg'], ['twin', 'count'], ['kill', 'energy'],
    ['dmg', 'cd', 'count'], ['dmg', 'tough', 'elite'], ['cd', 'range', 'fx'], ['twin', 'count', 'energy']];
  G.UNI_COMBOS = [['u_skill', 'u_cd'], ['u_lmb', 'u_rmb'], ['u_ult', 'u_ultE'], ['u_dot', 'u_break'], ['u_skill', 'u_cd', 'u_ult']];
  /** 某个角色能拿到的全部遗物：轻击 / 重击 / 3 个法术 / 奥义共 6 个技能 × 10 种 + 该角色专属的 4 种 + 10 种通用。desc(rar) / apply(m, rar) 按品质给数值。 */
  G.itemsFor = function (charId) {
    const C = CHARS[charId], pace = C.basic.pace || 1, out = [];
    for (const slot of ['lmb', 'rmb', 'q', 'w', 'e', 'r']) {
      const K = G.skillOf(charId, slot);                 // 奥义在 C.ult 里，不在 C.skills 里
      for (const A of ARCH) {
        out.push({ id: charId + '_' + slot + '_' + A.k, slot, name: K.name + '·' + A.n, desc: rar => A.f(A.b * G.ITEM_TIERS[rar].v, slot, pace), apply: (m, rar) => A.a(m, slot, A.b * G.ITEM_TIERS[rar].v, pace) });
      }
      for (const X of (EXTRA[charId] || []).filter(x => x[0] === slot)) {
        out.push({ id: charId + '_' + slot + '_' + X[1], slot, name: K.name + '·' + X[2], desc: rar => X[4](X[3] * G.ITEM_TIERS[rar].v), apply: (m, rar) => X[5](m, X[3] * G.ITEM_TIERS[rar].v) });
      }
    }
    for (const U of UNI) out.push({ id: U.id, slot: null, name: U.name, desc: rar => U.f(U.b * G.ITEM_TIERS[rar].v), apply: (m, rar) => U.a(m, U.b * G.ITEM_TIERS[rar].v) });
    // 多词条遗物：同一条词条从 1 条变 2–3 条时，每条按 MULT 打折，总强度略高于同品质的单条。
    // 这样高品质可以是「少词条高数值」，也可以是「多词条低数值」，两条路线都成立。
    const A = k => ARCH.find(x => x.k === k), U2 = id => UNI.find(x => x.id === id);
    for (const slot of ['lmb', 'rmb', 'q', 'w', 'e', 'r']) {
      const K = G.skillOf(charId, slot);
      for (const keys of G.ITEM_COMBOS) {
        const mult = G.ITEM_MULT[keys.length];
        out.push({ id: charId + '_' + slot + '_' + keys.join('+'), slot, name: K.name + '·' + keys.map(k => A(k).n).join('＋'),
          desc: rar => keys.map(k => A(k).f(A(k).b * G.ITEM_TIERS[rar].v * mult, slot, pace)).join('；'),
          apply: (m, rar) => { for (const k of keys) A(k).a(m, slot, A(k).b * G.ITEM_TIERS[rar].v * mult, pace); } });
      }
    }
    for (const keys of G.UNI_COMBOS) {
      const mult = G.ITEM_MULT[keys.length];
      out.push({ id: keys.join('+'), slot: null, name: keys.map(k => U2(k).name).join('＋'),
        desc: rar => keys.map(k => U2(k).f(U2(k).b * G.ITEM_TIERS[rar].v * mult)).join('；'),
        apply: (m, rar) => { for (const k of keys) U2(k).a(m, U2(k).b * G.ITEM_TIERS[rar].v * mult); } });
    }
    return out;
  };
  // 内部槽位 id 仍是 q / w / e（大量修正键按它命名）；显示名用「法术一 / 二 / 三」，实际按键以存档里该角色的键位为准
  G.SLOT_NAME = { lmb: '轻击', rmb: '重击', q: '法术一', w: '法术二', e: '法术三', r: '奥义' };
  G.KEY_SLOTS = ['q', 'w', 'e', 'r'];
  /** 默认键位：法术一 = Shift、法术二 = 空格、法术三 = F、奥义 = R。每个角色可以在角色详情里改（存在存档的 keys[charId] 里）。 */
  G.DEFAULT_KEYS = { q: 'ShiftLeft', w: 'Space', e: 'KeyF', r: 'KeyR' };
  G.KEY_NAME = { lmb: '左键', rmb: '右键', q: 'Shift', w: '空格', e: 'F', r: 'R' };      // 界面上没拿到存档时的兜底显示
  const KEY_LABEL = { ShiftLeft: 'Shift', ShiftRight: '右 Shift', Space: '空格', ControlLeft: 'Ctrl', ControlRight: '右 Ctrl', AltLeft: 'Alt', AltRight: '右 Alt', Tab: 'Tab', Enter: '回车', Backquote: '`' };
  /** 键盘事件 code → 界面上显示的名字。 */
  G.keyLabel = function (code) {
    if (!code) return '—';
    if (KEY_LABEL[code]) return KEY_LABEL[code];
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^Numpad/.test(code)) return '小键盘 ' + code.slice(6);
    return code;
  };
  /** 某个角色当前的键位（存档里没有就用默认）。 */
  G.keysFor = function (save, charId) {
    const k = (save && save.keys && save.keys[charId]) || {}, out = {};
    for (const s of G.KEY_SLOTS) out[s] = k[s] || G.DEFAULT_KEYS[s];
    return out;
  };
  /** 某个槽位此刻显示的按键名。 */
  G.keyOf = function (save, charId, slot) { return slot === 'lmb' ? '左键' : slot === 'rmb' ? '右键' : G.keyLabel(G.keysFor(save, charId)[slot]); };
  /** 技能名 + 快捷键，如「雷环（Shift）」。传了 save 就用该角色的自定义键位。 */
  G.skillLabel = function (charId, slot, save) { return G.skillOf(charId, slot).name + '（' + (save ? G.keyOf(save, charId, slot) : G.KEY_NAME[slot]) + '）'; };
  /** 把一段描述里出现的技能名都补上快捷键（长的名字先替换，避免「冰锥雨」被「冰锥」抢先）。 */
  G.withKeys = function (charId, text, save) {
    if (!text) return text;
    const names = ['lmb', 'rmb', 'q', 'w', 'e', 'r'].map(k => [G.skillOf(charId, k).name, G.skillLabel(charId, k, save)]).sort((a, b) => b[0].length - a[0].length);
    for (const [n, l] of names) if (n && text.indexOf(n) >= 0) text = text.split(n).join(l);
    return text;
  };
  G.skillOf = function (charId, slot) { const C = CHARS[charId]; return slot === 'lmb' ? C.basic : slot === 'rmb' ? C.skill : slot === 'r' ? C.ult : C.skills[slot]; };
  /** 技能的机制与数值说明（结构化）。lv 为技能等级，0 = 未解锁。返回 { name, type, el, lv, rows: [[标签, 值]], eff: [机制说明], fx } */
  G.skillInfo = function (charId, slot, lv) {
    const C = CHARS[charId], K = G.skillOf(charId, slot), rows = [], eff = [], P = x => Math.round(x * 100) + '%';
    const dotName = EL[C.el].dot ? G.DOT[EL[C.el].dot].name : '';
    const melee = slot === 'lmb' && K.kind === 'melee';
    if (slot === 'lmb') {
      rows.push(['伤害', P(K.mult) + ' 攻击力'], ['攻击间隔', K.every + ' 秒'], ['削韧', String(K.tough)], ['回能', '每次命中 +' + Math.round(CFG.ENERGY.basic * (K.energy || 1) * 10) / 10]);
      if (melee) {
        rows.push(['范围', '身前 ' + K.range + ' 米扇形']);
        eff.push('按住连击，松开停止；近战挥击，不发射子弹，一击能打到扇形里的所有敌人');
        if (K.nth) { const p = []; if (K.nthRange) p.push('范围 ' + K.nthRange + ' 米'); if (K.nthMult) p.push('伤害 ×' + K.nthMult); if (K.nthCrit) p.push('必定暴击'); if (K.nthDot) p.push('必定附加' + dotName); if (K.nthKnock) p.push('并击退'); eff.push('每第 ' + K.nth + ' 击是强化一击：' + p.join('、')); }
        if (K.back) eff.push('从目标背后命中必定暴击');
      } else eff.push('按住连射，松开停止；单体');
      if (K.dot) eff.push('命中时 ' + P(K.dot) + ' 基础概率附加' + dotName);
      if (K.slow) eff.push('命中使目标减速 ' + P(K.slow) + '，持续 1.5 秒');
      if (K.heal) eff.push('每次命中为自己和生命最低的队友各回复 ' + P(K.heal) + ' 生命上限');
    } else if (slot === 'rmb') {
      rows.push(['伤害', P(K.mult[0]) + ' – ' + P(K.mult[1]) + ' 攻击力（随蓄力）'], ['蓄力时间', CFG.SKILL_CHARGE + ' 秒'], ['削韧', K.tough[0] + ' – ' + K.tough[1]], ['消耗', '1 技力'], ['回能', '+' + (K.energy || CFG.ENERGY.skill)]);
      if (K.kind === 'slam') {
        rows.push(['范围', '半径 ' + K.r0 + ' – ' + K.r1 + ' 米（随蓄力）'], ['落点', '最远 ' + K.reach + ' 米']);
        eff.push(K.tip);
      } else if (K.kind === 'blink') {
        rows.push(['位移', '最远 ' + K.reach + ' 米，落到目标背后']);
        eff.push(K.tip);
      } else if (K.kind === 'link') {
        rows.push(['传导', K.jumps + ' 次，每次 ×' + K.falloff]);
        eff.push(K.tip);
      } else {
        eff.push('按住蓄力、松手释放；穿透路径上的所有敌人，蓄得越久越宽、越痛，蓄满有额外效果');
        if (K.dot) eff.push('命中时 ' + P(K.dot) + ' 基础概率附加' + dotName);
      }
    } else if (slot === 'r') {
      if (K.mult > 0) rows.push(['伤害', P(K.mult) + ' 攻击力']);
      if (K.radius) rows.push(['范围', '半径 ' + K.radius + ' 米']);
      if (K.tough > 0) rows.push(['削韧', String(K.tough)]);
      rows.push(['能量上限', String(C.energyMax)]);
      if (K.delay) rows.push(['落下延迟', K.delay + ' 秒']);
      eff.push(K.tip, '命中、击杀、破韧都会回能量，攒满后释放');
    } else {
      if (K.mult > 0) rows.push(['伤害', P(K.mult) + ' 攻击力' + (K.hits ? ' × ' + K.hits + ' 段' : '')]);
      rows.push(['冷却', K.cd + ' 秒（实际 = 基础 × 100 / 速度）'], ['回能', '+' + CFG.ENERGY.cast]);
      if (K.tough > 0) rows.push(['削韧', String(K.tough)]);
      if (K.range) rows.push(['范围', '身前 ' + K.range + ' 米']);
      if (K.radius) rows.push(['范围', '半径 ' + K.radius + ' 米']);
      if (K.area) rows.push(['范围', '半径 ' + K.area + ' 米']);
      if (K.jumps) rows.push(['弹射', K.jumps + ' 次，每次 ×' + K.falloff]);
      if (K.count) rows.push(['数量', K.count + ' 发']);
      if (K.hits && K.fx !== 'sweep') rows.push(['段数', K.hits + ' 段']);
      if (K.knock) rows.push(['击退', K.knock + ' 米']);
      if (K.dur) rows.push(['持续', K.dur + ' 秒']);
      eff.push(K.tip);
    }
    if (slot !== 'r') eff.push('技能等级：每升 1 级，伤害 +' + Math.round(G.SKILL_LV_DMG * 100) + '%（可被遗物提高）、削韧 +' + Math.round(G.SKILL_LV_TOUGH * 100) + '%');
    return { name: K.name, type: G.SLOT_NAME[slot], el: C.el, lv, rows, eff, fx: slot === 'lmb' ? (melee ? 'melee' : 'bolt') : slot === 'rmb' ? (K.kind || 'beam') : K.fx };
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
    lord: { id: 'lord', name: '血族领主', tier: 'boss', role: '首领', rank: 8, hp: 20, atk: 0.55, mv: 1.1, spd: 100, tough: 300, r: 1.7, h: 4.4, y: 0, reach: 5, atkEvery: 2.2, amp: 0.5, wob: 0.4, knock: 1, fly: false, el: 'imag', color: 0x241428, color2: 0x5a0f1c, eye: 0xff2233, score: 1000, add: 'gh_baby', vw: 1.9,
      mods: ['charge', 'mark', 'summon'], phases: [0.5],
      mech: ['第一幕首领，机制最简单：裂空冲锋（横向躲开）、点名（别站着不动）、召唤食尸鬼幼体。', '半血进入第二阶段：立刻放一次内外圈并召唤一批小怪，之后所有模组转得更快。'] },
    golem: { id: 'golem', name: '熔核巨像', tier: 'boss', role: '首领', rank: 9, hp: 34, atk: 0.62, mv: 1.0, spd: 90, tough: 360, r: 1.9, h: 4.8, y: 0, reach: 5, atkEvery: 2.4, amp: 0.3, wob: 0.3, knock: 1, fly: false, el: 'fire', color: 0x3a2420, color2: 0x7a2a12, eye: 0xffa040, score: 1500, add: 'bt_baby', vw: 2.1,
      mods: ['inout', 'soak', 'charge', 'cast', 'curse'], phases: [0.66, 0.33],
      mech: ['第二幕首领：内外圈（看圈站位）、分摊（队友站进去）、裂空冲锋、读条（留技能破韧打断）、熔火诅咒（效果抵抗可挡）。', '血量到 66% / 33% 各转一次阶段：立刻放一次内外圈并召唤小怪，之后模组转得更快。'] },
    weaver: { id: 'weaver', name: '以太织命者', tier: 'boss', role: '首领', rank: 10, hp: 40, atk: 0.75, mv: 1.2, spd: 110, tough: 420, r: 1.7, h: 4.6, y: 0.4, reach: 5, atkEvery: 2.0, amp: 0.8, wob: 0.4, knock: 1, fly: false, el: 'quant', color: 0x1a1c3a, color2: 0x3a2a6a, eye: 0x8f9cff, score: 2500, add: 'wr_echo', vw: 1.9,
      mods: ['mark', 'tether', 'spread', 'soak', 'inout', 'cast'], phases: [0.66, 0.33],
      mech: ['第三幕首领，机制最全：点名、连线（拉开到 10 米以外断线）、分散（别让圈叠在一起）、分摊、内外圈、读条打断。', '血量到 66% / 33% 各转一次阶段：立刻放一次内外圈并召唤小怪，之后模组转得更快。'] },
  });
  // 投放：from = 从全局第几间房开始出现（0 = 第一幕第 1 间；一幕 15 间）。
  // 规则：种族门槛（蝙蝠这种高难种族靠后）× 强度门槛（越强越晚）。第一幕前两间只有骷髅兵。
  const RANK_FROM = { 1: 2, 2: 2, 3: 6, 4: 6, 5: 10, 6: 14, 7: 18, 8: 24, 9: 31, 10: 37 };
  G.MONSTER_FROM = {};
  // 基础型（id 就是种族名）只看种族门槛；变体还要过强度门槛。所以第一幕前两间只有骷髅兵。
  for (const id of Object.keys(TYPES)) if (TYPES[id].tier === 'normal') G.MONSTER_FROM[id] = Math.max(RACE[TYPES[id].race].from, id === TYPES[id].race ? 0 : RANK_FROM[TYPES[id].rank]);
  G.MONSTER_TIER = { brute: '精英', lord: '首领', golem: '首领', weaver: '首领' };

  // ---------------------------------------------------------------- 首领技能模组
  // 每个模组都是「预警 → 结算」：先在战场上画出形状并留出反应时间，到点才结算；首领倒下则全部作废。
  // every 冷却秒；wind 预警秒；pct 伤害（按受击者生命上限的百分比，不吃防御——首领等级比角色高得多，按攻击力算会一击必杀）；r / w / len 是形状。
  // minHeroes：至少几名队员才有意义；人数不够时逻辑层会换成单人版本（见 logic.js 的 startBossMod）。
  G.BOSS_MODS = {
    charge: { name: '裂空冲锋', every: 9, wind: 1.3, len: 17, w: 2.4, pct: 0.3, tip: '朝一名队员蓄力后直线冲锋：横向躲开。' },
    mark: { name: '点名', every: 10, wind: 2.8, lock: 1.3, r: 3.8, pct: 0.35, tip: '点名一名队员，红圈跟着他走，锁定后爆裂：别站着不动，也别把圈带到队友脚下。' },
    tether: { name: '连线', every: 14, wind: 5, breakAt: 10, pct: 0.55, tip: '和一名队员拉一条线：5 秒内拉开到 10 米以外才算断线，否则重伤。' },
    soak: { name: '分摊', every: 13, wind: 3.0, r: 5, pct: 0.7, soloMul: 0.5, soloR: 3.8, minHeroes: 2, tip: '点名一名队员，光柱落下时圈内的人平摊伤害：队友站进去分摊。' },
    spread: { name: '分散', every: 15, wind: 2.6, r: 3, pct: 0.25, overlap: 1.6, minHeroes: 2, tip: '每名队员脚下各一个圈：散开，圈叠在一起的人要挨两份。' },
    inout: { name: '内外圈', every: 12, wind: 2.8, rIn: 6, rOut: 15, pct: 0.4, tip: '以首领为圆心放内圈或外环：看圈站位，站错位置吃重伤。' },
    cast: { name: '读条', every: 24, wind: 6, pct: 0.6, ease: 0.3, tip: '读条 6 秒的毁灭技能：读条结束前把它打到破韧才能打断，否则全场重伤。' },
    summon: { name: '召唤', every: 16, n: 2, tip: '召唤一批小怪。' },
    curse: { name: '诅咒', every: 12, vuln: 0.15, dur: 6, tip: '使一名队员受到的伤害提高（可用效果抵抗抵挡）。' }
  };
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
  /** 安全屋奇遇的显示名（地图预告、安全屋标题用）。 */
  G.SAFE_NAMES = { black: '黑市', fortune: '福星', healer: '医师', smith: '铁匠', lost: '迷途', gamble: '赌局', altar: '祭坛', traveler: '旅人' };

  G.GACHA = { cost: 160, legend: 0.025, epic: 0.12, rare: 0.455, pity5: 50, guarantee4: 10 };

  G.ROOM = {
    battle: { name: '战斗', icon: '⚔', desc: '一队敌人。通关后开启宝箱。' },
    elite: { name: '精英', icon: '✦', desc: '有强敌坐镇。宝箱品质更高，并掉落装备。' },
    rest: { name: '休整', icon: '☾', desc: '回复生命，或静心冥想捡到符石。' },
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
    { id: 'healer', name: '医师', text: '一位背着药箱的医师冲你招手：「过来，伤口不处理会烂掉的。」（全队生效）', options: [
      { id: 'go', label: '接受治疗', sub: '全队回复 35% 生命' },
      { id: 'leave', label: '道谢离开', sub: '什么也不发生' }] },
  ];
})(globalThis.G = globalThis.G || {});
