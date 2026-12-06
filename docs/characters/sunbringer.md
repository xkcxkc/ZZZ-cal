# 挽昼（`sunbringer`）

| 项目 | 内容 |
| --- | --- |
| 游戏 ID | `1601` |
| 首页与优化器 | **公开显示**（`hidden: false`） |
| 专武 | 蜃炎梦火（`zzz_wiki_2330`，游戏 ID `14160`） |
| 资料来源 | 官方百科角色 2290（修订 `1796356910`）、专武 2330（修订 `1796278380`）、Nanoka 3.4 角色 `1601`；配套队友知更鸟 2293（修订 `1796477556`）、星韵流彩 2333（修订 `1796178526`）；2026-12-05 至 2026-12-06 读取 |
| 实现核对 | 2026-12-06；本地分支 `feat/sunbringer-local` |
| 验证入口 | `npm run test:sunbringer-damage`、`npm run test:sharp-damage`；[烬痕核心](../../core/emberSettlement.js) |

本文件覆盖挽昼（`sunbringer`）的火属性锋御/锐化输出、专属【烬痕/烬灭】结算、专武「蜃炎梦火」，以及同步补齐的 3.4 配套队友「知更鸟」（`robin`）与音擎「星韵流彩」（`zzz_wiki_2333`）。通用锋御规则见[克拉蕾](claret.md)与[建模说明](../modeling.md)。

## 来源与取值边界

- **显示属性与结算元素**：`attribute` 为新增显示枚举 `genesis_flare`（燎源），结算元素 `damageElement` 为 `fire`（火）。`requirement.attribute: "fire"` 按显示属性匹配会排除燎源角色，因此专武与自身效果一律使用 `fireDmg`、`fireSharpDmg`、`fireResIgnore` 而非 `requirement.attribute`。
- **百科与客户端数值对照（19 处笔误）**：官方百科 2290 技能表中存在 19 处手工录入笔误或四舍五入截断（如 `支援突击：不灭热忱` 2 级写作 `575..6%`、`终结技：「此愿，重塑万象」` 失衡倍率 2/12 级写作 `639.9%`/`955.9%`，而 Nanoka `1601` 客户端线性公式分别为 `693.9%`/`995.9%`，以及若干百分位 `0.01%~0.09%` 偏差）。技能表 28 个带倍率招式 × 16 级全部采用 Nanoka 3.4 客户端精确线性表 `(main + (lv - 1) × growth) / 100`。
- **配套音擎名称差异**：官方百科 2333 标题为「星韵流转」，客户端与 Enka 上游（`14166`）实装名为「星韵流彩」；目录按客户端与 Enka 实装名录入「星韵流彩」（`zzz_wiki_2333`），以便与游戏及展柜导入一致。
- **核心被动 A–F 数值**：极昼暴击率提升 `22%/25%/28%/31%/34%/37%/40%`，无视防御 `11%/12.5%/14%/15.5%/17%/18.5%/20%`；A–F 节点每级 `+4.8%` 面板暴击率（满级 `+28.8%`）。

## 默认计算目标

按用户确认配置 0 影单次失衡爆发循环（`defaultCalculationConfig`：`mode: "custom"`、`cinemaLevel: 0`、无预设 `defaultTeammates`，队友由用户在工作台手动选择）：

1. `sunbringer_maim_hit`：`普通攻击：斩棘` 毁伤伤害倍率（`maim_damage`）×3（失衡、期望锐暴）
2. `sunbringer_chain`：`连携技：「筑万众之梦」` ×2
3. `sunbringer_banner_gather`：`普通攻击：执旌·聚锋` ×1
4. `sunbringer_ex_endless_night`：`强化特殊技：焚夜·长暗终焉` ×1
5. `sunbringer_ex_eternal_torch`：`强化特殊技：燃灯·永昼之炬` ×1（引爆前面累计的全部烬痕）
6. `sunbringer_ult_onward`：`终结技：「此行，共赴前路」` ×1
7. `sunbringer_ult_reshape`：`终结技：「此愿，重塑万象」` ×1（再次引爆双终结技累计烬痕）

同时提供两个常用普攻技能组（`斩棘1至4段` `thorn_cleave_string` 与 `执旌1至4段` `banner_wield_string`），默认次数 1、步长 1、不自动纳入管理员默认循环。

## 专属机制与建模假设

| 原文效果 | 来源归属 | 触发条件 | 作用目标 | 乘区/字段 | 成长/上限 | 默认状态 | 建模边界 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 锐化伤害、防御力基础、0–200% 二次锐暴 | 核心被动 | 始终生效 | 全部招式 | `sharpProfile`（`def`、`150%`、`200%`） | — | 核心启用 | 同[克拉蕾](claret.md)共享 `core/sharpDamage.js` |
| 每 1% 初始暴伤提升 0.35% 初始暴击率 | 核心被动 | 始终生效 | 局外面板 | `derived` `critDmg → critRate`（ratio `35`） | 无上限 | 核心启用 | 在局外汇总、先于局内公式与锐暴判定 |
| 极昼：暴击率与无视防御提升 | 核心被动 | 接战/强特/聚锋 | 全局面板/目标 | `critRate`、`enemyDefIgnore`（`corePassiveScaling`） | 基础至 F：`22%→40%`、`11%→20%` | 覆盖率 `1` | 持续时间 20 秒不模拟，靠覆盖率调节 |
| 艾尔妲与林德薇恩支援突击增伤 20% | 核心被动 | 对应招式命中 | 仅 `assist_undying_fervor` 与 `assist_devout_resolve` | `skillTargets` `specific` + `dmgBonus` `20` | 固定 `20%` | 覆盖率 `1` | 排除德蕾琪娜 `assist_beacon_aloft` 及其他招式 |
| 【烬痕】积攒与【烬灭】直接扣血 | 核心被动 + 2/4/6 影 | 核心被动启用且事件顺序执行 | `emberProfile` + `core/emberSettlement.js` | 合成事件 `emberDetonation` / `emberC6Echo` | C0：核心 5 招 `60%`、毁伤 `40%`；C2：其余锐化 `30%` 且全额 `×1.35`；C4：首次聚锋后下个引爆招式再 `+65%`；C6：重塑万象自身 `80%` | 按当前影画自动生效 | **C2+C4 采用同区加算 `1 + 0.35 + 0.65 = 2.0`**（用户裁定）；未被引爆的尾部余烬计入 `unpaidDamage` 不加进总伤；不模拟残痕层数与斩杀线击溃 |
| 众愿一心：全队锋御锐暴伤害 +25% | 额外能力 | 击破/防护/其他锋御队友 | 自身/队友（限 `armorer`） | `lacerationDmg` `+25` | 固定 `25%` | 自身与队友条目均默认覆盖率 `1` | 队友条目 `sunbringer.additional.united_wish` 带 `requirement.specialty: "armorer"` |
| 无视敌人 15% 火抗 | 影画一 | 始终 | 火伤 | `fireResIgnore` `15` | 固定 `15%` | 影画等级启用 | 愿火回复与残痕积蓄效率不建模 |
| 其他锐化 30% 攒烬痕 + 全额 +35% | 影画二 | 2 影以上 | 烬痕结算 | `emberProfile` | `0.3` / `+0.35` | 影画等级启用 | 喧响回复与上限提升不建模 |
| 造成伤害提升 10% + 聚锋后下招 +65% 烬痕 | 影画四 | 4 影以上 | 全局增伤 / 首次聚锋后引爆 | `dmgBonus` `10` + `c4NextFinisherDepositBonus: 0.65` | 1 次 | 影画等级启用 | 入场 1000 喧响不建模 |
| 无视 15% 防御力 + 重塑万象 80% 追加烬灭 | 影画六 | 6 影 | 目标防御 / `ultimate_reshape_all_things` | `enemyDefIgnore` `15` + `emberC6Echo` | `0.8` | 影画等级启用 | 只按本次大招自身登记的烬痕量 ×80%，不含前置叠层 |
| 蜃炎梦火（R1–R5） | 专武 | 强特或接战 | 自身面板/火伤/火锐化 | `critRate` `20→28`、`fireDmg` `20→32`、`fireSharpDmg` `10→16` | 5 档精炼 | 覆盖率 `1` | 无 `requirement.attribute` 以避免排除 `genesis_flare` |
| 知更鸟队友 Buff + 星韵流彩（R1–R5） | 配套队友/音擎 | 护盾/追击/幕后协奏 | 全队/限定定位 | `robin`（激昂 `dmgBonus 20`、守护咏叹公式 `defFlat 0→800` + 重音节拍 `×1.25`、击破加攻 `800`、C1 20% 降/无视防、C2 15% 全抗无视、C6 15% 锐化增伤）与 `zzz_wiki_2333`（锐暴 `15→24` + 2层全伤 `8.5→13.6`） | 见各自条目 | 覆盖率 `1` | 守护咏叹按 12 级特殊技最高 800（重音节拍后 1000），护盾量与锐能回复不建模 |

## 验收边界

- `tests/sunbringer-damage.test.js` 验证 Lv60 面板、初始暴伤 `0.35` 转换、核心 A–F 极昼成长、支援突击 `+20%` 正反例、专武 R1–R5、星之碑 4 件套、挽昼队友条目（含克拉蕾/赛维里安正反例）、知更鸟 21k/26k HP + 重音节拍 `×1.25` + 星韵流彩 R5、0/2/4/6 影【烬痕/烬灭】与未引爆余烬、重复技能组顺序保留，以及普通/白盒/compiled/indexed/dense/fixedSet/严格优化器/Node 2 线程 Worker 与全组合穷举 Top 10 一致性。
- `tests/ember-settlement.test.js` 单独锁定 `core/emberSettlement.js` 各边界用例。

## 交付核对

- 角色条目（`data/agents.json`）：完成
- 技能表（`data/agent_skills.json`）：完成（28 招式、71 行）
- 专武与配套音擎（`data/w_engines.json`）：完成（`zzz_wiki_2330`、`zzz_wiki_2333`）
- 队友条目（`data/combat_buffs.json`）：完成（`sunbringer`、`robin`）
- Enka 映射（`data/enka_zzz_mapping.json`）：完成（升级至提交 `9d65ef057a72afdc2f66f93fc793af5faf21e23f`）
- 头像与缩略图（`webapp/public/assets/`）：完成（4 张原图 + 185 缩略图校验通过）
- 来源快照（`docs/sources/`）：完成（5 份快照已登记）
- 专属测试与 `npm test` 接入（`tests/sunbringer-damage.test.js`、`package.json`、`scripts/ci-test-groups.js`）：完成
- 目录基线（`tests/skill-targets.test.js`、`tests/formula.test.js`、`tests/enka-import.test.js`、`tests/enka-server.test.js`）：完成
- 角色索引与变更日志：完成

## 未建模与待核实

- 残痕积蓄效率（如 1 影 `+10%` 残痕积蓄效率）、愿火/链齿/旗令/愿核/锐能/喧响回复时间线与直接击溃斩杀线均不建模，仅保留原文说明。
- 2 影（`+35%`）与 4 影（`+65%`）同时作用时的实机叠加方式待实测核对，当前按用户决定采用同区加算（`×2.0`）。
- 已知通用现象：`core/calculator-core.js` 仍将 `enemyDefIgnore` 与 `enemyDefReduction` 合并累加（详见[建模说明](../modeling.md)）。
