# 深渊回廊 — 给 AI 的约定

俯视角（类 MOBA 斜 45°，镜头固定）尸潮 + 肉鸽远征网页游戏，Three.js r187 + 原生 JS，无构建步骤。详细说明见 `README.md`，这里只写改代码时必须遵守的约定。

## 结构约定

- 纯逻辑文件：`data.js`、`util.js`、`stats.js`、`meta.js`、`run.js`、`logic.js`、`minigame.js`、`ai.js`、`traps.js`、`puzzles.js`、`bot.js`、`dmgtext.js`。不碰 three.js、不碰 DOM、不用 `Math.random` 和时钟，可以在 Node 里直接跑
- 画面层（`view.js`、`numbers.js`、`ui.js`、`icons.js`）只读状态，并消费事件，不参与玩法计算。`icons.js` 只生成 SVG 字符串，不碰 DOM
- 新增图标改 `icons.js` 的 `GLYPH` 和三张映射表（`SKILL_GLYPH` / `UNI_GLYPH` / `ARCH_GLYPH` / `EQUIP_GLYPH`）；装备部位键是 `head / hands / body / feet / sphere / rope`，和字形名不一样，靠 `EQUIP_GLYPH` 对应
- 战斗逻辑通过 `S.fx`（事件队列）告诉画面发生了什么，画面层每帧消费后清空
- 战斗状态里 `S.heroes` 是队伍（第 0 个是队长，`S.p` 是它的别名）。伤害、破韧、持续伤害、击退等结算函数都带一个 `h`（谁造成的），新增机制时想清楚「谁造成、谁挨打」，不要再写死 `S.p`
- `run` 上的 `relics / items / skills / soul / hp / st` 是队长的；队友的在 `run.mates[i]` 里，用 `Run.member(run, i)` 取。`Run` 的 `mods / refresh / takeRelic / takeItem / offerRelics / offerItems / heal` 都带可选的成员参数
- 全部数值在 `js/data.js`，不要把数字散落到别的文件里
- 新增角色：`data.js` 的 `CHARS` 加一条（法术、天赋、魂印、套路、强化都要写全），`ui.js` 里不用改
- 新增怪物变体：`data.js` 的 `SUB` 表加一行（种族前缀 `sk_ / gh_ / wr_ / bt_`、定位、强度、数值与机制、图鉴文案），`view.js` 不用改——变体用所属种族的模型，配件在 `addGear`，缩放看 `sc`。新增种族才需要在 `view.js` 的 `BUILD` / `ANIM` 各加一个函数
- 新增精英 / 首领：`data.js` 的 `TYPES` 里加一条
- 局外养成只通过 `Meta` 里的函数改存档，不要直接改 `Meta.save` 的字段（召唤、奖励入账除外）

## 怪物投放

- 四个种族（`data.js` 的 `RACE`）：骷髅 / 食尸鬼 / 幽灵 / 蝙蝠，各 1 种基础型 + 10 种变体。变体的强度 `rank` 是 1–10，数值写在 `SUB` 表里
- 投放门槛 = 种族门槛（`RACE[x].from`）× 强度门槛（`RANK_FROM[rank]`），结果在 `G.MONSTER_FROM`；`logic.js` 的 `mixFor` 按「深度 → 目标强度」算权重。改门槛或权重后，用波次模拟看第一间是不是只有骷髅兵
- 落点 / 爆炸的伤害是「等级基础攻击 × `dmg`」，普通出手是「怪物自身攻击 × `atk`」（`hurt()` 里分开算，别混）
- 首领援军按 `TYPES[首领].add` 召唤。改援军种类时同步改图鉴文案

## 镜头与视野

- 镜头固定在底边后上方、斜 50° 俯视整个战场，不跟随角色。取景在 `view.js` 的 `fitCamera`：让战场落在「顶部状态栏以下、底部技能栏以上」，窗口越窄视角越广。不要改回跟随或第一人称
- 战场是 `CFG.ARENA`（36 × 32 米）：`x ∈ [-宽/2, 宽/2]`，`d ∈ [0, 深]`，`d` 越大越靠屏幕上方。逻辑层和画面层都只认 `(x, d)` 这两个坐标
- 出手距离 = `CFG.REACH + 身体半径`；远程怪用 `T.range`。不要再用旧版的 `T.reach`（那是第一人称为了不被镜头切掉）

## 局内道具

- 圣物和遗物只改技能相关的修正键（`lmb*` `rmb*` `q*` `w*` `e*` `ult*` 及通用键），不允许碰 `atkPct` `critRate` `hpPct` 这类角色面板键
- 内部槽位 id 仍是 `q / w / e`，但按键和显示名以 `data.js` 的 `KEY_NAME` 为准（法术是 Q / E / F，W 留给移动）
- 奥义（R）不设等级：圣物改机制，遗物直接生效（`ultMult` `ultCost` `ultRadius` `ultTough` `ultFx` `ultRefund` `ultTwin` `ultElite` `ultKill` `ultMulti` …）。奥义的额外落雷 / 领域 / 吸附再爆只挂在主落点（`q.main`）上
- 新增圣物 / 遗物改 `data.js` 的 `G.RELICS` / `G.RELICS_UNIVERSAL` / `ARCH` / `UNI`；机制钩子在 `logic.js` 的 `fireBasic` / `fireSkill` / `cast` / `pending`
- 异变圣物 / 异变遗物（黑市专属，带负面效果）改 `data.js` 的 `G.MUT_RELICS` / `MUT_ARCH`；负面效果用 `*HpCost` `castVuln` `dmgTaken` `healDown` `goldMul` `soulMul` `roomHpLoss` `lmbFizzle` `rmbSpCost` 等修正键，钩子在 `logic.js` 的 `selfHurt` / `hurt` / `heal` / `makeHero`
- 异变道具要能被查到、能生效，但不进常规三选一：`Run.relicsOf` / `Run.itemsOf` 包含它们，`Run.offerRelics` / `Run.offerItems` / `Run.rest` 过滤掉 `mut`
- 同一件遗物最多叠 `CFG.ITEM_STACK_MAX` 层：`Run.stacks(m, id)` 数层数，`Run.takeItem` / `Run.offerItems` / `Run.rest` / 黑市货架都按它过滤；`Run.mods` 逐条 apply，所以数值自然叠加
- 三选一偏向已经在投的技能（`Run.offerItems`）：主技能权重 8、其他叠过的技能 4、通用 2、别的 1，已有一层的再 ×1.5；三张里至少一张是主技能的
- **多词条遗物**：`G.ITEM_COMBOS` / `G.UNI_COMBOS` 是两条 / 三条的组合，`G.ITEM_MULT` 是每条的打折（1 条 100%、2 条各 62%、3 条各 42%）。id 是 `角色_槽位_词条A+词条B`，`G.itemsFor` 末尾统一生成；加组合只改这两张表
- 遗物卡上的「买了之后」来自 `Run.itemDelta`；`h.itemN` / `h.itemMax`（各技能投了几件、叠满几件）驱动技能栏的「×N」和角色身边环绕的光点

## 战斗房（第十一版）

- 波次导演在 `logic.js` 的 `director`：用 `S.wave`（第几波、这一波还剩多少小怪 / 精英），总数按 `spec.count` / `spec.elites`。开场最后一波要拿余数，否则会多刷。阴影出现后进入循环（`looping`）：场上没满 100 只就继续刷下一波，刷到一半满了，这一波剩下的作废。不要再用 `toSpawn` 判胜负
- 缩圈状态在 `S.ring`：`countdown`（倒计时 `CFG.RING_COUNT` = 3 秒）→ `shrink`（缩圈）→ `open`（收到最小）。阴影伤害和开门判定在 `ringStep`；战斗房的胜负只由逃生门决定（自定义波次仍然清场即胜）
- 钱袋在 `S.bags`：击杀时掉落（爆炸连带死的不掉）；队长离钱袋 `CFG.BAG.leaderFirst` 米以内时队友不捡（留给队长），拾取记到 `h.bagSoul`，战斗结束时由 `main.js` / `tools/sim.js` 写回成员的符石。拾取时发 `gain` 事件（带 `hero` 和 `coin`），`numbers.js` 的 `drawGains` 画金币图标 + 数值
- 进了逃生门的人 `h.escaped`：怪不再以他为目标、不再挤他、伤害对他无效、人站定不动。改 `nearestHero` / `collide` / `hurt` / `hurtPct` 时别漏了这个判断
- 精英：`spawn(S, type, { elite: true })` 把头领级变体当精英（更壮、更痛、更大），池子在 `elitePool`；石像巨像这类天生精英用 `CFG.ELITE_BASE_HP`
- 攻击倍率：出生时记在 `e.atkMul`（小怪 `CFG.MOB_ATK`、变体精英 `CFG.ELITE_ATK`、其余 1），近战、落点、爆炸、弹道都乘它——`hurt` 的两条路都吃队伍倍率和 `atkMul`。一百只小怪围上来时「单只打人不疼」是硬要求
- 机器人：`bot.js` 的 `tail()`（捡钱袋 + 缩圈逃生）放在最后，没有目标提前返回时也要走它。贪还是走不再写死在 `tail()` 里，改由 `ai.js` 的决策层给意图（`h.intent.mode`：fight / loot / escape / follow），`tail()` 只负责把意图变成移动方向
- 决策层：`ai.js` 用 Yuka 的 goal 模块（`js/vendor/yuka-goal.js`，MIT，别改 vendor 里的代码）做打分仲裁，四个候选的分数在 `scores()`，阈值在 `CFG.AI`。`G.AI.intent(S, h)` 每帧调用、每 0.5 秒重新仲裁；全 0 分时退回打架。浏览器里用 `G.debug.ai()` 看当前意图和分数
- 敌人模型在 `makeView` 里过一遍 `mergeStatic`：同一组里同材质的静态网格并成一个（按种类缓存几何），动画直接引用的网格保持独立。`V.checkMerge(类型)` 自检合并前后每个三角形的重心一致
- 画面：`view.js` 的 `syncRing`（阴影环、逃生门、钱袋），`numbers.js` 的 `drawRing`（顶部状态和逃生门标签）。`drawRing` 里别用 `W` 做局部变量名——那是画布宽度
- 首领：`CFG.BOSS_HP` 按幕给生命倍率，`CFG.BOSS_MOD_GAP` 拉长模组间隔。首领模组的伤害是按生命上限的百分比结算的（`hurtPct`），改它等于改招式数值，先问福九
- 数值在 `data.js` 的 `CFG.MOB_HP` / `MOB_ATK` / `ELITE_*` / `BOSS_HP` / `WAVES` / `WAVE_*` / `RING_*` / `PORTAL_R` / `BAG` / `TEAM_ROOM` / `ROOM`；改完跑 `node tools/battletest.js`

## 陷阱躲避（事件房）

- `js/traps.js`：`G.TRAPS.<变体> = { name, init, tick, hit, ai }`（摆锤阵 pendulum / 传送带 + 弹板 belt / 旋转横杆 spinner / 滚石 boulder / 毒雾 + 激光柱 fog），公共部分 `G.TRAPS.start / tick / end / ai`。开房：`G.createRoom(run, 'trap', { variant })`
- 碰到机关的惩罚统一在 `hit()`：扣生命、扣这一间已攒的一成符石、弹开、减速、无敌帧；生命归零走 `out()`（这一间不再动，结束后以 25% 生命起身）。结算在 `T.end`，写回走 `G.roomApply`
- 队友躲避：每个变体的 `ai(S, o, h)` 只管给出移动方向；`T.ai` 统一加反应间隔和偶尔走神（`CFG.TRAP_AI_*`），每人还有自己偏好的落脚点（`homeX / homeD`），免得全挤进同一个安全角落
- 画面：`view.js` 的 `ROOM_BUILD`（模型）加 `ROOM_SYNC`（随状态怎么动）；顶部状态和头顶标签在 `numbers.js` 的 `drawRoom`；结算表在 `ui.js` 的 `roomsum`
- 事件房出什么玩法由 `CFG.EVENT_MIX` 决定；数值在 `CFG.TRAP_*`。改完跑 `node tools/trapstest.js`

## 解密（事件房）

- `js/puzzles.js`：`G.PUZZLES.<变体> = { name, n, hint, init, tick, progress, ai, use }`（符文踏板 runes / 推石归位 sokoban / 翻牌配对 pairs / 折光引线 mirror / 点灯锁阵 lamps），公共部分 `G.PUZZLES.start / tick / end / ai / use / prompt`。开房：`G.createRoom(run, 'puzzle', { variant })`
- 每人一个解题台（`h.station`），全队各解各的；完成度由各变体的 `progress(st)` 给出（0–1），房间在 45 秒到点、或全员解完 1 秒后结算。解完时记下 `st.finishT`，奖励系数 = `1 + CFG.PUZ_TIME_BONUS × (1 − 用时 / 45)`，作用在符石和碎片上。`P.tick` 以「完成度满了」为准判定解完，不依赖各变体自己记 `done`
- 失误（踩错符文、推进死角、翻错牌、转镜子、点错灯）统一走 `lose()`：扣这一间攒下的符石，数值在 `CFG.PUZ_PEN`
- 画面上的东西都是 `R.props` 里的道具（`pbase` 底板、`ptile`、`ppad`、`pblock`、`pcard`、`pmirror`、`pemitter`、`pcrystal`、`pbeam`、`plamp`），模型和状态同步在 `view.js` 的 `ROOM_BUILD` / `ROOM_SYNC`；牌面花色和空格提示画在 `numbers.js` 的 `drawRoom`
- 数值在 `CFG.PUZ_*`。改完跑 `node tools/puzzletest.js`

## 事件房 / 安全屋

- 房间复用战斗状态：`spec.type === 'room'`、`S.room`（`kind: 'dummy' | 'trap' | 'puzzle' | 'safe'`、`props[]`、`tick`），没有敌人，`G.step` 里不刷怪、不判清场。玩法逻辑在 `minigame.js`，模型在 `view.js` 的 `ROOM_BUILD` / `syncRoom`，叠加层在 `numbers.js` 的 `drawRoom`
- 房间里的界面（货架、对话、结算、三选一）是盖在房间上的面板：`main.js` 的 `go()` 开头那个分支，`roomPanel` 有值时房间不推进；房间结束后 `toMap()` 进安全屋，安全屋里只能走传送门出去
- 限时玩法到点后 `S.room.over = true` → `main.js` 的 `roomDone()` → `G.roomApply` 把收益写回这一局 → `roomsum` 结算面板。给 `G.roomApply` 返回的奖励带 `type: 'item'`，否则会被当成圣物三选一
- 房间的传送门、宝箱、篝火模型在 `view.js` 的 `ROOM_BUILD`（`portal` / `chest` / `campfire`），门上方文字在 `numbers.js` 的 `drawRoom`
- 数值在 `data.js` 的 `CFG.DUMMY_*` / `DECOY_*` / `TRAP_*` / `PUZ_*` / `SAFE_*` / `SHOP`

## 安全屋（第十一版）

- 每个房间之后都进一次：`main.js` 的 `enter()` 置 `pendingSafe = true`，房间和它的奖励挑完后 `toMap()` → `enterSafe()`
- **没有地图界面了**：安全屋里正前方是一排传送门（`R.portals`，`opt.portals` 给的是 `Run.options(run)`），门上方写下一间房的「图标 + 名字」和之后安全屋的奇遇。`main.js` 的 `portalStep()` 检测队长走进门（1.35 米内），1 秒后 `enter(node)`；门没有 `nodeId` 就是宝箱房 / 休整房回安全屋的门，走进去 `endRoom()`
- 宝箱房和休整房也是场景房间（`kind: 'chest' / 'rest'`）：走到宝箱 / 篝火旁按空格，再从传送门回安全屋
- 队友在安全屋 / 宝箱房 / 休整房**原地等**，队长选好传送门（`R.follow`）之后才跟进；见 `minigame.js` 的 `roomAI`
- 里面有什么由 `Run.safeHouse(run)` 决定：常规商人必出；奇遇 NPC 按章节预算出现（`CFG.SAFE_NPC_PER_ACT`，每次按「这一章还差几次 / 还剩几次安全屋」掷骰，章末刚好用完）。黑市 / 福星是摊位（走 `shop` 面板），其余是事件 NPC（走 `event` 面板，`Run.event`）
- 奇遇 NPC 给的三选一挑完后回到安全屋（`backToRoom`），不是直接回地图；每位 NPC 每次进安全屋只招呼一次（`S.room.npcDone`）
- 地图上没有商店房了：`MAP_ODDS` 和 `Run.resolve` 里都没有 `shop`，商人也不再卖装备
- 货架（`Run.shelf`）是所有角色共享的一份，买一件少一件：强化道具 `CFG.SHOP.count` 件（至少 `univMin` 件通用）、生命恢复、局外货币、局外装备。条目只记「槽位 + 词条 + 品质」，`Run.shelfItem` 买给谁就换成谁的那件
- 定价（`CFG.SHOP.price`）：按品质分五档（普通 20–30 / 稀有 150–250 / 史诗 500–800 / 传说 1500–2500 / 神话 4000–6000），再乘 `perPiece × 已有件数` 和 `actMul ^ 幕数`。`Run.priceOf` 是唯一入口，`Run.buyShelf` 负责扣钱 + 从货架拿掉
- 保底（`CFG.PITY_ROOMS`）：`Run.endRoom(run)` 记下每个人连续几间房没拿到道具，`Run.safeHouse` 把够数的人放进 `gifts`；`main.js` 的 `enterSafe()` 进屋后先发保底（`backToRoom` 回到安全屋）
- 奇遇里直接送 / 换道具的（福星、赌局、祭坛、旅人）只占 `CFG.SAFE_NPC_MIX` 的 9%：每章 10 次奇遇里约 0.9 次，其余是黑市、医师、铁匠、迷途。黑市 / 福星是摊位，**不要**再给它们建站着说话的 NPC（建了会多出一个点不得的假 NPC）
- 休整的冥想给符石（`CFG.REST_SOUL`），不再直接给遗物
- 改完跑 `node tools/roomtest.js` 和 `node tools/economy.js`
- 不用走到摊位前：安全屋里按 B 直接开货架（`openStall(0)`）
- 刷新货架：`Run.rerollCost(run, stall)`（`CFG.SHOP.reroll`，同一间安全屋里每刷一次涨 50%），`main.js` 的 `case 'reroll'` 换一批 `ctx.shop`。模拟里的机器人买得起的里面没有主技能 / 第二技能遗物时会刷一次
- 奇遇预告：`Run.peekSafe(run, node)` 只看不改，安全屋的传送门上方标出「之后：黑市」；`Run.safeHouse` 兑现的是同一件事（随机源是「种子 + 房间 id」）

## 队友自己挑

- 所有「每个队员一份」的奖励都走 `main.js` 的 `deal()`：队长的排进三选一队列，队友的立刻由 `Run.autoItem` / `Run.autoRelic` 挑掉，只弹一条汇总（`mateLog`，显示在下一块三选一面板上）。别再给队友弹三选一
- `Run.plan` / `Run.itemScore` / `Run.autoItem` / `Run.autoRelic` 是纯逻辑，`tools/sim.js` 用的是同一套（队长在「第三个技能的圣物」上传 `skipWeak`）
- 福星给队友的赠礼也走 `Run.autoItem`，不弹面板
- 玩家可见的文案不要写回星铁的叫法（见下方「用语」）

## 提示条

- `UI.hint(text, sec)` 是顶部那条短提示，只用于即时反馈（目前只有「能量不足」）；不要再加一次性的教学文案

## ESC 菜单

- 任何界面按 Esc / P 都能呼出（`main.js` 的 `toggleMenu()`），开着的时候模拟不推进（`frame()` 里 `!menuOpen`）
- 四个 tab：技能（卡片底部列这个技能的遗物图标，悬停看效果）、伤害统计（`h.bstat`：每人每技能的伤害 / 治疗 / 控制次数和时长）、基础属性、局外养成（装备 + 魂印）。`UI.menu(on, ctx)`
- 战报在 `logic.js` 的 `apply` / `heal` / `cc` 里按 `h.statKey`（施放中的技能）记；战斗结束时存进 `run.lastStat`

## 飘字与镜头抖动

- 飘字锚在目标头顶（`headLift` 由逻辑层给），画面层每帧用 `reproject()` 按世界坐标重投一次；新增伤害来源时记得带上 `headLift`
- 轻击不许抖屏：`view.js` 里 `shot` 事件只在 `heavy` 时给 recoil；技能命中的抖动走 `skillhit` 事件

## 飘字与房间树

- 每一次伤害都要看得到数字：L7 只做同屏上限和淡出，不要再加回「连击里的普通数字并入总数」的隐藏规则
- 房间树按杀戮尖塔的规则生成（`run.js` 的 `makeMap`）：7 列 × 15 层、6 条互不交叉的路径、第 1 / 9 / 15 层固定、其余按概率并遵守摆放规则

## 用语

文案是地牢 / 奇幻主题，不要写回星铁的叫法：魂石（不是星琼）、召唤（不是跃迁）、魂印 / 魂印碎片（不是星魂）、装备（不是遗器）、护符 / 戒指（不是位面球 / 连结绳）、技力（不是战技点）、轻击 / 重击 / 法术 / 奥义（不是普攻 / 战技 / 技能 / 终结技）、破韧 / 破韧增幅（不是击破 / 击破特攻）、虚空 / 以太（不是量子 / 虚数）。对照表在 `README.md` 末尾。

## 输入与范围预览

- WASD 移动；左键轻击；右键重击；Q / E / F 法术、R 奥义都是按住预览、松开释放：`main.js` 的 `inp.hold` / `inp.release` → `logic.js` 的 `S.aimShape`（地面指示器的几何）和 `S.preview`（被覆盖的敌人）。右键走蓄力，`p.charging` 时预览
- 瞄准判定：鼠标位置 → `V.pickAt`（按屏幕上的模型范围：脚到头都算）→ `inp.aimId` → 逻辑层 `G.pick(S, aim, aimId)`；无头环境没有 `aimId` 时退回按地面距离。轻击是子弹（`S.pshots`），不是瞬发命中
- 指示器画在 `view.js` 的 `syncAim`（圆 / 扇形 / 长条 / 施法距离圈）；被覆盖的敌人整只换成不受灯光影响的青色材质。敌人的延迟落点统一用红橙色，和玩家的技能指示器区分开

## 时间与顿帧

- 命中记录的时间戳是**模拟时间**（`S.t`），顿帧由 `main.js` 的 `stopLeft` 从真实时间里扣掉
- 所以 `dmgtext.layout()` 必须传 `simTime: true`，否则它会按自己的时间扭曲再扣一次，数字会被放大到离谱
- 改顿帧逻辑时用 `G.debug.lay()` 核对：闪白不超过 1，连击总数缩放不超过 1.4

## 改完怎么验

1. `node --check js/*.js` 语法检查
2. `node tools/sim.js 6 17` 无头跑 6 局（`TEAM=1 node tools/sim.js 6 17 0.5` 是四人队），确认没有异常、通关率在预期范围；`node tools/roomtest.js` 跑房间玩法自测，`node tools/battletest.js` 跑战斗房与决策层自测，`node tools/trapstest.js` 跑陷阱躲避自测，`node tools/puzzletest.js` 跑解密自测
3. 浏览器里用 `tools/ab.sh`：`source tools/ab.sh && reload`，再用 `G.debug.act('start')`、`G.debug.node(id)`、`G.debug.ff(秒)` 快进、`G.debug.freeze(true)` 定格、`$AB screenshot screenshots/x.png`
   - 开局进第一间后先看 `G.debug.S.spec`：深度应为 0、等级 12、只刷骷髅兵。不是的话就是流程出了问题（无头模拟发现不了 `main.js` 的流程 bug）
   - 测按住预览：先用 `G.debug.spawn(类型, x, 距离)` 摆好怪物，再派发 `keydown`（或右键 `mousedown`），等几百毫秒后 `G.debug.freeze(true)` 再截图——不定格的话截图前后画面会变
   - 测队伍：控制台里 `G.Meta.save.team = ['rin','jin','lan']` 再 `G.debug.act('start')`；或者 `TEAM=1 node tools/sim.js 6 17 0.5` 跑四人队
   - 测房间：`G.debug.room('dummy')` 木桩试炼（`G.debug.auto(true)` 后 `G.debug.ff(40)` 直接到结算）、`G.debug.room('safe')` 安全屋（`{ npc: 'healer' }`、`{ stalls: [{ type: 'black' }] }`）；走到 NPC / 摊位 / 出口旁按空格互动
   - 新手提示：`G.debug.hints(false)` 关掉、`hints(true)` 重置
   - 试玩记录：`G.debug.playtest(true)`（或网址加 `?playtest`），结算界面会多一块「这一局的时间都花在哪」；性能：`G.debug.perf(true)` 加 `G.debug.stress(100)`；模型合并自检：`G.V.checkMerge('skeleton')`
   - 整局回归：`tools/regress.sh`（驱动脚本 `tools/drive.js` 认得所有界面，遇到不认识的界面就停；跑的时候不要用浏览器做别的事）
   - 测怪物机制：主菜单进「波次模拟」，切到「自定义」勾几只怪，点「开打这一波」；或者在控制台用 `G.debug.act('wave', 'tab:custom')`、`G.debug.act('wavec', 'sk_mage:1')`、`G.debug.act('wavestart')`
   - `tools/ab.sh` 的 `reload` 会先强制重新校验所有脚本再刷新：浏览器按「上次修改时间的 10%」缓存脚本，刚改完就刷新可能还在用旧版
4. 每次操作后跑 `$AB errors --json | python3 -I tools/errcheck.py`，看有没有没见过的报错（agent-browser 的错误记录会跨页面累积，所以要看增量）
5. 看图用 vision-read（`VISION_MODEL=` 置空走兜底链），关键结论用 `G.debug.state()` / `G.debug.nums()` 的数值交叉核对，不要只信视觉模型

## 部署

不要新建端口。成品目录已经软链在 `atomic-site/abyss-corridor`，由端口 51036 的静态站点提供访问；改文件后刷新页面即可。

## 不要做的事

- 不要引入构建工具或打包步骤
- 不要在战斗逻辑里用 `Math.random` 或 `Date.now`，随机性一律走 `S.rnd`（可播种）或 `U.hash`
- 不要把游戏实机素材、截图或音频文件放进仓库
- 不要自动删除 `screenshots/` 里的旧图
