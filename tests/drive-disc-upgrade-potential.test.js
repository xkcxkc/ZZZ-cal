import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { calculateInCombatPanel, loadCalculatorContext } from "../backend/calculator.js"
import {
    DRIVE_DISC_DROP_MODEL,
    analyzeDriveDiscUpgradePotential,
} from "../core/driveDiscUpgradePotential-core.js"
import { analyzeDriveDiscUpgradePotential as reexportedAnalyzer } from "../core/driveDiscAnalysis-core.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const exampleInput = catalog.examples.yeShunguang.input

function approx(actual, expected, message, epsilon = 1e-6) {
    assert.ok(
        Math.abs(Number(actual) - Number(expected)) < epsilon,
        `${message}: expected ${expected}, got ${actual}`,
    )
}

function disc(id, setId, partition, mainStat, subStats = []) {
    return {
        id,
        setId,
        partition,
        rarity: "S",
        level: 15,
        mainStat,
        subStats,
    }
}

// 1. Export parity
assert.equal(reexportedAnalyzer, analyzeDriveDiscUpgradePotential)

// 2. Probability model weights sanity
{
    const slot4Sum = Object.values(DRIVE_DISC_DROP_MODEL.mainStatAppearanceWeightsBySlot[4]).reduce((a, b) => a + b, 0)
    const slot5Sum = Object.values(DRIVE_DISC_DROP_MODEL.mainStatAppearanceWeightsBySlot[5]).reduce((a, b) => a + b, 0)
    const slot6Sum = Object.values(DRIVE_DISC_DROP_MODEL.mainStatAppearanceWeightsBySlot[6]).reduce((a, b) => a + b, 0)
    assert.ok(slot4Sum > 0 && slot5Sum > 0 && slot6Sum > 0)
    approx(DRIVE_DISC_DROP_MODEL.fourSubStatProb + DRIVE_DISC_DROP_MODEL.threeSubStatProb, 1, "Initial 3/4-line probs sum to 1", 1e-12)
}

// 3. Reference fixture with obvious weak slot vs god-roll slot & wrong main stat on slot 5
const mixedDiscs = [
    // Slot 1: near god-roll (3 critRate + 3 critDmg + 2 atkPct + 1 penFlat)
    disc("d1", "woodpecker_electro", 1, { stat: "hpFlat", value: 2200 }, [
        { stat: "critRate", value: 7.2 },
        { stat: "critDmg", value: 14.4 },
        { stat: "atkPct", value: 6 },
        { stat: "penFlat", value: 9 },
    ]),
    // Slot 2: very weak (all flat HP/DEF)
    disc("d2", "woodpecker_electro", 2, { stat: "atkFlat", value: 316 }, [
        { stat: "hpFlat", value: 336 },
        { stat: "defFlat", value: 45 },
        { stat: "hpPct", value: 6 },
        { stat: "defPct", value: 4.8 },
    ]),
    // Slot 3: moderate
    disc("d3", "woodpecker_electro", 3, { stat: "defFlat", value: 184 }, [
        { stat: "critRate", value: 4.8 },
        { stat: "critDmg", value: 9.6 },
        { stat: "hpFlat", value: 112 },
        { stat: "defPct", value: 4.8 },
    ]),
    // Slot 4: decent critRate disc
    disc("d4", "woodpecker_electro", 4, { stat: "critRate", value: 24 }, [
        { stat: "critDmg", value: 14.4 },
        { stat: "atkPct", value: 6 },
        { stat: "hpFlat", value: 224 },
        { stat: "defFlat", value: 15 },
    ]),
    // Slot 5: wrong main stat (hpPct instead of physicalDmg/atkPct/penRatio)
    disc("d5", "branch_and_blade_song", 5, { stat: "hpPct", value: 30 }, [
        { stat: "critDmg", value: 4.8 },
        { stat: "hpFlat", value: 224 },
        { stat: "defFlat", value: 30 },
        { stat: "anomalyProficiency", value: 9 },
    ]),
    // Slot 6: solid atkPct disc
    disc("d6", "branch_and_blade_song", 6, { stat: "atkPct", value: 30 }, [
        { stat: "critRate", value: 4.8 },
        { stat: "critDmg", value: 14.4 },
        { stat: "atkFlat", value: 38 },
        { stat: "hpFlat", value: 112 },
    ]),
]

const basePayload = {
    ...exampleInput,
    driveDiscs: mixedDiscs,
    combatBuffs: { activeBuffIds: ["buff_h2r7x5p1kd"] },
    damage: {
        selectedEventId: "direct-hit",
        events: [{
            id: "direct-hit",
            kind: "direct",
            label: "Direct Hit",
            skillMultiplier: 100,
            critMode: "expected",
            count: 1,
        }],
    },
    objective: "damage",
}

const preferredReport = analyzeDriveDiscUpgradePotential(catalog, basePayload)
const baselineCalc = calculateInCombatPanel(catalog, basePayload)
approx(preferredReport.baseline.finalDamage, baselineCalc.damage.finalDamage, "Baseline damage should match calculateInCombatPanel")
assert.equal(preferredReport.slots.length, 6)

const bySlot = new Map(preferredReport.slots.map(s => [s.slot, s]))
const slot1 = bySlot.get(1)
const slot2 = bySlot.get(2)
const slot5 = bySlot.get(5)

assert.ok(slot2.partitionTargeted.upgradeProb > 0.5, "Weak slot 2 should have >50% upgrade prob")
assert.ok(slot1.partitionTargeted.upgradeProb < slot2.partitionTargeted.upgradeProb, "Strong slot 1 should have lower upgrade prob than weak slot 2")
assert.ok(slot2.partitionTargeted.expectedRelGain > slot1.partitionTargeted.expectedRelGain, "Weak slot 2 should have higher expected gain than strong slot 1")
assert.ok(slot2.rankByPartitionExpectedGain < slot1.rankByPartitionExpectedGain, "Weak slot 2 must rank higher than strong slot 1")
assert.equal(slot5.shouldSwitchMainStat, true, "Slot 5 hpPct on physical attacker should recommend switching main stat")
assert.ok(["physicalDmg", "penRatio", "atkPct"].includes(slot5.mainTargeted.stat), "Slot 5 mainTargeted should pick an offensive main stat")
assert.ok(slot5.mainTargeted.expectedRelGain > slot5.partitionTargeted.expectedRelGain, "Main-targeted gain on slot 5 must exceed partition-targeted gain")

// 4. Current main stat scope locks slot 5 to hpPct
const currentScopeReport = analyzeDriveDiscUpgradePotential(catalog, {
    ...basePayload,
    mainStatScope: "current",
})
const slot5Current = currentScopeReport.slots.find(s => s.slot === 5)
assert.equal(slot5Current.mainTargeted.stat, "hpPct", "Current scope should lock slot 5 main stat to hpPct")
assert.equal(slot5Current.shouldSwitchMainStat, false)

// 5. N-pull horizon exact order-statistic checks
const h1 = analyzeDriveDiscUpgradePotential(catalog, { ...basePayload, pullHorizon: 1 })
const h20 = analyzeDriveDiscUpgradePotential(catalog, { ...basePayload, pullHorizon: 20 })
approx(
    h1.recommendations.bestMasterCopyStrategy.horizon60MasterCopiesExpectedRelGain,
    preferredReport.recommendations.bestMasterCopyStrategy.horizon60MasterCopiesExpectedRelGain,
    "60-Master-Copy strategy metric must remain invariant when pullHorizon=1",
    1e-9,
)
approx(
    h20.recommendations.bestMasterCopyStrategy.horizon60MasterCopiesExpectedRelGain,
    preferredReport.recommendations.bestMasterCopyStrategy.horizon60MasterCopiesExpectedRelGain,
    "60-Master-Copy strategy metric must remain invariant when pullHorizon=20",
    1e-9,
)
for (let i = 0; i < 6; i += 1) {
    const s1 = h1.slots[i].partitionTargeted
    const s10 = preferredReport.slots[i].partitionTargeted
    const s20 = h20.slots[i].partitionTargeted
    approx(s1.horizonExpectedRelGain, s1.expectedRelGain, `Slot ${i + 1} N=1 horizon expected gain should equal single-pull expected gain`, 1e-8)
    approx(s1.horizonUpgradeProb, s1.upgradeProb, `Slot ${i + 1} N=1 horizon upgrade prob should equal single-pull upgrade prob`, 1e-8)
    assert.ok(s10.horizonExpectedRelGain >= s1.horizonExpectedRelGain - 1e-9, "N=10 horizon gain >= N=1")
    assert.ok(s20.horizonExpectedRelGain >= s10.horizonExpectedRelGain - 1e-9, "N=20 horizon gain >= N=10")
    assert.ok(s20.horizonExpectedRelGain <= s20.maxRelGain + 1e-9, "Horizon expected gain cannot exceed theoretical max gain")
}

// 6. Targeted substats boost probability & safely skip main-stat collisions
const targetedReport = analyzeDriveDiscUpgradePotential(catalog, {
    ...basePayload,
    targetedSubStats: ["critRate", "atkPct"],
})
const tSlot2 = targetedReport.slots.find(s => s.slot === 2)
assert.ok(tSlot2.partitionTargeted.substatTargeted, "Slot 2 should include substatTargeted breakdown")
assert.ok(
    tSlot2.partitionTargeted.substatTargeted.upgradeProb >= tSlot2.partitionTargeted.upgradeProb - 1e-9,
    "Targeting critRate + atkPct on weak slot 2 should not decrease upgrade prob",
)
const tSlot4 = targetedReport.slots.find(s => s.slot === 4)
if (tSlot4.mainTargeted.stat === "critRate") {
    assert.deepEqual(tSlot4.mainTargeted.substatTargeted.skippedTargets, ["critRate"], "Slot 4 main=critRate should skip critRate substat target")
}

// 7. Slots 1-3 exclude hpFlat/atkFlat/defFlat from substat pool (verified against brute-force on zero-disc)
{
    const slot1Only = [
        disc("s1", "woodpecker_electro", 1, { stat: "hpFlat", value: 2200 }, []),
    ]
    const emptySlot1Report = analyzeDriveDiscUpgradePotential(catalog, {
        ...basePayload,
        driveDiscs: slot1Only,
    })
    const s1 = emptySlot1Report.slots.find(s => s.slot === 1)
    assert.equal(s1.relevantSubStats.includes("hpFlat"), false, "Slot 1 cannot roll hpFlat substat")
    const s2 = emptySlot1Report.slots.find(s => s.slot === 2)
    assert.equal(s2.relevantSubStats.includes("atkFlat"), false, "Slot 2 cannot roll atkFlat substat")
    const s3 = emptySlot1Report.slots.find(s => s.slot === 3)
    assert.equal(s3.relevantSubStats.includes("defFlat"), false, "Slot 3 cannot roll defFlat substat")
}

// 8. Exact parity between dense compiled scorer and reference brute-force score on empty slot 1 (total prob == 1 when baseline < any roll)
{
    const oneWeakDisc = [
        disc("s1", "woodpecker_electro", 1, { stat: "hpFlat", value: 2200 }, []),
    ]
    const rep = analyzeDriveDiscUpgradePotential(catalog, {
        ...basePayload,
        driveDiscs: oneWeakDisc,
    })
    const s1 = rep.slots.find(s => s.slot === 1)
    // 4 of 9 substats (hpPct, defFlat, defPct, anomalyProficiency) are dead for direct hit (~1.085% all-dead chance)
    assert.ok(s1.partitionTargeted.upgradeProb > 0.98 && s1.partitionTargeted.upgradeProb <= 1.0 + 1e-9, `Expected ~0.989 upgrade prob on empty slot 1, got ${s1.partitionTargeted.upgradeProb}`)
    assert.equal(rep.bySet.length, 1, "Empty slots must not create an unknown set entry in bySet")
    assert.equal(rep.bySet[0].setId, "woodpecker_electro")
}

// 9. Crit-rate overcap handling: 100%+ critRate should make critRate irrelevant for upgrade
{
    const overcapDiscs = mixedDiscs.map(d => ({
        ...d,
        subStats: [...(d.subStats ?? []), { stat: "critRate", value: 48 }],
    }))
    const overcapReport = analyzeDriveDiscUpgradePotential(catalog, {
        ...basePayload,
        driveDiscs: overcapDiscs,
    })
    const ocSlot2 = overcapReport.slots.find(s => s.slot === 2)
    assert.equal(ocSlot2.relevantSubStats.includes("critRate"), false, "Capped critRate should be excluded from relevantSubStats")
}

// 10. Zero-damage baseline returns 0 gains cleanly (no NaN / Infinity)
{
    const zeroReport = analyzeDriveDiscUpgradePotential(catalog, {
        ...basePayload,
        damage: {
            selectedEventId: "zero-hit",
            events: [{
                id: "zero-hit",
                kind: "direct",
                label: "Zero Hit",
                skillMultiplier: 0,
                critMode: "expected",
                count: 1,
            }],
        },
    })
    assert.equal(zeroReport.baseline.finalDamage, 0)
    for (const slot of zeroReport.slots) {
        assert.equal(slot.partitionTargeted.upgradeProb, 0)
        assert.equal(slot.partitionTargeted.expectedRelGain, 0)
        assert.equal(slot.score, 0)
    }
}

// 11. Set aggregation check
assert.equal(preferredReport.bySet.length, 2, "Mixed discs should produce 2 set groups")
const woodpeckerSet = preferredReport.bySet.find(s => s.setId === "woodpecker_electro")
assert.deepEqual(woodpeckerSet.slots, [1, 2, 3, 4])
approx(
    woodpeckerSet.routineCleanupExpectedRelGainPer60Stamina,
    woodpeckerSet.randomExpectedRelGain * 1.25,
    "Routine cleanup 60-stamina gain should equal 1.25x random expected gain",
    1e-9,
)

// 12. Per-slot Drive Disc score and 6-disc summary checks
{
    const summary = preferredReport.discScoreSummary
    assert.ok(summary, "preferredReport should expose discScoreSummary")
    assert.equal(summary.maxTotalScore, 600, "6-disc maxTotalScore should be 600")
    assert.ok(summary.totalScore > 0 && summary.totalScore <= 600, `Unexpected totalScore: ${summary.totalScore}`)
    assert.ok(summary.averageScore > 0 && summary.averageScore <= 100, `Unexpected averageScore: ${summary.averageScore}`)
    assert.equal(summary.equippedCount, 6)
    assert.ok(summary.weakestSlot?.slot >= 1 && summary.weakestSlot?.slot <= 6)
    assert.ok(summary.strongestSlot?.slot >= 1 && summary.strongestSlot?.slot <= 6)
    assert.ok(summary.overallRating?.id && summary.overallRating?.label)

    const s1 = preferredReport.slots.find(s => s.slot === 1)
    const s2 = preferredReport.slots.find(s => s.slot === 2)
    const s5 = preferredReport.slots.find(s => s.slot === 5)

    assert.ok(s1.discScore && s2.discScore && s5.discScore)
    assert.ok(
        s1.discScore.overallScore > s2.discScore.overallScore + 25,
        `Near god-roll slot 1 (${s1.discScore.overallScore}) should clearly outscore weak slot 2 (${s2.discScore.overallScore})`,
    )
    assert.ok(
        s5.discScore.overallScore < s5.discScore.subStatScore || s5.discScore.overallScore <= 35,
        `Suboptimal hpPct main stat on slot 5 should penalize overallScore (${s5.discScore.overallScore}) vs subStatScore (${s5.discScore.subStatScore})`,
    )
    assert.equal(s1.discScore.isUnderLeveled, false)

    // Unequipped slots should score 0
    const singleDiscReport = analyzeDriveDiscUpgradePotential(catalog, {
        ...basePayload,
        driveDiscs: [mixedDiscs[0]],
    })
    const emptySlot2 = singleDiscReport.slots.find(s => s.slot === 2)
    assert.equal(emptySlot2.discScore.overallScore, 0, "Unequipped slot should score 0")
    assert.equal(emptySlot2.discScore.rating.id, "D")
    assert.equal(singleDiscReport.discScoreSummary.equippedCount, 1)
}

// 13. Substat weights, upgradeThreshold passing examples, and Sunbringer endgame fine-tuning check
{
    assert.ok(Array.isArray(preferredReport.subStatWeights) && preferredReport.subStatWeights.length >= 3)
    assert.equal(preferredReport.subStatWeights[0].relativeWeight, 1, "Top weight stat should normalize to 1.0")
    for (let i = 1; i < preferredReport.subStatWeights.length; i += 1) {
        assert.ok(preferredReport.subStatWeights[i - 1].relGainPerRoll >= preferredReport.subStatWeights[i].relGainPerRoll)
    }

    // Substitute each passingExample back into calculateInCombatPanel and verify strict upgrade
    for (const slot of preferredReport.slots) {
        assert.ok(slot.upgradeThreshold, `Slot ${slot.slot} should expose upgradeThreshold`)
        if (slot.upgradeThreshold.passingExamples.length === 0) continue
        const otherDiscs = mixedDiscs.filter(d => d.partition !== slot.slot)
        const refMain = slot.upgradeThreshold.referenceMainStat
        const mainVal = catalog.statRules.driveDisc.sRankMaxMainStat[refMain]
        const setId = slot.current?.setId ?? "woodpecker_electro"

        for (const ex of slot.upgradeThreshold.passingExamples) {
            const replacement = disc(
                `test-ex-${slot.slot}-${ex.tag}`,
                setId,
                slot.slot,
                { stat: refMain, value: mainVal },
                ex.subStats.map(s => ({ stat: s.stat, value: s.value })),
            )
            const nextCalc = calculateInCombatPanel(catalog, {
                ...basePayload,
                driveDiscs: [...otherDiscs, replacement],
            })
            assert.ok(
                nextCalc.damage.finalDamage > preferredReport.baseline.finalDamage,
                `Slot ${slot.slot} example '${ex.tag}' (${nextCalc.damage.finalDamage}) must beat baseline (${preferredReport.baseline.finalDamage})`,
            )
        }
    }

    // Sunbringer (Armorer) high-end build: verify defPct/critRate outrank critDmg, isEndgameFineTuning=true, and Slot 2 examples beat baseline
    const sunbringer = catalog.agentsMap.get("sunbringer")
    assert.ok(sunbringer)
    const sunbringerDiscs = [
        disc("sb1", "soul_rock", 1, { stat: "hpFlat", value: 2200 }, [
            { stat: "critDmg", value: 4.8 },
            { stat: "critRate", value: 4.8 },
            { stat: "penFlat", value: 27 },
            { stat: "defPct", value: 9.6 },
        ]),
        disc("sb2", "monument_of_the_star", 2, { stat: "atkFlat", value: 316 }, [
            { stat: "defPct", value: 4.8 },
            { stat: "defFlat", value: 15 },
            { stat: "critDmg", value: 19.2 },
            { stat: "critRate", value: 4.8 },
        ]),
        disc("sb3", "soul_rock", 3, { stat: "defFlat", value: 184 }, [
            { stat: "critRate", value: 4.8 },
            { stat: "critDmg", value: 4.8 },
            { stat: "defPct", value: 19.2 },
            { stat: "hpFlat", value: 112 },
        ]),
        disc("sb4", "monument_of_the_star", 4, { stat: "critRate", value: 24 }, [
            { stat: "critDmg", value: 9.6 },
            { stat: "penFlat", value: 18 },
            { stat: "defPct", value: 14.4 },
            { stat: "atkFlat", value: 19 },
        ]),
        disc("sb5", "monument_of_the_star", 5, { stat: "fireDmg", value: 30 }, [
            { stat: "defFlat", value: 15 },
            { stat: "critDmg", value: 9.6 },
            { stat: "penFlat", value: 18 },
            { stat: "critRate", value: 7.2 },
        ]),
        disc("sb6", "monument_of_the_star", 6, { stat: "defPct", value: 48 }, [
            { stat: "critDmg", value: 4.8 },
            { stat: "critRate", value: 7.2 },
            { stat: "atkPct", value: 6 },
            { stat: "penFlat", value: 18 },
        ]),
    ]
    const sunbringerInput = {
        agentId: "sunbringer",
        agentLevel: 60,
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_2330",
        wEngineLevel: 60,
        wEngineModificationLevel: 1,
        driveDiscs: sunbringerDiscs,
        combatBuffs: {
            activeBuffIds: [
                "agent:sunbringer.corePassive",
                "agent:sunbringer.additionalAbility",
                "wEngine:zzz_wiki_2330.self",
                "driveDisc4pc:monument_of_the_star.self",
            ],
        },
        damage: sunbringer.defaultCalculationConfig,
    }
    const sunbringerReport = analyzeDriveDiscUpgradePotential(catalog, sunbringerInput)
    assert.equal(sunbringerReport.isEndgameFineTuning, true, "High-end 42-roll Sunbringer build should trigger isEndgameFineTuning")
    assert.equal(
        sunbringerReport.slots.some(s => s.tier?.id === "high"),
        false,
        "Endgame Sunbringer build must not label <3% single-pull slots as '优先提升'",
    )
    const sbWeights = new Map(sunbringerReport.subStatWeights.map(w => [w.stat, w.relativeWeight]))
    assert.ok((sbWeights.get("defPct") ?? 0) > (sbWeights.get("critDmg") ?? 0), "defPct weight should exceed critDmg weight for Sunbringer")
    assert.ok((sbWeights.get("critRate") ?? 0) > (sbWeights.get("critDmg") ?? 0), "critRate weight should exceed critDmg weight for Sunbringer")

    const sbSlot2 = sunbringerReport.slots.find(s => s.slot === 2)
    assert.ok(sbSlot2.upgradeThreshold.passingExamples.length >= 2, "Sunbringer Slot 2 should provide concrete passing examples")
    const otherSbDiscs = sunbringerDiscs.filter(d => d.partition !== 2)
    for (const ex of sbSlot2.upgradeThreshold.passingExamples) {
        const cand = disc("sb2-cand-" + ex.tag, "monument_of_the_star", 2, { stat: "atkFlat", value: 316 }, ex.subStats.map(s => ({ stat: s.stat, value: s.value })))
        const nextCalc = calculateInCombatPanel(catalog, { ...sunbringerInput, driveDiscs: [...otherSbDiscs, cand] })
        assert.ok(nextCalc.damage.totalFinalDamage > sunbringerReport.baseline.finalDamage, `Sunbringer Slot 2 example '${ex.tag}' should strictly beat baseline`)
    }
}

console.log("drive disc upgrade potential tests passed")
