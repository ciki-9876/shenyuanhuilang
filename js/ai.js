/* 深渊回廊 — 队友的决策层：用 Yuka 的 goal 模块做「打分仲裁」（第十一版）。
 *
 * 执行层（走位、瞄准、技能循环、缩圈判定）仍然在 bot.js / logic.js 里，这里只负责「现在该干什么」：
 * 给「逃生 / 捡钱 / 打架 / 跟队」各打一个 0–1 的分，由 Yuka 的 Think 挑最高分，每 0.5 秒重算一次。
 * 纯逻辑，不依赖 three.js 和 DOM，不用 Math.random（打平靠遍历顺序，结果可复现），可以在 Node 里直接跑。
 *
 * 分数从哪来（阈值都在 data.js 的 CFG.AI 里）：
 *   逃生：阴影贴脸 / 被围 / 残血 / 圈快收完 / 队长已进门 / 场上清空但门开着，取其中最高的那一项
 *   捡钱：队长专用；钱袋越近分越高，身边的怪越多分越低
 *   打架：有怪就给基础分，怪越多分越高，但永远低于「被围时逃生」和「贴脸时逃生」
 *   跟队：队友专用；离队长太远时给低分，避免站在原地不动
 */
(function (G) {
  'use strict';
  const CFG = G.CFG, Y = G.YukaGoal;

  /** 一次决策要用到的世界快照：只算一遍，四个打分函数共用。 */
  function observe(S, h) {
    const A = CFG.AI, o = { near: 0, enemies: S.enemies.length, hp: h.hp / h.maxHp, ring: null, bags: [], leaderD: 0, leaderInPortal: false };
    for (const e of S.enemies) {
      if (e.dead) continue;
      if ((e.x - h.x) ** 2 + (e.d - h.d) ** 2 <= A.NEAR_R * A.NEAR_R) o.near += e.tier === 'normal' ? 1 : e.tier === 'elite' ? 3 : 6;      // 精英 / 首领按 3 / 6 只小怪算
    }
    const R = S.ring;
    if (R && R.phase !== 'countdown') {
      const d = Math.hypot(R.cx - h.x, R.cd - h.d), speed = (R.r0 - R.r1) / R.dur;
      o.ring = { edge: R.r - d, tClose: speed > 0 ? (R.r - R.r1) / speed : 0, portal: R.portal, d };
    }
    for (const b of S.bags || []) o.bags.push({ bag: b, d: Math.hypot(b.x - h.x, b.d - h.d) });
    o.bags.sort((a, b) => a.d - b.d);
    const L = S.p;
    if (L && L !== h) {
      o.leaderD = Math.hypot(L.x - h.x, L.d - h.d);
      o.leaderInPortal = !!(o.ring && o.ring.portal && Math.hypot(R.cx - L.x, R.cd - L.d) <= CFG.PORTAL_R);
    }
    return o;
  }

  /** 四个候选各打一分（0–1）。h.intent 是上一次仲裁的结果，用来给当前策略一点粘性，避免来回横跳。 */
  function scores(S, h) {
    const A = CFG.AI, o = observe(S, h), cur = h.intent && h.intent.mode, out = { escape: 0, loot: 0, fight: 0, follow: 0 };
    if (h.escaped) return out;
    if (o.ring) {
      const d = [o.ring.edge < A.EDGE_DANGER ? 0.95 : 0, o.near >= A.NEAR_CROWD ? Math.min(0.95, 0.75 + (o.near - A.NEAR_CROWD) * 0.05) : 0,
        o.hp < A.HP_PANIC ? 0.85 : 0, o.ring.tClose < A.TCLOSE_DANGER ? 0.8 : 0, !h.isLeader && o.leaderInPortal ? 0.9 : 0,
        o.ring.portal && o.enemies === 0 ? A.EMPTY_ESCAPE : 0];
      out.escape = Math.max.apply(null, d);
    }
    if (h.isLeader && o.bags.length) {                                             // 只有队长主动去捡；倒计时那 10 秒也照捡
      const b = o.bags[0], gain = 0.3 + 0.45 * Math.max(0, Math.min(1, 1 - b.d / A.LOOT_R));
      out.loot = gain * Math.max(0, Math.min(1, 1 - o.near / 8)) * (o.ring && o.ring.edge < A.EDGE_LOOT ? 0.5 : 1);
    }
    if (o.enemies) out.fight = (0.4 + 0.25 * Math.min(1, o.near / 3)) * (o.hp < A.HP_LOW ? 0.6 : 1);
    out.follow = h.isLeader ? 0 : (o.leaderD > A.FOLLOW_D > o.near ? 0.35 : 0.12);   // 队友：离队长太远就靠近，别站着
    if (cur && out[cur] > 0) out[cur] += A.STICK;                                   // 粘性：上下浮动不跨档就不换
    return out;
  }

  // ---------------------------------------------------------------- 目标（每个目标只做一件事：把意图写到 h.intent）
  class EscapeGoal extends Y.Goal {
    activate() { this.owner.h.intent = { mode: 'escape' }; }
    execute() { this.owner.h.intent = { mode: 'escape' }; return this.owner.h.escaped ? Y.Goal.STATUS.COMPLETED : Y.Goal.STATUS.ACTIVE; }
  }
  class LootGoal extends Y.Goal {
    activate() { this.owner.h.intent = { mode: 'loot' }; }
    execute() {
      const o = observe(this.owner.S, this.owner.h);
      if (!o.bags.length || this.owner.h.escaped) return Y.Goal.STATUS.COMPLETED;
      this.owner.h.intent = { mode: 'loot', bag: o.bags[0].bag };
      return Y.Goal.STATUS.ACTIVE;
    }
  }
  class FightGoal extends Y.Goal {
    activate() { this.owner.h.intent = { mode: 'fight' }; }
    execute() { this.owner.h.intent = { mode: 'fight' }; return this.owner.S.enemies.length ? Y.Goal.STATUS.ACTIVE : Y.Goal.STATUS.COMPLETED; }
  }
  class FollowGoal extends Y.Goal {
    activate() { this.owner.h.intent = { mode: 'follow' }; }
    execute() { this.owner.h.intent = { mode: 'follow' }; return Y.Goal.STATUS.ACTIVE; }
  }

  /** 打分器：把分数交给 Yuka 的仲裁，setGoal 就是「换成对应的目标」。 */
  function evaluator(calc, GoalClass) {
    const ev = new Y.GoalEvaluator(1);
    ev.calculateDesirability = owner => calc(owner.S, owner.h);
    ev.setGoal = owner => { const t = owner.think; if (t.currentSubgoal()) t.clearSubgoals(); t.addSubgoal(calc(owner.S, owner.h) > 0 ? new GoalClass(owner) : new FightGoal(owner)); };      // 全 0 分时退回打架，不让意图停在上一帧
    return ev;
  }
  function brainFor(h) {
    const owner = { h, S: null, think: null };
    const t = new Y.Think(owner);
    owner.think = t;
    t.addEvaluator(evaluator((S, hh) => scores(S, hh).escape, EscapeGoal));
    t.addEvaluator(evaluator((S, hh) => scores(S, hh).loot, LootGoal));
    t.addEvaluator(evaluator((S, hh) => scores(S, hh).fight, FightGoal));
    t.addEvaluator(evaluator((S, hh) => scores(S, hh).follow, FollowGoal));
    h.brain = owner; h.intent = { mode: 'fight' };
    return owner;
  }

  const AI = G.AI = {};
  /** 每帧调用：够了 0.5 秒就重新仲裁一次，否则沿用当前目标。返回这一次的意图。 */
  AI.intent = function (S, h) {
    if (h.escaped) { h.intent = { mode: 'escape' }; return h.intent; }      // 已经进门：意图固定成逃生，调试和界面看到的和实际一致
    const b = h.brain || brainFor(h);
    b.S = S;
    if (S.t - (b.arbAt == null ? -1e9 : b.arbAt) >= CFG.AI.ARB || !b.think.currentSubgoal()) { b.think.arbitrate(); b.arbAt = S.t; }
    b.think.execute();
    if (!h.intent) h.intent = { mode: 'fight' };
    return h.intent;
  };
  /** 测试 / 调试用：当前局面下四个候选的分数。 */
  AI.scores = scores;
  AI.observe = observe;
  /** 换一场战斗时清掉脑子（目标、粘性都重来）。 */
  AI.reset = h => { if (h.brain) { h.brain.think.clearSubgoals(); h.brain.arbAt = null; } h.intent = { mode: 'fight' }; };
})(globalThis.G = globalThis.G || {});
