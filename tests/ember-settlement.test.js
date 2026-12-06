import assert from "node:assert/strict"

import { loadCatalog } from "../backend/calculator.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { buildMeta, calculateInCombatPanel, createInCombatPanelCalculator } from "../core/calculator-core.js"
import { expandCalculationEvents } from "../core/calculationSkillGroups.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import {
    compileEmberSettlementPlan,
    emberEffectiveDamageMultiplier,
    evaluateEmberSettlement,
    resolveEmberProfile,
} from "../core/emberSettlement.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { GENERATED_HIT_TOTAL_ROW_ID } from "../core/skillMultiplierCandidates.js"

function approx(actual, expected, message) {
    assert.ok(Math.abs(actual - expected) <= 1e-10 * Math.max(1, Math.abs(expected)), `${message}: ${actual} vs ${expected}`)
}

const armMoveId = "basic_blood_forge"
const finishMoveId = "ultimate_hundred_hammers"
const emberProfile = resolveEmberProfile({ emberProfile: {
    id: "ember-test",
    coreDepositMoveIds: [armMoveId, finishMoveId],
    maimRowIds: ["maim"],
    detonationMoveIds: [finishMoveId],
    c4ArmMoveIds: [armMoveId],
    c6EchoTriggerMoveIds: [finishMoveId],
} })

function sharp(id, moveId, count, rowId = "damage", categoryId = "basic") {
    return {
        id, kind: "sharp", damageElement: "fire", count, critMode: "nonCrit",
        skillRef: { moveId, rowId, categoryId },
    }
}

const other = sharp("other", "other", 0.5)
const arm = sharp("arm", armMoveId, 2.5, GENERATED_HIT_TOTAL_ROW_ID)
const finish = sharp("finish", finishMoveId, 2, "damage", "chain")
const maim = sharp("maim", armMoveId, 1, "maim")
const skillGroups = [{ id: "repeat", defaultCount: 2.5, events: [arm, finish, maim] }]
const rawEvents = [
    other,
    { ...finish, id: "direct", kind: "direct", count: 1 },
    { id: "empty", kind: "skillGroup", skillGroupId: "repeat", count: 0 },
    { id: "loop", kind: "skillGroup", skillGroupId: "repeat" },
    { ...other, id: "tail", count: 1.25 },
]
const expandedEvents = expandCalculationEvents(rawEvents, { skillGroups }, { strict: true }).events
assert.deepEqual(expandedEvents.map(event => event.count), [0.5, 1, 6.25, 5, 2.5, 1.25])

const plan = compileEmberSettlementPlan({ rawEvents, expandedEvents, agent: { emberProfile }, skillGroups, cinemaLevel: 6 })
assert.equal(plan.c4Triggered, true)
assert.equal(plan.c6Triggered, true)
assert.equal(plan.detonations.length, 12)
const [detonation, echo, nextDetonation] = plan.detonations
assert.deepEqual(detonation.contributors.map(source => [source.sourceEventIndex, source.occWeight]), [
    [0, 0.5], [2, 1], [2, 1], [2, 0.5], [3, 1],
])
approx(detonation.contributors.at(-1).effectiveRatio, 0.6 * (1 + 0.35 + 0.65), "C2 and C4 add")
assert.equal(detonation.contributors.at(-1).c4Enhanced, true)
assert.equal(nextDetonation.contributors[0].c4Enhanced, false)
assert.deepEqual(echo.contributors.map(source => source.sourceEventIndex), [3])
approx(echo.contributors[0].weight, 0.6 * (1 + 0.35 + 0.65) * 0.8, "echo only includes this finisher")
approx(plan.paidWeightByEventIndex.get(0), 0.5 * 0.3 * 1.35, "standalone fractional deposit")
assert.equal(plan.paidWeightByEventIndex.has(1), false, "direct hits cannot detonate or deposit")
approx(plan.paidWeightByEventIndex.get(2), 6.25 * 0.6 * 1.35, "all arm occurrences are paid")
approx(plan.paidWeightByEventIndex.get(3), (1.2 + 4 * 0.81) * 1.8, "all finisher occurrences and echoes are paid")
approx(plan.paidWeightByEventIndex.get(4), 2 * 0.4 * 1.35, "Maim rows take precedence over core moves")
approx(plan.unpaidWeightByEventIndex.get(4), 0.5 * 0.4 * 1.35, "last group iteration leaves Maim unpaid")
approx(plan.unpaidWeightByEventIndex.get(5), 1.25 * 0.3 * 1.35, "standalone tail remains unpaid")
approx(emberEffectiveDamageMultiplier(plan, 3, 5), (5 + (1.2 + 4 * 0.81) * 1.8) / 5, "optimizer weight")
assert.equal(emberEffectiveDamageMultiplier(plan, 5, 1.25), 1)

const eventResults = [100, 1000, 200, 300, 400, 500].map(singleDamage => ({ singleDamage }))
const settlement = evaluateEmberSettlement({ emberPlan: plan, eventResults })
approx(settlement.events[0].finalDamage, 100 * 0.2025 + 200 * 2.5 * 0.81 + 300 * 1.2, "detonation sums settled source damage")
approx(settlement.events[1].finalDamage, 300 * 1.2 * 0.8, "C6 echo damage")
approx(settlement.unpaidDamage, 400 * 0.5 * 0.54 + 500 * 1.25 * 0.405, "unpaid damage")
assert.equal(settlement.events[0].synthetic, true)
assert.deepEqual(settlement.events[1].whiteBoxRows.map(row => row.label), ["结算机制", "烬痕来源明细", "最终伤害"])
assert.equal(evaluateEmberSettlement({ emberPlan: plan, eventResults, includeWhiteBox: false }).events[0].whiteBoxRows.length, 0)

const unarmedPlan = compileEmberSettlementPlan({
    expandedEvents: [arm, finish, maim, other], agent: { emberProfile },
})
assert.equal(unarmedPlan.c4Triggered, false)
assert.equal(unarmedPlan.c6Triggered, false)
approx(unarmedPlan.paidWeightByEventIndex.get(0), 2.5 * 0.6, "C0 core deposit")
approx(unarmedPlan.paidWeightByEventIndex.get(1), 2 * 0.6, "C0 finisher deposits before detonation")
assert.equal(unarmedPlan.unpaidWeightByEventIndex.has(3), false, "C0 other sharp hits do not deposit")
assert.equal(compileEmberSettlementPlan({ agent: { emberProfile }, corePassiveEnabled: false }), null)
assert.equal(resolveEmberProfile({ emberProfile: [] }), null)

const catalog = await loadCatalog("data", "examples")
const originalAgent = catalog.agentsMap.get("claret")
const agent = {
    ...originalAgent,
    attribute: "genesis_flare",
    damageElement: "fire",
    emberProfile,
    combatBuffs: { corePassive: { name: { zhCN: "烬痕" }, effects: [] } },
    skillGroups: [{ id: "loop", events: [{ ...arm, count: 1 }, { ...finish, count: 1 }] }],
}
catalog.agentsMap.set(agent.id, agent)
catalog.agents = catalog.agents.map(item => item.id === agent.id ? agent : item)
assert.deepEqual(buildMeta(catalog).agents.find(item => item.id === agent.id).emberProfile, emberProfile)

const input = {
    agentId: agent.id,
    wEngineId: "zzz_wiki_2189",
    coreSkillLevel: "F",
    cinemaLevel: 6,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: [`agent:${agent.id}.corePassive`] },
    damage: {
        mode: "custom",
        events: [{ id: "ref", kind: "skillGroup", skillGroupId: "loop", count: 2 }],
        selectedEventId: "ref",
        target: { resistance: 40 },
    },
}
const full = calculateInCombatPanel(catalog, input).damage
const [armResult, finishResult, firstDetonation, firstEcho, secondDetonation, secondEcho] = full.events
assert.equal(full.selectedEventId, "ref__arm")
assert.equal(armResult.input.generatedSkillComponents.length, 4)
assert.equal(armResult.input.damageElement, "fire")
approx(firstDetonation.finalDamage, 0.81 * armResult.singleDamage + 1.2 * finishResult.singleDamage, "first repeated group")
approx(secondDetonation.finalDamage, 0.81 * (armResult.singleDamage + finishResult.singleDamage), "second repeated group")
approx(firstEcho.finalDamage, 0.96 * finishResult.singleDamage, "first ultimate echo")
approx(secondEcho.finalDamage, 0.648 * finishResult.singleDamage, "second ultimate echo")
const expectedTotal = 2.0 * (armResult.singleDamage + finishResult.singleDamage)
    + 1.62 * armResult.singleDamage + (1.2 + 0.81) * 1.8 * finishResult.singleDamage
approx(full.totalFinalDamage, expectedTotal, "white-box grand total")

const inactiveInput = { ...input, combatBuffs: { activeBuffIds: [] } }
const inactiveResult = calculateInCombatPanel(catalog, inactiveInput).damage
assert.equal(inactiveResult.events.length, 2)
assert.equal(inactiveResult.emberSettlement, undefined)
const inactiveScore = createInCombatPanelCalculator(catalog, inactiveInput).scoreOnlyFromSummary(new Map(), new Map())
approx(inactiveScore.finalDamage, inactiveResult.totalFinalDamage, "inactive core passive scoring")
const unpaidInput = { ...input, damage: { events: [arm] } }
const unpaidResult = calculateInCombatPanel(catalog, unpaidInput).damage
assert.equal(unpaidResult.events.length, 1)
approx(unpaidResult.emberSettlement.unpaidDamage, unpaidResult.events[0].finalDamage * 0.81, "unpaid marks in the result summary")

const calculator = createInCombatPanelCalculator(catalog, input)
assert.ok(calculator.optimizerStatMetadata().relevantStatIds.includes("allResIgnore"))
const statIds = ["defFlat", "allResIgnore"]
const dense = calculator.compileDensePanelScoreTarget({ statIds, setIds: [] })
const fixed = dense.compileForSetCounts(new Int16Array())
assert.equal(fixed.scoreKernel, "compiled-objective-fixed-sets")
for (const values of [[0, 0], [0, 10], [50, 10]]) {
    const stats = new Map(statIds.map((stat, index) => [stat, values[index]]))
    const vector = new Float64Array(values)
    const legacy = calculator.scoreOnlyFromSummaryLegacy(stats, new Map()).finalDamage
    for (const [label, score] of [
        ["compiled", calculator.scoreOnlyFromSummary(stats, new Map()).finalDamage],
        ["dense", dense.scoreDense(vector, new Int16Array()).finalDamage],
        ["fixed scalar", fixed.scoreScalar(vector).finalDamage],
        ["fixed objective", fixed.scoreObjectiveScalar(vector).finalDamage],
        ["combined bound", fixed.scoreCombinedScalar(
            new Float64Array(2), { indexes: [0], values: [values[0]] }, null, { indexes: [1], values: [values[1]] },
        ).finalDamage],
    ]) {
        approx(score, legacy, label)
    }
    if (values[1] === 0) approx(legacy, expectedTotal, "legacy grand total")
    else assert.ok(legacy > expectedTotal, "all-element resistance ignore increases the Ember scoring target")
}

const fourPieceSetId = "woodpecker_electro"
const twoPieceSetId = "hormone_punk"
const driveDiscs = catalog.example.input.driveDiscs.map(disc => ({
    ...disc, ownerId: "default", setId: disc.partition <= 4 ? fourPieceSetId : twoPieceSetId,
}))
driveDiscs.push({ ...driveDiscs[4], id: "ember-res-ignore", subStats: [{ stat: "allResIgnore", value: 10, mode: "pct" }] })
const workerInput = structuredClone({
    ...input,
    settings: {
        algorithm: "exact-super-bound", objective: "damage", fourPieceSetId, twoPieceSetId, disableParallel: true,
        mainStatLimits: { 4: [], 5: [], 6: [] },
    },
})
const workerStore = { currentOwnerId: "default", owners: [{ id: "default" }], driveDiscs }
const job = createDriveDiscOptimizerRuntime().createJob(structuredClone(catalog), workerStore, workerInput)
const optimized = await job.run()
assert.equal(optimized.results.length, 2, JSON.stringify(optimized.error))
for (const result of optimized.results) {
    const exact = calculateInCombatPanel(catalog, { ...input, driveDiscs: result.driveDiscs }).damage
    approx(result.score, exact.totalFinalDamage, "browser optimizer runtime score matches the white box")
}

const profileErrors = profile => validateMaintenanceItem("agents", { ...agent, emberProfile: profile }).errors
assert.equal(profileErrors(emberProfile).some(error => /^(attribute|damageElement|emberProfile)/u.test(error)), false)
for (const [profile, path] of [
    [null, "emberProfile"],
    [[], "emberProfile"],
    [{ ...emberProfile, id: 1 }, "emberProfile.id"],
    [{ ...emberProfile, coreDepositRatio: -1 }, "emberProfile.coreDepositRatio"],
    [{ ...emberProfile, c2DepositBonus: "0.35" }, "emberProfile.c2DepositBonus"],
    [{ ...emberProfile, c4ArmMoveIds: [3] }, "emberProfile.c4ArmMoveIds"],
]) {
    assert.ok(profileErrors(profile).some(error => error.startsWith(`${path}:`)), path)
}
assert.ok(validateMaintenanceItem("agents", { ...agent, damageElement: "genesis_flare" }).errors
    .some(error => error.startsWith("damageElement:")))
assert.deepEqual(cleanMaintenanceItem("agents", { ...agent, emberProfile: {
    ...emberProfile,
    id: " ember-test ",
    coreDepositMoveIds: [` ${armMoveId} `, finishMoveId],
} }).emberProfile, emberProfile)
assert.deepEqual(cleanMaintenanceItem("agents", { ...agent, emberProfile: null }).emberProfile, null)

console.log("Ember settlement, maintenance validation and optimizer scoring: ok")
