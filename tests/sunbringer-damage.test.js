import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import {
    loadCalculatorContext,
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    buildMeta,
} from "../backend/calculator.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { normalizeRuntimeForBuff, defaultWEngineIdForAgent } from "../core/shared-combat.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { expandCalculationConfigSkillGroups } from "../core/calculationSkillGroups.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"

const catalog = await loadCalculatorContext(fileURLToPath(new URL("../", import.meta.url)))
const agent = catalog.agentsMap.get("sunbringer")
const skills = catalog.agentSkillsMap.get("sunbringer")
const sigWeapon = catalog.wEnginesMap.get("zzz_wiki_2330")
const robinWeapon = catalog.wEnginesMap.get("zzz_wiki_2333")
const robinGroup = catalog.teammateCombatBuffGroups.find(g => g.id === "robin")
const sunbringerTeammateGroup = catalog.teammateCombatBuffGroups.find(g => g.id === "sunbringer")

const approx = (a, b, label, eps = 1e-8) => assert.ok(
    Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)),
    `${label}: expected ${b}, got ${a}`,
)

const core = "agent:sunbringer.corePassive"
const additional = "agent:sunbringer.additionalAbility"
const sigBuff = `wEngine:${sigWeapon.id}.self`
const c1Buff = "agent:sunbringer.cinema.1"
const c4Buff = "agent:sunbringer.cinema.4"
const c6Buff = "agent:sunbringer.cinema.6"

function baseInput(buffs = [], overrides = {}) {
    const defaultCfg = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, overrides.cinemaLevel ?? 0)
    return {
        agentId: "sunbringer",
        wEngineId: sigWeapon.id,
        wEngineModificationLevel: overrides.wEngineModificationLevel ?? 1,
        coreSkillLevel: overrides.coreSkillLevel ?? "F",
        cinemaLevel: overrides.cinemaLevel ?? 0,
        driveDiscs: overrides.driveDiscs ?? [],
        combatBuffs: {
            activeBuffIds: buffs,
            ...(overrides.combatBuffs ?? {}),
        },
        damage: overrides.damage ?? {
            mode: "custom",
            agentLevel: 60,
            selectedEventId: defaultCfg.selectedEventId,
            events: defaultCfg.events,
            target: {
                defense: 953,
                stunned: true,
                stunMultiplier: 1.5,
                resistanceByElement: { fire: 0 },
            },
        },
    }
}

const run = (buffs = [], overrides = {}) => calculateInCombatPanel(catalog, baseInput(buffs, overrides))

// 1. Catalog visibility, schema, maintenance round-trip, and default config
assert.equal(agent.hidden, false)
assert.equal(agent.attribute, "genesis_flare")
assert.equal(agent.damageElement, "fire")
assert.equal(agent.specialty, "armorer")
assert.equal(sigWeapon.hidden, false)
assert.equal(robinWeapon.hidden, false)
assert.equal(buildMeta(catalog).displayAgents.some(a => a.id === "sunbringer"), true)
assert.equal(buildMeta(catalog).displayWEngines.some(w => w.id === sigWeapon.id), true)
assert.equal(buildMeta(catalog).displayWEngines.some(w => w.id === robinWeapon.id), true)
assert.equal(defaultWEngineIdForAgent(catalog.wEngines, "sunbringer"), sigWeapon.id)
assert.equal(agent.defaultTeammates ?? undefined, undefined, "Sunbringer should omit defaultTeammates")
assert.equal(agent.combatBuffs.cinemaDescriptions.length, 6)

const moves = skills.categories.flatMap(c => c.moves)
assert.equal(moves.length, 28)
assert.equal(moves.reduce((n, m) => n + m.rows.length, 0), 71)
assert.equal(moves.find(m => m.id === "ultimate_onward_together").skillType, "ultimate")
assert.equal(moves.find(m => m.id === "ultimate_reshape_all_things").skillType, "ultimate")
assert.deepEqual(moves.find(m => m.id === "special_ex_lantern_eternal_torch").skillTags, ["exSpecial"])
assert.deepEqual(moves.find(m => m.id === "assist_undying_fervor").skillTags, ["assistAttack"])
assert.equal(moves.find(m => m.id === "assist_oath_of_steadfastness").damageBasis, undefined)

for (const [kind, item] of [
    ["agents", agent],
    ["agent-skills", skills],
    ["wEngines", sigWeapon],
    ["wEngines", robinWeapon],
]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `validate ${kind}:${item.id}`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `re-validate cleaned ${kind}:${item.id}`)
    if (kind === "agents") {
        assert.deepEqual(cleaned.emberProfile, item.emberProfile, "cleanAgent must preserve emberProfile")
    }
}

// 2. Lv60 panel, initial CritDMG->CritRate conversion (0.35), Core A-F scaling, and Polar Day
const bare = run([])
// Base DEF = 441 + 446 = 887; defPct = 48% -> outOfCombat DEF = 887 * 1.48 = 1312.76
approx(bare.outOfCombat.base.def, 887, "Lv60 base DEF (441 + 446)")
approx(bare.outOfCombat.panel.def, 887 * 1.48, "Lv60 out-of-combat DEF with R1 weapon")
// Base CritRate = 5% + 6*4.8%(28.8%) + 50%*0.35(17.5%) = 51.3%
approx(bare.outOfCombat.panel.critRate, 0.513, "Lv60 out-of-combat CritRate with 0.35 conversion")

for (const [i, level] of ["none", "A", "B", "C", "D", "E", "F"].entries()) {
    const r = run([core], { coreSkillLevel: level })
    approx(r.inCombat.buffTotals.critRate, [22, 25, 28, 31, 34, 37, 40][i] / 100, `Polar Day CritRate ${level}`)
    approx(r.inCombat.buffTotals.enemyDefReduction, [11, 12.5, 14, 15.5, 17, 18.5, 20][i] / 100, `Polar Day DefIgnore ${level}`)
}

// Positive & negative targeting for corePassive Support Assault +20% (assist_undying_fervor & assist_devout_resolve only)
const hitMove = moveId => run([core], {
    damage: {
        mode: "custom",
        agentLevel: 60,
        events: [{
            id: "single",
            kind: "sharp",
            count: 1,
            stunned: true,
            critMode: "expected",
            skillRef: { agentSkillId: "sunbringer", categoryId: moveId.startsWith("assist") ? "assist" : "basic", moveId, rowId: "damage" },
        }],
        target: { defense: 953, stunned: true, stunMultiplier: 1.5, resistanceByElement: { fire: 0 } },
    },
})
approx(hitMove("assist_undying_fervor").damage.events[0].multipliers.damage, 1.2, "林德薇恩支援突击 +20% 增伤命中")
approx(hitMove("assist_devout_resolve").damage.events[0].multipliers.damage, 1.2, "艾尔妲支援突击 +20% 增伤命中")
approx(hitMove("assist_beacon_aloft").damage.events[0].multipliers.damage, 1.0, "德蕾琪娜支援突击不吃 +20% 增伤")
approx(hitMove("basic_banner_gather_edge").damage.events[0].multipliers.damage, 1.0, "普攻不吃支援突击 +20% 增伤")

// 3. Signature W-Engine 蜃炎梦火 (R1-R5) & 4pc 星之碑
for (let rank = 1; rank <= 5; rank += 1) {
    const r = run([sigBuff], { wEngineModificationLevel: rank })
    approx(r.inCombat.buffTotals.critRate, [20, 22, 24, 26, 28][rank - 1] / 100, `蜃炎梦火 R${rank} critRate`)
    approx(r.inCombat.buffTotals.fireDmg, [20, 23, 26, 29, 32][rank - 1] / 100, `蜃炎梦火 R${rank} fireDmg`)
    approx(r.damage.events[0].multipliers.sharpDmgBonus, [10, 11.5, 13, 14.5, 16][rank - 1] / 100, `蜃炎梦火 R${rank} fireSharpDmg`)
}
const fourMonument = Array.from({ length: 4 }, (_, idx) => ({
    id: `m-${idx}`,
    partition: idx + 1,
    setId: "monument_of_the_star",
    rarity: "S",
    level: 15,
    mainStat: { stat: "hpFlat", value: 0 },
    subStats: [],
}))
const withMonument = run([core, sigBuff, "driveDisc4pc:monument_of_the_star.self"], { driveDiscs: fourMonument })
approx(withMonument.outOfCombat.panel.def, 887 * (1 + 0.48 + 0.16), "星之碑 2件 +16% 防御")
approx(withMonument.inCombat.panel.critRate, 0.513 + 0.40 + 0.20 + 0.12, "星之碑 4件 +12% 暴击")
approx(withMonument.damage.events[0].targetBreakdown.enemyDefReduction, 0.20 + 0.20, "极昼 20% + 星之碑 20% 无视防御")

// 4. Sunbringer teammate buff (armorer-only) + Robin teammate + 星韵流彩
const claretWithSunbringer = calculateInCombatPanel(catalog, {
    agentId: "claret",
    wEngineId: "zzz_wiki_2188",
    coreSkillLevel: "F",
    cinemaLevel: 0,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: ["sunbringer.additional.united_wish"] },
    damage: {
        mode: "custom",
        events: [{
            id: "claret-hit",
            kind: "sharp",
            count: 1,
            stunned: true,
            critMode: "expected",
            skillRef: { agentSkillId: "claret", categoryId: "chain", moveId: "ultimate_hundred_hammers", rowId: "damage" },
        }],
    },
})
approx(claretWithSunbringer.inCombat.panel.lacerationDmg, 1.75, "挽昼队友众愿一心对克拉蕾生效 (+25%)")
const severianWithSunbringer = calculateInCombatPanel(catalog, {
    agentId: "severian_lowell",
    wEngineId: "zzz_wiki_2305",
    coreSkillLevel: "F",
    cinemaLevel: 0,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: ["sunbringer.additional.united_wish"] },
})
approx(severianWithSunbringer.inCombat.panel.lacerationDmg, 0, "挽昼队友众愿一心排除非锋御主控")

const robinDefSpec = robinGroup.buffs.find(b => b.id === "robin.special.guardian_aria")
const robinAt21k = normalizeRuntimeForBuff(robinDefSpec, { effects: { robin_special_guardian_aria_def_flat: { sourceValue: 21000 } } })
const withRobin21k = run(["robin.special.guardian_aria"], {
    combatBuffs: { runtimeInputs: { "robin.special.guardian_aria": robinAt21k } },
})
approx(withRobin21k.inCombat.panel.def, 1312.76 + 400, "知更鸟 21000 HP -> +400 防御")
const withRobin21kAccented = run(["robin.special.guardian_aria", "robin.core.accented_beat"], {
    combatBuffs: { runtimeInputs: { "robin.special.guardian_aria": robinAt21k } },
})
approx(withRobin21kAccented.inCombat.panel.def, 1312.76 + 500, "重音节拍放大 1.25x -> +500 防御")
const withRobin26kAccented = run([
    "robin.core.rousing_aria",
    "robin.special.guardian_aria",
    "robin.core.accented_beat",
    "robin.additional.accent_resonance",
    "robin.cinema_1.melody_def_ignore",
    "robin.cinema_2.followup_res_ignore",
    "robin.cinema_6.guardian_sharp_dmg",
    `wEngine:${robinWeapon.id}.team`,
], {
    combatBuffs: {
        wEngineTeamModificationLevels: { [`wEngine:${robinWeapon.id}.team`]: 5 },
    },
})
approx(withRobin26kAccented.inCombat.panel.def, 1312.76 + 1000, "知更鸟 26000 HP + 重音节拍 -> +1000 防御")
approx(withRobin26kAccented.inCombat.panel.atk, 626, "知更鸟额外能力击破加攻不对挽昼生效")
approx(withRobin26kAccented.inCombat.buffTotals.enemyDefReduction, 0.2, "知更鸟 1 影全队无视 20% 防御")
approx(withRobin26kAccented.inCombat.buffTotals.allResIgnore, 0.15, "知更鸟 2 影全队无视 15% 全抗")
approx(withRobin26kAccented.damage.events[0].multipliers.sharpDmgBonus, 0.15, "知更鸟 6 影全队锐化增伤 15%")
approx(withRobin26kAccented.inCombat.panel.lacerationDmg, 1.5 + 0.24, "星韵流彩 R5 全队锐暴 +24%")
approx(withRobin26kAccented.inCombat.buffTotals.dmgBonus, 0.20 + 0.136 * 2, "激昂咏叹 20% + 星韵流彩 R5 2层 27.2%")
const modifierOnly = run(["robin.core.accented_beat"])
approx(modifierOnly.inCombat.panel.def, 1312.76, "仅勾选重音节拍不能凭空加防御")

// 5. 【烬痕/烬灭】 Settlement: C0, Unpaid marks, Repeated skillGroup, C2, C4 additive, C6 echo, Core off
const sharpSingle = (result, id) => result.damage.events.find(e => e.id === id).singleDamage
const emberEventsOf = result => result.damage.events.filter(e => e.kind === "emberDetonation" || e.kind === "emberC6Echo")

// C0 default rotation: 2 detonations (永昼之炬, 此愿重塑万象)
const c0Default = run([core, additional, sigBuff])
const det0 = emberEventsOf(c0Default)
assert.equal(det0.length, 2, "0影默认循环触发 2 次烬灭结算")
const expectedDet1 = sharpSingle(c0Default, "sunbringer_maim_hit") * 3 * 0.4
    + sharpSingle(c0Default, "sunbringer_banner_gather") * 0.6
    + sharpSingle(c0Default, "sunbringer_ex_endless_night") * 0.6
    + sharpSingle(c0Default, "sunbringer_ex_eternal_torch") * 0.6
const expectedDet2 = sharpSingle(c0Default, "sunbringer_ult_onward") * 0.6
    + sharpSingle(c0Default, "sunbringer_ult_reshape") * 0.6
approx(det0[0].finalDamage, expectedDet1, "0影第1次烬灭（永昼之炬）含3毁伤×40%+3核心招式×60%")
approx(det0[1].finalDamage, expectedDet2, "0影第2次烬灭（此愿重塑万象）含双终结技×60%")
approx(c0Default.damage.emberSettlement.unpaidDamage, 0, "0影默认循环无残留未结算烬痕")

// Unpaid marks: ending on 聚锋 without detonator produces 0 detonation and exact unpaidDamage
const unpaidRes = run([core], {
    damage: {
        mode: "custom",
        events: [{
            id: "only-gather",
            kind: "sharp",
            count: 1,
            stunned: true,
            critMode: "expected",
            skillRef: { agentSkillId: "sunbringer", categoryId: "basic", moveId: "basic_banner_gather_edge", rowId: "damage" },
        }],
    },
})
assert.equal(emberEventsOf(unpaidRes).length, 0)
approx(unpaidRes.damage.emberSettlement.unpaidDamage, sharpSingle(unpaidRes, "only-gather") * 0.6, "未引爆的聚锋记入 unpaidDamage 而不计入总伤")

// Repeated skillGroup order preservation: [Detonator, CoreMove] x 2 -> Detonator, CoreMove, Detonator, CoreMove
const customGroupAgent = structuredClone(agent)
customGroupAgent.skillGroups = [
    ...agent.skillGroups,
    {
        id: "det_then_core",
        name: { zhCN: "先爆后攒" },
        defaultCount: 1,
        minCount: 0,
        step: 1,
        events: [
            {
                id: "grp-det",
                kind: "sharp",
                count: 1,
                stunned: true,
                critMode: "expected",
                skillRef: { agentSkillId: "sunbringer", categoryId: "special", moveId: "special_ex_lantern_eternal_torch", rowId: "damage" },
            },
            {
                id: "grp-core",
                kind: "sharp",
                count: 1,
                stunned: true,
                critMode: "expected",
                skillRef: { agentSkillId: "sunbringer", categoryId: "basic", moveId: "basic_banner_gather_edge", rowId: "damage" },
            },
        ],
    },
]
const customGroupCatalog = { ...catalog, agentsMap: new Map(catalog.agentsMap).set("sunbringer", customGroupAgent) }
const repRes = calculateInCombatPanel(customGroupCatalog, baseInput([core], {
    damage: {
        mode: "custom",
        events: [{ id: "ref-1", kind: "skillGroup", skillGroupId: "det_then_core", count: 2, stunned: true }],
    },
}))
const repDets = repRes.damage.events.filter(e => e.kind === "emberDetonation")
const detSingle = repRes.damage.events.find(e => e.input?.skillRef?.moveId === "special_ex_lantern_eternal_torch").singleDamage
const coreSingle = repRes.damage.events.find(e => e.input?.skillRef?.moveId === "basic_banner_gather_edge").singleDamage
assert.equal(repDets.length, 2)
approx(repDets[0].finalDamage, detSingle * 0.6, "重复技能组第1轮先引爆自身0.6")
approx(repDets[1].finalDamage, (coreSingle + detSingle) * 0.6, "重复技能组第2轮结算第1轮留下的聚锋+第2轮自身")
approx(repRes.damage.emberSettlement.unpaidDamage, coreSingle * 0.6, "第2轮末尾的聚锋留待未结算")

// C2, C4 (additive 1+0.35+0.65 = 2.0), C6 (80% of only ultimate's own deposit), Core disabled
const c2Res = run([core, additional, sigBuff], { cinemaLevel: 2 })
const c2Dets = emberEventsOf(c2Res)
approx(
    c2Dets[0].finalDamage,
    sharpSingle(c2Res, "sunbringer_maim_hit") * 3 * (0.4 * 1.35)
        + sharpSingle(c2Res, "sunbringer_chain") * 2 * (0.3 * 1.35)
        + (sharpSingle(c2Res, "sunbringer_banner_gather") + sharpSingle(c2Res, "sunbringer_ex_endless_night") + sharpSingle(c2Res, "sunbringer_ex_eternal_torch")) * (0.6 * 1.35),
    "2影连携技 40.5% + 核心招式 81% + 毁伤 54%",
)

const c4Res = run([core, additional, sigBuff, c4Buff], { cinemaLevel: 4 })
const c4Dets = emberEventsOf(c4Res)
approx(
    c4Dets[0].finalDamage,
    sharpSingle(c4Res, "sunbringer_maim_hit") * 3 * 0.54
        + sharpSingle(c4Res, "sunbringer_chain") * 2 * 0.405
        + (sharpSingle(c4Res, "sunbringer_banner_gather") + sharpSingle(c4Res, "sunbringer_ex_endless_night")) * 0.81
        + sharpSingle(c4Res, "sunbringer_ex_eternal_torch") * (0.6 * (1 + 0.35 + 0.65)),
    "4影聚锋后首个终结/永昼之炬按加算 1+0.35+0.65 = 120% 积攒烬痕",
)
approx(
    c4Dets[1].finalDamage,
    (sharpSingle(c4Res, "sunbringer_ult_onward") + sharpSingle(c4Res, "sunbringer_ult_reshape")) * 0.81,
    "4影第2次仅触发一次，后续回归 81%",
)

const c6Res = run([core, additional, sigBuff, c1Buff, c4Buff, c6Buff], { cinemaLevel: 6 })
const c6Dets = emberEventsOf(c6Res)
assert.equal(c6Dets.length, 3, "6影产生2次常规烬灭 + 1次6影追加烬灭")
assert.equal(c6Dets[2].kind, "emberC6Echo")
approx(
    c6Dets[2].finalDamage,
    sharpSingle(c6Res, "sunbringer_ult_reshape") * 0.81 * 0.80,
    "6影追加烬灭只按本次大招自身积攒烬痕的 80% 计算，不含前置叠层",
)

const coreDisabled = run([additional, sigBuff, c6Buff], { cinemaLevel: 6 })
assert.equal(emberEventsOf(coreDisabled).length, 0, "关闭核心被动时不触发烬痕/烬灭")

// 6. Full scoring path & strict optimizer parity (standard = compiled = indexed = dense = fixedSet = superBound = Node Worker = brute-force Top10)
function makeDisc(id, partition, setId, mainStat, subStats) {
    return { id, partition, setId, rarity: "S", level: 15, mainStat, subStats }
}

const optStore = {
    driveDiscs: [
        makeDisc("s1-a", 1, "monument_of_the_star", { stat: "hpFlat", value: 2200 }, [{ stat: "critRate", value: 7.2 }, { stat: "defPct", value: 9.6 }]),
        makeDisc("s1-b", 1, "monument_of_the_star", { stat: "hpFlat", value: 2200 }, [{ stat: "critDmg", value: 14.4 }, { stat: "defPct", value: 14.4 }]),
        makeDisc("s2-a", 2, "monument_of_the_star", { stat: "atkFlat", value: 316 }, [{ stat: "critRate", value: 9.6 }, { stat: "defFlat", value: 30 }]),
        makeDisc("s2-b", 2, "woodpecker_electro", { stat: "atkFlat", value: 316 }, [{ stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 9.6 }]),
        makeDisc("s3-a", 3, "monument_of_the_star", { stat: "defFlat", value: 184 }, [{ stat: "critRate", value: 9.6 }, { stat: "defPct", value: 9.6 }]),
        makeDisc("s3-b", 3, "woodpecker_electro", { stat: "defFlat", value: 184 }, [{ stat: "critDmg", value: 19.2 }, { stat: "defPct", value: 4.8 }]),
        makeDisc("s4-a", 4, "monument_of_the_star", { stat: "critRate", value: 24 }, [{ stat: "defPct", value: 14.4 }, { stat: "critDmg", value: 9.6 }]),
        makeDisc("s4-b", 4, "woodpecker_electro", { stat: "critDmg", value: 48 }, [{ stat: "critRate", value: 9.6 }, { stat: "defPct", value: 9.6 }]),
        makeDisc("s5-a", 5, "monument_of_the_star", { stat: "fireDmg", value: 30 }, [{ stat: "critRate", value: 7.2 }, { stat: "defPct", value: 9.6 }]),
        makeDisc("s5-b", 5, "woodpecker_electro", { stat: "defPct", value: 48 }, [{ stat: "critRate", value: 4.8 }, { stat: "penFlat", value: 18 }]),
        makeDisc("s6-a", 6, "monument_of_the_star", { stat: "defPct", value: 48 }, [{ stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 9.6 }]),
        makeDisc("s6-b", 6, "woodpecker_electro", { stat: "defPct", value: 48 }, [{ stat: "critRate", value: 4.8 }, { stat: "defFlat", value: 30 }]),
    ],
}

for (const cinemaLevel of [0, 6]) {
    const buffs = cinemaLevel === 6
        ? [core, additional, sigBuff, c1Buff, c4Buff, c6Buff, "robin.cinema_2.followup_res_ignore"]
        : [core, additional, sigBuff, "robin.cinema_2.followup_res_ignore"]
    const req = {
        ...baseInput(buffs, { cinemaLevel }),
        settings: {
            algorithm: "exact-super-bound",
            fourPieceSetIds: ["monument_of_the_star"],
            twoPieceSetIds: ["woodpecker_electro"],
            topK: 10,
        },
    }
    const setIds = ["monument_of_the_star", "woodpecker_electro"]
    const setCountValues = [4, 2]
    const setIndexById = new Map([["monument_of_the_star", 0], ["woodpecker_electro", 1]])
    const reqForPaths = {
        ...req,
        combatBuffs: { ...req.combatBuffs, activeBuffIds: [...buffs, "driveDisc4pc:monument_of_the_star.self"] },
    }
    const prepared = createInCombatPanelCalculator(catalog, reqForPaths)
    const statIds = ["defPct", "defFlat", "critRate", "critDmg", "fireDmg", "penRatio", "penFlat"]
    const vec = Float64Array.from([48, 184, 38.4, 48, 30, 0, 18])
    const sums = new Map(statIds.map((s, i) => [s, vec[i]]))
    const setCounts = new Map([["monument_of_the_star", 4], ["woodpecker_electro", 2]])
    const legacy = prepared.scoreOnlyFromSummaryLegacy(sums, setCounts).finalDamage
    approx(prepared.scoreOnlyFromSummary(sums, setCounts).finalDamage, legacy, `C${cinemaLevel} compiled`)
    approx(prepared.scoreOnlyFromIndexedSummary(vec, statIds, setCountValues, setIds, setIndexById).finalDamage, legacy, `C${cinemaLevel} indexed`)
    const dense = prepared.compileDensePanelScoreTarget({
        statIds,
        setIds,
        setIndexById,
    })
    approx(dense.scoreDense(vec, setCountValues).finalDamage, legacy, `C${cinemaLevel} dense`)
    approx(dense.compileForSetCounts(setCountValues).scoreScalar(vec).finalDamage, legacy, `C${cinemaLevel} fixedSet`)

    // Exhaustive brute-force oracle over all legal 4+2 combinations
    const bySlot = [1, 2, 3, 4, 5, 6].map(p => optStore.driveDiscs.filter(d => d.partition === p))
    const oracle = []
    function walk(slotIdx, picked) {
        if (slotIdx === 6) {
            const monCount = picked.filter(d => d.setId === "monument_of_the_star").length
            const woodCount = picked.filter(d => d.setId === "woodpecker_electro").length
            if (monCount === 4 && woodCount === 2) {
                const score = calculateInCombatPanel(catalog, {
                    ...req,
                    driveDiscs: picked,
                    combatBuffs: {
                        ...req.combatBuffs,
                        activeBuffIds: [...buffs, "driveDisc4pc:monument_of_the_star.self"],
                    },
                }).damage.totalFinalDamage
                oracle.push({ ids: picked.map(d => d.id), score })
            }
            return
        }
        for (const d of bySlot[slotIdx]) walk(slotIdx + 1, [...picked, d])
    }
    walk(0, [])
    oracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
    assert.ok(oracle.length >= 10)

    const syncRes = optimizeDriveDiscs(catalog, optStore, req)
    const runtimeRes = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, optStore, req)
    const workerRes = await optimizeDriveDiscsAsync(catalog, optStore, {
        ...req,
        settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
    })
    for (const res of [syncRes, runtimeRes, workerRes]) {
        assert.equal(res.results.length, 10, `C${cinemaLevel} Top10 length`)
        res.results.forEach((row, idx) => {
            assert.deepEqual(Object.values(row.driveDiscIdsBySlot), oracle[idx].ids, `C${cinemaLevel} rank ${idx + 1} IDs`)
            approx(row.score, oracle[idx].score, `C${cinemaLevel} rank ${idx + 1} score`)
        })
    }
}

console.log("Sunbringer: Lv60, sharp/ember settlement (C0/C2/C4/C6), Robin & W-Engine buffs, and full optimizer Top10 parity passed")
