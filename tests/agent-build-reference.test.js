import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext } from "../backend/calculator.js"
import {
    TEAMMATE_THRESHOLD_REFERENCES,
    analyzeAgentBuildReference,
} from "../core/agentBuildReference-core.js"
import { analyzeAgentBuildReference as reexportedAnalyzer } from "../core/driveDiscAnalysis-core.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)

// 1. Export parity & teammate reference catalog
assert.equal(reexportedAnalyzer, analyzeAgentBuildReference)
assert.ok(Array.isArray(TEAMMATE_THRESHOLD_REFERENCES) && TEAMMATE_THRESHOLD_REFERENCES.length >= 10)
assert.ok(TEAMMATE_THRESHOLD_REFERENCES.some(item => item.teammateId === "yaojiayin" && item.targetValue === 3429 && item.practicalValue === 3000))
assert.ok(TEAMMATE_THRESHOLD_REFERENCES.some(item => item.teammateId === "youye" && item.targetValue === 3000))

// 2. Ye Shunguang default example with self corePassive + 4pc crit buffs active: overcapped critRate check + withSignature/withoutSignature panels
{
    const baseInput = {
        ...catalog.examples.yeShunguang.input,
        combatBuffs: {
            activeBuffIds: [
                "agent:ye_shunguang.corePassive",
                "wEngine:cloudcleave_radiance.self",
                "driveDisc4pc:scanner-set-fcf8ae93d798.self",
            ],
        },
    }
    const report = analyzeAgentBuildReference(catalog, baseInput)

    assert.equal(report.agent.id, "ye_shunguang")
    assert.ok(report.current.finalDamage > 0)

    const critCapCond = report.conditions.selfConditions.find(c => c.id === "crit-rate-safe-ceiling")
    assert.ok(critCapCond, "Ye Shunguang should inspect in-combat critRate cap condition")
    assert.equal(critCapCond.comparator, "<=")
    assert.equal(critCapCond.status, "overflow", `Expected crit cap overflow on active-buff example build, got ${critCapCond.status} (${critCapCond.currentValue}/${critCapCond.targetValue})`)

    const grad = report.graduationReference
    assert.equal(grad.effectiveRollBudget, 34, "Attack DPS graduation budget should be 34")
    assert.ok(grad.withSignature && grad.withoutSignature, "Both withSignature and withoutSignature scenarios must be present")
    assert.notEqual(grad.withSignature.wEngineId, grad.withoutSignature.wEngineId)
    assert.equal(grad.withSignature.wEngineId, "cloudcleave_radiance")
    assert.equal(grad.withSignature.isCurrentWEngine, true)
    assert.equal(grad.withoutSignature.isCurrentWEngine, false)
    assert.ok(grad.withSignature.finalDamage >= grad.withoutSignature.finalDamage)
    assert.ok(grad.withSignature.outOfCombatPanel.atk > 2000)
    assert.ok(grad.withoutSignature.outOfCombatPanel.atk > 2000)
    assert.ok(Array.isArray(grad.panelRows) && grad.panelRows.some(r => r.stat === "atk") && grad.panelRows.some(r => r.stat === "critRate"))
}

// 3. Teammate threshold auto-detection (Astra Yao / Yuzuha active buffs)
{
    const baseInput = catalog.examples.yeShunguang.input
    const teamReport = analyzeAgentBuildReference(catalog, {
        ...baseInput,
        combatBuffs: {
            activeBuffIds: ["yaojiayin.core_andante_atk", "buff_883a921c63"],
        },
    })
    const activeIds = teamReport.conditions.activeTeammates.map(t => t.teammateId)
    assert.ok(activeIds.includes("yaojiayin"), "Should detect Astra Yao buff when activeBuffIds includes yaojiayin.core_andante_atk")
    assert.ok(activeIds.includes("youye"), "Should detect Yuzuha buff when activeBuffIds includes buff_883a921c63")
}

// 4. Evelyn Chevalier (80% in-combat critRate threshold)
{
    const evelyn = catalog.agentsMap.get("evelyn_chevalier")
    assert.ok(evelyn)
    const report = analyzeAgentBuildReference(catalog, {
        agentId: "evelyn_chevalier",
        agentLevel: 60,
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_156",
        driveDiscs: [],
        damage: {
            selectedEventId: "direct-hit",
            events: [{ id: "direct-hit", kind: "direct", label: "Direct Hit", skillMultiplier: 1, critMode: "expected", count: 1 }],
        },
    })
    const crCond = report.conditions.selfConditions.find(c => c.stat === "critRate" && c.targetValue === 80)
    assert.ok(crCond, "Evelyn should expose 80% critRate threshold condition")
    assert.equal(crCond.status, "unmet")
    assert.ok(report.graduationReference.withSignature.inCombatPanel.critRate * 100 >= 79.9, "Evelyn graduation should target >= 80% critRate")
}

// 5. Velina (2.88 energyRegen cap) & Jane Doe (375/420 AP) & Fioni (255 AM)
{
    const velinaReport = analyzeAgentBuildReference(catalog, {
        agentId: "velina",
        agentLevel: 60,
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_215",
        driveDiscs: [],
        damage: {
            selectedEventId: "direct-hit",
            events: [{ id: "direct-hit", kind: "direct", label: "Direct Hit", skillMultiplier: 1, critMode: "expected", count: 1 }],
        },
    })
    assert.ok(
        velinaReport.conditions.selfConditions.some(c => c.stat === "energyRegen" && Math.abs(c.targetValue - 2.88) < 0.02),
        "Velina should expose ~2.88 ER cap condition",
    )
    assert.equal(velinaReport.graduationReference.effectiveRollBudget, 28, "Velina (anomaly) graduation budget should be 28")

    const janeReport = analyzeAgentBuildReference(catalog, {
        agentId: "jane_doe",
        agentLevel: 60,
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_212",
        driveDiscs: [],
        damage: {
            selectedEventId: "anomaly-hit",
            events: [{ id: "anomaly-hit", kind: "anomaly", label: "Assault", attribute: "physical", critMode: "expected", count: 1 }],
        },
    })
    assert.ok(
        janeReport.conditions.selfConditions.some(c => c.stat === "anomalyProficiency" && c.targetValue === 420),
        "Jane Doe should expose 420 AP condition",
    )
    assert.equal(janeReport.graduationReference.effectiveRollBudget, 28, "Anomaly graduation budget should be 28")

    const fioniReport = analyzeAgentBuildReference(catalog, {
        agentId: "fioni",
        agentLevel: 60,
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_212",
        driveDiscs: [],
        damage: {
            selectedEventId: "direct-hit",
            events: [{ id: "direct-hit", kind: "direct", label: "Direct Hit", skillMultiplier: 1, critMode: "expected", count: 1 }],
        },
    })
    assert.ok(
        fioniReport.conditions.selfConditions.some(c => c.stat === "anomalyMastery" && c.targetValue === 255),
        "Fioni should expose 255 AM cap condition",
    )
}

// 6. Armorer (Claret) with zzz_wiki_2121 (1000/1800 DEF) and >100% CritRate NOT marked as overflow
{
    const claretReport = analyzeAgentBuildReference(catalog, {
        agentId: "claret",
        agentLevel: 60,
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_2189",
        driveDiscs: [
            { id: "c1", setId: "zzz_wiki_2121", partition: 1, rarity: "S", level: 15, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "critRate", value: 30 }] },
            { id: "c2", setId: "zzz_wiki_2121", partition: 2, rarity: "S", level: 15, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 30 }] },
            { id: "c3", setId: "zzz_wiki_2121", partition: 3, rarity: "S", level: 15, mainStat: { stat: "defFlat", value: 184 }, subStats: [{ stat: "critRate", value: 30 }] },
            { id: "c4", setId: "zzz_wiki_2121", partition: 4, rarity: "S", level: 15, mainStat: { stat: "critRate", value: 24 }, subStats: [{ stat: "critRate", value: 30 }] },
        ],
        damage: {
            selectedEventId: "direct-hit",
            events: [{ id: "direct-hit", kind: "direct", label: "Direct Hit", skillMultiplier: 1, critMode: "expected", count: 1 }],
        },
    })
    assert.equal(
        claretReport.conditions.selfConditions.some(c => c.comparator === "<=" && c.stat === "critRate"),
        false,
        "Armorer agents benefit from critRate > 100% and should not be flagged for crit overflow",
    )
    assert.ok(
        claretReport.conditions.selfConditions.some(c => c.stat === "def" && c.targetValue === 1800),
        "Armorer 4pc set zzz_wiki_2121 should expose 1800 out-of-combat DEF condition",
    )
}

// 7. Alice Thymefield with defaultCalculationConfig (real anomaly scenario)
{
    const alice = catalog.agentsMap.get("alice_thymefield")
    assert.ok(alice?.defaultCalculationConfig)
    const aliceReport = analyzeAgentBuildReference(catalog, {
        agentId: "alice_thymefield",
        agentLevel: 60,
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_212",
        driveDiscs: [],
        damage: alice.defaultCalculationConfig,
    })
    assert.ok(aliceReport.graduationReference.withSignature.finalDamage > 0)
    assert.ok(aliceReport.graduationReference.withoutSignature.finalDamage > 0)
}

console.log("agent build reference tests passed")
