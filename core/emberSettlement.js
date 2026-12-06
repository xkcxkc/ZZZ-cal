import { normalizeSkillGroupReferenceEvent, skillGroupById } from "./calculationSkillGroups.js"
import { formatDamageNumber, formatDamagePercent } from "./damageWhiteBox.js"

export const EMBER_RATIO_DEFAULTS = Object.freeze({
    coreDepositRatio: 0.6,
    maimDepositRatio: 0.4,
    c2OtherSharpDepositRatio: 0.3,
    c2DepositBonus: 0.35,
    c4NextFinisherDepositBonus: 0.65,
    c6UltimateEchoRatio: 0.8,
})

export const EMBER_ID_LIST_FIELDS = Object.freeze([
    "coreDepositMoveIds",
    "maimRowIds",
    "detonationMoveIds",
    "c4ArmMoveIds",
    "c6EchoTriggerMoveIds",
])

export function isEmberProfileObject(profile) {
    if (!profile || typeof profile !== "object") return false
    const prototype = Object.getPrototypeOf(profile)
    return prototype === Object.prototype || prototype === null
}

export function resolveEmberProfile(agent) {
    const profile = agent?.emberProfile
    if (!isEmberProfileObject(profile)) return null

    const normalized = { id: typeof profile.id === "string" ? profile.id.trim() : "" }
    for (const [key, fallback] of Object.entries(EMBER_RATIO_DEFAULTS)) {
        const value = profile[key]
        normalized[key] = Number.isFinite(value) && value >= 0 ? value : fallback
    }
    for (const key of EMBER_ID_LIST_FIELDS) {
        normalized[key] = Array.isArray(profile[key])
            ? profile[key].filter(id => typeof id === "string").map(id => id.trim()).filter(Boolean)
            : []
    }
    return normalized
}

function* eventOccurrences(eventIndex, count, repeatWeight = 1) {
    if (!Number.isFinite(count) || count <= 0) return
    const fullCount = Math.floor(count)
    for (let occurrence = 0; occurrence < fullCount; occurrence += 1) {
        yield [eventIndex, repeatWeight]
    }
    const remainder = count - fullCount
    if (remainder > 1e-9) yield [eventIndex, remainder * repeatWeight]
}

function* orderedOccurrences(rawEvents, expandedEvents, skillGroups) {
    const source = { skillGroups }
    const configured = Array.isArray(rawEvents) && rawEvents.length ? rawEvents : expandedEvents
    let expandedIndex = 0
    for (const [rawIndex, rawEvent] of configured.entries()) {
        // The skill-group expander skips non-objects and emits each valid child in place.
        if (!rawEvent || typeof rawEvent !== "object" || Array.isArray(rawEvent)) continue
        if (rawEvent.kind !== "skillGroup") {
            yield* eventOccurrences(expandedIndex, Number(expandedEvents[expandedIndex]?.count ?? 0))
            expandedIndex += 1
            continue
        }

        const reference = normalizeSkillGroupReferenceEvent(rawEvent, source, rawIndex)
        const repeatCount = reference?.count ?? 0
        const group = skillGroupById(source, reference?.skillGroupId)
        if (repeatCount <= 0 || !Array.isArray(group?.events)) continue

        const children = []
        for (const child of group.events) {
            if (!child || typeof child !== "object" || Array.isArray(child) || child.kind === "skillGroup") continue
            const expandedChild = expandedEvents[expandedIndex]
            // Normalization may adjust a child count, so derive its per-repeat weight
            // from the count used for damage. Its occurrences sum to that same count.
            children.push([expandedIndex, Number(expandedChild?.count ?? 0) / repeatCount])
            expandedIndex += 1
        }

        const fullRepeats = Math.floor(repeatCount)
        const remainder = repeatCount - fullRepeats
        for (let repeat = 0; repeat < fullRepeats; repeat += 1) {
            for (const [eventIndex, childCount] of children) {
                yield* eventOccurrences(eventIndex, childCount)
            }
        }
        if (remainder > 1e-9) {
            for (const [eventIndex, childCount] of children) {
                yield* eventOccurrences(eventIndex, childCount, remainder)
            }
        }
    }
}

export function compileEmberSettlementPlan({
    rawEvents, expandedEvents = [], agent, cinemaLevel = 0, corePassiveEnabled = true, skillGroups = [],
} = {}) {
    const profile = resolveEmberProfile(agent)
    if (!profile || corePassiveEnabled === false) return null

    const detonations = []
    const paidWeightByEventIndex = new Map()
    const pendingByEventIndex = new Map()
    let pendingContributors = []
    let c4Armed = false
    let c4Triggered = false
    let c6Triggered = false
    const c2Bonus = cinemaLevel >= 2 ? profile.c2DepositBonus : 0

    for (const [idx, occWeight] of orderedOccurrences(rawEvents, expandedEvents, skillGroups)) {
        const event = expandedEvents[idx]
        if (event?.kind !== "sharp") continue

        const moveId = String(event.skillRef?.moveId ?? "")
        const rowId = String(event.skillRef?.rowId ?? "")
        const label = event.label || event.skillSource?.label || moveId || "锐化伤害"
        let baseRatio = 0
        let depositClass = "none"
        if (profile.maimRowIds.includes(rowId)) {
            baseRatio = profile.maimDepositRatio
            depositClass = "maim"
        } else if (profile.coreDepositMoveIds.includes(moveId)) {
            baseRatio = profile.coreDepositRatio
            depositClass = "coreMove"
        } else if (cinemaLevel >= 2) {
            baseRatio = profile.c2OtherSharpDepositRatio
            depositClass = "c2Other"
        }

        const isDetonator = profile.detonationMoveIds.includes(moveId)
        const c4Enhanced = cinemaLevel >= 4 && c4Armed && !c4Triggered && isDetonator
        const c4Bonus = c4Enhanced ? profile.c4NextFinisherDepositBonus : 0
        if (c4Enhanced) {
            c4Armed = false
            c4Triggered = true
        }
        const effectiveRatio = baseRatio * (1 + c2Bonus + c4Bonus)
        const depositWeight = occWeight * effectiveRatio
        if (depositWeight > 0) {
            pendingByEventIndex.set(idx, (pendingByEventIndex.get(idx) ?? 0) + depositWeight)
            pendingContributors.push({
                sourceEventIndex: idx, label, moveId, rowId, depositClass, occWeight, effectiveRatio,
                weight: depositWeight, c4Enhanced,
            })
        }

        if (cinemaLevel >= 4 && !c4Triggered && profile.c4ArmMoveIds.includes(moveId)) c4Armed = true
        if (!isDetonator) continue

        const moveName = event.skillSource?.moveName
        const triggerLabel = event.label || (typeof moveName === "string" ? moveName : moveName?.zhCN) || label
        const trigger = { triggerEventIndex: idx, triggerMoveId: moveId, triggerLabel }
        detonations.push({ kind: "emberDetonation", ...trigger, contributors: pendingContributors })
        for (const [sourceIndex, weight] of pendingByEventIndex) {
            paidWeightByEventIndex.set(sourceIndex, (paidWeightByEventIndex.get(sourceIndex) ?? 0) + weight)
        }
        pendingByEventIndex.clear()
        pendingContributors = []

        if (cinemaLevel >= 6 && depositWeight > 0 && profile.c6EchoTriggerMoveIds.includes(moveId)) {
            const echoRatio = profile.c6UltimateEchoRatio
            const echoWeight = depositWeight * echoRatio
            paidWeightByEventIndex.set(idx, (paidWeightByEventIndex.get(idx) ?? 0) + echoWeight)
            detonations.push({
                kind: "emberC6Echo",
                ...trigger,
                contributors: [{ sourceEventIndex: idx, label, occWeight, effectiveRatio, echoRatio, weight: echoWeight }],
            })
            c6Triggered = true
        }
    }

    return {
        profileId: profile.id,
        cinemaLevel,
        hasDetonations: detonations.length > 0,
        detonations,
        paidWeightByEventIndex,
        unpaidWeightByEventIndex: pendingByEventIndex,
        c4Triggered,
        c6Triggered,
    }
}

export function emberEffectiveDamageMultiplier(emberPlan, eventIndex, eventCount) {
    if (!emberPlan?.hasDetonations) return 1
    const paid = Number(emberPlan.paidWeightByEventIndex?.get(eventIndex) ?? 0)
    const count = Number(eventCount ?? 0)
    return count > 0 && paid > 0 ? (count + paid) / count : 1
}

export function evaluateEmberSettlement({ emberPlan, eventResults, includeWhiteBox = true }) {
    if (!emberPlan) return { events: [], totalDetonationDamage: 0, unpaidDamage: 0 }

    const singleDamage = index => Number(eventResults[index]?.singleDamage ?? 0)
    let unpaidDamage = 0
    for (const [eventIndex, weight] of emberPlan.unpaidWeightByEventIndex) {
        unpaidDamage += weight * singleDamage(eventIndex)
    }
    const events = emberPlan.detonations.map((detonation, index) => {
        const { kind, triggerLabel, triggerMoveId, contributors } = detonation
        const isEcho = kind === "emberC6Echo"
        const damage = contributors.reduce((total, source) => total + source.weight * singleDamage(source.sourceEventIndex), 0)
        const displayValue = formatDamageNumber(damage)
        const echoPercent = formatDamagePercent(contributors[0]?.echoRatio)
        const formulaLines = includeWhiteBox ? contributors.map(source => {
            const sourceDamage = singleDamage(source.sourceEventIndex)
            const ratio = formatDamagePercent(source.effectiveRatio)
            const echo = isEcho ? ` × ${echoPercent}` : ""
            const c4 = source.c4Enhanced ? "（四影强化）" : ""
            return `${source.label}${c4} = ${formatDamageNumber(sourceDamage)} × ${formatDamageNumber(source.occWeight)} × ${ratio}${echo} = ${formatDamageNumber(source.weight * sourceDamage)}`
        }) : []
        const sourceFormula = formulaLines.length ? formulaLines : ["无已累计烬痕"]
        return {
            id: isEcho ? `ember-c6-echo-${index + 1}` : `ember-detonation-${index + 1}`,
            kind,
            synthetic: true,
            label: isEcho ? `六影追加烬灭（${triggerLabel || "燃灯·永昼之炬"}）` : `烬灭结算（${triggerLabel || triggerMoveId}）`,
            count: 1,
            singleDamage: damage,
            finalDamage: damage,
            critInfo: { available: false },
            whiteBoxRows: includeWhiteBox ? [
                {
                    label: "结算机制",
                    formula: isEcho ? "本次终结技登记的烬痕 × 六影追加比例" : "累加烬灭前已登记的烬痕，含触发招式本次登记量",
                    value: null,
                    displayValue: isEcho ? `六影 ${echoPercent} 追加烬灭` : "直接扣除等量生命值",
                },
                { label: "烬痕来源明细", formulaLines: sourceFormula, value: damage, displayValue },
                { label: "最终伤害", formula: "汇总已结算烬痕，不二次经过暴击、防御或抗性区", value: damage, displayValue },
            ] : [],
        }
    })
    const totalDetonationDamage = events.reduce((total, event) => total + event.finalDamage, 0)
    return { events, totalDetonationDamage, unpaidDamage }
}
