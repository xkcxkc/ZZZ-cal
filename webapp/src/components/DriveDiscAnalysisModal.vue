<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NButton, NModal } from "naive-ui"
import {
  analyzeDriveDiscStatDiffs,
  analyzeDriveDiscStatGains,
  analyzeDriveDiscSubstats,
} from "@core/driveDiscAnalysis-core.js"
import { analyzeDriveDiscUpgradePotential } from "@core/driveDiscUpgradePotential-core.js"
import { analyzeAgentBuildReference } from "@core/agentBuildReference-core.js"
import { formatStoredStatValue } from "@core/shared-combat.js"
import { formatNumber, formatPercent, statLabel } from "@/utils/format"

type AnalysisView = "diff" | "substats" | "gains" | "upgrade" | "reference"
type GainDisplayMode = "cumulative" | "marginal"
type UpgradeSortMode = "partitionGain" | "bestGain" | "upgradeProb" | "slot"
type MainStatScope = "preferred" | "current"
type ReferencePanelScope = "outOfCombat" | "inCombat"

const props = withDefaults(defineProps<{
  show: boolean
  catalog: any
  meta: any
  input: any
  maxRolls?: number
  initialView?: AnalysisView
}>(), {
  maxRolls: 10,
  initialView: "diff",
})

const emit = defineEmits<{
  "update:show": [value: boolean]
}>()

const CHART_COLORS = [
  "#2f7df6",
  "#0f9f6e",
  "#b7791f",
  "var(--app-purple)",
  "#d14343",
  "var(--app-text-secondary)",
  "#16a34a",
  "#ea580c",
  "#64748b",
  "#0891b2",
]

const activeView = ref<AnalysisView>(props.initialView ?? "diff")
const gainDisplayMode = ref<GainDisplayMode>("cumulative")
const analysisData = ref<any>(null)
const analysisError = ref("")

const upgradeSortMode = ref<UpgradeSortMode>("partitionGain")
const upgradeMainStatScope = ref<MainStatScope>("preferred")
const upgradeTargetedSubStats = ref<string[]>([])
const upgradeData = ref<any>(null)
const upgradeError = ref("")
const expandedUpgradeSlots = ref<number[]>([])

const referenceData = ref<any>(null)
const referenceError = ref("")
const referencePanelScope = ref<ReferencePanelScope>("outOfCombat")

const analysisTabs: Array<{ label: string, value: AnalysisView }> = [
  { label: "差异计算", value: "diff" },
  { label: "当前副词条", value: "substats" },
  { label: "收益曲线", value: "gains" },
  { label: "提升推荐", value: "upgrade" },
  { label: "条件与毕业参考", value: "reference" },
]

const upgradeSortTabs: Array<{ label: string, value: UpgradeSortMode }> = [
  { label: "无校准器期望收益", value: "partitionGain" },
  { label: "含校准器期望收益", value: "bestGain" },
  { label: "提升概率", value: "upgradeProb" },
  { label: "按 1–6 号位", value: "slot" },
]

const mainStatScopeTabs: Array<{ label: string, value: MainStatScope }> = [
  { label: "含推荐主词条", value: "preferred" },
  { label: "仅当前主词条", value: "current" },
]

const DEFAULT_SUBSTAT_POOL = [
  "critRate",
  "critDmg",
  "atkPct",
  "hpPct",
  "defPct",
  "anomalyProficiency",
  "penFlat",
  "atkFlat",
  "hpFlat",
  "defFlat",
]

const gainModeTabs: Array<{ label: string, value: GainDisplayMode }> = [
  { label: "累计提升", value: "cumulative" },
  { label: "边际收益", value: "marginal" },
]

const driveDiscCount = computed(() => Array.isArray(props.input?.driveDiscs) ? props.input.driveDiscs.length : 0)
const substatRows = computed(() => analysisData.value?.substats?.stats ?? [])
const substatDiffRows = computed(() => analysisData.value?.diffs?.substatDiffs ?? [])
// 条形图：按“新增一条”的伤害提升排序；没有提升的词条条长为 0
const substatGainBars = computed(() => {
  const rows = [...substatDiffRows.value]
    .map((item: any) => ({ ...item, gain: Math.max(0, Number(item.relativeDiff) || 0) }))
    .sort((left: any, right: any) => right.gain - left.gain || String(left.stat).localeCompare(String(right.stat), "zh-CN"))
  const max = Math.max(0, ...rows.map((item: any) => item.gain))
  // 百分比与固定值同名（如攻击力）时补上区分，条形图没有“当前值”列可供辨认
  const nameCounts = new Map<string, number>()
  for (const item of rows) nameCounts.set(statName(item.stat), (nameCounts.get(statName(item.stat)) ?? 0) + 1)
  return rows.map((item: any, index: number) => {
    const name = statName(item.stat)
    const label = (nameCounts.get(name) ?? 0) > 1 ? `${name}${item.mode === "pct" ? "%" : "（固定）"}` : name
    return {
      ...item,
      label,
      best: index === 0 && item.gain > 0,
      width: max > 0 ? `${(item.gain / max) * 100}%` : "0%",
    }
  })
})
const mainStatSlots = computed<any[]>(() => (Object.values(analysisData.value?.diffs?.mainStatDiffsBySlot ?? {}) as any[])
  .sort((left: any, right: any) => Number(left.slot) - Number(right.slot)))
const replacementRows = computed(() => (analysisData.value?.diffs?.substatReplacements ?? [])
  .map((row: any) => {
    const best = [...(row.candidates ?? [])]
      .filter((candidate: any) => candidate.stat !== row.stat)
      .sort((left: any, right: any) =>
        Number(right.absoluteDiff ?? 0) - Number(left.absoluteDiff ?? 0)
        || String(left.stat).localeCompare(String(right.stat), "zh-CN"))[0]
    return { ...row, best }
  })
  .filter((row: any) => row.best))

const chartSize = {
  width: 760,
  height: 280,
  paddingLeft: 52,
  paddingRight: 24,
  paddingTop: 24,
  paddingBottom: 42,
}

const gainSeries = computed(() => {
  const baseline = Number(analysisData.value?.gains?.baseline?.finalDamage ?? 0)
  return (analysisData.value?.gains?.stats ?? [])
    .map((item: any, index: number) => {
      const points = pointsWithMarginalGains(item.points ?? [], baseline)
      return {
        ...item,
        points,
        color: CHART_COLORS[index % CHART_COLORS.length],
        oneRoll: points[0] ?? null,
        maxGain: Math.max(0, ...points.map(point => gainPointValue(point))),
      }
    })
    .filter((item: any) => item.maxGain > 0)
    .sort((left: any, right: any) =>
      gainPointValue(right.oneRoll) - gainPointValue(left.oneRoll)
      || String(left.stat).localeCompare(String(right.stat), "zh-CN"))
})
const chartMaxRoll = computed(() => Math.max(1, ...gainSeries.value.flatMap((item: any) =>
  (item.points ?? []).map((point: any) => Number(point.rolls ?? 1)))))
const chartMaxGain = computed(() => Math.max(0.000001, ...gainSeries.value.flatMap((item: any) =>
  (item.points ?? []).map((point: any) => gainPointValue(point)))))
const chartGridLines = computed(() => [0, 0.25, 0.5, 0.75, 1].map(rate => {
  const y = chartY(chartMaxGain.value * rate)
  return {
    key: String(rate),
    y,
    label: percentText(chartMaxGain.value * rate, 1),
  }
}))
const chartRollTicks = computed(() => Array.from({ length: chartMaxRoll.value }, (_, index) => {
  const roll = index + 1
  return {
    roll,
    x: chartX(roll),
  }
}))
const oneRollGainTotal = computed(() => gainSeries.value.reduce((sum: number, item: any) =>
  sum + Math.max(0, gainPointValue(item.oneRoll)), 0))
const lastGainRoll = computed(() => Math.max(1, ...gainSeries.value.flatMap((item: any) =>
  (item.points ?? []).map((point: any) => Number(point.rolls ?? 1)))))

const upgradeSubStatChoices = computed(() => {
  const pool: string[] = props.catalog?.statRules?.driveDisc?.subStatPool ?? DEFAULT_SUBSTAT_POOL
  const relevantSet = new Set<string>(
    (upgradeData.value?.slots ?? []).flatMap((slot: any) => slot.relevantSubStats ?? []),
  )
  const nameCounts = new Map<string, number>()
  for (const stat of pool) {
    const name = statName(stat)
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1)
  }
  return pool.map((stat: string) => {
    const mode = PERCENT_SUBSTAT_SET.has(stat) ? "pct" : "flat"
    const name = statName(stat)
    const label = (nameCounts.get(name) ?? 0) > 1 ? `${name}${mode === "pct" ? "%" : "（固定）"}` : name
    return {
      stat,
      label,
      relevant: relevantSet.size === 0 || relevantSet.has(stat),
    }
  })
})

const sortedUpgradeSlots = computed<any[]>(() => {
  const slots = [...(upgradeData.value?.slots ?? [])]
  if (upgradeSortMode.value === "slot") {
    return slots.sort((a, b) => Number(a.slot) - Number(b.slot))
  }
  if (upgradeSortMode.value === "bestGain") {
    return slots.sort((a, b) =>
      Number(a.rankByBestTargetedExpectedGain ?? 99) - Number(b.rankByBestTargetedExpectedGain ?? 99)
      || Number(a.slot) - Number(b.slot)
    )
  }
  if (upgradeSortMode.value === "upgradeProb") {
    return slots.sort((a, b) =>
      Number(a.rankByUpgradeProb ?? 99) - Number(b.rankByUpgradeProb ?? 99)
      || Number(a.slot) - Number(b.slot)
    )
  }
  return slots.sort((a, b) =>
    Number(a.rankByPartitionExpectedGain ?? 99) - Number(b.rankByPartitionExpectedGain ?? 99)
    || Number(a.slot) - Number(b.slot)
  )
})

const upgradeRankBars = computed(() => {
  const isBestMode = upgradeSortMode.value === "bestGain"
  const isProbMode = upgradeSortMode.value === "upgradeProb"
  const rows = sortedUpgradeSlots.value.map((slot: any) => {
    const expectedGain = isBestMode
      ? Math.max(Number(slot.partitionTargeted?.expectedRelGain ?? 0), Number(slot.mainTargeted?.expectedRelGain ?? 0))
      : Number(slot.partitionTargeted?.expectedRelGain ?? 0)
    const upgradeProb = isBestMode && slot.mainTargeted && slot.mainTargeted.expectedRelGain > slot.partitionTargeted?.expectedRelGain
      ? Number(slot.mainTargeted.upgradeProb ?? 0)
      : Number(slot.partitionTargeted?.upgradeProb ?? 0)
    const score = isBestMode ? Number(slot.bestTargetedScore ?? 0) : Number(slot.score ?? 0)
    const tier = isBestMode ? (slot.bestTargetedTier ?? slot.tier) : slot.tier
    const rank = isBestMode
      ? slot.rankByBestTargetedExpectedGain
      : isProbMode
        ? slot.rankByUpgradeProb
        : slot.rankByPartitionExpectedGain
    return {
      slotData: slot,
      slot: slot.slot,
      rank,
      score,
      tier,
      expectedGain,
      upgradeProb,
    }
  })
  const maxVal = Math.max(1e-12, ...rows.map(r => (isProbMode ? r.upgradeProb : r.expectedGain)))
  return rows.map((r, idx) => {
    const val = isProbMode ? r.upgradeProb : r.expectedGain
    return {
      ...r,
      best: idx === 0 && val > 0,
      barWidth: val > 0 ? `${Math.max(3, (val / maxVal) * 100)}%` : "0%",
    }
  })
})

const PERCENT_SUBSTAT_SET = new Set(["hpPct", "atkPct", "defPct", "critRate", "critDmg"])

watch(() => props.show, visible => {
  if (visible) {
    activeView.value = props.initialView ?? "diff"
    gainDisplayMode.value = "cumulative"
    refreshAnalysis()
    if (activeView.value === "upgrade") {
      refreshUpgradeAnalysis()
    } else if (activeView.value === "reference") {
      refreshBuildReference()
    }
  }
}, { immediate: true })

watch(() => activeView.value, view => {
  if (!props.show) return
  if (view === "upgrade" && !upgradeData.value && !upgradeError.value) {
    refreshUpgradeAnalysis()
  } else if (view === "reference" && !referenceData.value && !referenceError.value) {
    refreshBuildReference()
  }
})

watch(() => [props.catalog, props.input], () => {
  if (props.show) {
    refreshAnalysis()
    if (activeView.value === "upgrade") {
      refreshUpgradeAnalysis()
    } else {
      upgradeData.value = null
      upgradeError.value = ""
    }
    if (activeView.value === "reference") {
      refreshBuildReference()
    } else {
      referenceData.value = null
      referenceError.value = ""
    }
  }
})

watch([upgradeMainStatScope, upgradeTargetedSubStats], () => {
  if (props.show && activeView.value === "upgrade") {
    refreshUpgradeAnalysis()
  }
}, { deep: true })

function setShow(value: boolean) {
  emit("update:show", value)
}

function refreshAnalysis() {
  analysisError.value = ""
  try {
    if (!props.catalog || !props.input) {
      throw new Error("计算数据尚未加载完成。")
    }
    if (!driveDiscCount.value) {
      throw new Error("请先选择或计算一套驱动盘。")
    }
    analysisData.value = {
      diffs: analyzeDriveDiscStatDiffs(props.catalog, props.input),
      substats: analyzeDriveDiscSubstats(props.catalog, props.input),
      gains: analyzeDriveDiscStatGains(props.catalog, {
        ...props.input,
        maxRolls: props.maxRolls,
      }),
    }
  } catch (error) {
    analysisData.value = null
    analysisError.value = error instanceof Error ? error.message : String(error)
  }
}

function refreshUpgradeAnalysis() {
  upgradeError.value = ""
  try {
    if (!props.catalog || !props.input) {
      throw new Error("计算数据尚未加载完成。")
    }
    if (!driveDiscCount.value) {
      throw new Error("请先选择或计算一套驱动盘。")
    }
    upgradeData.value = analyzeDriveDiscUpgradePotential(props.catalog, {
      ...props.input,
      mainStatScope: upgradeMainStatScope.value,
      targetedSubStats: [...upgradeTargetedSubStats.value],
      pullHorizon: 10,
    })
  } catch (error) {
    upgradeData.value = null
    upgradeError.value = error instanceof Error ? error.message : String(error)
  }
}

function refreshBuildReference() {
  referenceError.value = ""
  try {
    if (!props.catalog || !props.input) {
      throw new Error("计算数据尚未加载完成。")
    }
    referenceData.value = analyzeAgentBuildReference(props.catalog, props.input)
  } catch (error) {
    referenceData.value = null
    referenceError.value = error instanceof Error ? error.message : String(error)
  }
}

function formatReferenceValue(value: unknown, unit: string): string {
  if (value === null || value === undefined) {
    return "—"
  }
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return "—"
  }
  if (unit === "percent") {
    return `${formatNumber(num, 1)}%`
  }
  if (unit === "perSecond") {
    return `${formatNumber(num, 2)}/秒`
  }
  return formatNumber(num, 0)
}

function formatReferenceDiff(target: unknown, current: unknown, unit: string): string {
  if (target === null || target === undefined || current === null || current === undefined) {
    return ""
  }
  const diff = Number(target) - Number(current)
  if (!Number.isFinite(diff) || Math.abs(diff) < 0.05) {
    return "持平"
  }
  const sign = diff > 0 ? "+" : "-"
  return `${sign}${formatReferenceValue(Math.abs(diff), unit)}`
}

function conditionStatusLabel(status: string): string {
  switch (status) {
    case "met": return "已达标"
    case "partial": return "部分生效"
    case "overflow": return "已溢出"
    default: return "未达标"
  }
}

function conditionStatusClass(status: string): string {
  switch (status) {
    case "met": return "cond-met"
    case "partial": return "cond-partial"
    case "overflow": return "cond-overflow"
    default: return "cond-unmet"
  }
}

function discRatingClass(ratingId?: string): string {
  switch (ratingId) {
    case "SSS": return "grade-perfect"
    case "SS": return "grade-excellent"
    case "S": return "grade-good"
    case "A": return "grade-usable"
    default: return "grade-improvable"
  }
}

function orderedSlotsByNumber(slots: any[] = []) {
  return [...slots].sort((a, b) => Number(a.slot) - Number(b.slot))
}

function toggleTargetedSubStat(stat: string) {
  const idx = upgradeTargetedSubStats.value.indexOf(stat)
  if (idx >= 0) {
    upgradeTargetedSubStats.value = upgradeTargetedSubStats.value.filter(s => s !== stat)
    return
  }
  if (upgradeTargetedSubStats.value.length >= 2) {
    upgradeTargetedSubStats.value = [upgradeTargetedSubStats.value[1], stat]
    return
  }
  upgradeTargetedSubStats.value = [...upgradeTargetedSubStats.value, stat]
}

function toggleSlotDetail(slot: number) {
  if (expandedUpgradeSlots.value.includes(slot)) {
    expandedUpgradeSlots.value = expandedUpgradeSlots.value.filter(s => s !== slot)
  } else {
    expandedUpgradeSlots.value = [...expandedUpgradeSlots.value, slot]
  }
}

function isSlotDetailExpanded(slot: number) {
  return expandedUpgradeSlots.value.includes(slot)
}

function formatActionLabel(action: any): string {
  if (!action) return "暂无可提升项"
  if (action.kind === "random_set") {
    return `随机抽取 ${action.setName || "对应套装"}`
  }
  if (action.kind === "partition_slot") {
    return `定向 ${action.slot} 号位（${action.setName || "当前套装"}）`
  }
  if (action.kind === "main_slot") {
    return `${action.slot} 号位定向「${statName(action.mainStat)}」（${action.setName || "当前套装"}）`
  }
  return "暂无"
}

function gradeBadgeClass(gradeId?: string): string {
  switch (gradeId) {
    case "perfect": return "grade-perfect"
    case "excellent": return "grade-excellent"
    case "good": return "grade-good"
    case "usable": return "grade-usable"
    default: return "grade-improvable"
  }
}

function tierBadgeClass(tierId?: string): string {
  switch (tierId) {
    case "high": return "tier-high"
    case "medium": return "tier-medium"
    case "low": return "tier-low"
    default: return "tier-none"
  }
}

function formatCostValue(value: unknown, digits = 1): string {
  const num = Number(value)
  if (value === null || value === undefined || !Number.isFinite(num)) {
    return "—"
  }
  return formatNumber(num, digits)
}

function statName(stat: string) {
  return statLabel(stat, props.meta)
}

function numberText(value: unknown, digits = 3) {
  return formatNumber(value, digits)
}

function percentText(value: unknown, digits = 3) {
  return formatPercent(value, digits)
}

function signedNumberText(value: unknown, digits = 0) {
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return "-"
  }
  if (Math.abs(number) < 1e-9) {
    return "0"
  }
  return `${number > 0 ? "+" : "-"}${numberText(Math.abs(number), digits)}`
}

function signedPercentText(value: unknown, digits = 3) {
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return "-"
  }
  if (Math.abs(number) < 1e-12) {
    return "0%"
  }
  return `${number > 0 ? "+" : "-"}${percentText(Math.abs(number), digits)}`
}

function storedValue(stat: string, value: unknown, mode = "") {
  return formatStoredStatValue(stat, Number(value), { percentMode: mode === "pct", mode })
}

function diffTone(value: unknown) {
  const number = Number(value)
  if (number > 0) {
    return "positive"
  }
  if (number < 0) {
    return "negative"
  }
  return "neutral"
}

function substatBarWidth(item: any) {
  const total = Math.max(0.000001, Number(analysisData.value?.substats?.totalEffectiveRolls ?? 0))
  const width = (Number(item?.effectiveRolls ?? 0) / total) * 100
  return `${Math.max(2, Math.min(100, width))}%`
}

function slotSourceText(source: string) {
  return source === "preferredDriveDiscs" ? "角色优先配置" : "槽位可选池"
}

function currentMainStatText(current: any) {
  if (!current) {
    return "未选择"
  }
  return `${statName(current.stat)} ${storedValue(current.stat, current.value, current.mode)}`
}

function gainModeLabel(mode = gainDisplayMode.value) {
  return mode === "marginal" ? "边际收益" : "累计提升"
}

function gainPointValue(point: any, mode = gainDisplayMode.value) {
  return Number(mode === "marginal" ? point?.marginalRelativeGain : point?.relativeGain) || 0
}

function gainPointAbsoluteValue(point: any, mode = gainDisplayMode.value) {
  return Number(mode === "marginal" ? point?.marginalAbsoluteGain : point?.absoluteGain) || 0
}

function pointsWithMarginalGains(points: any[] = [], baselineFinalDamage = 0) {
  let previousDamage = Number(baselineFinalDamage) || 0
  return points.map(point => {
    const finalDamage = Number(point.finalDamage ?? 0)
    const marginalAbsoluteGain = finalDamage - previousDamage
    const marginalRelativeGain = previousDamage > 0 ? marginalAbsoluteGain / previousDamage : 0
    previousDamage = finalDamage
    return {
      ...point,
      marginalAbsoluteGain: Number.isFinite(marginalAbsoluteGain) ? Number(marginalAbsoluteGain.toFixed(6)) : 0,
      marginalRelativeGain: Number.isFinite(marginalRelativeGain) ? Number(marginalRelativeGain.toFixed(10)) : 0,
    }
  })
}

function chartX(rolls: unknown) {
  const plotWidth = chartSize.width - chartSize.paddingLeft - chartSize.paddingRight
  return chartSize.paddingLeft + ((Number(rolls) - 1) / Math.max(1, chartMaxRoll.value - 1)) * plotWidth
}

function chartY(value: unknown) {
  const plotHeight = chartSize.height - chartSize.paddingTop - chartSize.paddingBottom
  return chartSize.paddingTop + plotHeight - (Number(value) / chartMaxGain.value) * plotHeight
}

function seriesPoints(item: any) {
  return (item.points ?? [])
    .map((point: any) => `${chartX(point.rolls)},${chartY(gainPointValue(point))}`)
    .join(" ")
}

function oneRollBarWidth(item: any) {
  const total = oneRollGainTotal.value
  if (total <= 0) {
    return "0%"
  }
  return `${Math.max(2, (Math.max(0, gainPointValue(item.oneRoll)) / total) * 100)}%`
}

function lastPoint(item: any) {
  const points = item?.points ?? []
  return points[points.length - 1] ?? null
}

function formatPassingSubStats(subStats: any[] = []): string {
  if (!Array.isArray(subStats) || !subStats.length) {
    return "主词条正确即可（0 有效副词条即过线）"
  }
  return subStats
    .map(item => `${statName(item.stat)}×${item.rolls} (${storedValue(item.stat, item.value, item.mode)})`)
    .join("、")
}
</script>

<template>
  <NModal
    :show="props.show"
    preset="card"
    title="驱动盘词条分析"
    style="width: min(1120px, calc(100vw - 32px)); max-width: 1120px"
    @update:show="setShow"
  >
    <div class="drive-disc-analysis section-band ui-layout-scope" data-layout-surface="drive-disc-analysis">
      <div class="toolbar">
        <NButton
          v-for="tab in analysisTabs"
          :key="tab.value"
          size="small"
          :type="activeView === tab.value ? 'primary' : 'default'"
          @click="activeView = tab.value"
        >
          {{ tab.label }}
        </NButton>
      </div>

      <template v-if="activeView === 'upgrade'">
        <div class="upgrade-controls">
          <div class="upgrade-control-row">
            <span class="upgrade-control-label">排序口径</span>
            <div class="toolbar">
              <NButton
                v-for="tab in upgradeSortTabs"
                :key="tab.value"
                size="tiny"
                :type="upgradeSortMode === tab.value ? 'primary' : 'default'"
                @click="upgradeSortMode = tab.value"
              >
                {{ tab.label }}
              </NButton>
            </div>
          </div>

          <div class="upgrade-control-row">
            <span class="upgrade-control-label">主词条范围</span>
            <div class="toolbar">
              <NButton
                v-for="scope in mainStatScopeTabs"
                :key="scope.value"
                size="tiny"
                :type="upgradeMainStatScope === scope.value ? 'primary' : 'default'"
                @click="upgradeMainStatScope = scope.value"
              >
                {{ scope.label }}
              </NButton>
            </div>
          </div>

          <div class="upgrade-control-row">
            <span class="upgrade-control-label">定向副词条（{{ upgradeTargetedSubStats.length }}/2）</span>
            <div class="toolbar upgrade-substat-chips">
              <NButton
                v-for="choice in upgradeSubStatChoices"
                :key="choice.stat"
                size="tiny"
                :type="upgradeTargetedSubStats.includes(choice.stat) ? 'primary' : 'default'"
                :disabled="!choice.relevant && !upgradeTargetedSubStats.includes(choice.stat)"
                @click="toggleTargetedSubStat(choice.stat)"
              >
                {{ choice.label }}
              </NButton>
              <NButton
                v-if="upgradeTargetedSubStats.length > 0"
                size="tiny"
                @click="upgradeTargetedSubStats = []"
              >
                清空定向
              </NButton>
            </div>
          </div>
        </div>

        <div v-if="upgradeError" class="empty-state">{{ upgradeError }}</div>
        <div v-else-if="!upgradeData" class="empty-state">正在计算期望提升...</div>
        <template v-else>
          <section v-if="upgradeData.discScoreSummary" class="upgrade-score-band" data-testid="upgrade-disc-score-grid">
            <div class="upgrade-score-header">
              <div class="upgrade-score-summary-line">
                <strong>当前驱动盘得分总览</strong>
                <span class="num">
                  总分 <b>{{ numberText(upgradeData.discScoreSummary.totalScore, 1) }}</b> / {{ upgradeData.discScoreSummary.maxTotalScore }}
                  · 均分 <b>{{ numberText(upgradeData.discScoreSummary.averageScore, 1) }}</b>
                  · 副词条均分 <b>{{ numberText(upgradeData.discScoreSummary.averageSubStatScore, 1) }}</b>
                </span>
                <span class="upgrade-badge" :class="discRatingClass(upgradeData.discScoreSummary.overallRating?.id)">
                  {{ upgradeData.discScoreSummary.overallRating?.label }}
                </span>
              </div>
              <NButton size="tiny" @click="activeView = 'reference'">
                查看触发条件与大毕业面板 →
              </NButton>
            </div>
            <div class="upgrade-score-grid">
              <article
                v-for="slot in orderedSlotsByNumber(upgradeData.slots)"
                :key="`score-${slot.slot}`"
                class="upgrade-score-card"
                :class="{ 'is-weak': upgradeData.discScoreSummary.weakestSlot?.slot === slot.slot }"
              >
                <div class="upgrade-score-card-top">
                  <strong>{{ slot.slot }}号位</strong>
                  <span class="upgrade-badge" :class="discRatingClass(slot.discScore?.rating?.id)">
                    {{ slot.discScore?.rating?.id || "D" }}
                  </span>
                </div>
                <div class="upgrade-score-value num">
                  {{ numberText(slot.discScore?.overallScore, 1) }}<small>分</small>
                </div>
                <div class="upgrade-score-meta">
                  <span>副词条 {{ numberText(slot.discScore?.subStatScore, 1) }} 分</span>
                  <span>超越 {{ numberText(slot.discScore?.beatPercent, 1) }}%</span>
                </div>
              </article>
            </div>
          </section>

          <div v-if="upgradeData.subStatWeights?.length" class="upgrade-weight-strip" data-testid="upgrade-substat-weights">
            <span class="upgrade-weight-label">
              当前配装 1 词条等效权重（以最高收益词条为 1.00）：
            </span>
            <div class="upgrade-weight-chips">
              <span
                v-for="w in upgradeData.subStatWeights"
                :key="w.stat"
                class="upgrade-weight-chip num"
              >
                <b>{{ statName(w.stat) }}</b>
                <em>{{ numberText(w.relativeWeight, 2) }}</em>
                <small>(+{{ percentText(w.relGainPerRoll, 2) }})</small>
              </span>
            </div>
          </div>

          <div v-if="upgradeData.isEndgameFineTuning" class="upgrade-endgame-banner" data-testid="upgrade-endgame-banner">
            当前 6 个槽位均为大毕业水平（全槽位单抽出货率 &lt; 5%、单盘期望提升 &lt; 0.1%），排名靠前的号位仅代表“相对另外几个极限槽位更值得微调”，实际新盘仍需达到下方展开明细中的「过线门槛」才能在配装优化器中替换老盘。
          </div>

          <div class="upgrade-strategy-grid" data-testid="upgrade-strategy-cards">
            <article class="upgrade-strategy-card is-primary">
              <div class="upgrade-card-kicker">无校准器 · 音像店最优策略</div>
              <strong class="upgrade-card-title">{{ formatActionLabel(upgradeData.recommendations?.bestMasterCopyStrategy) }}</strong>
              <p v-if="upgradeData.recommendations?.bestMasterCopyStrategy" class="upgrade-card-metrics">
                每母盘期望 <b class="num">+{{ percentText(upgradeData.recommendations.bestMasterCopyStrategy.expectedRelGainPerMasterCopy, 4) }}</b>
                · 60母盘期望 <b class="num">+{{ percentText(upgradeData.recommendations.bestMasterCopyStrategy.horizon60MasterCopiesExpectedRelGain, 2) }}</b>
                · 提升概率 <b class="num">{{ percentText(upgradeData.recommendations.bestMasterCopyStrategy.upgradeProb, 2) }}</b>
              </p>
              <p v-else class="upgrade-card-metrics">当前盘已达统计上限，无明显单盘提升空间。</p>
            </article>

            <article class="upgrade-strategy-card">
              <div class="upgrade-card-kicker">调律校准器 · 最优投放位</div>
              <strong class="upgrade-card-title">
                <template v-if="upgradeData.recommendations?.bestCalibratorTarget">
                  {{ upgradeData.recommendations.bestCalibratorTarget.slot }}号位 · {{ statName(upgradeData.recommendations.bestCalibratorTarget.mainStat) }}
                  <span v-if="upgradeData.recommendations.bestCalibratorTarget.shouldSwitchMainStat" class="upgrade-badge tier-high">建议换主词条</span>
                </template>
                <template v-else>暂无推荐</template>
              </strong>
              <p v-if="upgradeData.recommendations?.bestCalibratorTarget" class="upgrade-card-metrics">
                单盘期望 <b class="num">+{{ percentText(upgradeData.recommendations.bestCalibratorTarget.expectedRelGain, 3) }}</b>
                · 提升概率 <b class="num">{{ percentText(upgradeData.recommendations.bestCalibratorTarget.upgradeProb, 2) }}</b>
                · 期望 <b class="num">{{ formatCostValue(upgradeData.recommendations.bestCalibratorTarget.expectedCalibrators, 1) }}</b> 校准器
                <template v-if="upgradeData.recommendations.bestCalibratorTarget.calibratorEfficiencyMultiplier">
                  （不定向的 <b class="num">{{ numberText(upgradeData.recommendations.bestCalibratorTarget.calibratorEfficiencyMultiplier, 2) }}x</b>）
                </template>
              </p>
            </article>

            <article class="upgrade-strategy-card">
              <div class="upgrade-card-kicker">定期清剿 · 最优刷取副本</div>
              <strong class="upgrade-card-title">
                <template v-if="upgradeData.recommendations?.bestRoutineCleanupSet">
                  {{ upgradeData.recommendations.bestRoutineCleanupSet.setName }}（覆盖 {{ upgradeData.recommendations.bestRoutineCleanupSet.slots.join("、") }} 号位）
                </template>
                <template v-else>暂无套装数据</template>
              </strong>
              <p v-if="upgradeData.recommendations?.bestRoutineCleanupSet" class="upgrade-card-metrics">
                每60电量期望 <b class="num">+{{ percentText(upgradeData.recommendations.bestRoutineCleanupSet.routineCleanupExpectedRelGainPer60Stamina, 3) }}</b>
                · 综合出货率 <b class="num">{{ percentText(upgradeData.recommendations.bestRoutineCleanupSet.randomUpgradeProb, 2) }}</b>
                · 期望 <b class="num">{{ formatCostValue(upgradeData.recommendations.bestRoutineCleanupSet.expectedStamina, 0) }}</b> 电量（约 {{ formatCostValue(upgradeData.recommendations.bestRoutineCleanupSet.expectedDays, 1) }} 天）
              </p>
            </article>

            <article class="upgrade-strategy-card">
              <div class="upgrade-card-kicker">最高出货概率方案（ZZZ-DDC 口径）</div>
              <strong class="upgrade-card-title">{{ formatActionLabel(upgradeData.recommendations?.highestProbabilityAction) }}</strong>
              <p v-if="upgradeData.recommendations?.highestProbabilityAction" class="upgrade-card-metrics">
                单抽出货概率 <b class="num">{{ percentText(upgradeData.recommendations.highestProbabilityAction.upgradeProb, 2) }}</b>
                · 单盘期望 <b class="num">+{{ percentText(upgradeData.recommendations.highestProbabilityAction.expectedRelGain, 3) }}</b>
                · 期望母盘 <b class="num">{{ formatCostValue(upgradeData.recommendations.highestProbabilityAction.expectedMasterCopies, 1) }}</b>
              </p>
            </article>
          </div>

          <section class="analysis-section">
            <h3>1–6 号位推荐程度排序</h3>
            <ol class="upgrade-rank-list" data-testid="upgrade-rank-bars">
              <li
                v-for="row in upgradeRankBars"
                :key="row.slot"
                class="upgrade-rank-row"
                :class="{ 'is-best': row.best }"
              >
                <div class="upgrade-rank-head">
                  <span class="upgrade-rank-index num">#{{ row.rank }}</span>
                  <strong>{{ row.slot }}号位</strong>
                  <span class="upgrade-rank-set">{{ row.slotData.current?.setName || "空槽位" }}</span>
                  <span v-if="row.slotData.current?.mainStat" class="upgrade-rank-main">
                    {{ statName(row.slotData.current.mainStat) }} {{ storedValue(row.slotData.current.mainStat, row.slotData.current.mainValue, row.slotData.current.mainMode) }}
                  </span>
                  <span v-if="row.slotData.discScore" class="upgrade-badge" :class="discRatingClass(row.slotData.discScore.rating?.id)">
                    {{ numberText(row.slotData.discScore.overallScore, 1) }}分 · {{ row.slotData.discScore.rating?.id }}
                  </span>
                  <span class="upgrade-badge" :class="tierBadgeClass(row.tier?.id)">{{ row.tier?.label }}</span>
                  <span class="upgrade-badge" :class="gradeBadgeClass(row.slotData.grade?.id)">{{ row.slotData.grade?.label }}</span>
                  <span v-if="row.slotData.shouldSwitchMainStat" class="upgrade-badge tier-high">建议改主词条</span>
                </div>
                <div class="upgrade-rank-bar-line">
                  <div class="analysis-bar-track upgrade-rank-track">
                    <div class="analysis-bar-fill" :style="{ width: row.barWidth }"></div>
                  </div>
                  <span class="upgrade-rank-metrics num">
                    推荐分 {{ row.score }} · 单盘期望 +{{ percentText(row.expectedGain, 3) }} · 提升率 {{ percentText(row.upgradeProb, 2) }}
                  </span>
                </div>
              </li>
            </ol>
          </section>

          <section class="analysis-section">
            <h3>各号位量化指标明细（点击“展开”查看主词条拆解与 3/4 词条概率）</h3>
            <div class="analysis-table-wrap">
              <table class="data-table analysis-table" data-testid="upgrade-slot-table">
                <thead>
                  <tr>
                    <th>排名</th>
                    <th>号位 / 套装 / 当前主词条</th>
                    <th>驱动盘得分 &amp; 毕业度</th>
                    <th>定向号位提升率</th>
                    <th>单盘期望提升</th>
                    <th>10抽(60母盘)期望</th>
                    <th>出货平均提升</th>
                    <th>期望母盘</th>
                    <th>4/5/6 定向主词条推荐</th>
                    <th>理论上限</th>
                    <th>明细</th>
                  </tr>
                </thead>
                <tbody>
                  <template v-for="slot in sortedUpgradeSlots" :key="slot.slot">
                    <tr>
                      <td class="num">
                        #{{ upgradeSortMode === 'bestGain' ? slot.rankByBestTargetedExpectedGain : upgradeSortMode === 'upgradeProb' ? slot.rankByUpgradeProb : slot.rankByPartitionExpectedGain }}
                      </td>
                      <td>
                        <div class="upgrade-slot-cell">
                          <strong>{{ slot.slot }}号位 · {{ slot.current?.setName || "未装备" }}</strong>
                          <span>{{ slot.current?.mainStat ? `${statName(slot.current.mainStat)} ${storedValue(slot.current.mainStat, slot.current.mainValue, slot.current.mainMode)}` : "空槽位" }}</span>
                        </div>
                      </td>
                      <td>
                        <div class="upgrade-slot-cell">
                          <span class="num">
                            <b>{{ numberText(slot.discScore?.overallScore, 1) }}分</b>（副 {{ numberText(slot.discScore?.subStatScore, 1) }} / {{ slot.current ? `${numberText(slot.current.relevantSubStatRolls, 1)}条` : "0条" }}）
                          </span>
                          <span v-if="slot.upgradeThreshold" class="upgrade-muted num" style="font-size: 11px;">
                            等效 {{ numberText(slot.upgradeThreshold.currentEquivalentRolls, 2) }} 条<template v-if="slot.upgradeThreshold.minPassingEquivalentRolls !== null"> → 过线需 &gt; {{ numberText(slot.upgradeThreshold.minPassingEquivalentRolls, 2) }} 条</template>
                          </span>
                          <div class="upgrade-slot-badges">
                            <span v-if="slot.discScore" class="upgrade-badge" :class="discRatingClass(slot.discScore.rating?.id)">{{ slot.discScore.rating?.label }}</span>
                            <span class="upgrade-badge" :class="gradeBadgeClass(slot.grade?.id)">{{ slot.grade?.label }}</span>
                          </div>
                        </div>
                      </td>
                      <td class="num">{{ percentText(slot.partitionTargeted?.upgradeProb, 2) }}</td>
                      <td class="num analysis-diff-cell" :class="diffTone(slot.partitionTargeted?.expectedRelGain)">
                        +{{ percentText(slot.partitionTargeted?.expectedRelGain, 3) }}
                      </td>
                      <td class="num analysis-diff-cell" :class="diffTone(slot.partitionTargeted?.horizonExpectedRelGain)">
                        +{{ percentText(slot.partitionTargeted?.horizonExpectedRelGain, 2) }}
                      </td>
                      <td class="num">+{{ percentText(slot.partitionTargeted?.conditionalAvgRelGain, 2) }}</td>
                      <td class="num">{{ formatCostValue(slot.partitionTargeted?.expectedMasterCopies, 1) }}</td>
                      <td>
                        <template v-if="slot.mainTargeted">
                          <div class="upgrade-slot-cell">
                            <span>
                              {{ statName(slot.mainTargeted.stat) }}
                              <em v-if="slot.shouldSwitchMainStat" class="upgrade-switch-note">（换主词条）</em>
                            </span>
                            <span class="num">
                              {{ percentText(slot.mainTargeted.upgradeProb, 2) }} · +{{ percentText(slot.mainTargeted.expectedRelGain, 3) }} · {{ formatCostValue(slot.mainTargeted.expectedCalibrators, 1) }}校准器
                            </span>
                          </div>
                        </template>
                        <span v-else class="upgrade-muted">主词条固定</span>
                      </td>
                      <td class="num">+{{ percentText(slot.mainTargeted ? Math.max(slot.partitionTargeted?.maxRelGain ?? 0, slot.mainTargeted.maxRelGain ?? 0) : slot.partitionTargeted?.maxRelGain, 2) }}</td>
                      <td>
                        <NButton
                          size="tiny"
                          :aria-expanded="isSlotDetailExpanded(slot.slot)"
                          @click="toggleSlotDetail(slot.slot)"
                        >
                          {{ isSlotDetailExpanded(slot.slot) ? "收起" : "展开" }}
                        </NButton>
                      </td>
                    </tr>
                    <tr v-if="isSlotDetailExpanded(slot.slot)" class="upgrade-detail-row">
                      <td colspan="11">
                        <div class="upgrade-detail-panel">
                          <div class="upgrade-detail-summary">
                            <span>初始 4 词条强化超越概率：<b class="num">{{ percentText(slot.partitionTargeted?.upgradeProb4, 2) }}</b></span>
                            <span>初始 3 词条强化超越概率：<b class="num">{{ percentText(slot.partitionTargeted?.upgradeProb3, 2) }}</b></span>
                            <span>当前出货绝对伤害期望：<b class="num">+{{ numberText(slot.partitionTargeted?.expectedAbsGain, 1) }}</b></span>
                            <span>单盘最高伤害提升：<b class="num">+{{ numberText(slot.mainTargeted ? Math.max(slot.partitionTargeted?.maxAbsGain ?? 0, slot.mainTargeted.maxAbsGain ?? 0) : slot.partitionTargeted?.maxAbsGain, 1) }}</b></span>
                          </div>

                          <div v-if="(slot.partitionTargeted?.substatTargeted || slot.mainTargeted?.substatTargeted)" class="upgrade-targeted-note">
                            <template v-if="slot.slot <= 3 && slot.partitionTargeted?.substatTargeted">
                              定向副词条模拟：提升概率 <b class="num">{{ percentText(slot.partitionTargeted.substatTargeted.upgradeProb, 2) }}</b>，单盘期望 <b class="num">+{{ percentText(slot.partitionTargeted.substatTargeted.expectedRelGain, 3) }}</b>
                              <span v-if="slot.partitionTargeted.substatTargeted.skippedTargets?.length">（已自动跳过与主词条冲突项：{{ slot.partitionTargeted.substatTargeted.skippedTargets.map(statName).join("、") }}）</span>
                            </template>
                            <template v-else-if="slot.mainTargeted?.substatTargeted">
                              定向「{{ statName(slot.mainTargeted.stat) }}」+ 定向副词条：提升概率 <b class="num">{{ percentText(slot.mainTargeted.substatTargeted.upgradeProb, 2) }}</b>，单盘期望 <b class="num">+{{ percentText(slot.mainTargeted.substatTargeted.expectedRelGain, 3) }}</b>
                              <span v-if="slot.mainTargeted.substatTargeted.skippedTargets?.length">（已自动跳过与主词条冲突项：{{ slot.mainTargeted.substatTargeted.skippedTargets.map(statName).join("、") }}）</span>
                            </template>
                          </div>

                          <div v-if="slot.upgradeThreshold" class="upgrade-threshold-box" data-testid="upgrade-threshold-panel">
                            <div class="upgrade-threshold-summary">
                              <strong>换盘达标门槛（{{ slot.upgradeThreshold.isSameMainStat ? "同主词条" : "建议主词条" }}「{{ slot.upgradeThreshold.referenceMainStat ? statName(slot.upgradeThreshold.referenceMainStat) : "同位主词条" }}」）</strong>
                              <span class="num">
                                当前折算 <b class="num">{{ numberText(slot.upgradeThreshold.currentEquivalentRolls, 2) }}</b> 等效{{ slot.upgradeThreshold.topWeightStat ? `「${statName(slot.upgradeThreshold.topWeightStat)}」` : "" }}词条
                                <template v-if="slot.upgradeThreshold.minPassingEquivalentRolls !== null">
                                  · 新盘需达到 <b class="num">&ge; {{ numberText(slot.upgradeThreshold.minPassingEquivalentRolls, 2) }} 等效条</b>（至少 <b class="num">{{ slot.upgradeThreshold.minPassingRawRolls }}</b> 条有效副词条）才比老盘强
                                </template>
                                <template v-else>
                                  · 当前盘已接近单盘统计极限，无更高收益副词条组合
                                </template>
                              </span>
                            </div>
                            <p class="upgrade-threshold-note">
                              说明：上表假设新盘保持<template v-if="slot.upgradeThreshold.currentSetName">「{{ slot.upgradeThreshold.currentSetName }}」套装</template><template v-else>当前套装位置</template>。若仓库里强化出的是其他套装、处于保留/排除状态，或虽然双暴总条数不少但高权重词条偏少，配装优化器重算时仍会优先保留老盘。
                            </p>
                            <div v-if="slot.upgradeThreshold.passingExamples?.length" class="analysis-table-wrap">
                              <table class="data-table analysis-table">
                                <thead>
                                  <tr>
                                    <th>样本定位</th>
                                    <th>过线具体副词条组合</th>
                                    <th>有效 / 等效条数</th>
                                    <th>预计伤害提升</th>
                                    <th>自然单出概率</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr v-for="ex in slot.upgradeThreshold.passingExamples" :key="ex.tag">
                                    <td><strong>{{ ex.tagLabel }}</strong></td>
                                    <td style="white-space: normal;">{{ formatPassingSubStats(ex.subStats) }}</td>
                                    <td class="num">{{ ex.totalEffectiveRolls }} 条 / 等效 {{ numberText(ex.equivalentRolls, 2) }}</td>
                                    <td class="num analysis-diff-cell positive">+{{ percentText(ex.relGain, 2) }} (+{{ numberText(ex.absGain, 0) }})</td>
                                    <td class="num">{{ percentText(ex.prob, 3) }}</td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          </div>

                          <div v-if="slot.slot >= 4 && slot.mainStatBreakdown?.length" class="analysis-table-wrap">
                            <table class="data-table analysis-table">
                              <thead>
                                <tr>
                                  <th>候选主词条</th>
                                  <th>自然掉落占比</th>
                                  <th>定向主词条提升率</th>
                                  <th>4词条 / 3词条提升率</th>
                                  <th>单盘期望提升</th>
                                  <th>10抽期望</th>
                                  <th>期望校准器</th>
                                </tr>
                              </thead>
                              <tbody>
                                <tr v-for="m in slot.mainStatBreakdown" :key="m.stat">
                                  <td>
                                    {{ statName(m.stat) }}
                                    <span v-if="m.isCurrentMainStat" class="upgrade-badge tier-medium">当前</span>
                                  </td>
                                  <td class="num">{{ percentText(m.mainDropProb, 2) }}</td>
                                  <td class="num">{{ percentText(m.upgradeProb, 2) }}</td>
                                  <td class="num">{{ percentText(m.upgradeProb4, 2) }} / {{ percentText(m.upgradeProb3, 2) }}</td>
                                  <td class="num analysis-diff-cell" :class="diffTone(m.expectedRelGain)">+{{ percentText(m.expectedRelGain, 3) }}</td>
                                  <td class="num">+{{ percentText(m.horizonExpectedRelGain, 2) }}</td>
                                  <td class="num">{{ formatCostValue(m.expectedCalibrators, 1) }}</td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </td>
                    </tr>
                  </template>
                </tbody>
              </table>
            </div>
          </section>

          <section v-if="upgradeData.bySet?.length" class="analysis-section">
            <h3>按套装刷取期望对比（音像店随机抽取 vs 定期清剿）</h3>
            <div class="analysis-table-wrap">
              <table class="data-table analysis-table" data-testid="upgrade-set-table">
                <thead>
                  <tr>
                    <th>套装</th>
                    <th>覆盖号位</th>
                    <th>随机出货概率</th>
                    <th>单抽期望提升</th>
                    <th>每母盘期望</th>
                    <th>60母盘(20抽)期望</th>
                    <th>期望母盘</th>
                    <th>定期清剿每60电量期望</th>
                    <th>期望电量（约合天数）</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="setRow in upgradeData.bySet" :key="setRow.setId">
                    <td><strong>{{ setRow.setName }}</strong></td>
                    <td class="num">{{ setRow.slots.join("、") }} 号位</td>
                    <td class="num">{{ percentText(setRow.randomUpgradeProb, 2) }}</td>
                    <td class="num analysis-diff-cell" :class="diffTone(setRow.randomExpectedRelGain)">+{{ percentText(setRow.randomExpectedRelGain, 3) }}</td>
                    <td class="num">+{{ percentText(setRow.expectedRelGainPerMasterCopy, 4) }}</td>
                    <td class="num">+{{ percentText(setRow.horizon60MasterCopiesExpectedRelGain, 2) }}</td>
                    <td class="num">{{ formatCostValue(setRow.expectedMasterCopies, 1) }}</td>
                    <td class="num">+{{ percentText(setRow.routineCleanupExpectedRelGainPer60Stamina, 3) }}</td>
                    <td class="num">{{ formatCostValue(setRow.expectedStamina, 0) }}（{{ formatCostValue(setRow.expectedDays, 1) }}天）</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <details class="upgrade-methodology">
            <summary>概率与期望伤害口径说明（参考 ZZZ-DDC 并结合本计算器全战斗公式）</summary>
            <ul>
              <li>掉落与强化概率模型：S 级驱动盘初始 4 词条概率 20.12%（共 5 次强化）、初始 3 词条概率 79.88%（+3 补第 4 条，共 4 次强化）；4 条副词条从可用池按加权无放回抽取（大小生命/大小防御权重 10、大小攻击权重 9、双暴/异常精通/穿透值权重 8），且同盘主副词条互斥（1/2/3 号位分别排除小生命/小攻击/小防御）。</li>
              <li>伤害提升判定：与常见仅按“权重分”估算的工具不同，本模块直接调用当前角色、音擎、队友 Buff、敌人配置与目标技能事件的真实战斗公式（`scoreOnlyFromSummary` / 编译密集合内核），自动处理暴击率溢出、穿透/防御乘区稀释与阈值转换。</li>
              <li>单盘得分口径：0–100 分按当前盘相对「同槽位最佳/当前 0 副词条基准」至「同槽位最佳主词条理论满副词条上限」的真实伤害区间归一化计算；总分满分 600 分。</li>
              <li>资源换算：音像店随机抽取按 3 高保真母盘/盘、定向号位按 6 高保真母盘/盘、定向主词条按 6 母盘 + 1 调律校准器；定期清剿按 60 电量期望产出 1.25 张目标套装 S 盘、每日 320 电量（240 自然回复 + 80 咖啡）估算。</li>
            </ul>
          </details>
        </template>
      </template>

      <template v-else-if="activeView === 'reference'">
        <div v-if="referenceError" class="empty-state">{{ referenceError }}</div>
        <div v-else-if="!referenceData" class="empty-state">正在计算触发条件与大毕业面板...</div>
        <template v-else>
          <section class="analysis-section" data-testid="build-conditions-section">
            <h3>核心技 / 特殊效果 / 音擎 / 驱动盘触发与吃满条件</h3>
            <p v-if="referenceData.conditions?.teamActivationNote" class="reference-team-note">
              <strong>额外能力组队条件：</strong>{{ referenceData.conditions.teamActivationNote }}
            </p>

            <div v-if="referenceData.conditions?.selfConditions?.length" class="condition-card-grid">
              <article
                v-for="cond in referenceData.conditions.selfConditions"
                :key="cond.id"
                class="condition-card"
                :class="conditionStatusClass(cond.status)"
              >
                <div class="condition-card-head">
                  <span class="condition-source">{{ cond.sourceName }}</span>
                  <span class="upgrade-badge" :class="conditionStatusClass(cond.status)">{{ conditionStatusLabel(cond.status) }}</span>
                </div>
                <strong class="condition-title">{{ cond.title }}</strong>
                <div class="condition-values num">
                  <span>当前：<b>{{ formatReferenceValue(cond.currentValue, cond.unit) }}</b>（{{ cond.scope === "outOfCombat" ? "局外" : "局内" }}）</span>
                  <span>目标：<b>{{ cond.comparator }} {{ formatReferenceValue(cond.targetValue, cond.unit) }}</b></span>
                </div>
                <div class="analysis-bar-track condition-track">
                  <div class="analysis-bar-fill condition-fill" :class="conditionStatusClass(cond.status)" :style="{ width: `${Math.max(2, Math.min(100, cond.progressPct))}%` }"></div>
                </div>
                <div class="condition-gap">{{ cond.gapText }}</div>
                <p class="condition-effect">{{ cond.effectSummary }}</p>
              </article>
            </div>
            <div v-else class="empty-state compact">当前角色与已选装备没有显式数值阈值要求。</div>

            <div v-if="referenceData.conditions?.activeTeammates?.length" class="teammate-threshold-active">
              <h4>当前已选队友吃满阈值提示</h4>
              <div class="teammate-threshold-list">
                <div v-for="tm in referenceData.conditions.activeTeammates" :key="tm.teammateId" class="teammate-threshold-item">
                  <strong>{{ tm.name }}（{{ tm.specialty }}）</strong>
                  <span>要求{{ tm.scope === "outOfCombat" ? "局外" : "局内" }}{{ statName(tm.stat) }} ≥ <b class="num">{{ formatReferenceValue(tm.targetValue, tm.unit) }}</b></span>
                  <span class="upgrade-muted">{{ tm.effectSummary }}</span>
                </div>
              </div>
            </div>

            <details class="upgrade-methodology">
              <summary>常见辅助 / 队友吃满自身 Buff 阈值速查表（含耀嘉音、浮波柚叶、橘福福、照等）</summary>
              <div class="analysis-table-wrap" style="margin-top: 8px;">
                <table class="data-table analysis-table" data-testid="teammate-threshold-table">
                  <thead>
                    <tr>
                      <th>代理人</th>
                      <th>特性</th>
                      <th>判定位置</th>
                      <th>核心吃满阈值</th>
                      <th>机制与上限说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="tm in referenceData.conditions?.allTeammateThresholds || []" :key="tm.teammateId">
                      <td>
                        <strong>{{ tm.name }}</strong>
                        <span v-if="tm.activeInTeam" class="upgrade-badge tier-high" style="margin-left: 6px;">当前队伍</span>
                      </td>
                      <td>{{ tm.specialty }}</td>
                      <td>{{ tm.scope === "outOfCombat" ? "局外初始面板" : "局内面板" }}</td>
                      <td class="num">
                        {{ statName(tm.stat) }} ≥ <b>{{ formatReferenceValue(tm.targetValue, tm.unit) }}</b>
                        <span v-if="tm.startValue !== null">（起步 {{ formatReferenceValue(tm.startValue, tm.unit) }}）</span>
                      </td>
                      <td style="white-space: normal;">{{ tm.effectSummary }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </details>
          </section>

          <section class="analysis-section" data-testid="graduation-reference-section">
            <div class="reference-grad-header">
              <h3>真正意义上的大毕业面板参考（有专武 vs 无专武）</h3>
              <div class="toolbar">
                <NButton
                  size="tiny"
                  :type="referencePanelScope === 'outOfCombat' ? 'primary' : 'default'"
                  @click="referencePanelScope = 'outOfCombat'"
                >
                  局外面板参考
                </NButton>
                <NButton
                  size="tiny"
                  :type="referencePanelScope === 'inCombat' ? 'primary' : 'default'"
                  @click="referencePanelScope = 'inCombat'"
                >
                  局内面板参考
                </NButton>
              </div>
            </div>

            <div class="upgrade-strategy-grid">
              <article class="upgrade-strategy-card is-primary">
                <div class="upgrade-card-kicker">有专武 · 大毕业标准（{{ referenceData.graduationReference?.effectiveRollBudget }} 条有效副词条）</div>
                <strong class="upgrade-card-title">
                  <template v-if="referenceData.graduationReference?.withSignature">
                    {{ referenceData.graduationReference.withSignature.wEngineName }}（{{ referenceData.graduationReference.withSignature.modificationLevel }} 精）
                  </template>
                  <template v-else>当前目录暂无对应专武</template>
                </strong>
                <template v-if="referenceData.graduationReference?.withSignature">
                  <p class="upgrade-card-metrics">
                    套装：{{ referenceData.graduationReference.withSignature.sets.fourPieceSetName }} 4 + {{ referenceData.graduationReference.withSignature.sets.twoPieceSetName }} 2
                    · 主词条 4/5/6：{{ statName(referenceData.graduationReference.withSignature.mainStats[4]) }} / {{ statName(referenceData.graduationReference.withSignature.mainStats[5]) }} / {{ statName(referenceData.graduationReference.withSignature.mainStats[6]) }}
                  </p>
                  <p class="upgrade-card-metrics">
                    参考期望伤害 <b class="num">{{ numberText(referenceData.graduationReference.withSignature.finalDamage, 1) }}</b>
                    <template v-if="referenceData.graduationReference.withSignature.damageCompletionPct !== null">
                      · 当前已达 <b class="num">{{ numberText(referenceData.graduationReference.withSignature.damageCompletionPct, 1) }}%</b>
                    </template>
                  </p>
                </template>
              </article>

              <article class="upgrade-strategy-card">
                <div class="upgrade-card-kicker">无专武 · 大毕业标准（{{ referenceData.graduationReference?.effectiveRollBudget }} 条有效副词条）</div>
                <strong class="upgrade-card-title">
                  <template v-if="referenceData.graduationReference?.withoutSignature">
                    {{ referenceData.graduationReference.withoutSignature.wEngineName }}（{{ referenceData.graduationReference.withoutSignature.modificationLevel }} 精<span v-if="referenceData.graduationReference.withoutSignature.isCurrentWEngine"> · 当前装备</span>）
                  </template>
                  <template v-else>暂无同特性替代音擎</template>
                </strong>
                <template v-if="referenceData.graduationReference?.withoutSignature">
                  <p class="upgrade-card-metrics">
                    套装：{{ referenceData.graduationReference.withoutSignature.sets.fourPieceSetName }} 4 + {{ referenceData.graduationReference.withoutSignature.sets.twoPieceSetName }} 2
                    · 主词条 4/5/6：{{ statName(referenceData.graduationReference.withoutSignature.mainStats[4]) }} / {{ statName(referenceData.graduationReference.withoutSignature.mainStats[5]) }} / {{ statName(referenceData.graduationReference.withoutSignature.mainStats[6]) }}
                  </p>
                  <p class="upgrade-card-metrics">
                    参考期望伤害 <b class="num">{{ numberText(referenceData.graduationReference.withoutSignature.finalDamage, 1) }}</b>
                    <template v-if="referenceData.graduationReference.withoutSignature.damageCompletionPct !== null">
                      · 当前已达 <b class="num">{{ numberText(referenceData.graduationReference.withoutSignature.damageCompletionPct, 1) }}%</b>
                    </template>
                  </p>
                </template>
              </article>
            </div>

            <div class="analysis-table-wrap">
              <table class="data-table analysis-table" data-testid="graduation-panel-table">
                <thead>
                  <tr>
                    <th>核心属性</th>
                    <th>当前{{ referencePanelScope === "outOfCombat" ? "局外" : "局内" }}面板</th>
                    <th>有专武大毕业参考（与当前差值）</th>
                    <th>无专武大毕业参考（与当前差值）</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in referenceData.graduationReference?.panelRows || []" :key="row.stat">
                    <td><strong>{{ statName(row.stat) }}</strong></td>
                    <td class="num">
                      {{ formatReferenceValue(referencePanelScope === "outOfCombat" ? row.currentOutOfCombat : row.currentInCombat, row.unit) }}
                    </td>
                    <td class="num">
                      <template v-if="referenceData.graduationReference?.withSignature">
                        <b>{{ formatReferenceValue(referencePanelScope === "outOfCombat" ? row.withSigOutOfCombat : row.withSigInCombat, row.unit) }}</b>
                        <span class="upgrade-muted">
                          （{{ formatReferenceDiff(referencePanelScope === "outOfCombat" ? row.withSigOutOfCombat : row.withSigInCombat, referencePanelScope === "outOfCombat" ? row.currentOutOfCombat : row.currentInCombat, row.unit) }}）
                        </span>
                      </template>
                      <template v-else>—</template>
                    </td>
                    <td class="num">
                      <template v-if="referenceData.graduationReference?.withoutSignature">
                        <b>{{ formatReferenceValue(referencePanelScope === "outOfCombat" ? row.withoutSigOutOfCombat : row.withoutSigInCombat, row.unit) }}</b>
                        <span class="upgrade-muted">
                          （{{ formatReferenceDiff(referencePanelScope === "outOfCombat" ? row.withoutSigOutOfCombat : row.withoutSigInCombat, referencePanelScope === "outOfCombat" ? row.currentOutOfCombat : row.currentInCombat, row.unit) }}）
                        </span>
                      </template>
                      <template v-else>—</template>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </template>
      </template>

      <div v-else-if="analysisError" class="empty-state">{{ analysisError }}</div>
      <div v-else-if="!analysisData" class="empty-state">等待分析</div>

      <template v-else-if="activeView === 'substats'">
        <div v-if="!substatRows.length" class="empty-state">当前驱动盘没有可统计的副词条。</div>
        <template v-else>
          <div class="analysis-bar-list">
            <div v-for="(item, index) in substatRows" :key="item.stat" class="analysis-bar-row">
              <span>{{ statName(item.stat) }}</span>
              <div class="analysis-bar-track">
                <div
                  class="analysis-bar-fill"
                  :style="{ width: substatBarWidth(item), background: CHART_COLORS[index % CHART_COLORS.length] }"
                ></div>
              </div>
              <strong>{{ numberText(item.effectiveRolls, 2) }}</strong>
            </div>
          </div>

          <div class="analysis-table-wrap">
            <table class="data-table analysis-table">
              <thead>
                <tr>
                  <th>词条</th>
                  <th>当前值</th>
                  <th>单词条值</th>
                  <th>有效词条</th>
                  <th>出现次数</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in substatRows" :key="item.stat">
                  <td>{{ statName(item.stat) }}</td>
                  <td class="num">{{ storedValue(item.stat, item.value, item.mode) }}</td>
                  <td class="num">{{ storedValue(item.stat, item.step, item.mode) }}</td>
                  <td class="num">{{ numberText(item.effectiveRolls, 3) }}</td>
                  <td class="num">{{ item.occurrenceCount ?? 0 }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </template>

      <template v-else-if="activeView === 'gains'">
        <div class="analysis-mode-row">
          <div class="toolbar">
            <NButton
              v-for="mode in gainModeTabs"
              :key="mode.value"
              size="small"
              :type="gainDisplayMode === mode.value ? 'primary' : 'default'"
              @click="gainDisplayMode = mode.value"
            >
              {{ mode.label }}
            </NButton>
          </div>
          <span>{{ gainDisplayMode === "marginal" ? "第 n 条词条相对第 n-1 条后的提升" : "新增 n 条词条后相对当前基准的提升" }}</span>
        </div>

        <div v-if="!gainSeries.length" class="empty-state">当前配置下没有可见的副词条收益。</div>
        <template v-else>
          <div class="analysis-line-chart-wrap">
            <svg class="analysis-line-chart" :viewBox="`0 0 ${chartSize.width} ${chartSize.height}`" role="img" aria-label="词条收益曲线">
              <g v-for="line in chartGridLines" :key="line.key">
                <line :x1="chartSize.paddingLeft" :y1="line.y" :x2="chartSize.width - chartSize.paddingRight" :y2="line.y" class="analysis-grid-line"></line>
                <text x="8" :y="line.y + 4" class="analysis-axis-label">{{ line.label }}</text>
              </g>
              <line :x1="chartSize.paddingLeft" :y1="chartSize.paddingTop" :x2="chartSize.paddingLeft" :y2="chartSize.height - chartSize.paddingBottom" class="analysis-axis-line"></line>
              <line :x1="chartSize.paddingLeft" :y1="chartSize.height - chartSize.paddingBottom" :x2="chartSize.width - chartSize.paddingRight" :y2="chartSize.height - chartSize.paddingBottom" class="analysis-axis-line"></line>
              <g v-for="tick in chartRollTicks" :key="tick.roll">
                <line :x1="tick.x" :y1="chartSize.height - chartSize.paddingBottom" :x2="tick.x" :y2="chartSize.height - chartSize.paddingBottom + 5" class="analysis-axis-line"></line>
                <text :x="tick.x" :y="chartSize.height - 15" class="analysis-axis-label analysis-axis-label-x">{{ tick.roll }}</text>
              </g>
              <polyline
                v-for="item in gainSeries"
                :key="item.stat"
                :points="seriesPoints(item)"
                fill="none"
                :stroke="item.color"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              ></polyline>
            </svg>
          </div>

          <div class="analysis-legend">
            <span v-for="item in gainSeries" :key="item.stat">
              <i :style="{ background: item.color }"></i>{{ statName(item.stat) }}
            </span>
          </div>

          <div class="analysis-bar-list">
            <h3>下一条{{ gainModeLabel() }}</h3>
            <div v-for="item in gainSeries" :key="item.stat" class="analysis-bar-row">
              <span>{{ statName(item.stat) }}</span>
              <div class="analysis-bar-track">
                <div class="analysis-bar-fill" :style="{ width: oneRollBarWidth(item), background: item.color }"></div>
              </div>
              <strong>{{ percentText(gainPointValue(item.oneRoll), 3) }}</strong>
            </div>
          </div>

          <div class="analysis-table-wrap">
            <table class="data-table analysis-table">
              <thead>
                <tr>
                  <th>词条</th>
                  <th>单词条值</th>
                  <th>{{ gainDisplayMode === "marginal" ? "第1条边际收益" : "1 词条提升" }}</th>
                  <th>{{ gainDisplayMode === "marginal" ? `第${lastGainRoll}条边际收益` : `${lastGainRoll} 词条提升` }}</th>
                  <th>1 词条伤害</th>
                  <th>1 词条差值</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in gainSeries" :key="item.stat">
                  <td>{{ statName(item.stat) }}</td>
                  <td class="num">{{ storedValue(item.stat, item.step, item.mode) }}</td>
                  <td class="num">{{ percentText(gainPointValue(item.oneRoll), 3) }}</td>
                  <td class="num">{{ percentText(gainPointValue(lastPoint(item)), 3) }}</td>
                  <td class="num">{{ numberText(item.oneRoll?.finalDamage, 3) }}</td>
                  <td class="num">{{ signedNumberText(gainPointAbsoluteValue(item.oneRoll)) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </template>

      <template v-else>
        <section class="analysis-section">
          <h3>副词条差异计算</h3>
          <div v-if="!substatDiffRows.length" class="empty-state compact">当前伤害目标下没有可见的副词条边际收益。</div>
          <figure v-if="substatGainBars.length" class="gain-bars" data-testid="substat-gain-bars">
            <figcaption>每加一条副词条带来的伤害提升（悬停或聚焦查看数值，精确数值见下表）</figcaption>
            <ol aria-label="每加一条副词条的伤害提升排名">
              <li
                v-for="item in substatGainBars"
                :key="item.stat"
                class="gain-bar-row"
                :class="{ 'is-best': item.best }"
                tabindex="0"
                :aria-label="`${item.label}：伤害 ${signedNumberText(item.absoluteDiff)}（${signedPercentText(item.relativeDiff, 3)}）`"
              >
                <span class="gain-bar-name">{{ item.label }}</span>
                <span class="gain-bar-track">
                  <span class="gain-bar-fill" :style="{ width: item.width }"></span>
                  <span class="gain-bar-value num">{{ signedPercentText(item.relativeDiff, 3) }}</span>
                </span>
              </li>
            </ol>
          </figure>
          <div v-if="substatDiffRows.length" class="analysis-table-wrap">
            <table class="data-table analysis-table">
              <thead>
                <tr>
                  <th>候选副词条</th>
                  <th>当前值</th>
                  <th>新增一条</th>
                  <th>伤害差值</th>
                  <th>百分比差值</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in substatDiffRows" :key="item.stat">
                  <td>{{ statName(item.stat) }}</td>
                  <td class="num">{{ storedValue(item.stat, item.currentValue, item.mode) }}</td>
                  <td class="num">{{ storedValue(item.stat, item.addedValue, item.mode) }}</td>
                  <td class="num analysis-diff-cell" :class="diffTone(item.absoluteDiff)">{{ signedNumberText(item.absoluteDiff) }}</td>
                  <td class="num analysis-diff-cell" :class="diffTone(item.relativeDiff)">{{ signedPercentText(item.relativeDiff, 3) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section v-if="replacementRows.length" class="analysis-section">
          <h3>已有副词条替换参考</h3>
          <div class="analysis-table-wrap">
            <table class="data-table analysis-table">
              <thead>
                <tr>
                  <th>当前词条</th>
                  <th>移除一条</th>
                  <th>最优替换</th>
                  <th>新增一条</th>
                  <th>伤害差值</th>
                  <th>百分比差值</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in replacementRows" :key="item.stat">
                  <td>{{ statName(item.stat) }}</td>
                  <td class="num">{{ storedValue(item.stat, item.removedValue, item.mode) }}</td>
                  <td>{{ statName(item.best.stat) }}</td>
                  <td class="num">{{ storedValue(item.best.stat, item.best.addedValue, item.best.mode) }}</td>
                  <td class="num analysis-diff-cell" :class="diffTone(item.best.absoluteDiff)">{{ signedNumberText(item.best.absoluteDiff) }}</td>
                  <td class="num analysis-diff-cell" :class="diffTone(item.best.relativeDiff)">{{ signedPercentText(item.best.relativeDiff, 3) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="analysis-section">
          <h3>主词条差异计算</h3>
          <div v-if="!mainStatSlots.length" class="empty-state compact">暂无可分析的主词条槽位。</div>
          <div v-else class="analysis-slot-grid ui-field-grid ui-field-grid--comfortable" data-layout-surface="drive-disc-analysis-slots">
            <article v-for="slot in mainStatSlots" :key="slot.slot" class="analysis-slot-block">
              <div class="analysis-slot-head">
                <strong>{{ slot.slot }}号位</strong>
                <span>当前：{{ currentMainStatText(slot.current) }}</span>
                <em>{{ slotSourceText(slot.source) }}</em>
              </div>
              <div v-if="!(slot.candidates ?? []).length" class="empty-state compact">当前主词条已经是该槽位唯一候选。</div>
              <div v-else class="analysis-table-wrap analysis-slot-table-wrap">
                <table class="data-table analysis-table analysis-slot-table">
                  <thead>
                    <tr>
                      <th>替换为</th>
                      <th>候选数值</th>
                      <th>伤害差值</th>
                      <th>百分比差值</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="item in slot.candidates" :key="item.stat">
                      <td data-label="替换为">{{ statName(item.stat) }}</td>
                      <td class="num" data-label="候选数值">{{ storedValue(item.stat, item.value, item.mode) }}</td>
                      <td class="num analysis-diff-cell" data-label="伤害差值" :class="diffTone(item.absoluteDiff)">{{ signedNumberText(item.absoluteDiff) }}</td>
                      <td class="num analysis-diff-cell" data-label="百分比差值" :class="diffTone(item.relativeDiff)">{{ signedPercentText(item.relativeDiff, 3) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </article>
          </div>
        </section>
      </template>
    </div>
  </NModal>
</template>

<style scoped>
.drive-disc-analysis {
  max-height: min(calc(100dvh - 120px), 820px);
  overflow: auto;
  padding-right: 2px;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

.analysis-mode-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  color: var(--app-muted);
  font-size: 13px;
}

.gain-bars {
  display: grid;
  gap: 8px;
  margin: 0 0 12px;
}

.gain-bars figcaption {
  color: var(--app-muted);
  font-size: 12px;
}

.gain-bars ol {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.gain-bar-row {
  display: grid;
  grid-template-columns: minmax(64px, 120px) minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 2px 4px;
  border-radius: 6px;
  outline: none;
}

.gain-bar-row:hover,
.gain-bar-row:focus-visible {
  background: var(--app-panel-muted);
}

.gain-bar-row:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.gain-bar-name {
  min-width: 0;
  color: var(--app-text-secondary);
  font-size: 12px;
  font-weight: 650;
  overflow-wrap: anywhere;
}

/* 条从左侧基线长出：基线端方角、末端 4px 圆角，粗细 14px */
.gain-bar-track {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  height: 22px;
  border-left: 1px solid var(--app-border-strong);
}

.gain-bar-fill {
  flex: 0 0 auto;
  height: 14px;
  max-width: calc(100% - 72px);
  border-radius: 0 4px 4px 0;
  background: var(--app-blue);
}

/* 只给最大的一条常驻数值，其余在悬停或聚焦时显示 */
.gain-bar-value {
  flex: 0 0 auto;
  color: var(--app-text);
  font-size: 12px;
  font-weight: 700;
  opacity: 0;
  transition: opacity 0.12s ease;
}

.gain-bar-row.is-best .gain-bar-value,
.gain-bar-row:hover .gain-bar-value,
.gain-bar-row:focus-visible .gain-bar-value {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .gain-bar-value {
    transition: none;
  }
}

.analysis-section {
  display: grid;
  gap: 10px;
}

.analysis-section h3,
.analysis-bar-list h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 750;
}

.analysis-table-wrap {
  max-width: 100%;
  overflow: auto;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
}

.analysis-table th,
.analysis-table td {
  white-space: nowrap;
}

.analysis-diff-cell.positive {
  color: var(--app-green);
  font-weight: 800;
}

.analysis-diff-cell.negative {
  color: var(--app-red);
  font-weight: 800;
}

.analysis-diff-cell.neutral {
  color: var(--app-muted);
}

.analysis-bar-list {
  display: grid;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.analysis-bar-row {
  display: grid;
  grid-template-columns: minmax(90px, 150px) minmax(120px, 1fr) minmax(64px, auto);
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.analysis-bar-row span {
  min-width: 0;
  overflow: visible;
  color: var(--app-text);
  font-size: 13px;
  font-weight: 700;
  text-overflow: clip;
  white-space: normal;
  overflow-wrap: anywhere;
}

.analysis-bar-row strong {
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.analysis-bar-track {
  height: 9px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--app-panel-sunken);
}

.analysis-bar-fill {
  height: 100%;
  min-width: 2px;
  border-radius: inherit;
}

.analysis-line-chart-wrap {
  overflow: auto;
  padding: 8px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
}

.analysis-line-chart {
  display: block;
  width: min(100%, 760px);
  min-width: 620px;
  height: auto;
}

.analysis-grid-line {
  stroke: var(--app-border);
  stroke-width: 1;
}

.analysis-axis-line {
  stroke: var(--app-border-strong);
  stroke-width: 1.2;
}

.analysis-axis-label {
  fill: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

.analysis-axis-label-x {
  text-anchor: middle;
}

.analysis-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

.analysis-legend span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.analysis-legend i {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
}

.analysis-slot-grid {
  --ui-field-min: 360px;
  gap: 12px;
}

.analysis-slot-block {
  display: grid;
  align-content: start;
  gap: 10px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.analysis-slot-head {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.analysis-slot-head strong {
  font-size: 14px;
}

.analysis-slot-head span {
  color: var(--app-text);
  font-size: 13px;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.analysis-slot-head em {
  color: var(--app-muted);
  font-size: 12px;
  font-style: normal;
  font-weight: 700;
}

.analysis-slot-table-wrap {
  overflow-x: hidden;
}

.analysis-slot-table {
  table-layout: fixed;
}

.analysis-slot-table th,
.analysis-slot-table td {
  padding: 9px 8px;
}

.analysis-slot-table th {
  line-height: 1.35;
  white-space: normal;
}

.analysis-slot-table th:nth-child(1) {
  width: 30%;
}

.analysis-slot-table th:nth-child(2) {
  width: 20%;
}

.analysis-slot-table th:nth-child(3) {
  width: 28%;
}

.analysis-slot-table th:nth-child(4) {
  width: 22%;
}

.analysis-slot-table td:first-child {
  overflow-wrap: anywhere;
  white-space: normal;
}

.empty-state.compact {
  min-height: 72px;
  padding: 12px;
  text-align: center;
}

.upgrade-controls {
  display: grid;
  gap: 10px;
  margin-bottom: 14px;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.upgrade-control-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.upgrade-control-label {
  min-width: 112px;
  color: var(--app-text-secondary);
  font-size: 12px;
  font-weight: 700;
}

.upgrade-substat-chips {
  flex: 1 1 280px;
  flex-wrap: wrap;
}

.upgrade-strategy-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 16px;
}

.upgrade-strategy-card {
  display: grid;
  gap: 6px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.upgrade-strategy-card.is-primary {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
}

.upgrade-card-kicker {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

.upgrade-card-title {
  color: var(--app-text);
  font-size: 14px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.upgrade-card-metrics {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.upgrade-rank-list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  list-style: none;
}

.upgrade-rank-row {
  display: grid;
  gap: 6px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
}

.upgrade-rank-row.is-best {
  border-color: var(--app-blue-line);
}

.upgrade-rank-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  min-width: 0;
}

.upgrade-rank-index {
  color: var(--app-blue-strong);
  font-weight: 800;
}

.upgrade-rank-set,
.upgrade-rank-main {
  color: var(--app-text-secondary);
  font-size: 12px;
}

.upgrade-rank-bar-line {
  display: grid;
  grid-template-columns: minmax(120px, 1fr) auto;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.upgrade-rank-track {
  min-width: 0;
}

.upgrade-rank-metrics {
  color: var(--app-text-secondary);
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}

.upgrade-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.5;
  white-space: nowrap;
}

.upgrade-badge.tier-high {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

.upgrade-badge.tier-medium {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.upgrade-badge.tier-low {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.upgrade-badge.tier-none {
  background: var(--app-panel-muted);
  color: var(--app-muted);
}

.upgrade-badge.grade-perfect {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

.upgrade-badge.grade-excellent {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.upgrade-badge.grade-good {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.upgrade-badge.grade-usable {
  background: var(--app-green-soft);
  color: var(--app-green-strong);
}

.upgrade-badge.grade-improvable {
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
}

.upgrade-slot-cell {
  display: grid;
  gap: 2px;
  white-space: normal;
}

.upgrade-switch-note {
  color: var(--app-red-strong);
  font-style: normal;
  font-weight: 700;
}

.upgrade-muted {
  color: var(--app-muted);
}

.upgrade-detail-row td {
  background: var(--app-panel-muted);
  white-space: normal;
}

.upgrade-detail-panel {
  display: grid;
  gap: 10px;
  padding: 6px 2px;
}

.upgrade-detail-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  color: var(--app-text-secondary);
  font-size: 12px;
}

.upgrade-targeted-note {
  padding: 8px 10px;
  border: 1px solid var(--app-blue-line);
  border-radius: var(--app-radius-sm);
  background: var(--app-blue-soft);
  color: var(--app-text);
  font-size: 12px;
}

.upgrade-weight-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  margin-bottom: 12px;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  font-size: 12px;
}

.upgrade-weight-label {
  color: var(--app-text-secondary);
  font-weight: 700;
}

.upgrade-weight-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.upgrade-weight-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  font-size: 11px;
}

.upgrade-weight-chip em {
  font-style: normal;
  font-weight: 750;
  color: var(--app-blue-strong);
}

.upgrade-weight-chip small {
  color: var(--app-muted);
  font-size: 11px;
}

.upgrade-endgame-banner {
  margin-bottom: 12px;
  padding: 8px 10px;
  border: 1px solid var(--app-amber-line);
  border-radius: var(--app-radius-sm);
  background: var(--app-amber-soft);
  color: var(--app-text);
  font-size: 12px;
  line-height: 1.5;
}

.upgrade-threshold-box {
  display: grid;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
}

.upgrade-threshold-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  font-size: 12px;
}

.upgrade-threshold-note {
  margin: 0;
  color: var(--app-muted);
  font-size: 11.5px;
  line-height: 1.45;
}

.upgrade-methodology {
  margin-top: 14px;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12px;
}

.upgrade-methodology summary {
  cursor: pointer;
  color: var(--app-text);
  font-weight: 700;
}

.upgrade-methodology ul {
  margin: 8px 0 0;
  padding-left: 18px;
  line-height: 1.6;
}

.upgrade-score-band {
  display: grid;
  gap: 10px;
  margin-bottom: 14px;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.upgrade-score-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

.upgrade-score-summary-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  color: var(--app-text-secondary);
  font-size: 13px;
}

.upgrade-score-summary-line strong {
  color: var(--app-text);
  font-size: 14px;
}

.upgrade-score-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
}

.upgrade-score-card {
  display: grid;
  gap: 4px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
}

.upgrade-score-card.is-weak {
  border-color: var(--app-amber-line);
}

.upgrade-score-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  font-size: 12px;
}

.upgrade-score-value {
  color: var(--app-text);
  font-size: 18px;
  font-weight: 800;
  line-height: 1.2;
}

.upgrade-score-value small {
  margin-left: 2px;
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 600;
}

.upgrade-score-meta {
  display: grid;
  gap: 1px;
  color: var(--app-muted);
  font-size: 11px;
}

.upgrade-slot-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.reference-team-note {
  margin: 0;
  padding: 8px 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12px;
}

.condition-card-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.condition-card {
  display: grid;
  gap: 6px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.condition-card.cond-overflow {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
}

.condition-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.condition-source {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

.condition-title {
  color: var(--app-text);
  font-size: 13px;
  overflow-wrap: anywhere;
}

.condition-values {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  color: var(--app-text-secondary);
  font-size: 12px;
}

.condition-track {
  height: 7px;
}

.condition-fill.cond-met {
  background: var(--app-green);
}

.condition-fill.cond-partial {
  background: var(--app-amber);
}

.condition-fill.cond-unmet {
  background: var(--app-blue);
}

.condition-fill.cond-overflow {
  background: var(--app-red);
}

.upgrade-badge.cond-met {
  border-color: var(--app-green);
  background: var(--app-green-soft);
  color: var(--app-green-strong);
}

.upgrade-badge.cond-partial {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.upgrade-badge.cond-unmet {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.upgrade-badge.cond-overflow {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

.condition-gap {
  color: var(--app-text);
  font-size: 12px;
  font-weight: 700;
}

.condition-effect {
  margin: 0;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.teammate-threshold-active {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.teammate-threshold-active h4 {
  margin: 0;
  font-size: 13px;
  font-weight: 750;
}

.teammate-threshold-list {
  display: grid;
  gap: 6px;
}

.teammate-threshold-item {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  font-size: 12px;
  color: var(--app-text-secondary);
}

.reference-grad-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

@container ui-layout (max-width: 860px) {
  .upgrade-score-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@container ui-layout (max-width: 720px) {
  .condition-card-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .upgrade-strategy-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .upgrade-rank-bar-line {
    grid-template-columns: minmax(0, 1fr);
  }

  .upgrade-rank-metrics {
    white-space: normal;
  }
  .analysis-bar-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .analysis-bar-row strong {
    text-align: left;
  }
}

@container ui-layout (max-width: 520px) {
  .drive-disc-analysis {
    max-height: calc(100dvh - 104px);
  }

  .analysis-slot-block {
    padding: 10px;
  }

  .analysis-slot-table,
  .analysis-slot-table tbody {
    display: block;
    width: 100%;
  }

  .analysis-slot-table thead {
    display: none;
  }

  .analysis-slot-table tr {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 12px;
    padding: 10px;
    border-bottom: 1px solid var(--app-border);
  }

  .analysis-slot-table tr:last-child {
    border-bottom: 0;
  }

  .analysis-slot-table td {
    display: grid;
    gap: 3px;
    min-width: 0;
    padding: 0;
    border-bottom: 0;
    font-size: 12px;
    overflow-wrap: anywhere;
    text-align: left;
    white-space: normal;
  }

  .analysis-slot-table td::before {
    content: attr(data-label);
    color: var(--app-muted);
    font-size: 11px;
    font-weight: 700;
  }
}
</style>
