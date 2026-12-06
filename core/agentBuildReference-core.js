import { calculateInCombatPanel, createInCombatPanelCalculator } from "./calculator-core.js"

const SLOT_NUMBERS = [1, 2, 3, 4, 5, 6]
const DIFF_EPSILON = 1e-9

const FIXED_MAIN_STATS_BY_SLOT = {
    1: "hpFlat",
    2: "atkFlat",
    3: "defFlat",
}

const REPRESENTATIVE_NON_SIG_WENGINE_BY_SPECIALTY = {
    attack: "zzz_wiki_156",
    anomaly: "zzz_wiki_212",
    rupture: "zzz_wiki_1774",
    armorer: "zzz_wiki_2189",
    stun: "zzz_wiki_141",
    support: "zzz_wiki_215",
    defense: "zzz_wiki_1345",
}

const DEFAULT_FOUR_PIECE_SET_BY_SPECIALTY = {
    attack: "woodpecker_electro",
    anomaly: "freedom_blues",
    rupture: "yunkui_tales",
    armorer: "zzz_wiki_2121",
    stun: "king_of_the_summit",
    support: "moonlight_lullaby",
    defense: "proto_punk",
}

const DEFAULT_TWO_PIECE_SET_BY_SPECIALTY = {
    attack: "branch_and_blade_song",
    anomaly: "phaethons_melody",
    rupture: "woodpecker_electro",
    armorer: "woodpecker_electro",
    stun: "shockstar_disco",
    support: "swing_jazz",
    defense: "swing_jazz",
}

const PANEL_DECIMAL_PERCENT_STATS = new Set([
    "critRate",
    "critDmg",
    "penRatio",
    "lacerationDmg",
    "dmgBonus",
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
])

export const TEAMMATE_THRESHOLD_REFERENCES = Object.freeze([
    Object.freeze({
        teammateId: "yaojiayin",
        name: "耀嘉音",
        specialty: "支援",
        stat: "atk",
        scope: "outOfCombat",
        unit: "flat",
        startValue: null,
        targetValue: 3429,
        practicalValue: 3000,
        effectSummary: "震音按初始攻击力的 35% 提升全队攻击力，上限 1200 点（约 3429 吃满；日常实战通常 3000+ 即可）",
    }),
    Object.freeze({
        teammateId: "youye",
        name: "浮波柚叶",
        specialty: "支援",
        stat: "atk",
        scope: "outOfCombat",
        unit: "flat",
        startValue: null,
        targetValue: 3000,
        practicalValue: 3000,
        effectSummary: "狸之愿按初始攻击力的 40% 提供攻击力加成，上限 1200 点（3000 吃满）",
    }),
    Object.freeze({
        teammateId: "juhufu",
        name: "橘福福",
        specialty: "击破",
        stat: "atk",
        scope: "outOfCombat",
        unit: "flat",
        startValue: 2800,
        targetValue: 3400,
        practicalValue: 3400,
        effectSummary: "初始攻击力 >= 2800 起步，每 100 点额外提供 5% 全队暴击伤害，3400 吃满额外 +30% 暴伤",
    }),
    Object.freeze({
        teammateId: "zhao",
        name: "照",
        specialty: "防护",
        stat: "hp",
        scope: "outOfCombat",
        unit: "flat",
        startValue: 15000,
        targetValue: 27000,
        practicalValue: 27000,
        effectSummary: "以太帷幕内基础全队增伤 10%，初始生命 > 15000 后每 400 点 +1%，27000 吃满 40% 增伤",
    }),
    Object.freeze({
        teammateId: "lucia_elowen",
        name: "卢西娅·艾洛温",
        specialty: "支援",
        stat: "hp",
        scope: "outOfCombat",
        unit: "flat",
        startValue: null,
        targetValue: 24000,
        practicalValue: 24000,
        effectSummary: "破暗按初始生命提供贯穿力（12 + 每 200 点 +7.4，12 级强化技约 24000 吃满 900 点上限）",
    }),
    Object.freeze({
        teammateId: "pan_yinhu",
        name: "潘引壶",
        specialty: "防护",
        stat: "atk",
        scope: "outOfCombat",
        unit: "flat",
        startValue: null,
        targetValue: 3000,
        practicalValue: 3000,
        effectSummary: "通窍按初始攻击力的 18% 提供贯穿力加成，上限 540 点（3000 吃满）",
    }),
    Object.freeze({
        teammateId: "qianxia",
        name: "千夏",
        specialty: "支援",
        stat: "atk",
        scope: "outOfCombat",
        unit: "flat",
        startValue: null,
        targetValue: 3500,
        practicalValue: 3500,
        effectSummary: "天使协律按初始攻击力的 30% 提供攻击力加成，上限 1050 点（3500 吃满）",
    }),
    Object.freeze({
        teammateId: "soukaku",
        name: "苍角",
        specialty: "支援",
        stat: "atk",
        scope: "outOfCombat",
        unit: "flat",
        startValue: null,
        targetValue: 2500,
        practicalValue: 2500,
        effectSummary: "消耗涡流展旗提供初始攻击力 40% 的攻击力传递，上限 1000 点（2500 吃满）",
    }),
    Object.freeze({
        teammateId: "lucy",
        name: "露西",
        specialty: "支援",
        stat: "atk",
        scope: "outOfCombat",
        unit: "flat",
        startValue: null,
        targetValue: 1923,
        practicalValue: 1923,
        effectSummary: "加油状态提供初始攻击力 25.8% + 104 点攻击力，上限 600 点（约 1923 吃满）",
    }),
    Object.freeze({
        teammateId: "rina",
        name: "丽娜",
        specialty: "支援",
        stat: "penRatio",
        scope: "outOfCombat",
        unit: "percent",
        startValue: null,
        targetValue: 72,
        practicalValue: 72,
        effectSummary: "按自身穿透率的 25% + 12% 提升全队穿透率，上限 30%（自身 72% 穿透率吃满）",
    }),
    Object.freeze({
        teammateId: "roxy",
        name: "洛克茜",
        specialty: "击破",
        stat: "critRate",
        scope: "inCombat",
        unit: "percent",
        startValue: null,
        targetValue: 100,
        practicalValue: 100,
        effectSummary: "每 1% 暴击率提升全队非锋御角色 0.4% 暴伤 / 锋御角色 0.2% 锐暴伤（100% 暴击率吃满 40% / 20%）",
    }),
    Object.freeze({
        teammateId: "xixifu",
        name: "希希芙",
        specialty: "击破",
        stat: "energyRegen",
        scope: "outOfCombat",
        unit: "perSecond",
        startValue: 1.4,
        targetValue: 3.68,
        practicalValue: 3.68,
        effectSummary: "初始能量自动回复 > 1.4/秒 起步，每 0.12/秒 +1% 电伤无视防御（约 3.68/秒吃满 25%）",
    }),
    Object.freeze({
        teammateId: "orphie_magusa",
        name: "奥菲丝&「鬼火」",
        specialty: "强攻",
        stat: "energyRegen",
        scope: "outOfCombat",
        unit: "perSecond",
        startValue: 1.6,
        targetValue: 3.7,
        practicalValue: 3.7,
        effectSummary: "初始能量自动回复 > 1.6/秒 起步，每 0.1/秒 +20 攻击力（3.7/秒吃满 700 攻击力上限）",
    }),
    Object.freeze({
        teammateId: "robin",
        name: "知更鸟",
        specialty: "防护",
        stat: "hp",
        scope: "outOfCombat",
        unit: "flat",
        startValue: 16000,
        targetValue: 26000,
        practicalValue: 26000,
        effectSummary: "初始生命 > 16000 后每 1000 点提供 80 防御力（12 级强化技），26000 吃满 800 防御上限",
    }),
])

function rounded(value, digits = 2) {
    if (value === null || value === undefined) {
        return null
    }
    const number = Number(value)
    return Number.isFinite(number) ? Number(number.toFixed(digits)) : 0
}

function numericValue(value) {
    const number = Number(value ?? 0)
    return Number.isFinite(number) ? number : 0
}

function localizedName(item, fallback = "") {
    const raw = item?.name
    if (typeof raw === "string" && raw.trim()) {
        return raw.trim()
    }
    if (raw && typeof raw === "object") {
        const text = raw.zhCN ?? raw.en ?? ""
        if (String(text).trim()) {
            return String(text).trim()
        }
    }
    return fallback || String(item?.id ?? "")
}

function statUnitFor(stat) {
    if (stat === "energyRegen") {
        return "perSecond"
    }
    if (PANEL_DECIMAL_PERCENT_STATS.has(stat)) {
        return "percent"
    }
    return "flat"
}

function panelDisplayValue(panel, stat) {
    const raw = numericValue(panel?.[stat])
    if (PANEL_DECIMAL_PERCENT_STATS.has(stat)) {
        return raw * 100
    }
    return raw
}

function formatGapValue(value, unit) {
    const abs = Math.abs(Number(value) || 0)
    if (unit === "percent") {
        return `${Number(abs.toFixed(1))}%`
    }
    if (unit === "perSecond") {
        return `${Number(abs.toFixed(2))}/秒`
    }
    return `${Math.round(abs)}`
}

function buildCondition({
    id,
    category,
    sourceName,
    title,
    stat,
    scope,
    unit,
    currentValue,
    startValue = null,
    targetValue,
    comparator = ">=",
    effectSummary,
}) {
    const curr = Number(currentValue ?? 0)
    const tgt = Number(targetValue ?? 0)
    const start = startValue !== null && startValue !== undefined ? Number(startValue) : null

    let status = "unmet"
    let progressPct = 0
    let gapText = ""

    if (comparator === "<=") {
        if (curr <= tgt + 1e-6) {
            status = "met"
            progressPct = tgt > 0 ? Math.min(100, Math.max(0, (curr / tgt) * 100)) : 100
            const headroom = tgt - curr
            gapText = headroom > 0.05 ? `未溢出（余量 ${formatGapValue(headroom, unit)}）` : "贴近满暴，已无溢出"
        } else {
            status = "overflow"
            progressPct = 100
            gapText = `已溢出 +${formatGapValue(curr - tgt, unit)}`
        }
    } else {
        const met = comparator === ">" ? curr > tgt + 1e-6 : curr + 1e-6 >= tgt
        if (met) {
            status = "met"
            progressPct = 100
            gapText = start !== null ? "已吃满上限" : "已达标"
        } else if (start !== null && curr > start + 1e-6) {
            status = "partial"
            const span = Math.max(1e-6, tgt - start)
            progressPct = Math.max(0, Math.min(99, ((curr - start) / span) * 100))
            gapText = `已生效，距吃满差 ${formatGapValue(tgt - curr, unit)}`
        } else {
            status = "unmet"
            progressPct = tgt > 0 ? Math.max(0, Math.min(99, (curr / tgt) * 100)) : 0
            gapText = start !== null
                ? `未起步（差 ${formatGapValue(start - curr, unit)} 起步 / 差 ${formatGapValue(tgt - curr, unit)} 吃满）`
                : `还差 ${formatGapValue(tgt - curr, unit)}`
        }
    }

    return {
        id,
        category,
        sourceName,
        title,
        stat,
        scope,
        unit,
        currentValue: rounded(curr, unit === "flat" ? 1 : 2),
        startValue: start !== null ? rounded(start, unit === "flat" ? 1 : 2) : null,
        targetValue: rounded(tgt, unit === "flat" ? 1 : 2),
        comparator,
        progressPct: rounded(progressPct, 1),
        status,
        gapText,
        effectSummary,
    }
}

function resolveAgent(catalog, input) {
    return catalog?.agentsMap?.get?.(input.agentId)
        ?? (Array.isArray(catalog?.agents) ? catalog.agents.find(a => a?.id === input.agentId) : null)
        ?? null
}

function resolveWEngine(catalog, wEngineId) {
    return catalog?.wEnginesMap?.get?.(wEngineId)
        ?? (Array.isArray(catalog?.wEngines) ? catalog.wEngines.find(w => w?.id === wEngineId) : null)
        ?? null
}

function resolveSet(catalog, setId) {
    return catalog?.driveDiscSetsMap?.get?.(setId)
        ?? (Array.isArray(catalog?.driveDiscSets) ? catalog.driveDiscSets.find(s => s?.id === setId) : null)
        ?? null
}

function driveDiscSetCounts(driveDiscs = []) {
    const counts = new Map()
    for (const disc of driveDiscs) {
        if (disc?.setId) {
            counts.set(disc.setId, (counts.get(disc.setId) ?? 0) + 1)
        }
    }
    return counts
}

function coreSkillScalingField(agent, coreSkillLevel, field) {
    const levels = agent?.coreSkill?.levels ?? []
    const levelObj = levels.find(item => String(item.level) === String(coreSkillLevel))
        ?? levels[levels.length - 1]
        ?? null
    const val = levelObj?.[field] ?? levelObj?.values?.[field]
    const num = Number(val)
    return Number.isFinite(num) ? num : null
}

function extractTeamActivationNote(agent) {
    const desc = String(agent?.combatBuffs?.additionalAbility?.description?.zhCN ?? "").trim()
    if (!desc) {
        return ""
    }
    const firstSentence = desc.split(/[：\n]/)[0].trim()
    return firstSentence || desc.slice(0, 80)
}

function evaluateSelfConditions(catalog, input, agent, wEngine, outPanel, inPanel) {
    const conditions = []
    const driveDiscs = Array.isArray(input.driveDiscs) ? input.driveDiscs : []
    const setCounts = driveDiscSetCounts(driveDiscs)
    const activeSetIds = [...setCounts.entries()].filter(([, count]) => count >= 4).map(([id]) => id)

    const outVal = stat => panelDisplayValue(outPanel, stat)
    const inVal = stat => panelDisplayValue(inPanel, stat)

    // 1. Agent-specific Core / Additional / Cinema / Potential conditions
    const agentName = localizedName(agent)
    switch (agent?.id) {
        case "evelyn_chevalier":
            conditions.push(buildCondition({
                id: "agent-evelyn-crit-80",
                category: "additional",
                sourceName: `${agentName} · 额外能力`,
                title: "局内暴击率达到 80%",
                stat: "critRate",
                scope: "inCombat",
                unit: "percent",
                currentValue: inVal("critRate"),
                targetValue: 80,
                effectSummary: "连携技「月辉丝·绊」与终结技原倍率提升至 125%",
            }))
            break
        case "hoshimi_miyabi":
            conditions.push(buildCondition({
                id: "agent-miyabi-crit-80",
                category: "core",
                sourceName: `${agentName} · 核心被动`,
                title: "局内暴击率达到 80%",
                stat: "critRate",
                scope: "inCombat",
                unit: "percent",
                currentValue: inVal("critRate"),
                targetValue: 80,
                effectSummary: "每 1% 暴击率提升 1% 冰焰异常积蓄效率，80% 吃满 80% 上限",
            }))
            break
        case "alice_thymefield":
            conditions.push(buildCondition({
                id: "agent-alice-am-140",
                category: "additional",
                sourceName: `${agentName} · 额外能力`,
                title: "异常掌控超过 140 起步线",
                stat: "anomalyMastery",
                scope: "inCombat",
                unit: "flat",
                currentValue: inVal("anomalyMastery"),
                targetValue: 140,
                comparator: ">",
                effectSummary: "异常掌控 > 140 时，每超出 1 点提升 1.6 点异常精通（越高越好，无封顶）",
            }))
            break
        case "remielle_dan":
            conditions.push(buildCondition({
                id: "agent-remielle-atk-4000",
                category: "additional",
                sourceName: `${agentName} · 额外能力`,
                title: "初始攻击力吃满全队加攻（3异常队）",
                stat: "atk",
                scope: "outOfCombat",
                unit: "flat",
                currentValue: outVal("atk"),
                targetValue: 4000,
                effectSummary: "3 名异常队友时按初始攻击力的 40% 提升全队攻击力，4000 吃满 1600 点上限",
            }))
            break
        case "velina":
            conditions.push(buildCondition({
                id: "agent-velina-er-288",
                category: "core",
                sourceName: `${agentName} · 核心被动`,
                title: "初始能量自动回复吃满上限",
                stat: "energyRegen",
                scope: "outOfCombat",
                unit: "perSecond",
                currentValue: outVal("energyRegen"),
                startValue: 1.2,
                targetValue: 2.88,
                effectSummary: "> 1.2/秒起步，每 0.01/秒提升 0.21% 增伤与 0.5 异常掌控，2.88/秒吃满 35% 增伤与 84 掌控",
            }))
            break
        case "jane_doe": {
            const baseCrit = coreSkillScalingField(agent, input.coreSkillLevel, "assaultBaseCritRatePct") ?? 40
            const rate = coreSkillScalingField(agent, input.coreSkillLevel, "assaultCritRatePerAnomalyProficiencyPct") ?? 0.16
            const targetFor100 = rate > 0 ? Math.ceil((100 - baseCrit) / rate) : 375
            conditions.push(buildCondition({
                id: "agent-jane-ap-crit",
                category: "core",
                sourceName: `${agentName} · 核心被动`,
                title: "局内异常精通吃满强击 100% 暴击",
                stat: "anomalyProficiency",
                scope: "inCombat",
                unit: "flat",
                currentValue: inVal("anomalyProficiency"),
                targetValue: targetFor100,
                effectSummary: `基础强击暴击率 ${baseCrit}% + 每点精通 +${rate}%，达到 ${targetFor100} 吃满 100% 暴击`,
            }))
            conditions.push(buildCondition({
                id: "agent-jane-ap-frenzy",
                category: "core",
                sourceName: `${agentName} · 狂热状态`,
                title: "局内异常精通吃满 600 攻击力转化",
                stat: "anomalyProficiency",
                scope: "inCombat",
                unit: "flat",
                currentValue: inVal("anomalyProficiency"),
                startValue: 120,
                targetValue: 420,
                effectSummary: "> 120 起步，每点 +2 攻击力，420 吃满 +600 攻击力上限（1 影同阈值吃满 +30% 增伤）",
            }))
            break
        }
        case "nangongyu":
            conditions.push(buildCondition({
                id: "agent-nangongyu-am-110",
                category: "core",
                sourceName: `${agentName} · 核心被动`,
                title: "初始异常掌控超过 110 转冲击力",
                stat: "anomalyMastery",
                scope: "outOfCombat",
                unit: "flat",
                currentValue: outVal("anomalyMastery"),
                targetValue: 110,
                comparator: ">",
                effectSummary: "初始异常掌控 > 110 时，每超出 1 点使冲击力提升 1 点",
            }))
            break
        case "fioni":
            conditions.push(buildCondition({
                id: "agent-fioni-am-255",
                category: "core",
                sourceName: `${agentName} · 核心被动`,
                title: "初始异常掌控吃满灼蚀 100% 暴击",
                stat: "anomalyMastery",
                scope: "outOfCombat",
                unit: "flat",
                currentValue: outVal("anomalyMastery"),
                startValue: 155,
                targetValue: 255,
                effectSummary: "> 155 起步，每 1 点 +0.7% 灼蚀属性异常暴击率，255 吃满 100% 暴击",
            }))
            break
        case "severian_lowell":
            conditions.push(buildCondition({
                id: "agent-severian-crit-100",
                category: "additional",
                sourceName: `${agentName} · 额外能力`,
                title: "局内暴击率吃满攻击力转化上限",
                stat: "critRate",
                scope: "inCombat",
                unit: "percent",
                currentValue: inVal("critRate"),
                targetValue: 100,
                effectSummary: "每 1% 暴击率提升 8.5 攻击力，100% 暴击率吃满 +850 攻击力上限",
            }))
            break
        case "burnice_white":
            conditions.push(buildCondition({
                id: "agent-burnice-ap-300",
                category: "core",
                sourceName: `${agentName} · 核心被动`,
                title: "局内异常精通吃满余烬增伤上限",
                stat: "anomalyProficiency",
                scope: "inCombat",
                unit: "flat",
                currentValue: inVal("anomalyProficiency"),
                targetValue: 300,
                effectSummary: "每 10 点异常精通提升 1% 余烬伤害，300 吃满 +30% 增伤上限",
            }))
            if (Number(input.potentialLevel ?? 0) >= 2) {
                conditions.push(buildCondition({
                    id: "agent-burnice-er-potential",
                    category: "core",
                    sourceName: `${agentName} · 潜能激发 P2+`,
                    title: "初始能量自动回复达到潜能吃满线",
                    stat: "energyRegen",
                    scope: "outOfCombat",
                    unit: "perSecond",
                    currentValue: outVal("energyRegen"),
                    startValue: 1.8,
                    targetValue: 2.8,
                    effectSummary: "初始回能 > 1.8/秒 起步，每 0.1/秒转化异常掌控与全伤，约 2.8/秒吃满 10 档上限",
                }))
            }
            break
        case "claret":
        case "sunbringer":
            conditions.push(buildCondition({
                id: "agent-armorer-crit-100",
                category: "core",
                sourceName: `${agentName} · 核心被动`,
                title: "局内暴击率达到 100%（开启二次锐暴）",
                stat: "critRate",
                scope: "inCombat",
                unit: "percent",
                currentValue: inVal("critRate"),
                targetValue: 100,
                effectSummary: "达到 100% 后溢出部分仍可参与二次锐暴判定，继续堆暴击/暴伤仍有收益",
            }))
            break
        default:
            break
    }

    // 2. Equipped 4pc Drive Disc Set conditions (dynamic requirement + curated sets)
    for (const setId of activeSetIds) {
        const setObj = resolveSet(catalog, setId)
        if (!setObj) {
            continue
        }
        const setName = localizedName(setObj, setId)
        const selfEffects = setObj.fourPiece?.selfBuff?.effects ?? []
        for (const eff of selfEffects) {
            const outReq = eff?.requirement?.outOfCombatStat
            if (outReq && outReq.stat && Number.isFinite(Number(outReq.min))) {
                const stat = outReq.stat
                const unit = statUnitFor(stat)
                const minVal = unit === "percent" && Number(outReq.min) <= 1 ? Number(outReq.min) * 100 : Number(outReq.min)
                conditions.push(buildCondition({
                    id: `set-${setId}-${eff.id}`,
                    category: "set",
                    sourceName: `${setName} 4件套`,
                    title: `局外阈值 ≥ ${formatGapValue(minVal, unit)}`,
                    stat,
                    scope: "outOfCombat",
                    unit,
                    currentValue: outVal(stat),
                    targetValue: minVal,
                    effectSummary: setObj.fourPiece?.effectText?.zhCN ?? "触发 4 件套属性增益",
                }))
            }
        }

        if (setId === "scanner-set-48ee0a14625f") {
            conditions.push(buildCondition({
                id: "set-branch-blade-am-115",
                category: "set",
                sourceName: `${setName} 4件套`,
                title: "局内异常掌控 ≥ 115",
                stat: "anomalyMastery",
                scope: "inCombat",
                unit: "flat",
                currentValue: inVal("anomalyMastery"),
                targetValue: 115,
                effectSummary: "异常掌控 ≥ 115 时，装备者暴击伤害提升 30%",
            }))
        } else if ((setId === "king_of_the_summit" || setId === "bloodwing_nocturne") && agent?.specialty === "stun") {
            conditions.push(buildCondition({
                id: `set-${setId}-crit-50`,
                category: "set",
                sourceName: `${setName} 4件套`,
                title: "局内暴击率 ≥ 50%",
                stat: "critRate",
                scope: "inCombat",
                unit: "percent",
                currentValue: inVal("critRate"),
                targetValue: 50,
                effectSummary: setId === "king_of_the_summit"
                    ? "暴击率 ≥ 50% 时，全队暴击伤害额外提升 15%"
                    : "暴击率 ≥ 50% 时，全队锐化伤害提升 8%",
            }))
        }
    }

    // 3. Equipped W-Engine dynamic threshold conditions
    if (wEngine) {
        const wName = localizedName(wEngine)
        const wEffects = wEngine.effect?.selfBuff?.effects ?? []
        for (const eff of wEffects) {
            if (eff?.type === "formula" && eff?.source?.kind && eff?.formula?.parameters) {
                const params = eff.formula.parameters
                const stat = eff.source.stat
                const scope = eff.source.kind === "outOfCombatStat" ? "outOfCombat" : "inCombat"
                const unit = statUnitFor(stat)
                const threshold = Number(params.threshold)
                const rate = Number(params.rate)
                const cap = Number(params.cap)
                if (Number.isFinite(threshold) && Number.isFinite(rate) && rate > 0 && Number.isFinite(cap)) {
                    const target = threshold + cap / rate
                    conditions.push(buildCondition({
                        id: `wengine-${wEngine.id}-${eff.id}`,
                        category: "wEngine",
                        sourceName: `音擎 · ${wName}`,
                        title: `吃满特效阈值（>${formatGapValue(threshold, unit)} 起步）`,
                        stat,
                        scope,
                        unit,
                        currentValue: scope === "outOfCombat" ? outVal(stat) : inVal(stat),
                        startValue: threshold,
                        targetValue: target,
                        effectSummary: wEngine.effect?.description?.zhCN ?? "音擎阈值增益",
                    }))
                }
            }
        }
    }

    // 4. Automatic Crit-Rate Overflow Check for standard Crit DPS (non-Armorer)
    const isCritOriented = (
        agent?.specialty === "attack"
        || agent?.specialty === "rupture"
        || agent?.id === "hoshimi_miyabi"
        || (agent?.importantPanelStats ?? []).includes("critRate")
    ) && agent?.specialty !== "armorer"

    if (isCritOriented) {
        const inCombatCrit = inVal("critRate")
        const outCombatCrit = outVal("critRate")
        const inCombatCritBonus = Math.max(0, inCombatCrit - outCombatCrit)
        const safeOutCeiling = Math.max(0, 100 - inCombatCritBonus)
        conditions.push(buildCondition({
            id: "crit-rate-safe-ceiling",
            category: "critCap",
            sourceName: "局内外暴击防溢出线",
            title: `局外暴击率建议 ≤ ${Number(safeOutCeiling.toFixed(1))}%（对应局内 100%）`,
            stat: "critRate",
            scope: "outOfCombat",
            unit: "percent",
            currentValue: outCombatCrit,
            targetValue: safeOutCeiling,
            comparator: "<=",
            effectSummary: `当前局内自带 +${Number(inCombatCritBonus.toFixed(1))}% 暴击率；局外超过 ${Number(safeOutCeiling.toFixed(1))}% 后超出部分对普通暴击无收益`,
        }))
    }

    return conditions
}

function evaluateTeammateThresholds(catalog, input) {
    const activeIds = new Set(input?.combatBuffs?.activeBuffIds ?? input?.combat?.activeBuffIds ?? [])
    const teammateCatalog = Array.isArray(catalog?.teammateCombatBuffGroups)
        ? catalog.teammateCombatBuffGroups
        : (Array.isArray(catalog?.combatBuffs?.teammates) ? catalog.combatBuffs.teammates : [])
    const activeTeammateIds = new Set()

    for (const tm of teammateCatalog) {
        const tmId = tm?.id
        if (!tmId) {
            continue
        }
        const buffs = tm.buffs ?? []
        const isActive = buffs.some(b => activeIds.has(b?.id) || activeIds.has(`teammate:${tmId}:${b?.id}`))
        if (isActive) {
            activeTeammateIds.add(tmId)
        } else {
            for (const activeId of activeIds) {
                if (String(activeId).includes(`:${tmId}`) || String(activeId).startsWith(`${tmId}.`) || String(activeId).startsWith(`${tmId}_`)) {
                    activeTeammateIds.add(tmId)
                    break
                }
            }
        }
    }

    const flatTeammateBuffs = Array.isArray(catalog?.teammateCombatBuffs)
        ? catalog.teammateCombatBuffs
        : (Array.isArray(catalog?.combatBuffs) ? catalog.combatBuffs.filter(b => b?.sourceType === "teammate") : [])
    for (const buff of flatTeammateBuffs) {
        const tmId = buff?.teammateId ?? buff?.ownerId
        if (tmId && buff?.id && (activeIds.has(buff.id) || activeIds.has(`teammate:${tmId}:${buff.id}`))) {
            activeTeammateIds.add(tmId)
        }
    }

    const activeTeammates = TEAMMATE_THRESHOLD_REFERENCES
        .filter(item => activeTeammateIds.has(item.teammateId))
        .map(item => ({ ...item, activeInTeam: true }))

    const allTeammateThresholds = TEAMMATE_THRESHOLD_REFERENCES.map(item => ({
        ...item,
        activeInTeam: activeTeammateIds.has(item.teammateId),
    }))

    return {
        activeTeammates,
        allTeammateThresholds,
    }
}

function resolveSignatureAndAltWEngines(catalog, agent, input) {
    const wEngines = Array.isArray(catalog?.wEngines) ? catalog.wEngines : []
    const currentWEngine = resolveWEngine(catalog, input.wEngineId)

    let signatureWEngine = wEngines.find(w => w?.relatedAgentId === agent?.id) ?? null
    if (!signatureWEngine && agent?.id === "anby_demara") {
        signatureWEngine = resolveWEngine(catalog, "demara_battery_mark_ii")
    }

    const sigModLevel = signatureWEngine
        ? (signatureWEngine.id === currentWEngine?.id
            ? Number(input.wEngineModificationLevel ?? 1)
            : (signatureWEngine.rarity === "A" ? 5 : 1))
        : null

    let altWEngine = null
    let altModLevel = 5
    let altIsCurrentWEngine = false

    if (currentWEngine && currentWEngine.id !== signatureWEngine?.id) {
        altWEngine = currentWEngine
        altModLevel = Number(input.wEngineModificationLevel ?? (currentWEngine.rarity === "A" ? 5 : 1))
        altIsCurrentWEngine = true
    } else {
        const repId = REPRESENTATIVE_NON_SIG_WENGINE_BY_SPECIALTY[agent?.specialty]
        altWEngine = (repId ? resolveWEngine(catalog, repId) : null)
            ?? wEngines.find(w => w?.specialty === agent?.specialty && w?.rarity === "A" && w?.id !== signatureWEngine?.id)
            ?? wEngines.find(w => w?.specialty === agent?.specialty && w?.id !== signatureWEngine?.id)
            ?? null
        altModLevel = altWEngine?.rarity === "A" ? 5 : 1
    }

    return {
        withSignature: signatureWEngine ? {
            wEngine: signatureWEngine,
            modificationLevel: sigModLevel,
            isCurrentWEngine: signatureWEngine.id === currentWEngine?.id,
        } : null,
        withoutSignature: altWEngine ? {
            wEngine: altWEngine,
            modificationLevel: altModLevel,
            isCurrentWEngine: altIsCurrentWEngine,
        } : null,
    }
}

function resolveReferenceSets(catalog, agent, currentDiscs = []) {
    const counts = driveDiscSetCounts(currentDiscs)
    const current4pc = [...counts.entries()].find(([, count]) => count >= 4)?.[0] ?? null
    const preferred4pc = agent?.preferredDriveDiscs?.defaultSetIds?.[0] ?? null
    const fourPieceSetId = (preferred4pc && resolveSet(catalog, preferred4pc))
        ? preferred4pc
        : (current4pc && resolveSet(catalog, current4pc))
            ? current4pc
            : DEFAULT_FOUR_PIECE_SET_BY_SPECIALTY[agent?.specialty] ?? "woodpecker_electro"

    const preferred2pc = (agent?.preferredDriveDiscs?.defaultTwoPieceSetIds ?? []).find(id => id !== fourPieceSetId && resolveSet(catalog, id))
    const current2pc = [...counts.entries()].find(([id, count]) => id !== fourPieceSetId && count >= 2)?.[0] ?? null
    let twoPieceSetId = preferred2pc ?? current2pc ?? DEFAULT_TWO_PIECE_SET_BY_SPECIALTY[agent?.specialty] ?? "woodpecker_electro"
    if (twoPieceSetId === fourPieceSetId) {
        twoPieceSetId = fourPieceSetId === "woodpecker_electro" ? "branch_and_blade_song" : "woodpecker_electro"
    }

    return {
        fourPieceSetId,
        fourPieceSetName: localizedName(resolveSet(catalog, fourPieceSetId), fourPieceSetId),
        twoPieceSetId,
        twoPieceSetName: localizedName(resolveSet(catalog, twoPieceSetId), twoPieceSetId),
    }
}

function effectiveSubStatBudgetFor(agent) {
    if (agent?.specialty === "anomaly" && agent?.id !== "hoshimi_miyabi") {
        return 28
    }
    if (agent?.specialty === "stun" || agent?.specialty === "support" || agent?.specialty === "defense") {
        return 24
    }
    return 34
}

function buildScenarioInput(baseInput, oldWEngineId, newWEngineId, newModLevel, oldDiscs, newFourPieceSetId, newDiscs) {
    const oldCounts = driveDiscSetCounts(oldDiscs)
    const old4pc = [...oldCounts.entries()].find(([, count]) => count >= 4)?.[0] ?? null

    const hasExplicitBuffs = Boolean(baseInput.combatBuffs && Array.isArray(baseInput.combatBuffs.activeBuffIds))
    const nextCombatBuffs = baseInput.combatBuffs ? { ...baseInput.combatBuffs } : {}
    const sourceActiveIds = hasExplicitBuffs
        ? baseInput.combatBuffs.activeBuffIds
        : (baseInput.agentId ? [`agent:${baseInput.agentId}.corePassive`, `agent:${baseInput.agentId}.additionalAbility`] : [])

    const filtered = sourceActiveIds.filter(id => {
        if (oldWEngineId && id === `wEngine:${oldWEngineId}.self`) return false
        if (old4pc && (id === `driveDisc4pc:${old4pc}.self` || id === `driveDisc4pc:${old4pc}`)) return false
        return true
    })
    if (newWEngineId) {
        const key = `wEngine:${newWEngineId}.self`
        if (!filtered.includes(key)) filtered.push(key)
    }
    if (newFourPieceSetId) {
        const key = `driveDisc4pc:${newFourPieceSetId}.self`
        if (!filtered.includes(key)) filtered.push(key)
    }
    nextCombatBuffs.activeBuffIds = filtered
    if (Array.isArray(nextCombatBuffs.manuallyUncheckedDefaultBuffIds)) {
        nextCombatBuffs.manuallyUncheckedDefaultBuffIds = nextCombatBuffs.manuallyUncheckedDefaultBuffIds.filter(
            id => !String(id).startsWith("wEngine:") && !String(id).startsWith("driveDisc4pc:"),
        )
    }

    return {
        ...baseInput,
        wEngineId: newWEngineId,
        wEngineModificationLevel: newModLevel,
        driveDiscs: newDiscs,
        combatBuffs: nextCombatBuffs,
    }
}

function buildGraduationScenario({
    catalog,
    baseInput,
    agent,
    wEngineConfig,
    refSets,
    currentDamage,
}) {
    if (!wEngineConfig?.wEngine) {
        return null
    }

    const rules = catalog?.statRules?.driveDisc
    const subPool = Array.isArray(rules?.subStatPool) ? rules.subStatPool : []
    const steps = rules?.sRankSubStatBaseStep ?? {}
    const maxMainValues = rules?.sRankMaxMainStat ?? {}
    const mainPools = rules?.mainStatPools ?? {}
    const budget = effectiveSubStatBudgetFor(agent)

    const preferredSlot4 = (agent?.preferredDriveDiscs?.mainStatLimits?.["4"] ?? []).filter(s => (mainPools["4"] ?? []).includes(s))
    const preferredSlot5 = (agent?.preferredDriveDiscs?.mainStatLimits?.["5"] ?? []).filter(s => (mainPools["5"] ?? []).includes(s))
    const preferredSlot6 = (agent?.preferredDriveDiscs?.mainStatLimits?.["6"] ?? []).filter(s => (mainPools["6"] ?? []).includes(s))

    const cand4 = preferredSlot4.length ? preferredSlot4 : ["critRate", "critDmg", "atkPct"]
    const cand5 = preferredSlot5.length ? preferredSlot5 : ["atkPct", "penRatio"]
    const cand6 = preferredSlot6.length ? preferredSlot6 : ["atkPct"]

    const scenarioTemplate = buildScenarioInput(
        baseInput,
        baseInput.wEngineId,
        wEngineConfig.wEngine.id,
        wEngineConfig.modificationLevel,
        baseInput.driveDiscs ?? [],
        refSets.fourPieceSetId,
        [],
    )
    const panelCalculator = createInCombatPanelCalculator(catalog, scenarioTemplate)
    const setCounts = new Map([
        [refSets.fourPieceSetId, 4],
        [refSets.twoPieceSetId, 2],
    ])

    const scoreSummary = panelCalculator.scoreOnlyFromSummary ?? panelCalculator.scoreFromSummary
    const primarySubStats = subPool.filter(s => !["hpFlat", "atkFlat", "defFlat"].includes(s))
    const fallbackStats = (agent?.importantSubStats ?? []).filter(s => subPool.includes(s))

    let bestOutcome = null

    for (const m4 of cand4) {
        for (const m5 of cand5) {
            for (const m6 of cand6) {
                const mainsBySlot = {
                    1: FIXED_MAIN_STATS_BY_SLOT[1],
                    2: FIXED_MAIN_STATS_BY_SLOT[2],
                    3: FIXED_MAIN_STATS_BY_SLOT[3],
                    4: m4,
                    5: m5,
                    6: m6,
                }
                const statTotals = new Map()
                for (const slot of SLOT_NUMBERS) {
                    const m = mainsBySlot[slot]
                    const val = Number(maxMainValues[m] ?? 0)
                    if (val > 0) {
                        statTotals.set(m, (statTotals.get(m) ?? 0) + val)
                    }
                }

                // Compute realistic maximum rolls per substat across 6 discs
                // (at most 4 rolls per disc slot where main != stat, realistically capped at min(24, legalSlots * 4))
                const legalDiscsByStat = new Map()
                for (const stat of subPool) {
                    let count = 0
                    for (const slot of SLOT_NUMBERS) {
                        if (mainsBySlot[slot] !== stat) count += 1
                    }
                    legalDiscsByStat.set(stat, count)
                }

                const allocatedRolls = new Map()
                let remaining = budget

                const tryAddRoll = stat => {
                    const step = Number(steps[stat] ?? 0)
                    const maxRolls = Math.min(24, (legalDiscsByStat.get(stat) ?? 0) * 4)
                    const currentRolls = allocatedRolls.get(stat) ?? 0
                    if (step <= 0 || currentRolls >= maxRolls || remaining <= 0) {
                        return false
                    }
                    allocatedRolls.set(stat, currentRolls + 1)
                    statTotals.set(stat, (statTotals.get(stat) ?? 0) + step)
                    remaining -= 1
                    return true
                }

                // Satisfy known hard thresholds first if reachable
                if (refSets.fourPieceSetId === "zzz_wiki_2121") {
                    while (remaining > 0) {
                        const out = scoreSummary.call(panelCalculator, statTotals, setCounts)?.outOfCombatPanel
                        if (Number(out?.def ?? 0) >= 1800) break
                        if (!tryAddRoll("defPct")) break
                    }
                }
                if (agent?.id === "evelyn_chevalier" || agent?.id === "hoshimi_miyabi") {
                    while (remaining > 0) {
                        const summary = scoreSummary.call(panelCalculator, statTotals, setCounts)
                        if (Number(summary?.panel?.critRate ?? 0) * 100 >= 80) break
                        if (!tryAddRoll("critRate")) break
                    }
                }

                // Greedily allocate remaining rolls to maximize finalDamage
                while (remaining > 0) {
                    const currentDmg = Number(scoreSummary.call(panelCalculator, statTotals, setCounts)?.finalDamage ?? 0)
                    let bestStat = null
                    let bestGain = DIFF_EPSILON

                    for (const stat of primarySubStats) {
                        const step = Number(steps[stat] ?? 0)
                        const maxRolls = Math.min(24, (legalDiscsByStat.get(stat) ?? 0) * 4)
                        if (step <= 0 || (allocatedRolls.get(stat) ?? 0) >= maxRolls) {
                            continue
                        }
                        const probe = new Map(statTotals)
                        probe.set(stat, (probe.get(stat) ?? 0) + step)
                        const nextDmg = Number(scoreSummary.call(panelCalculator, probe, setCounts)?.finalDamage ?? 0)
                        const gain = nextDmg - currentDmg
                        if (gain > bestGain) {
                            bestGain = gain
                            bestStat = stat
                        }
                    }

                    if (!bestStat) {
                        const fallback = fallbackStats.find(stat => {
                            const maxRolls = Math.min(24, (legalDiscsByStat.get(stat) ?? 0) * 4)
                            return (allocatedRolls.get(stat) ?? 0) < maxRolls
                        })
                        if (!fallback || !tryAddRoll(fallback)) {
                            break
                        }
                    } else if (!tryAddRoll(bestStat)) {
                        break
                    }
                }

                const finalDmg = Number(scoreSummary.call(panelCalculator, statTotals, setCounts)?.finalDamage ?? 0)
                // Prefer functional slot-6 main stat when tie on damage
                const slot6Bonus = (agent?.specialty === "anomaly" && m6 === "anomalyMastery")
                    || (agent?.specialty === "stun" && m6 === "impact")
                    || (agent?.specialty === "support" && m6 === "energyRegen")
                    ? 1
                    : 0

                if (
                    !bestOutcome
                    || finalDmg > bestOutcome.finalDamage + 1e-6
                    || (Math.abs(finalDmg - bestOutcome.finalDamage) <= 1e-6 && slot6Bonus > bestOutcome.slot6Bonus)
                ) {
                    bestOutcome = {
                        mainsBySlot,
                        allocatedRolls,
                        finalDamage: finalDmg,
                        slot6Bonus,
                    }
                }
            }
        }
    }

    // Materialize 6 synthetic S-rank +15 drive discs distributing allocatedRolls legally across slots
    const discsBySlot = SLOT_NUMBERS.map(slot => ({
        id: `grad-ref-${wEngineConfig.wEngine.id}-${slot}`,
        setId: slot <= 4 ? refSets.fourPieceSetId : refSets.twoPieceSetId,
        partition: slot,
        rarity: "S",
        level: 15,
        mainStat: {
            stat: bestOutcome.mainsBySlot[slot],
            value: Number(maxMainValues[bestOutcome.mainsBySlot[slot]] ?? 0),
        },
        subStats: [],
    }))

    const allocatedEntries = [...bestOutcome.allocatedRolls.entries()]
        .filter(([, rolls]) => rolls > 0)
        .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))

    for (const [stat, rolls] of allocatedEntries) {
        const step = Number(steps[stat] ?? 0)
        if (step <= 0) continue
        const eligibleDiscs = discsBySlot
            .filter(d => d.mainStat.stat !== stat && d.subStats.length < 4)
            .sort((a, b) => a.subStats.length - b.subStats.length || a.partition - b.partition)
        if (!eligibleDiscs.length) continue
        const counts = new Array(eligibleDiscs.length).fill(0)
        let left = rolls
        while (left > 0) {
            let progressed = false
            for (let i = 0; i < eligibleDiscs.length && left > 0; i += 1) {
                if (counts[i] < 6) {
                    counts[i] += 1
                    left -= 1
                    progressed = true
                }
            }
            if (!progressed) break
        }
        for (let i = 0; i < eligibleDiscs.length; i += 1) {
            if (counts[i] > 0) {
                eligibleDiscs[i].subStats.push({ stat, value: Number((counts[i] * step).toFixed(4)) })
            }
        }
    }

    const fullInput = buildScenarioInput(
        baseInput,
        baseInput.wEngineId,
        wEngineConfig.wEngine.id,
        wEngineConfig.modificationLevel,
        baseInput.driveDiscs ?? [],
        refSets.fourPieceSetId,
        discsBySlot,
    )
    const fullResult = calculateInCombatPanel(catalog, fullInput)
    const scenarioDamage = Number(fullResult?.damage?.totalFinalDamage ?? fullResult?.damage?.finalDamage ?? 0)
    const damageCompletionPct = scenarioDamage > 0 && currentDamage >= 0
        ? rounded((currentDamage / scenarioDamage) * 100, 1)
        : null

    const allocatedSummary = [...bestOutcome.allocatedRolls.entries()]
        .map(([stat, rolls]) => ({ stat, rolls }))
        .sort((a, b) => b.rolls - a.rolls || String(a.stat).localeCompare(String(b.stat)))

    return {
        wEngineId: wEngineConfig.wEngine.id,
        wEngineName: localizedName(wEngineConfig.wEngine),
        wEngineRarity: wEngineConfig.wEngine.rarity ?? "S",
        modificationLevel: wEngineConfig.modificationLevel,
        isCurrentWEngine: wEngineConfig.isCurrentWEngine,
        sets: refSets,
        mainStats: {
            4: bestOutcome.mainsBySlot[4],
            5: bestOutcome.mainsBySlot[5],
            6: bestOutcome.mainsBySlot[6],
        },
        effectiveRollBudget: budget,
        allocatedSubStats: allocatedSummary,
        finalDamage: rounded(scenarioDamage, 2),
        damageCompletionPct,
        outOfCombatPanel: fullResult?.outOfCombat?.panel ?? {},
        inCombatPanel: fullResult?.inCombat?.panel ?? {},
    }
}

function selectPanelComparisonStats(agent, currentOutPanel, withSig, withoutSig) {
    const ordered = []
    const pushStat = stat => {
        if (stat && !ordered.includes(stat)) ordered.push(stat)
    }

    for (const stat of agent?.importantPanelStats ?? []) {
        pushStat(stat)
    }

    if (agent?.specialty === "rupture") {
        pushStat("hp")
        pushStat("sheerForce")
        pushStat("critRate")
        pushStat("critDmg")
    } else if (agent?.specialty === "armorer") {
        pushStat("def")
        pushStat("critRate")
        pushStat("critDmg")
        pushStat("lacerationDmg")
    } else if (agent?.specialty === "anomaly") {
        pushStat("atk")
        pushStat("anomalyProficiency")
        pushStat("anomalyMastery")
        if (agent?.id === "hoshimi_miyabi") {
            pushStat("critRate")
            pushStat("critDmg")
        }
    } else if (agent?.specialty === "stun") {
        pushStat("atk")
        pushStat("impact")
        pushStat("critRate")
        pushStat("critDmg")
    } else {
        pushStat("atk")
        pushStat("critRate")
        pushStat("critDmg")
    }

    if (agent?.id === "velina" || agent?.id === "burnice_white" || agent?.specialty === "support") {
        pushStat("energyRegen")
    }

    const penCandidates = [
        panelDisplayValue(currentOutPanel, "penRatio"),
        withSig ? panelDisplayValue(withSig.outOfCombatPanel, "penRatio") : 0,
        withoutSig ? panelDisplayValue(withoutSig.outOfCombatPanel, "penRatio") : 0,
    ]
    if (penCandidates.some(v => v > 0.01)) {
        pushStat("penRatio")
    }

    // Filter out flat penFlat from panel table if unused
    return ordered.filter(stat => stat !== "penFlat" || panelDisplayValue(currentOutPanel, "penFlat") > 0)
}

export function analyzeAgentBuildReference(catalog, input = {}) {
    const agent = resolveAgent(catalog, input)
    if (!agent) {
        throw new Error(`Agent not found: ${input.agentId ?? "unknown"}`)
    }
    const currentWEngine = resolveWEngine(catalog, input.wEngineId)
    const currentResult = calculateInCombatPanel(catalog, input)
    const currentOutPanel = currentResult?.outOfCombat?.panel ?? {}
    const currentInPanel = currentResult?.inCombat?.panel ?? {}
    const currentDamage = Number(currentResult?.damage?.totalFinalDamage ?? currentResult?.damage?.finalDamage ?? 0)

    const selfConditions = evaluateSelfConditions(catalog, input, agent, currentWEngine, currentOutPanel, currentInPanel)
    const teamActivationNote = extractTeamActivationNote(agent)
    const { activeTeammates, allTeammateThresholds } = evaluateTeammateThresholds(catalog, input)

    const { withSignature: sigConfig, withoutSignature: altConfig } = resolveSignatureAndAltWEngines(catalog, agent, input)
    const refSets = resolveReferenceSets(catalog, agent, input.driveDiscs ?? [])

    const withSignature = buildGraduationScenario({
        catalog,
        baseInput: input,
        agent,
        wEngineConfig: sigConfig,
        refSets,
        currentDamage,
    })
    const withoutSignature = buildGraduationScenario({
        catalog,
        baseInput: input,
        agent,
        wEngineConfig: altConfig,
        refSets,
        currentDamage,
    })

    const panelStats = selectPanelComparisonStats(agent, currentOutPanel, withSignature, withoutSignature)
    const panelRows = panelStats.map(stat => {
        const unit = statUnitFor(stat)
        const digits = unit === "flat" ? 0 : unit === "perSecond" ? 2 : 1
        return {
            stat,
            unit,
            currentOutOfCombat: rounded(panelDisplayValue(currentOutPanel, stat), digits),
            currentInCombat: rounded(panelDisplayValue(currentInPanel, stat), digits),
            withSigOutOfCombat: withSignature ? rounded(panelDisplayValue(withSignature.outOfCombatPanel, stat), digits) : null,
            withSigInCombat: withSignature ? rounded(panelDisplayValue(withSignature.inCombatPanel, stat), digits) : null,
            withoutSigOutOfCombat: withoutSignature ? rounded(panelDisplayValue(withoutSignature.outOfCombatPanel, stat), digits) : null,
            withoutSigInCombat: withoutSignature ? rounded(panelDisplayValue(withoutSignature.inCombatPanel, stat), digits) : null,
        }
    })

    return {
        agent: {
            id: agent.id,
            name: localizedName(agent),
            specialty: agent.specialty ?? "",
            attribute: agent.attribute ?? "",
        },
        current: {
            finalDamage: rounded(currentDamage, 2),
            wEngineId: currentWEngine?.id ?? null,
            wEngineName: currentWEngine ? localizedName(currentWEngine) : null,
            outOfCombatPanel: currentOutPanel,
            inCombatPanel: currentInPanel,
        },
        conditions: {
            selfConditions,
            teamActivationNote,
            activeTeammates,
            allTeammateThresholds,
        },
        graduationReference: {
            effectiveRollBudget: effectiveSubStatBudgetFor(agent),
            sets: refSets,
            withSignature,
            withoutSignature,
            panelRows,
        },
    }
}
