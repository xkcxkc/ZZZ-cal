import { createInCombatPanelCalculator } from "./calculator-core.js"

const DIFF_EPSILON = 1e-9
const PARITY_EPSILON = 1e-6
const DEFAULT_PULL_HORIZON = 10
const MAX_PULL_HORIZON = 100
const SLOT_NUMBERS = [1, 2, 3, 4, 5, 6]
const FIXED_MAIN_STATS_BY_SLOT = {
    1: "hpFlat",
    2: "atkFlat",
    3: "defFlat",
}

export const DRIVE_DISC_DROP_MODEL = Object.freeze({
    fourSubStatProb: 0.2011577424023155,
    threeSubStatProb: 1 - 0.2011577424023155,
    fourLineUpgradeRolls: 5,
    threeLineUpgradeRolls: 4,
    slotCount: 6,
    slotDropProb: 1 / 6,
    masterCopiesPerRandomPull: 3,
    masterCopiesPerTargetedSlotPull: 6,
    calibratorsPerMainTargetedPull: 1,
    routineCleanupStaminaPerRun: 60,
    routineCleanupTargetSetDiscsPerRun: 1.25,
    dailyStamina: 320,
    subStatAppearanceWeights: Object.freeze({
        hpFlat: 10,
        hpPct: 10,
        defFlat: 10,
        defPct: 10,
        atkFlat: 9,
        atkPct: 9,
        critRate: 8,
        critDmg: 8,
        anomalyProficiency: 8,
        penFlat: 8,
    }),
    mainStatAppearanceWeightsBySlot: Object.freeze({
        1: Object.freeze({ hpFlat: 1 }),
        2: Object.freeze({ atkFlat: 1 }),
        3: Object.freeze({ defFlat: 1 }),
        4: Object.freeze({
            hpPct: 21,
            defPct: 21,
            atkPct: 18,
            anomalyProficiency: 15,
            critRate: 12,
            critDmg: 12,
        }),
        5: Object.freeze({
            hpPct: 19.2,
            defPct: 19.2,
            atkPct: 16.5,
            penRatio: 9.1,
            physicalDmg: 6,
            fireDmg: 6,
            iceDmg: 6,
            electricDmg: 6,
            etherDmg: 6,
            windDmg: 6,
        }),
        6: Object.freeze({
            hpPct: 21,
            defPct: 21,
            atkPct: 18,
            anomalyMastery: 15,
            impact: 15,
            energyRegen: 15,
        }),
    }),
    graduationGrades: Object.freeze([
        Object.freeze({ maxProb: 0.005, id: "perfect", label: "完美毕业" }),
        Object.freeze({ maxProb: 0.03, id: "excellent", label: "大毕业" }),
        Object.freeze({ maxProb: 0.08, id: "good", label: "小毕业" }),
        Object.freeze({ maxProb: 0.2, id: "usable", label: "能用" }),
        Object.freeze({ maxProb: Number.POSITIVE_INFINITY, id: "improvable", label: "可提升空间大" }),
    ]),
})

const PERCENT_SUB_STATS = new Set([
    "hpPct",
    "atkPct",
    "defPct",
    "critRate",
    "critDmg",
])

const PERCENT_STATS = new Set([
    ...PERCENT_SUB_STATS,
    "impact",
    "anomalyMastery",
    "energyRegen",
    "penRatio",
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
])

function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key)
}

function objectiveOf(input = {}) {
    return input.objective ?? input.settings?.objective ?? "damage"
}

function assertDamageObjective(input = {}) {
    const objective = objectiveOf(input)
    if (objective !== "damage") {
        throw new Error(`Unsupported objective: ${objective}`)
    }
    return objective
}

function driveDiscRules(catalog) {
    const rules = catalog?.statRules?.driveDisc
    if (!rules) {
        throw new Error("Drive disc stat rules are missing.")
    }
    return rules
}

function numericValue(value) {
    const number = Number(value ?? 0)
    return Number.isFinite(number) ? number : 0
}

function rounded(value, digits = 6) {
    if (value === null || value === undefined) {
        return null
    }
    const number = Number(value)
    return Number.isFinite(number) ? Number(number.toFixed(digits)) : 0
}

function statMode(stat) {
    return PERCENT_STATS.has(stat) ? "pct" : "flat"
}

function addStat(map, stat, value) {
    if (!stat) {
        return
    }
    const number = numericValue(value)
    if (number === 0) {
        return
    }
    map.set(stat, (map.get(stat) ?? 0) + number)
}

function driveDiscStatTotals(driveDiscs = []) {
    const totals = new Map()
    for (const disc of driveDiscs) {
        if (disc?.mainStat?.stat) {
            addStat(totals, disc.mainStat.stat, disc.mainStat.value)
        }
        for (const stat of disc?.subStats ?? []) {
            addStat(totals, stat.stat, stat.value)
        }
    }
    return totals
}

function driveDiscSetCounts(driveDiscs = []) {
    const counts = new Map()
    for (const disc of driveDiscs) {
        if (!disc?.setId) {
            continue
        }
        counts.set(disc.setId, (counts.get(disc.setId) ?? 0) + 1)
    }
    return counts
}

function scoreInput(input = {}) {
    return {
        agentId: input.agentId,
        coreSkillLevel: input.coreSkillLevel,
        wEngineId: input.wEngineId,
        wEngineModificationLevel: input.wEngineModificationLevel,
        combatBuffs: input.combatBuffs ?? input.combat ?? {},
        damage: input.damage,
    }
}

function finalDamage(summary) {
    const value = Number(summary?.finalDamage ?? 0)
    return Number.isFinite(value) ? value : 0
}

function scoreSummary(panelCalculator, statTotals, setCounts) {
    const scoreOnly = panelCalculator.scoreOnlyFromSummary ?? panelCalculator.scoreFromSummary
    if (typeof scoreOnly !== "function") {
        throw new Error("Current calculator does not support summary scoring.")
    }
    return scoreOnly.call(panelCalculator, statTotals, setCounts)
}

function agentForInput(catalog, input = {}) {
    const id = input.agentId
    return catalog?.agentsMap?.get?.(id)
        ?? (Array.isArray(catalog?.agents) ? catalog.agents.find(item => item?.id === id) : null)
        ?? null
}

function setNameOf(catalog, setId) {
    if (!setId) {
        return "未知套装"
    }
    const setObj = catalog?.driveDiscSetsMap?.get?.(setId)
        ?? (Array.isArray(catalog?.driveDiscSets) ? catalog.driveDiscSets.find(item => item?.id === setId) : null)
    const name = setObj?.name
    if (typeof name === "string" && name.trim()) {
        return name.trim()
    }
    if (name && typeof name === "object") {
        const text = name.zhCN ?? name.en ?? ""
        if (String(text).trim()) {
            return String(text).trim()
        }
    }
    return String(setId)
}

function preferredMainStatSource(agent = {}, slot) {
    const source = agent?.preferredDriveDiscs?.mainStatLimits
        ?? agent?.preferredDriveDiscs?.mainStats
        ?? agent?.preferredDriveDiscs
        ?? {}
    const raw = source?.[String(slot)] ?? source?.[slot] ?? []
    const values = Array.isArray(raw) ? raw : raw ? [raw] : []
    return values.map(item => String(item ?? "").trim()).filter(Boolean)
}

function uniqueStats(stats = []) {
    return [...new Set(stats.map(item => String(item ?? "").trim()).filter(Boolean))]
}

function normalizeMainStatScope(value) {
    return String(value ?? "preferred").trim() === "current" ? "current" : "preferred"
}

function normalizeTargetedSubStats(raw, allowedPool) {
    const allowed = new Set(allowedPool)
    const list = Array.isArray(raw) ? raw : []
    return uniqueStats(list).filter(stat => allowed.has(stat)).slice(0, 2)
}

function normalizePullHorizon(value) {
    const parsed = Math.floor(Number(value ?? DEFAULT_PULL_HORIZON))
    if (!Number.isFinite(parsed) || parsed < 1) {
        return DEFAULT_PULL_HORIZON
    }
    return Math.min(MAX_PULL_HORIZON, parsed)
}

function currentDiscsBySlot(driveDiscs = []) {
    const bySlot = new Map()
    for (const disc of driveDiscs) {
        const slot = Number(disc?.partition)
        if (SLOT_NUMBERS.includes(slot) && !bySlot.has(slot)) {
            bySlot.set(slot, disc)
        }
    }
    return bySlot
}

function buildCompositions(k) {
    const results = []
    for (let a = 0; a <= k; a += 1) {
        for (let b = 0; b <= k - a; b += 1) {
            for (let c = 0; c <= k - a - b; c += 1) {
                const d = k - a - b - c
                let multinomial = 1
                for (let i = 2; i <= k; i += 1) multinomial *= i
                for (const count of [a, b, c, d]) {
                    let fact = 1
                    for (let i = 2; i <= count; i += 1) fact *= i
                    multinomial /= fact
                }
                const prob = multinomial * Math.pow(0.25, k)
                results.push({ counts: [a, b, c, d], prob })
            }
        }
    }
    return results
}

const COMPOSITIONS_K5 = buildCompositions(DRIVE_DISC_DROP_MODEL.fourLineUpgradeRolls)
const COMPOSITIONS_K4 = buildCompositions(DRIVE_DISC_DROP_MODEL.threeLineUpgradeRolls)

function computeSubsetDistribution(availableStats, weightsByStat, requiredTargets = []) {
    const n = availableStats.length
    const targetMask = requiredTargets.reduce((mask, stat) => {
        const idx = availableStats.indexOf(stat)
        return idx >= 0 ? (mask | (1 << idx)) : mask
    }, 0)

    const seqWeights = availableStats.map(stat => Math.max(0, Number(weightsByStat[stat] ?? 1)))
    const subsetProbs = new Map()

    function enumerateSeq(depth, usedMask, currentProb, remainingWeight) {
        if (depth === 4) {
            if ((usedMask & targetMask) !== targetMask) {
                return
            }
            subsetProbs.set(usedMask, (subsetProbs.get(usedMask) ?? 0) + currentProb)
            return
        }
        if (remainingWeight <= 0) {
            return
        }
        for (let i = 0; i < n; i += 1) {
            if ((usedMask & (1 << i)) !== 0) {
                continue
            }
            const w = seqWeights[i]
            if (w <= 0) {
                continue
            }
            const p = (currentProb * w) / remainingWeight
            enumerateSeq(depth + 1, usedMask | (1 << i), p, remainingWeight - w)
        }
    }

    const totalInitialWeight = seqWeights.reduce((sum, w) => sum + w, 0)
    enumerateSeq(0, 0, 1, totalInitialWeight)

    const entries = []
    let totalProb = 0
    for (const [mask, prob] of subsetProbs.entries()) {
        totalProb += prob
        const indices = []
        for (let i = 0; i < n; i += 1) {
            if ((mask & (1 << i)) !== 0) {
                indices.push(i)
            }
        }
        entries.push({ mask, indices, prob })
    }

    if (totalProb > 0 && targetMask !== 0) {
        for (const entry of entries) {
            entry.prob /= totalProb
        }
    }
    return entries
}

function buildScorer(panelCalculator, catalog, statTotals, setCounts) {
    const rules = driveDiscRules(catalog)
    const subPool = Array.isArray(rules.subStatPool) ? rules.subStatPool : []
    const mainPools = rules.mainStatPools ?? {}
    const allMainStats = Object.values(mainPools).flat()
    const statIds = uniqueStats([
        ...statTotals.keys(),
        ...subPool,
        ...allMainStats,
    ])
    const setIds = [...setCounts.keys()]
    const statIndexById = new Map(statIds.map((stat, idx) => [stat, idx]))
    const steps = rules.sRankSubStatBaseStep ?? {}

    function scoreWithMap(totalsMap) {
        return finalDamage(scoreSummary(panelCalculator, totalsMap, setCounts))
    }

    let compiledScorer = null
    if (typeof panelCalculator.compileDensePanelScoreTarget === "function") {
        try {
            const setIndexById = new Map(setIds.map((id, idx) => [id, idx]))
            const denseTarget = panelCalculator.compileDensePanelScoreTarget({
                statIds,
                setIds,
                setIndexById,
                candidateStatIndexes: statIds.map((_, idx) => idx),
            })
            if (denseTarget && typeof denseTarget.compileForSetCounts === "function") {
                const setCountValues = new Int16Array(setIds.length)
                for (let i = 0; i < setIds.length; i += 1) {
                    setCountValues[i] = Number(setCounts.get(setIds[i]) ?? 0)
                }
                const compiled = denseTarget.compileForSetCounts(setCountValues)
                if (compiled && typeof compiled.scoreObjectiveScalar === "function") {
                    const baseVec = new Float64Array(statIds.length)
                    for (const [stat, val] of statTotals.entries()) {
                        const idx = statIndexById.get(stat)
                        if (idx !== undefined) {
                            baseVec[idx] = numericValue(val)
                        }
                    }
                    const refBaseRaw = scoreSummary(panelCalculator, statTotals, setCounts)?.finalDamage
                    const denseBaseRaw = compiled.scoreObjectiveScalar(baseVec)?.finalDamage

                    const probeMap = new Map(statTotals)
                    const probeVec = new Float64Array(baseVec)
                    for (const stat of ["critRate", "critDmg", "atkPct", "hpPct", "defPct", "anomalyProficiency", "penFlat"]) {
                        const step = Number(steps[stat] ?? 0)
                        if (step > 0) {
                            addStat(probeMap, stat, step)
                            const idx = statIndexById.get(stat)
                            if (idx !== undefined) {
                                probeVec[idx] += step
                            }
                        }
                    }
                    const refProbeRaw = scoreSummary(panelCalculator, probeMap, setCounts)?.finalDamage
                    const denseProbeRaw = compiled.scoreObjectiveScalar(probeVec)?.finalDamage

                    if (
                        typeof refBaseRaw === "number"
                        && Number.isFinite(refBaseRaw)
                        && typeof denseBaseRaw === "number"
                        && Number.isFinite(denseBaseRaw)
                        && typeof refProbeRaw === "number"
                        && Number.isFinite(refProbeRaw)
                        && typeof denseProbeRaw === "number"
                        && Number.isFinite(denseProbeRaw)
                        && Math.abs(refBaseRaw - denseBaseRaw) <= PARITY_EPSILON
                        && Math.abs(refProbeRaw - denseProbeRaw) <= PARITY_EPSILON
                    ) {
                        compiledScorer = compiled
                    }
                }
            }
        } catch {
            compiledScorer = null
        }
    }

    return {
        statIds,
        statIndexById,
        usingCompiledKernel: Boolean(compiledScorer),
        scoreTotals(totalsMap) {
            if (!compiledScorer) {
                return scoreWithMap(totalsMap)
            }
            const vec = new Float64Array(statIds.length)
            for (const [stat, val] of totalsMap.entries()) {
                const idx = statIndexById.get(stat)
                if (idx !== undefined) {
                    vec[idx] = numericValue(val)
                }
            }
            return finalDamage(compiledScorer.scoreObjectiveScalar(vec))
        },
        makeMutableVector(totalsMap) {
            const vec = new Float64Array(statIds.length)
            for (const [stat, val] of totalsMap.entries()) {
                const idx = statIndexById.get(stat)
                if (idx !== undefined) {
                    vec[idx] = numericValue(val)
                }
            }
            return vec
        },
        scoreVector(vec) {
            if (compiledScorer) {
                return finalDamage(compiledScorer.scoreObjectiveScalar(vec))
            }
            const map = new Map()
            for (let i = 0; i < statIds.length; i += 1) {
                if (vec[i] !== 0) {
                    map.set(statIds[i], vec[i])
                }
            }
            return scoreWithMap(map)
        },
    }
}

function detectRelevantSubStats(scorer, slotMainTotals, availableSubStats, steps) {
    const baseVec = scorer.makeMutableVector(slotMainTotals)
    const baseScore = scorer.scoreVector(baseVec)
    const idxMap = scorer.statIndexById

    const maxAllVec = new Float64Array(baseVec)
    for (const stat of availableSubStats) {
        const idx = idxMap.get(stat)
        const step = Number(steps[stat] ?? 0)
        if (idx !== undefined && step > 0) {
            maxAllVec[idx] += step * 6
        }
    }

    const relevant = []
    for (const stat of availableSubStats) {
        const idx = idxMap.get(stat)
        const step = Number(steps[stat] ?? 0)
        if (idx === undefined || step <= 0) {
            continue
        }
        const orig = baseVec[idx]
        const origMax = maxAllVec[idx]
        maxAllVec[idx] = orig
        const baselineOnMax = scorer.scoreVector(maxAllVec)
        let isRelevant = false

        for (let rolls = 1; rolls <= 6; rolls += 1) {
            baseVec[idx] = orig + step * rolls
            if (Math.abs(scorer.scoreVector(baseVec) - baseScore) > DIFF_EPSILON) {
                isRelevant = true
                break
            }
            maxAllVec[idx] = orig + step * rolls
            if (Math.abs(scorer.scoreVector(maxAllVec) - baselineOnMax) > DIFF_EPSILON) {
                isRelevant = true
                break
            }
        }

        baseVec[idx] = orig
        maxAllVec[idx] = origMax
        if (isRelevant) {
            relevant.push(stat)
        }
    }
    return relevant
}

function computeHorizonMetrics(outcomes, upgradeProb, pullHorizon) {
    if (upgradeProb <= 0 || outcomes.length === 0) {
        return {
            horizonPulls: pullHorizon,
            horizonUpgradeProb: 0,
            horizonExpectedRelGain: 0,
            horizonExpectedAbsGain: 0,
        }
    }
    const sorted = [...outcomes].sort((left, right) => left.absGain - right.absGain || left.relGain - right.relGain)
    const nonImproveProb = Math.max(0, 1 - upgradeProb)
    let cdfPrev = nonImproveProb
    let prevRel = 0
    let prevAbs = 0
    let expectedMaxRel = 0
    let expectedMaxAbs = 0

    let i = 0
    while (i < sorted.length) {
        const rel = sorted[i].relGain
        const abs = sorted[i].absGain
        let probAtPoint = sorted[i].prob
        i += 1
        while (i < sorted.length && Math.abs(sorted[i].absGain - abs) <= 1e-9) {
            probAtPoint += sorted[i].prob
            i += 1
        }
        const tailExceedProb = Math.max(0, 1 - Math.pow(Math.min(1, cdfPrev), pullHorizon))
        expectedMaxRel += (rel - prevRel) * tailExceedProb
        expectedMaxAbs += (abs - prevAbs) * tailExceedProb
        prevRel = rel
        prevAbs = abs
        cdfPrev = Math.min(1, cdfPrev + probAtPoint)
    }

    const horizonUpgradeProb = Math.max(0, Math.min(1, 1 - Math.pow(nonImproveProb, pullHorizon)))
    return {
        horizonPulls: pullHorizon,
        horizonUpgradeProb: rounded(horizonUpgradeProb, 10),
        horizonExpectedRelGain: rounded(expectedMaxRel, 10),
        horizonExpectedAbsGain: rounded(expectedMaxAbs, 6),
    }
}

function aggregateWeightedDistribution(weightedBranches, pullHorizon) {
    let upgradeProb = 0
    let upgradeProb4 = 0
    let upgradeProb3 = 0
    let expectedRelGain = 0
    let expectedAbsGain = 0
    let maxRelGain = 0
    let maxAbsGain = 0
    const mergedOutcomes = []

    for (const branch of weightedBranches) {
        const w = branch.weight
        if (w <= 0) {
            continue
        }
        upgradeProb += w * branch.upgradeProb
        upgradeProb4 += w * branch.upgradeProb4
        upgradeProb3 += w * branch.upgradeProb3
        expectedRelGain += w * branch.expectedRelGain
        expectedAbsGain += w * branch.expectedAbsGain
        if (branch.maxRelGain > maxRelGain) {
            maxRelGain = branch.maxRelGain
            maxAbsGain = branch.maxAbsGain
        }
        for (const outcome of branch.outcomes) {
            mergedOutcomes.push({
                relGain: outcome.relGain,
                absGain: outcome.absGain,
                prob: outcome.prob * w,
            })
        }
    }

    const horizon = computeHorizonMetrics(mergedOutcomes, upgradeProb, pullHorizon)
    const conditionalAvgRelGain = upgradeProb > 0 ? expectedRelGain / upgradeProb : 0
    const conditionalAvgAbsGain = upgradeProb > 0 ? expectedAbsGain / upgradeProb : 0

    return {
        upgradeProb: rounded(upgradeProb, 10),
        upgradeProb4: rounded(upgradeProb4, 10),
        upgradeProb3: rounded(upgradeProb3, 10),
        expectedRelGain: rounded(expectedRelGain, 10),
        expectedAbsGain: rounded(expectedAbsGain, 6),
        conditionalAvgRelGain: rounded(conditionalAvgRelGain, 10),
        conditionalAvgAbsGain: rounded(conditionalAvgAbsGain, 6),
        maxRelGain: rounded(maxRelGain, 10),
        maxAbsGain: rounded(maxAbsGain, 6),
        ...horizon,
        outcomes: mergedOutcomes,
    }
}

function graduationGradeForProb(prob) {
    const p = Number(prob ?? 1)
    for (const tier of DRIVE_DISC_DROP_MODEL.graduationGrades) {
        if (p <= tier.maxProb) {
            return { id: tier.id, label: tier.label }
        }
    }
    return { id: "improvable", label: "可提升空间大" }
}

function tierForScore(score, hasPositiveGain, upgradeProb = 1, expectedRelGain = 1) {
    if (!hasPositiveGain || score <= 0) {
        return { id: "none", label: "暂不建议" }
    }
    if (upgradeProb < 0.01 && expectedRelGain < 0.0005) {
        return { id: "none", label: "接近极限" }
    }
    if (upgradeProb < 0.05 && expectedRelGain < 0.001) {
        return { id: "low", label: "大毕业微调" }
    }
    if (score >= 70) {
        return { id: "high", label: "优先提升" }
    }
    if (score >= 35) {
        return { id: "medium", label: "推荐提升" }
    }
    return { id: "low", label: "可考虑" }
}

function computeSubStatWeights({ scorer, statTotals, baselineDamage, subPool, steps }) {
    const rawEntries = []
    for (const stat of subPool) {
        const step = Number(steps[stat] ?? 0)
        if (step <= 0) {
            continue
        }
        const probe = new Map(statTotals)
        addStat(probe, stat, step)
        const probeDamage = scorer.scoreTotals(probe)
        const relGain = baselineDamage > 0 ? (probeDamage - baselineDamage) / baselineDamage : 0
        if (relGain > DIFF_EPSILON) {
            rawEntries.push({ stat, step, relGain })
        }
    }
    rawEntries.sort((a, b) => b.relGain - a.relGain || String(a.stat).localeCompare(String(b.stat)))
    const maxRelGain = rawEntries[0]?.relGain ?? 0
    const subStatWeights = rawEntries.map(entry => ({
        stat: entry.stat,
        mode: statMode(entry.stat),
        step: rounded(entry.step, 4),
        relGainPerRoll: rounded(entry.relGain, 8),
        relativeWeight: maxRelGain > 0 ? rounded(entry.relGain / maxRelGain, 3) : 0,
    }))
    const weightByStat = new Map(subStatWeights.map(item => [item.stat, item.relativeWeight]))
    return {
        subStatWeights,
        weightByStat,
        topWeightStat: subStatWeights[0]?.stat ?? null,
    }
}

function buildSlotUpgradeThreshold({
    currentDisc,
    thresholdEval,
    steps,
    weightByStat,
    topWeightStat,
    catalog,
}) {
    let currentEquivalentRolls = 0
    if (currentDisc) {
        for (const sub of currentDisc.subStats ?? []) {
            const step = Number(steps[sub.stat] ?? 0)
            const rolls = step > 0 ? numericValue(sub.value) / step : 0
            currentEquivalentRolls += rolls * (weightByStat.get(sub.stat) ?? 0)
        }
    }

    const relStats = thresholdEval?.relevantSubStats ?? []
    const rawPassing = thresholdEval?.untargeted?.passingStates ?? []
    const enriched = rawPassing.map(state => {
        let eq = 0
        for (let r = 0; r < relStats.length; r += 1) {
            const count = Number(state.counts[r] ?? 0)
            if (count > 0) {
                eq += count * (weightByStat.get(relStats[r]) ?? 0)
            }
        }
        return {
            key: state.counts.join(","),
            counts: state.counts,
            totalRolls: state.totalRolls,
            equivalentRolls: eq,
            relGain: state.relGain,
            absGain: state.absGain,
            prob: state.prob,
        }
    })

    let minPassingRawRolls = null
    let minPassingEquivalentRolls = null
    for (const item of enriched) {
        if (minPassingRawRolls === null || item.totalRolls < minPassingRawRolls) {
            minPassingRawRolls = item.totalRolls
        }
        if (minPassingEquivalentRolls === null || item.equivalentRolls < minPassingEquivalentRolls) {
            minPassingEquivalentRolls = item.equivalentRolls
        }
    }

    const usedKeys = new Set()
    const passingExamples = []
    const formatExample = (tag, tagLabel, state) => ({
        tag,
        tagLabel,
        totalEffectiveRolls: state.totalRolls,
        equivalentRolls: rounded(state.equivalentRolls, 2),
        relGain: rounded(state.relGain, 8),
        absGain: rounded(state.absGain, 4),
        prob: rounded(state.prob, 10),
        subStats: state.counts
            .map((rolls, r) => ({
                stat: relStats[r],
                mode: statMode(relStats[r]),
                rolls,
                value: rounded(rolls * Number(steps[relStats[r]] ?? 0), 4),
                weight: weightByStat.get(relStats[r]) ?? 0,
            }))
            .filter(item => item.rolls > 0)
            .sort((a, b) => b.rolls - a.rolls || b.weight - a.weight || String(a.stat).localeCompare(String(b.stat)))
            .map(({ weight: _w, ...rest }) => rest),
    })

    const pickExample = (tag, tagLabel, candidates, sortFn) => {
        if (!candidates.length) {
            return
        }
        const sorted = [...candidates].sort(sortFn)
        const chosen = sorted.find(item => !usedKeys.has(item.key))
        if (!chosen) {
            return
        }
        usedKeys.add(chosen.key)
        passingExamples.push(formatExample(tag, tagLabel, chosen))
    }

    if (enriched.length > 0) {
        pickExample(
            "minimal",
            "最低过线门槛",
            enriched,
            (a, b) => a.totalRolls - b.totalRolls
                || b.prob - a.prob
                || a.equivalentRolls - b.equivalentRolls
                || a.relGain - b.relGain
                || String(a.key).localeCompare(String(b.key)),
        )
        pickExample(
            "mostLikely",
            "最常见达标盘",
            enriched,
            (a, b) => b.prob - a.prob
                || b.relGain - a.relGain
                || String(a.key).localeCompare(String(b.key)),
        )
        const solidFloor = Math.max(0.01, Number(thresholdEval?.untargeted?.conditionalAvgRelGain ?? 0) * 0.999)
        const solidCandidates = enriched.filter(item => item.relGain >= 0.01)
        pickExample(
            "solid",
            "明显提升样本",
            solidCandidates.length ? solidCandidates : enriched.filter(item => item.relGain >= solidFloor),
            (a, b) => b.prob - a.prob
                || b.relGain - a.relGain
                || String(a.key).localeCompare(String(b.key)),
        )
        pickExample(
            "nearMax",
            "极品上限参考",
            enriched,
            (a, b) => b.relGain - a.relGain
                || b.prob - a.prob
                || String(a.key).localeCompare(String(b.key)),
        )
    }

    return {
        referenceMainStat: thresholdEval?.stat ?? null,
        isSameMainStat: Boolean(thresholdEval?.isCurrentMainStat),
        topWeightStat,
        currentEquivalentRolls: rounded(currentEquivalentRolls, 2),
        currentSetName: currentDisc?.setId ? setNameOf(catalog, currentDisc.setId) : null,
        minPassingRawRolls,
        minPassingEquivalentRolls: minPassingEquivalentRolls !== null ? rounded(minPassingEquivalentRolls, 2) : null,
        passingExamples,
    }
}

function ratingForDiscScore(score, equipped = true) {
    if (!equipped) {
        return { id: "D", label: "未装备" }
    }
    const s = Number(score ?? 0)
    if (s >= 90) return { id: "SSS", label: "SSS · 完美" }
    if (s >= 75) return { id: "SS", label: "SS · 大毕业" }
    if (s >= 60) return { id: "S", label: "S · 小毕业" }
    if (s >= 45) return { id: "A", label: "A · 能用" }
    if (s >= 25) return { id: "B", label: "B · 过渡" }
    return { id: "C", label: "C · 待换" }
}

function evaluateSingleMainStat({
    scorer,
    baseTotalsWithoutSlot,
    mainStat,
    mainValue,
    baselineDamage,
    subPool,
    steps,
    subsetCache,
    targetedSubStats,
    pullHorizon,
}) {
    const slotMainTotals = new Map(baseTotalsWithoutSlot)
    addStat(slotMainTotals, mainStat, mainValue)

    const availableSubStats = subPool.filter(stat => stat !== mainStat)
    const relevantSubStats = detectRelevantSubStats(scorer, slotMainTotals, availableSubStats, steps)
    const relIndexByStat = new Map(relevantSubStats.map((stat, idx) => [stat, idx]))
    const R = relevantSubStats.length

    function getSubsetEntries(requiredTargets) {
        const key = `${mainStat}|${requiredTargets.join(",")}`
        if (!subsetCache.has(key)) {
            subsetCache.set(
                key,
                computeSubsetDistribution(
                    availableSubStats,
                    DRIVE_DISC_DROP_MODEL.subStatAppearanceWeights,
                    requiredTargets,
                ),
            )
        }
        return subsetCache.get(key)
    }

    function evaluateForTargets(requiredTargets) {
        const zeroSubDamage = scorer.scoreTotals(slotMainTotals)
        const trackPassingStates = requiredTargets.length === 0
        if (R === 0) {
            if (zeroSubDamage > baselineDamage + DIFF_EPSILON) {
                const absGain = zeroSubDamage - baselineDamage
                const relGain = baselineDamage > 0 ? absGain / baselineDamage : 0
                const outcomes = [{ relGain, absGain, prob: 1 }]
                return {
                    upgradeProb: 1,
                    upgradeProb4: 1,
                    upgradeProb3: 1,
                    expectedRelGain: rounded(relGain, 10),
                    expectedAbsGain: rounded(absGain, 6),
                    conditionalAvgRelGain: rounded(relGain, 10),
                    conditionalAvgAbsGain: rounded(absGain, 6),
                    maxRelGain: rounded(relGain, 10),
                    maxAbsGain: rounded(absGain, 6),
                    zeroSubDamage: rounded(zeroSubDamage, 6),
                    bestPossibleDamage: rounded(zeroSubDamage, 6),
                    ...computeHorizonMetrics(outcomes, 1, pullHorizon),
                    outcomes,
                    ...(trackPassingStates ? { passingStates: [{ counts: [], totalRolls: 0, relGain, absGain, prob: 1 }] } : {}),
                }
            }
            return {
                upgradeProb: 0,
                upgradeProb4: 0,
                upgradeProb3: 0,
                expectedRelGain: 0,
                expectedAbsGain: 0,
                conditionalAvgRelGain: 0,
                conditionalAvgAbsGain: 0,
                maxRelGain: 0,
                maxAbsGain: 0,
                zeroSubDamage: rounded(zeroSubDamage, 6),
                bestPossibleDamage: rounded(zeroSubDamage, 6),
                ...computeHorizonMetrics([], 0, pullHorizon),
                outcomes: [],
                ...(trackPassingStates ? { passingStates: [] } : {}),
            }
        }

        const subsetEntries = getSubsetEntries(requiredTargets)
        const collapsedStateProbs = new Map()
        const relPosMap = availableSubStats.map(stat => relIndexByStat.get(stat) ?? -1)

        function accumulateState(rollCounts, prob4, prob3) {
            const key = rollCounts.join(",")
            let entry = collapsedStateProbs.get(key)
            if (!entry) {
                entry = { counts: rollCounts, prob4: 0, prob3: 0 }
                collapsedStateProbs.set(key, entry)
            }
            entry.prob4 += prob4
            entry.prob3 += prob3
        }

        for (const subset of subsetEntries) {
            const mapped = subset.indices.map(i => relPosMap[i])
            const subsetProb = subset.prob

            for (const comp of COMPOSITIONS_K5) {
                const vec = new Array(R).fill(0)
                for (let j = 0; j < 4; j += 1) {
                    const rIdx = mapped[j]
                    if (rIdx >= 0) {
                        vec[rIdx] += 1 + comp.counts[j]
                    }
                }
                accumulateState(vec, subsetProb * comp.prob, 0)
            }

            for (const comp of COMPOSITIONS_K4) {
                const vec = new Array(R).fill(0)
                for (let j = 0; j < 4; j += 1) {
                    const rIdx = mapped[j]
                    if (rIdx >= 0) {
                        vec[rIdx] += 1 + comp.counts[j]
                    }
                }
                accumulateState(vec, 0, subsetProb * comp.prob)
            }
        }

        const baseVec = scorer.makeMutableVector(slotMainTotals)
        const relStatIndices = relevantSubStats.map(stat => scorer.statIndexById.get(stat))
        const relStatSteps = relevantSubStats.map(stat => Number(steps[stat] ?? 0))
        const relBaseValues = relStatIndices.map(idx => (idx !== undefined ? baseVec[idx] : 0))

        const p4 = DRIVE_DISC_DROP_MODEL.fourSubStatProb
        const p3 = DRIVE_DISC_DROP_MODEL.threeSubStatProb

        let upgradeProb4 = 0
        let upgradeProb3 = 0
        let expectedRelGain = 0
        let expectedAbsGain = 0
        let maxRelGain = 0
        let maxAbsGain = 0
        let bestPossibleDamage = zeroSubDamage
        const outcomes = []
        const passingStates = trackPassingStates ? [] : null

        for (const state of collapsedStateProbs.values()) {
            for (let r = 0; r < R; r += 1) {
                const idx = relStatIndices[r]
                if (idx !== undefined) {
                    baseVec[idx] = relBaseValues[r] + state.counts[r] * relStatSteps[r]
                }
            }
            const dmg = scorer.scoreVector(baseVec)
            if (dmg > bestPossibleDamage) {
                bestPossibleDamage = dmg
            }
            if (dmg > baselineDamage + DIFF_EPSILON) {
                const absGain = dmg - baselineDamage
                const relGain = baselineDamage > 0 ? absGain / baselineDamage : 0
                const totalProb = p4 * state.prob4 + p3 * state.prob3
                upgradeProb4 += state.prob4
                upgradeProb3 += state.prob3
                expectedRelGain += totalProb * relGain
                expectedAbsGain += totalProb * absGain
                if (relGain > maxRelGain) {
                    maxRelGain = relGain
                    maxAbsGain = absGain
                }
                outcomes.push({ relGain, absGain, prob: totalProb })
                if (passingStates) {
                    let totalRolls = 0
                    for (let r = 0; r < R; r += 1) {
                        totalRolls += state.counts[r]
                    }
                    passingStates.push({
                        counts: state.counts,
                        totalRolls,
                        relGain,
                        absGain,
                        prob: totalProb,
                    })
                }
            }
        }

        const upgradeProb = p4 * upgradeProb4 + p3 * upgradeProb3
        const conditionalAvgRelGain = upgradeProb > 0 ? expectedRelGain / upgradeProb : 0
        const conditionalAvgAbsGain = upgradeProb > 0 ? expectedAbsGain / upgradeProb : 0
        const horizon = computeHorizonMetrics(outcomes, upgradeProb, pullHorizon)

        return {
            upgradeProb: rounded(upgradeProb, 10),
            upgradeProb4: rounded(upgradeProb4, 10),
            upgradeProb3: rounded(upgradeProb3, 10),
            expectedRelGain: rounded(expectedRelGain, 10),
            expectedAbsGain: rounded(expectedAbsGain, 6),
            conditionalAvgRelGain: rounded(conditionalAvgRelGain, 10),
            conditionalAvgAbsGain: rounded(conditionalAvgAbsGain, 6),
            maxRelGain: rounded(maxRelGain, 10),
            maxAbsGain: rounded(maxAbsGain, 6),
            zeroSubDamage: rounded(zeroSubDamage, 6),
            bestPossibleDamage: rounded(bestPossibleDamage, 6),
            ...horizon,
            outcomes,
            ...(passingStates ? { passingStates } : {}),
        }
    }

    const untargeted = evaluateForTargets([])
    let substatTargeted = null
    if (targetedSubStats.length > 0) {
        const effectiveTargets = targetedSubStats.filter(stat => stat !== mainStat)
        const skippedTargets = targetedSubStats.filter(stat => stat === mainStat)
        const targetedResult = effectiveTargets.length > 0
            ? evaluateForTargets(effectiveTargets)
            : untargeted
        const { outcomes: _discarded, passingStates: _discardedPassing, ...restTargeted } = targetedResult
        substatTargeted = {
            ...restTargeted,
            effectiveTargets,
            skippedTargets,
        }
    }

    return {
        relevantSubStats,
        untargeted,
        substatTargeted,
    }
}

export function analyzeDriveDiscUpgradePotential(catalog, input = {}) {
    const objective = assertDamageObjective(input)
    const driveDiscs = Array.isArray(input.driveDiscs) ? input.driveDiscs : []
    const rules = driveDiscRules(catalog)
    const subPool = Array.isArray(rules.subStatPool) ? rules.subStatPool : []
    const steps = rules.sRankSubStatBaseStep ?? {}
    const mainPools = rules.mainStatPools ?? {}
    const maxMainValues = rules.sRankMaxMainStat ?? {}

    const mainStatScope = normalizeMainStatScope(input.mainStatScope)
    const targetedSubStats = normalizeTargetedSubStats(input.targetedSubStats, subPool)
    const pullHorizon = normalizePullHorizon(input.pullHorizon)

    const statTotals = driveDiscStatTotals(driveDiscs)
    const setCounts = driveDiscSetCounts(driveDiscs)
    const panelCalculator = createInCombatPanelCalculator(catalog, scoreInput(input))
    const baselineSummary = scoreSummary(panelCalculator, statTotals, setCounts)
    const baselineDamage = finalDamage(baselineSummary)
    const scorer = buildScorer(panelCalculator, catalog, statTotals, setCounts)
    const { subStatWeights, weightByStat, topWeightStat } = computeSubStatWeights({
        scorer,
        statTotals,
        baselineDamage,
        subPool,
        steps,
    })

    const agent = agentForInput(catalog, input)
    const discBySlot = currentDiscsBySlot(driveDiscs)
    const subsetCache = new Map()

    const slotReports = SLOT_NUMBERS.map(slot => {
        const currentDisc = discBySlot.get(slot) ?? null
        const baseTotalsWithoutSlot = new Map(statTotals)
        if (currentDisc) {
            if (currentDisc.mainStat?.stat) {
                addStat(baseTotalsWithoutSlot, currentDisc.mainStat.stat, -numericValue(currentDisc.mainStat.value))
            }
            for (const sub of currentDisc.subStats ?? []) {
                addStat(baseTotalsWithoutSlot, sub.stat, -numericValue(sub.value))
            }
        }

        const slotPool = Array.isArray(mainPools[String(slot)]) ? mainPools[String(slot)] : []
        const currentMainStat = currentDisc?.mainStat?.stat ?? ""
        const currentMainValue = numericValue(currentDisc?.mainStat?.value)

        let candidateMainStats
        if (slot <= 3) {
            const fixed = FIXED_MAIN_STATS_BY_SLOT[slot]
            candidateMainStats = [slotPool.includes(fixed) ? fixed : (slotPool[0] ?? fixed)]
        } else if (mainStatScope === "current" && currentMainStat && slotPool.includes(currentMainStat)) {
            candidateMainStats = [currentMainStat]
        } else {
            const preferred = preferredMainStatSource(agent, slot).filter(stat => slotPool.includes(stat))
            const baseList = preferred.length ? preferred : slotPool
            candidateMainStats = currentMainStat && slotPool.includes(currentMainStat)
                ? uniqueStats([currentMainStat, ...baseList])
                : uniqueStats(baseList)
        }

        const slotMainWeights = DRIVE_DISC_DROP_MODEL.mainStatAppearanceWeightsBySlot[slot] ?? {}
        const totalSlotMainWeight = Object.values(slotMainWeights).reduce((sum, w) => sum + Number(w || 0), 0) || 1

        const mainStatEvaluations = candidateMainStats.map(mainStat => {
            const mainValue = Number(maxMainValues[mainStat] ?? 0)
            const mainDropProb = slot <= 3
                ? 1
                : Number(slotMainWeights[mainStat] ?? 0) / totalSlotMainWeight

            const evaluated = evaluateSingleMainStat({
                scorer,
                baseTotalsWithoutSlot,
                mainStat,
                mainValue,
                baselineDamage,
                subPool,
                steps,
                subsetCache,
                targetedSubStats,
                pullHorizon,
            })

            return {
                stat: mainStat,
                mode: statMode(mainStat),
                value: rounded(mainValue),
                mainDropProb: rounded(mainDropProb, 10),
                isCurrentMainStat: mainStat === currentMainStat,
                relevantSubStats: evaluated.relevantSubStats,
                untargeted: evaluated.untargeted,
                substatTargeted: evaluated.substatTargeted,
            }
        })

        const partitionAgg = aggregateWeightedDistribution(
            mainStatEvaluations.map(item => ({
                weight: item.mainDropProb,
                ...item.untargeted,
            })),
            pullHorizon,
        )

        let partitionSubstatTargeted = null
        if (slot <= 3 && mainStatEvaluations[0]?.substatTargeted) {
            partitionSubstatTargeted = mainStatEvaluations[0].substatTargeted
        }

        const partitionTargeted = {
            upgradeProb: partitionAgg.upgradeProb,
            upgradeProb4: partitionAgg.upgradeProb4,
            upgradeProb3: partitionAgg.upgradeProb3,
            expectedRelGain: partitionAgg.expectedRelGain,
            expectedAbsGain: partitionAgg.expectedAbsGain,
            conditionalAvgRelGain: partitionAgg.conditionalAvgRelGain,
            conditionalAvgAbsGain: partitionAgg.conditionalAvgAbsGain,
            maxRelGain: partitionAgg.maxRelGain,
            maxAbsGain: partitionAgg.maxAbsGain,
            horizonPulls: partitionAgg.horizonPulls,
            horizonUpgradeProb: partitionAgg.horizonUpgradeProb,
            horizonExpectedRelGain: partitionAgg.horizonExpectedRelGain,
            horizonExpectedAbsGain: partitionAgg.horizonExpectedAbsGain,
            expectedRelGainPerMasterCopy: rounded(
                partitionAgg.expectedRelGain / DRIVE_DISC_DROP_MODEL.masterCopiesPerTargetedSlotPull,
                10,
            ),
            expectedMasterCopies: partitionAgg.upgradeProb > 0
                ? rounded(DRIVE_DISC_DROP_MODEL.masterCopiesPerTargetedSlotPull / partitionAgg.upgradeProb, 2)
                : null,
            substatTargeted: partitionSubstatTargeted,
        }

        let mainTargeted = null
        if (slot >= 4 && mainStatEvaluations.length > 0) {
            const bestMain = [...mainStatEvaluations].sort((left, right) =>
                Number(right.untargeted.expectedRelGain) - Number(left.untargeted.expectedRelGain)
                || Number(right.untargeted.upgradeProb) - Number(left.untargeted.upgradeProb)
                || String(left.stat).localeCompare(String(right.stat))
            )[0]
            const bestU = bestMain.untargeted
            mainTargeted = {
                stat: bestMain.stat,
                mode: bestMain.mode,
                value: bestMain.value,
                isCurrentMainStat: bestMain.isCurrentMainStat,
                upgradeProb: bestU.upgradeProb,
                upgradeProb4: bestU.upgradeProb4,
                upgradeProb3: bestU.upgradeProb3,
                expectedRelGain: bestU.expectedRelGain,
                expectedAbsGain: bestU.expectedAbsGain,
                conditionalAvgRelGain: bestU.conditionalAvgRelGain,
                conditionalAvgAbsGain: bestU.conditionalAvgAbsGain,
                maxRelGain: bestU.maxRelGain,
                maxAbsGain: bestU.maxAbsGain,
                horizonPulls: bestU.horizonPulls,
                horizonUpgradeProb: bestU.horizonUpgradeProb,
                horizonExpectedRelGain: bestU.horizonExpectedRelGain,
                horizonExpectedAbsGain: bestU.horizonExpectedAbsGain,
                expectedMasterCopies: bestU.upgradeProb > 0
                    ? rounded(DRIVE_DISC_DROP_MODEL.masterCopiesPerTargetedSlotPull / bestU.upgradeProb, 2)
                    : null,
                expectedCalibrators: bestU.upgradeProb > 0
                    ? rounded(DRIVE_DISC_DROP_MODEL.calibratorsPerMainTargetedPull / bestU.upgradeProb, 2)
                    : null,
                calibratorEfficiencyMultiplier: partitionTargeted.expectedRelGain > 0
                    ? rounded(bestU.expectedRelGain / partitionTargeted.expectedRelGain, 4)
                    : null,
                substatTargeted: bestMain.substatTargeted,
            }
        }

        const randomProb = partitionAgg.upgradeProb * DRIVE_DISC_DROP_MODEL.slotDropProb
        const randomRelGain = partitionAgg.expectedRelGain * DRIVE_DISC_DROP_MODEL.slotDropProb
        const randomAbsGain = partitionAgg.expectedAbsGain * DRIVE_DISC_DROP_MODEL.slotDropProb
        const randomStaminaPerPull = DRIVE_DISC_DROP_MODEL.routineCleanupStaminaPerRun / DRIVE_DISC_DROP_MODEL.routineCleanupTargetSetDiscsPerRun
        const randomDrop = {
            upgradeProb: rounded(randomProb, 10),
            expectedRelGain: rounded(randomRelGain, 10),
            expectedAbsGain: rounded(randomAbsGain, 6),
            expectedRelGainPerMasterCopy: rounded(
                randomRelGain / DRIVE_DISC_DROP_MODEL.masterCopiesPerRandomPull,
                10,
            ),
            expectedMasterCopies: randomProb > 0
                ? rounded(DRIVE_DISC_DROP_MODEL.masterCopiesPerRandomPull / randomProb, 2)
                : null,
            expectedStamina: randomProb > 0 ? rounded(randomStaminaPerPull / randomProb, 2) : null,
            expectedDays: randomProb > 0
                ? rounded(randomStaminaPerPull / randomProb / DRIVE_DISC_DROP_MODEL.dailyStamina, 2)
                : null,
        }

        const currentMainEval = mainStatEvaluations.find(item => item.isCurrentMainStat) ?? null
        const gradeEvalProb = currentMainEval
            ? currentMainEval.untargeted.upgradeProb
            : (mainTargeted?.upgradeProb ?? partitionTargeted.upgradeProb)
        const grade = graduationGradeForProb(gradeEvalProb)

        const shouldSwitchMainStat = Boolean(
            slot >= 4
            && currentMainEval
            && mainTargeted
            && !mainTargeted.isCurrentMainStat
            && mainTargeted.expectedRelGain > currentMainEval.untargeted.expectedRelGain * 1.15 + 1e-4
        )

        let discScore
        if (!currentDisc) {
            discScore = {
                overallScore: 0,
                subStatScore: 0,
                beatPercent: 0,
                rating: ratingForDiscScore(0, false),
                isUnderLeveled: false,
            }
        } else {
            const currentSlotMainTotals = new Map(baseTotalsWithoutSlot)
            if (currentMainStat && currentMainValue !== 0) {
                addStat(currentSlotMainTotals, currentMainStat, currentMainValue)
            }
            const zeroSubCurrentDiscMainDamage = scorer.scoreTotals(currentSlotMainTotals)
            const sameMainEval = currentMainEval ?? mainStatEvaluations[0]
            const sameMainMaxDamage = Math.max(
                Number(sameMainEval?.untargeted?.bestPossibleDamage ?? baselineDamage),
                baselineDamage,
            )
            const subSpan = sameMainMaxDamage - zeroSubCurrentDiscMainDamage
            const rawSubScore = subSpan > DIFF_EPSILON
                ? ((baselineDamage - zeroSubCurrentDiscMainDamage) / subSpan) * 100
                : 0
            const subStatScore = rounded(Math.max(0, Math.min(100, rawSubScore)), 1)

            const bestMainEval = mainTargeted
                ? (mainStatEvaluations.find(item => item.stat === mainTargeted.stat) ?? sameMainEval)
                : sameMainEval
            const bestMainMaxDamage = Math.max(
                ...mainStatEvaluations.map(item => Number(item.untargeted.bestPossibleDamage ?? baselineDamage)),
                baselineDamage,
            )
            const floorDmg = Math.min(
                zeroSubCurrentDiscMainDamage,
                ...mainStatEvaluations.map(item => Number(item?.untargeted?.zeroSubDamage ?? zeroSubCurrentDiscMainDamage)),
            )
            const totalSpan = bestMainMaxDamage - floorDmg
            const rawOverallScore = totalSpan > DIFF_EPSILON
                ? ((baselineDamage - floorDmg) / totalSpan) * 100
                : 0
            const overallScore = rounded(Math.max(0, Math.min(100, rawOverallScore)), 1)
            const beatPercent = rounded(Math.max(0, Math.min(100, (1 - gradeEvalProb) * 100)), 2)

            discScore = {
                overallScore,
                subStatScore,
                beatPercent,
                rating: ratingForDiscScore(overallScore, true),
                isUnderLeveled: currentDisc.level !== null && currentDisc.level !== undefined && Number(currentDisc.level) < 15,
            }
        }

        const thresholdEval = shouldSwitchMainStat && mainTargeted
            ? (mainStatEvaluations.find(item => item.stat === mainTargeted.stat) ?? currentMainEval ?? mainStatEvaluations[0] ?? null)
            : (currentMainEval ?? mainStatEvaluations[0] ?? null)
        const upgradeThreshold = buildSlotUpgradeThreshold({
            currentDisc,
            thresholdEval,
            steps,
            weightByStat,
            topWeightStat,
            catalog,
        })

        const slotRelevantSubSet = new Set(mainStatEvaluations.flatMap(item => item.relevantSubStats))
        let totalSubStatRolls = 0
        let relevantSubStatRolls = 0
        const currentSubStats = (currentDisc?.subStats ?? []).map(sub => {
            const step = Number(steps[sub.stat] ?? 0)
            const rolls = step > 0 ? numericValue(sub.value) / step : 0
            totalSubStatRolls += rolls
            if (slotRelevantSubSet.has(sub.stat)) {
                relevantSubStatRolls += rolls
            }
            return {
                stat: sub.stat,
                mode: statMode(sub.stat),
                value: rounded(sub.value),
                rolls: rounded(rolls, 2),
                relevant: slotRelevantSubSet.has(sub.stat),
            }
        })

        const mainStatBreakdown = mainStatEvaluations.map(item => {
            const u = item.untargeted
            return {
                stat: item.stat,
                mode: item.mode,
                value: item.value,
                mainDropProb: item.mainDropProb,
                isCurrentMainStat: item.isCurrentMainStat,
                upgradeProb: u.upgradeProb,
                upgradeProb4: u.upgradeProb4,
                upgradeProb3: u.upgradeProb3,
                expectedRelGain: u.expectedRelGain,
                expectedAbsGain: u.expectedAbsGain,
                conditionalAvgRelGain: u.conditionalAvgRelGain,
                maxRelGain: u.maxRelGain,
                horizonExpectedRelGain: u.horizonExpectedRelGain,
                expectedCalibrators: u.upgradeProb > 0
                    ? rounded(DRIVE_DISC_DROP_MODEL.calibratorsPerMainTargetedPull / u.upgradeProb, 2)
                    : null,
                substatTargeted: item.substatTargeted,
            }
        })

        return {
            slot,
            current: currentDisc ? {
                discId: currentDisc.id ?? null,
                setId: currentDisc.setId ?? null,
                setName: setNameOf(catalog, currentDisc.setId),
                rarity: currentDisc.rarity ?? null,
                level: currentDisc.level ?? null,
                mainStat: currentMainStat || null,
                mainMode: currentMainStat ? statMode(currentMainStat) : null,
                mainValue: rounded(currentMainValue),
                subStats: currentSubStats,
                totalSubStatRolls: rounded(totalSubStatRolls, 2),
                relevantSubStatRolls: rounded(relevantSubStatRolls, 2),
            } : null,
            grade,
            discScore,
            upgradeThreshold,
            shouldSwitchMainStat,
            relevantSubStats: [...slotRelevantSubSet],
            partitionTargeted,
            mainTargeted,
            randomDrop,
            mainStatBreakdown,
            _partitionOutcomes: partitionAgg.outcomes,
        }
    })

    const maxPartitionGain = Math.max(0, ...slotReports.map(s => s.partitionTargeted.expectedRelGain))
    const maxBestTargetedGain = Math.max(
        0,
        ...slotReports.map(s => Math.max(s.partitionTargeted.expectedRelGain, s.mainTargeted?.expectedRelGain ?? 0)),
    )

    const partitionRanked = [...slotReports].sort((a, b) =>
        b.partitionTargeted.expectedRelGain - a.partitionTargeted.expectedRelGain
        || b.partitionTargeted.upgradeProb - a.partitionTargeted.upgradeProb
        || a.slot - b.slot
    )
    const bestTargetedRanked = [...slotReports].sort((a, b) => {
        const aGain = Math.max(a.partitionTargeted.expectedRelGain, a.mainTargeted?.expectedRelGain ?? 0)
        const bGain = Math.max(b.partitionTargeted.expectedRelGain, b.mainTargeted?.expectedRelGain ?? 0)
        return bGain - aGain
            || b.partitionTargeted.upgradeProb - a.partitionTargeted.upgradeProb
            || a.slot - b.slot
    })
    const probRanked = [...slotReports].sort((a, b) =>
        b.partitionTargeted.upgradeProb - a.partitionTargeted.upgradeProb
        || b.partitionTargeted.expectedRelGain - a.partitionTargeted.expectedRelGain
        || a.slot - b.slot
    )

    const partitionRankBySlot = new Map(partitionRanked.map((item, idx) => [item.slot, idx + 1]))
    const bestTargetedRankBySlot = new Map(bestTargetedRanked.map((item, idx) => [item.slot, idx + 1]))
    const probRankBySlot = new Map(probRanked.map((item, idx) => [item.slot, idx + 1]))

    const slots = slotReports.map(item => {
        const bestGain = Math.max(item.partitionTargeted.expectedRelGain, item.mainTargeted?.expectedRelGain ?? 0)
        const score = maxPartitionGain > 0
            ? Math.round((item.partitionTargeted.expectedRelGain / maxPartitionGain) * 100)
            : 0
        const bestTargetedScore = maxBestTargetedGain > 0
            ? Math.round((bestGain / maxBestTargetedGain) * 100)
            : 0
        const tier = tierForScore(
            score,
            item.partitionTargeted.expectedRelGain > 0,
            item.partitionTargeted.upgradeProb,
            item.partitionTargeted.expectedRelGain,
        )
        const bestProb = item.mainTargeted && item.mainTargeted.expectedRelGain > item.partitionTargeted.expectedRelGain
            ? item.mainTargeted.upgradeProb
            : item.partitionTargeted.upgradeProb
        const bestTargetedTier = tierForScore(bestTargetedScore, bestGain > 0, bestProb, bestGain)

        let bestMethod = "partition"
        if (item.mainTargeted && item.mainTargeted.expectedRelGain > item.partitionTargeted.expectedRelGain * 1.25) {
            bestMethod = "main"
        }

        return {
            slot: item.slot,
            current: item.current,
            grade: item.grade,
            discScore: item.discScore,
            upgradeThreshold: item.upgradeThreshold,
            shouldSwitchMainStat: item.shouldSwitchMainStat,
            relevantSubStats: item.relevantSubStats,
            rankByPartitionExpectedGain: partitionRankBySlot.get(item.slot),
            rankByBestTargetedExpectedGain: bestTargetedRankBySlot.get(item.slot),
            rankByUpgradeProb: probRankBySlot.get(item.slot),
            score,
            bestTargetedScore,
            tier,
            bestTargetedTier,
            bestMethod,
            partitionTargeted: item.partitionTargeted,
            mainTargeted: item.mainTargeted,
            randomDrop: item.randomDrop,
            mainStatBreakdown: item.mainStatBreakdown,
        }
    })

    const setGroups = new Map()
    for (const report of slotReports) {
        if (!report.current?.setId) {
            continue
        }
        const setId = report.current.setId
        if (!setGroups.has(setId)) {
            setGroups.set(setId, {
                setId,
                setName: report.current?.setName || setNameOf(catalog, report.current?.setId),
                reports: [],
            })
        }
        setGroups.get(setId).reports.push(report)
    }

    const randomPullsFor60Copies = Math.floor(60 / DRIVE_DISC_DROP_MODEL.masterCopiesPerRandomPull)
    const staminaPerSetDisc = DRIVE_DISC_DROP_MODEL.routineCleanupStaminaPerRun / DRIVE_DISC_DROP_MODEL.routineCleanupTargetSetDiscsPerRun

    const bySet = [...setGroups.values()]
        .map(group => {
            const slotsInSet = group.reports.map(r => r.slot)
            const agg = aggregateWeightedDistribution(
                group.reports.map(r => ({
                    weight: DRIVE_DISC_DROP_MODEL.slotDropProb,
                    upgradeProb: r.partitionTargeted.upgradeProb,
                    upgradeProb4: r.partitionTargeted.upgradeProb4,
                    upgradeProb3: r.partitionTargeted.upgradeProb3,
                    expectedRelGain: r.partitionTargeted.expectedRelGain,
                    expectedAbsGain: r.partitionTargeted.expectedAbsGain,
                    maxRelGain: r.partitionTargeted.maxRelGain,
                    maxAbsGain: r.partitionTargeted.maxAbsGain,
                    outcomes: r._partitionOutcomes,
                })),
                randomPullsFor60Copies,
            )
            const routineGainPer60Stamina = agg.expectedRelGain * DRIVE_DISC_DROP_MODEL.routineCleanupTargetSetDiscsPerRun
            const expectedStamina = agg.upgradeProb > 0 ? staminaPerSetDisc / agg.upgradeProb : null
            return {
                setId: group.setId,
                setName: group.setName,
                slots: slotsInSet,
                slotCount: slotsInSet.length,
                randomUpgradeProb: agg.upgradeProb,
                randomExpectedRelGain: agg.expectedRelGain,
                randomExpectedAbsGain: agg.expectedAbsGain,
                expectedRelGainPerMasterCopy: rounded(
                    agg.expectedRelGain / DRIVE_DISC_DROP_MODEL.masterCopiesPerRandomPull,
                    10,
                ),
                expectedMasterCopies: agg.upgradeProb > 0
                    ? rounded(DRIVE_DISC_DROP_MODEL.masterCopiesPerRandomPull / agg.upgradeProb, 2)
                    : null,
                horizon60MasterCopiesPulls: randomPullsFor60Copies,
                horizon60MasterCopiesUpgradeProb: agg.horizonUpgradeProb,
                horizon60MasterCopiesExpectedRelGain: agg.horizonExpectedRelGain,
                routineCleanupExpectedRelGainPer60Stamina: rounded(routineGainPer60Stamina, 10),
                expectedStamina: expectedStamina !== null ? rounded(expectedStamina, 2) : null,
                expectedDays: expectedStamina !== null ? rounded(expectedStamina / DRIVE_DISC_DROP_MODEL.dailyStamina, 2) : null,
            }
        })
        .sort((left, right) =>
            right.randomExpectedRelGain - left.randomExpectedRelGain
            || right.randomUpgradeProb - left.randomUpgradeProb
            || String(left.setId).localeCompare(String(right.setId))
        )

    const topPartitionSlot = [...slots].sort((a, b) => a.rankByPartitionExpectedGain - b.rankByPartitionExpectedGain)[0] ?? null
    const topPartitionReport = topPartitionSlot
        ? slotReports.find(report => report.slot === topPartitionSlot.slot) ?? null
        : null
    const partitionPullsFor60Copies = Math.floor(60 / DRIVE_DISC_DROP_MODEL.masterCopiesPerTargetedSlotPull)
    const bestRandomSet = bySet[0] ?? null
    const calibratorCandidates = slots.filter(s => s.slot >= 4 && s.mainTargeted)
    const bestCalibratorSlot = [...calibratorCandidates].sort((a, b) =>
        Number(b.mainTargeted.expectedRelGain) - Number(a.mainTargeted.expectedRelGain)
        || Number(b.mainTargeted.upgradeProb) - Number(a.mainTargeted.upgradeProb)
        || a.slot - b.slot
    )[0] ?? null

    let bestMasterCopyStrategy = null
    const bestRandomPerCopy = bestRandomSet?.expectedRelGainPerMasterCopy ?? 0
    const bestPartitionPerCopy = topPartitionSlot?.partitionTargeted?.expectedRelGainPerMasterCopy ?? 0
    if (bestRandomPerCopy > bestPartitionPerCopy && bestRandomSet) {
        bestMasterCopyStrategy = {
            kind: "random_set",
            setId: bestRandomSet.setId,
            setName: bestRandomSet.setName,
            slots: bestRandomSet.slots,
            upgradeProb: bestRandomSet.randomUpgradeProb,
            expectedRelGainPerPull: bestRandomSet.randomExpectedRelGain,
            expectedRelGainPerMasterCopy: bestRandomSet.expectedRelGainPerMasterCopy,
            horizon60MasterCopiesExpectedRelGain: bestRandomSet.horizon60MasterCopiesExpectedRelGain,
            expectedMasterCopies: bestRandomSet.expectedMasterCopies,
        }
    } else if (topPartitionSlot) {
        const partition60Horizon = topPartitionReport
            ? computeHorizonMetrics(
                topPartitionReport._partitionOutcomes,
                topPartitionReport.partitionTargeted.upgradeProb,
                partitionPullsFor60Copies,
            )
            : null
        bestMasterCopyStrategy = {
            kind: "partition_slot",
            slot: topPartitionSlot.slot,
            setId: topPartitionSlot.current?.setId ?? null,
            setName: topPartitionSlot.current?.setName ?? null,
            upgradeProb: topPartitionSlot.partitionTargeted.upgradeProb,
            expectedRelGainPerPull: topPartitionSlot.partitionTargeted.expectedRelGain,
            expectedRelGainPerMasterCopy: topPartitionSlot.partitionTargeted.expectedRelGainPerMasterCopy,
            horizon60MasterCopiesExpectedRelGain: partition60Horizon?.horizonExpectedRelGain
                ?? topPartitionSlot.partitionTargeted.horizonExpectedRelGain,
            expectedMasterCopies: topPartitionSlot.partitionTargeted.expectedMasterCopies,
        }
    }

    const actionCandidates = []
    if (bestRandomSet) {
        actionCandidates.push({
            kind: "random_set",
            setId: bestRandomSet.setId,
            setName: bestRandomSet.setName,
            upgradeProb: bestRandomSet.randomUpgradeProb,
            expectedRelGain: bestRandomSet.randomExpectedRelGain,
            expectedMasterCopies: bestRandomSet.expectedMasterCopies,
        })
    }
    for (const s of slots) {
        actionCandidates.push({
            kind: "partition_slot",
            slot: s.slot,
            setId: s.current?.setId ?? null,
            setName: s.current?.setName ?? null,
            upgradeProb: s.partitionTargeted.upgradeProb,
            expectedRelGain: s.partitionTargeted.expectedRelGain,
            expectedMasterCopies: s.partitionTargeted.expectedMasterCopies,
        })
        if (s.mainTargeted) {
            actionCandidates.push({
                kind: "main_slot",
                slot: s.slot,
                mainStat: s.mainTargeted.stat,
                setId: s.current?.setId ?? null,
                setName: s.current?.setName ?? null,
                upgradeProb: s.mainTargeted.upgradeProb,
                expectedRelGain: s.mainTargeted.expectedRelGain,
                expectedMasterCopies: s.mainTargeted.expectedMasterCopies,
                expectedCalibrators: s.mainTargeted.expectedCalibrators,
            })
        }
    }
    const highestProbabilityAction = actionCandidates.sort((a, b) =>
        b.upgradeProb - a.upgradeProb
        || b.expectedRelGain - a.expectedRelGain
    )[0] ?? null

    const equippedSlots = slots.filter(s => Boolean(s.current))
    const totalDiscScore = rounded(slots.reduce((sum, s) => sum + Number(s.discScore?.overallScore ?? 0), 0), 1)
    const averageDiscScore = rounded(totalDiscScore / SLOT_NUMBERS.length, 1)
    const averageSubStatScore = equippedSlots.length > 0
        ? rounded(equippedSlots.reduce((sum, s) => sum + Number(s.discScore?.subStatScore ?? 0), 0) / equippedSlots.length, 1)
        : 0
    const weakestDiscSlot = equippedSlots.length > 0
        ? [...equippedSlots].sort((a, b) => a.discScore.overallScore - b.discScore.overallScore || a.slot - b.slot)[0]
        : null
    const strongestDiscSlot = equippedSlots.length > 0
        ? [...equippedSlots].sort((a, b) => b.discScore.overallScore - a.discScore.overallScore || a.slot - b.slot)[0]
        : null

    const isEndgameFineTuning = slots.some(s => s.partitionTargeted.expectedRelGain > 0)
        && slots.every(s => {
            const maxProb = Math.max(s.partitionTargeted.upgradeProb, s.mainTargeted?.upgradeProb ?? 0)
            const maxExp = Math.max(s.partitionTargeted.expectedRelGain, s.mainTargeted?.expectedRelGain ?? 0)
            return maxProb < 0.05 && maxExp < 0.001
        })

    return {
        objective,
        options: {
            mainStatScope,
            targetedSubStats,
            pullHorizon,
        },
        baseline: {
            finalDamage: rounded(baselineDamage),
            panel: baselineSummary?.panel ?? {},
            selectedDmgBonus: baselineSummary?.selectedDmgBonus ?? 0,
        },
        subStatWeights,
        isEndgameFineTuning,
        discScoreSummary: {
            totalScore: totalDiscScore,
            maxTotalScore: 600,
            averageScore: averageDiscScore,
            averageSubStatScore,
            equippedCount: equippedSlots.length,
            overallRating: ratingForDiscScore(averageDiscScore, equippedSlots.length > 0),
            weakestSlot: weakestDiscSlot ? {
                slot: weakestDiscSlot.slot,
                score: weakestDiscSlot.discScore.overallScore,
                rating: weakestDiscSlot.discScore.rating,
            } : null,
            strongestSlot: strongestDiscSlot ? {
                slot: strongestDiscSlot.slot,
                score: strongestDiscSlot.discScore.overallScore,
                rating: strongestDiscSlot.discScore.rating,
            } : null,
        },
        model: {
            usingCompiledKernel: scorer.usingCompiledKernel,
            fourSubStatProb: DRIVE_DISC_DROP_MODEL.fourSubStatProb,
            threeSubStatProb: DRIVE_DISC_DROP_MODEL.threeSubStatProb,
            routineCleanupTargetSetDiscsPerRun: DRIVE_DISC_DROP_MODEL.routineCleanupTargetSetDiscsPerRun,
            dailyStamina: DRIVE_DISC_DROP_MODEL.dailyStamina,
        },
        slots,
        bySet,
        recommendations: {
            topSlotNoCalibrator: topPartitionSlot ? {
                slot: topPartitionSlot.slot,
                setId: topPartitionSlot.current?.setId ?? null,
                setName: topPartitionSlot.current?.setName ?? null,
                upgradeProb: topPartitionSlot.partitionTargeted.upgradeProb,
                expectedRelGain: topPartitionSlot.partitionTargeted.expectedRelGain,
                horizonExpectedRelGain: topPartitionSlot.partitionTargeted.horizonExpectedRelGain,
                expectedMasterCopies: topPartitionSlot.partitionTargeted.expectedMasterCopies,
                grade: topPartitionSlot.grade,
            } : null,
            bestMasterCopyStrategy,
            bestCalibratorTarget: bestCalibratorSlot ? {
                slot: bestCalibratorSlot.slot,
                mainStat: bestCalibratorSlot.mainTargeted.stat,
                mainMode: bestCalibratorSlot.mainTargeted.mode,
                mainValue: bestCalibratorSlot.mainTargeted.value,
                isCurrentMainStat: bestCalibratorSlot.mainTargeted.isCurrentMainStat,
                shouldSwitchMainStat: bestCalibratorSlot.shouldSwitchMainStat,
                setId: bestCalibratorSlot.current?.setId ?? null,
                setName: bestCalibratorSlot.current?.setName ?? null,
                upgradeProb: bestCalibratorSlot.mainTargeted.upgradeProb,
                expectedRelGain: bestCalibratorSlot.mainTargeted.expectedRelGain,
                horizonExpectedRelGain: bestCalibratorSlot.mainTargeted.horizonExpectedRelGain,
                expectedMasterCopies: bestCalibratorSlot.mainTargeted.expectedMasterCopies,
                expectedCalibrators: bestCalibratorSlot.mainTargeted.expectedCalibrators,
                calibratorEfficiencyMultiplier: bestCalibratorSlot.mainTargeted.calibratorEfficiencyMultiplier,
            } : null,
            bestRoutineCleanupSet: bestRandomSet,
            highestProbabilityAction,
        },
    }
}
