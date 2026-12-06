import { flushPromises, mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"
import DriveDiscAnalysisModal from "@/components/DriveDiscAnalysisModal.vue"
import {
  analyzeDriveDiscStatDiffs,
  analyzeDriveDiscStatGains,
  analyzeDriveDiscSubstats,
} from "@core/driveDiscAnalysis-core.js"
import { analyzeDriveDiscUpgradePotential } from "@core/driveDiscUpgradePotential-core.js"
import { analyzeAgentBuildReference } from "@core/agentBuildReference-core.js"

vi.mock("@core/driveDiscAnalysis-core.js", () => ({
  analyzeDriveDiscStatDiffs: vi.fn(() => ({
    baseline: { finalDamage: 1000 },
    substatDiffs: [{
      stat: "critRate",
      mode: "pct",
      currentValue: 4.8,
      addedValue: 2.4,
      absoluteDiff: 120.75,
      relativeDiff: 0.12,
    }],
    substatReplacements: [{
      stat: "atkPct",
      mode: "pct",
      removedValue: 3,
      candidates: [{
        stat: "critRate",
        mode: "pct",
        addedValue: 2.4,
        absoluteDiff: 80.25,
        relativeDiff: 0.08,
      }],
    }],
    mainStatDiffsBySlot: {
      "4": {
        slot: 4,
        source: "preferredDriveDiscs",
        current: { stat: "critRate", mode: "pct", value: 24 },
        candidates: [{
          stat: "critDmg",
          mode: "pct",
          value: 48,
          absoluteDiff: 60.5,
          relativeDiff: 0.06,
        }],
      },
    },
  })),
  analyzeDriveDiscSubstats: vi.fn(() => ({
    driveDiscCount: 6,
    totalEffectiveRolls: 5,
    stats: [{
      stat: "critRate",
      mode: "pct",
      value: 4.8,
      step: 2.4,
      effectiveRolls: 2,
      occurrenceCount: 1,
    }],
  })),
  analyzeDriveDiscStatGains: vi.fn(() => ({
    maxRolls: 10,
    baseline: { finalDamage: 1000 },
    stats: [{
      stat: "critRate",
      mode: "pct",
      step: 2.4,
      points: [
        { rolls: 1, addedValue: 2.4, finalDamage: 1100, absoluteGain: 100.75, relativeGain: 0.1 },
        { rolls: 2, addedValue: 4.8, finalDamage: 1175, absoluteGain: 175, relativeGain: 0.175 },
      ],
    }],
  })),
}))

vi.mock("@core/driveDiscUpgradePotential-core.js", () => ({
  analyzeDriveDiscUpgradePotential: vi.fn(() => ({
    objective: "damage",
    options: { mainStatScope: "preferred", targetedSubStats: [], pullHorizon: 10 },
    baseline: { finalDamage: 1000, panel: {}, selectedDmgBonus: 0 },
    subStatWeights: [
      { stat: "critRate", mode: "pct", step: 2.4, relGainPerRoll: 0.025, relativeWeight: 1 },
      { stat: "atkPct", mode: "pct", step: 3, relGainPerRoll: 0.018, relativeWeight: 0.72 },
      { stat: "critDmg", mode: "pct", step: 4.8, relGainPerRoll: 0.016, relativeWeight: 0.64 },
    ],
    isEndgameFineTuning: false,
    discScoreSummary: {
      totalScore: 110,
      maxTotalScore: 600,
      averageScore: 55,
      averageSubStatScore: 58,
      equippedCount: 2,
      overallRating: { id: "A", label: "A · 能用" },
      weakestSlot: { slot: 5, score: 25, rating: { id: "B", label: "B · 过渡" } },
      strongestSlot: { slot: 1, score: 85, rating: { id: "SS", label: "SS · 大毕业" } },
    },
    model: { usingCompiledKernel: true },
    slots: [
      {
        slot: 5,
        discScore: {
          overallScore: 25,
          subStatScore: 34,
          beatPercent: 25,
          rating: { id: "B", label: "B · 过渡" },
          isUnderLeveled: false,
        },
        upgradeThreshold: {
          referenceMainStat: "critDmg",
          isSameMainStat: false,
          topWeightStat: "critRate",
          currentEquivalentRolls: 2.1,
          currentSetName: "啄木鸟电音",
          minPassingRawRolls: 3,
          minPassingEquivalentRolls: 2.36,
          passingExamples: [
            {
              tag: "mostLikely",
              tagLabel: "最常见达标盘",
              totalEffectiveRolls: 5,
              equivalentRolls: 4.16,
              relGain: 0.08,
              absGain: 80,
              prob: 0.021,
              subStats: [
                { stat: "critRate", mode: "pct", rolls: 3, value: 7.2 },
                { stat: "atkPct", mode: "pct", rolls: 2, value: 6 },
              ],
            },
          ],
        },
        current: {
          discId: "disc-5",
          setId: "woodpecker_electro",
          setName: "啄木鸟电音",
          mainStat: "atkPct",
          mainMode: "pct",
          mainValue: 30,
          relevantSubStatRolls: 2,
          totalSubStatRolls: 4,
        },
        grade: { id: "improvable", label: "可提升空间大" },
        shouldSwitchMainStat: true,
        relevantSubStats: ["critRate", "critDmg", "atkPct"],
        rankByPartitionExpectedGain: 1,
        rankByBestTargetedExpectedGain: 1,
        rankByUpgradeProb: 1,
        score: 100,
        bestTargetedScore: 100,
        tier: { id: "high", label: "优先提升" },
        bestTargetedTier: { id: "high", label: "优先提升" },
        bestMethod: "main",
        partitionTargeted: {
          upgradeProb: 0.35,
          upgradeProb4: 0.45,
          upgradeProb3: 0.32,
          expectedRelGain: 0.042,
          expectedAbsGain: 42,
          conditionalAvgRelGain: 0.12,
          conditionalAvgAbsGain: 120,
          maxRelGain: 0.18,
          maxAbsGain: 180,
          horizonPulls: 10,
          horizonUpgradeProb: 0.986,
          horizonExpectedRelGain: 0.145,
          expectedRelGainPerMasterCopy: 0.007,
          expectedMasterCopies: 17.14,
          substatTargeted: null,
        },
        mainTargeted: {
          stat: "critDmg",
          mode: "pct",
          value: 48,
          isCurrentMainStat: false,
          upgradeProb: 0.8,
          upgradeProb4: 0.9,
          upgradeProb3: 0.77,
          expectedRelGain: 0.09,
          expectedAbsGain: 90,
          conditionalAvgRelGain: 0.1125,
          maxRelGain: 0.2,
          maxAbsGain: 200,
          horizonPulls: 10,
          horizonUpgradeProb: 0.999,
          horizonExpectedRelGain: 0.16,
          expectedMasterCopies: 7.5,
          expectedCalibrators: 1.25,
          calibratorEfficiencyMultiplier: 2.14,
          substatTargeted: null,
        },
        mainStatBreakdown: [
          {
            stat: "critDmg",
            mode: "pct",
            value: 48,
            mainDropProb: 0.06,
            isCurrentMainStat: false,
            upgradeProb: 0.8,
            upgradeProb4: 0.9,
            upgradeProb3: 0.77,
            expectedRelGain: 0.09,
            horizonExpectedRelGain: 0.16,
            expectedCalibrators: 1.25,
          },
        ],
      },
      {
        slot: 1,
        discScore: {
          overallScore: 85,
          subStatScore: 85,
          beatPercent: 88,
          rating: { id: "SS", label: "SS · 大毕业" },
          isUnderLeveled: false,
        },
        upgradeThreshold: {
          referenceMainStat: "hpFlat",
          isSameMainStat: true,
          topWeightStat: "critRate",
          currentEquivalentRolls: 6.4,
          currentSetName: "啄木鸟电音",
          minPassingRawRolls: 8,
          minPassingEquivalentRolls: 6.72,
          passingExamples: [],
        },
        current: {
          discId: "disc-1",
          setId: "woodpecker_electro",
          setName: "啄木鸟电音",
          mainStat: "hpFlat",
          mainMode: "flat",
          mainValue: 2200,
          relevantSubStatRolls: 7,
          totalSubStatRolls: 8,
        },
        grade: { id: "perfect", label: "完美毕业" },
        shouldSwitchMainStat: false,
        relevantSubStats: ["critRate", "critDmg", "atkPct"],
        rankByPartitionExpectedGain: 2,
        rankByBestTargetedExpectedGain: 2,
        rankByUpgradeProb: 2,
        score: 12,
        bestTargetedScore: 6,
        tier: { id: "low", label: "可考虑" },
        bestTargetedTier: { id: "low", label: "可考虑" },
        bestMethod: "partition",
        partitionTargeted: {
          upgradeProb: 0.004,
          upgradeProb4: 0.01,
          upgradeProb3: 0.0025,
          expectedRelGain: 0.005,
          expectedAbsGain: 5,
          conditionalAvgRelGain: 0.02,
          conditionalAvgAbsGain: 20,
          maxRelGain: 0.04,
          maxAbsGain: 40,
          horizonPulls: 10,
          horizonUpgradeProb: 0.039,
          horizonExpectedRelGain: 0.015,
          expectedRelGainPerMasterCopy: 0.0008,
          expectedMasterCopies: 1500,
          substatTargeted: null,
        },
        mainTargeted: null,
        mainStatBreakdown: [],
      },
    ],
    bySet: [
      {
        setId: "woodpecker_electro",
        setName: "啄木鸟电音",
        slots: [1, 5],
        slotCount: 2,
        randomUpgradeProb: 0.059,
        randomExpectedRelGain: 0.0078,
        expectedRelGainPerMasterCopy: 0.0026,
        horizon60MasterCopiesExpectedRelGain: 0.088,
        expectedMasterCopies: 50.85,
        routineCleanupExpectedRelGainPer60Stamina: 0.00975,
        expectedStamina: 813.56,
        expectedDays: 2.54,
      },
    ],
    recommendations: {
      bestMasterCopyStrategy: {
        kind: "partition_slot",
        slot: 5,
        setName: "啄木鸟电音",
        upgradeProb: 0.35,
        expectedRelGainPerMasterCopy: 0.007,
        horizon60MasterCopiesExpectedRelGain: 0.145,
        expectedMasterCopies: 17.14,
      },
      bestCalibratorTarget: {
        slot: 5,
        mainStat: "critDmg",
        shouldSwitchMainStat: true,
        setName: "啄木鸟电音",
        upgradeProb: 0.8,
        expectedRelGain: 0.09,
        expectedCalibrators: 1.25,
        calibratorEfficiencyMultiplier: 2.14,
      },
      bestRoutineCleanupSet: {
        setName: "啄木鸟电音",
        slots: [1, 5],
        randomUpgradeProb: 0.059,
        routineCleanupExpectedRelGainPer60Stamina: 0.00975,
        expectedStamina: 813.56,
        expectedDays: 2.54,
      },
      highestProbabilityAction: {
        kind: "main_slot",
        slot: 5,
        mainStat: "critDmg",
        setName: "啄木鸟电音",
        upgradeProb: 0.8,
        expectedRelGain: 0.09,
        expectedMasterCopies: 7.5,
      },
    },
  })),
}))

vi.mock("@core/agentBuildReference-core.js", () => ({
  analyzeAgentBuildReference: vi.fn(() => ({
    agent: { id: "ye_shunguang", name: "叶瞬光", specialty: "attack", attribute: "physical" },
    current: {
      finalDamage: 1000,
      wEngineId: "sig-engine",
      wEngineName: "专属音擎",
      outOfCombatPanel: { atk: 2700, critRate: 0.45, critDmg: 1.5 },
      inCombatPanel: { atk: 3600, critRate: 0.95, critDmg: 2.1 },
    },
    conditions: {
      selfConditions: [
        {
          id: "self-crit-cap-100",
          category: "core",
          sourceName: "暴击率上限自检",
          title: "局内暴击率 ≤ 100%",
          stat: "critRate",
          scope: "inCombat",
          unit: "percent",
          currentValue: 95,
          startValue: null,
          targetValue: 100,
          comparator: "<=",
          progressPct: 95,
          status: "met",
          gapText: "未溢出（余量 5.0%）",
          effectSummary: "局内暴击率上限为 100%，超过部分无暴击增益。",
        },
      ],
      teamActivationNote: "队伍中存在[击破]或[支援]角色时触发额外能力。",
      activeTeammates: [
        {
          teammateId: "yaojiayin",
          name: "耀嘉音",
          specialty: "支援",
          stat: "atk",
          scope: "outOfCombat",
          unit: "flat",
          startValue: null,
          targetValue: 3429,
          practicalValue: 3000,
          effectSummary: "震音按初始攻击力提供全队攻击力加成，约 3429 吃满 1200 上限。",
        },
      ],
      allTeammateThresholds: [
        {
          teammateId: "yaojiayin",
          name: "耀嘉音",
          specialty: "支援",
          stat: "atk",
          scope: "outOfCombat",
          unit: "flat",
          startValue: null,
          targetValue: 3429,
          practicalValue: 3000,
          effectSummary: "震音按初始攻击力提供全队攻击力加成（约 3429 吃满；日常实战 3000+ 即可）",
          activeInTeam: true,
        },
      ],
    },
    graduationReference: {
      effectiveRollBudget: 34,
      sets: {
        fourPieceSetId: "woodpecker_electro",
        fourPieceSetName: "啄木鸟电音",
        twoPieceSetId: "branch_and_blade_song",
        twoPieceSetName: "折枝剑歌",
      },
      withSignature: {
        wEngineId: "sig-engine",
        wEngineName: "专属音擎",
        modificationLevel: 1,
        sets: { fourPieceSetName: "啄木鸟电音", twoPieceSetName: "折枝剑歌" },
        mainStats: { 4: "critDmg", 5: "atkPct", 6: "atkPct" },
        finalDamage: 1450,
        damageCompletionPct: 69,
        outOfCombatPanel: { atk: 3250, critRate: 0.55, critDmg: 1.98 },
        inCombatPanel: { atk: 4200, critRate: 0.99, critDmg: 2.58 },
      },
      withoutSignature: {
        wEngineId: "alt-engine",
        wEngineName: "星徽引擎",
        modificationLevel: 5,
        isCurrentWEngine: false,
        sets: { fourPieceSetName: "啄木鸟电音", twoPieceSetName: "折枝剑歌" },
        mainStats: { 4: "critDmg", 5: "atkPct", 6: "atkPct" },
        finalDamage: 1180,
        damageCompletionPct: 84.7,
        outOfCombatPanel: { atk: 3020, critRate: 0.58, critDmg: 1.72 },
        inCombatPanel: { atk: 3920, critRate: 0.98, critDmg: 2.32 },
      },
      panelRows: [
        {
          stat: "atk",
          unit: "flat",
          currentOutOfCombat: 2700,
          currentInCombat: 3600,
          withSigOutOfCombat: 3250,
          withSigInCombat: 4200,
          withoutSigOutOfCombat: 3020,
          withoutSigInCombat: 3920,
        },
        {
          stat: "critDmg",
          unit: "percent",
          currentOutOfCombat: 150,
          currentInCombat: 210,
          withSigOutOfCombat: 198,
          withSigInCombat: 258,
          withoutSigOutOfCombat: 172,
          withoutSigInCombat: 232,
        },
      ],
    },
  })),
}))

vi.mock("naive-ui", () => ({
  NButton: {
    props: ["disabled", "type", "size"],
    emits: ["click"],
    template: "<button :disabled=\"disabled\" @click=\"$emit('click', $event)\"><slot name=\"icon\" /><slot /></button>",
  },
  NModal: {
    props: ["show"],
    emits: ["update:show"],
    template: "<section v-if=\"show\"><slot /></section>",
  },
}))

const input = {
  driveDiscs: Array.from({ length: 6 }, (_, index) => ({
    id: `disc-${index + 1}`,
    partition: index + 1,
    mainStat: { stat: "atkPct", value: 30 },
    subStats: [],
  })),
}

const meta = {
  statRules: {
    statDisplay: {
      atkPct: { label: "攻击力%" },
      critRate: { label: "暴击率" },
      critDmg: { label: "暴击伤害" },
    },
  },
}

function mountModal() {
  return mount(DriveDiscAnalysisModal, {
    props: {
      show: true,
      catalog: {},
      meta,
      input,
    },
  })
}

describe("DriveDiscAnalysisModal", () => {
  it("renders detailed diff, substat, and gain views for the current calculation scheme", async () => {
    const wrapper = mountModal()
    await flushPromises()

    expect(wrapper.text()).toContain("副词条差异计算")
    expect(wrapper.text()).toContain("已有副词条替换参考")
    expect(wrapper.text()).toContain("主词条差异计算")
    expect(wrapper.text()).toContain("角色优先配置")
    expect(wrapper.text()).toContain("+121")
    expect(wrapper.text()).not.toContain("+120.75")
    expect(wrapper.find(".analysis-context").exists()).toBe(false)
    expect(wrapper.findAll(".analysis-summary-grid")).toHaveLength(0)
    expect(wrapper.text()).not.toContain("刷新")

    const buttons = wrapper.findAll("button")
    await buttons.find(button => button.text().includes("当前副词条"))?.trigger("click")

    expect(wrapper.text()).toContain("出现次数")
    expect(wrapper.findAll(".analysis-summary-grid")).toHaveLength(0)

    await buttons.find(button => button.text().includes("收益曲线"))?.trigger("click")

    expect(wrapper.text()).toContain("累计提升")
    expect(wrapper.text()).toContain("下一条累计提升")
    expect(wrapper.findAll(".analysis-summary-grid")).toHaveLength(0)

    await wrapper.findAll("button").find(button => button.text().includes("边际收益"))?.trigger("click")

    expect(wrapper.text()).toContain("第1条边际收益")
  })

  it("ranks substat gains as bars with only the best value labelled", async () => {
    vi.mocked(analyzeDriveDiscStatDiffs).mockReturnValueOnce({
      ...vi.mocked(analyzeDriveDiscStatDiffs).getMockImplementation()!(),
      substatDiffs: [
        { stat: "atkPct", mode: "pct", currentValue: 3, addedValue: 3, absoluteDiff: 30, relativeDiff: 0.03 },
        { stat: "critDmg", mode: "pct", currentValue: 4.8, addedValue: 4.8, absoluteDiff: 150, relativeDiff: 0.15 },
        { stat: "critRate", mode: "pct", currentValue: 4.8, addedValue: 2.4, absoluteDiff: -5, relativeDiff: -0.005 },
        { stat: "atkFlat", mode: "flat", currentValue: 19, addedValue: 19, absoluteDiff: 10, relativeDiff: 0.01 },
      ],
    } as any)
    const wrapper = mountModal()
    await flushPromises()

    const rows = wrapper.findAll("[data-testid='substat-gain-bars'] .gain-bar-row")
    // 攻击力百分比与固定值同名时补上区分
    expect(rows.map(row => row.get(".gain-bar-name").text())).toEqual(["暴击伤害", "攻击力%", "攻击力（固定）", "暴击率"])
    expect(rows.map(row => row.classes().includes("is-best"))).toEqual([true, false, false, false])
    expect(rows.map(row => (row.get(".gain-bar-fill").element as HTMLElement).style.width)).toHaveLength(4)
    const widths = rows.map(row => parseFloat((row.get(".gain-bar-fill").element as HTMLElement).style.width))
    expect(widths[0]).toBeCloseTo(100, 5)
    expect(widths[1]).toBeCloseTo(20, 5)
    expect(widths[2]).toBeCloseTo((0.01 / 0.15) * 100, 5)
    expect(widths[3]).toBe(0)
    expect(rows[0]!.attributes("aria-label")).toBe("暴击伤害：伤害 +150（+15%）")
    expect(rows[0]!.attributes("tabindex")).toBe("0")
    // 精确数值仍保留在下方表格
    expect(wrapper.find(".analysis-table").exists()).toBe(true)
  })

  it("keeps automatic analysis refresh when the input changes", async () => {
    const wrapper = mountModal()
    await flushPromises()
    const initialCalls = analyzeDriveDiscStatDiffs.mock.calls.length

    await wrapper.setProps({ input: { ...input, driveDiscs: [...input.driveDiscs] } })
    await flushPromises()

    expect(analyzeDriveDiscStatDiffs.mock.calls.length).toBeGreaterThan(initialCalls)
    expect(analyzeDriveDiscSubstats).toHaveBeenCalled()
    expect(analyzeDriveDiscStatGains).toHaveBeenCalled()
  })

  it("renders expected-gain upgrade recommendations, controls, and expandable slot breakdown", async () => {
    const wrapper = mount(DriveDiscAnalysisModal, {
      props: {
        show: true,
        catalog: {},
        meta,
        input,
        initialView: "upgrade",
      },
    })
    await flushPromises()

    expect(analyzeDriveDiscUpgradePotential).toHaveBeenCalled()
    expect(wrapper.find("[data-testid='upgrade-disc-score-grid']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='upgrade-substat-weights']").exists()).toBe(true)
    expect(wrapper.text()).toContain("当前配装 1 词条等效权重")
    expect(wrapper.text()).toContain("当前驱动盘得分总览")
    expect(wrapper.text()).toContain("110")
    expect(wrapper.text()).toContain("600")
    expect(wrapper.find("[data-testid='upgrade-strategy-cards']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='upgrade-rank-bars']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='upgrade-slot-table']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='upgrade-set-table']").exists()).toBe(true)
    expect(wrapper.text()).toContain("建议改主词条")
    expect(wrapper.text()).toContain("啄木鸟电音")

    // Toggle mainStatScope to current
    const currentScopeBtn = wrapper.findAll("button").find(b => b.text().includes("仅当前主词条"))
    await currentScopeBtn?.trigger("click")
    await flushPromises()
    expect(vi.mocked(analyzeDriveDiscUpgradePotential).mock.calls.some(call => call[1]?.mainStatScope === "current")).toBe(true)

    // Toggle targeted substat
    const critRateChip = wrapper.findAll("button").find(b => b.text() === "暴击率")
    await critRateChip?.trigger("click")
    await flushPromises()
    expect(vi.mocked(analyzeDriveDiscUpgradePotential).mock.calls.some(call => (call[1]?.targetedSubStats ?? []).includes("critRate"))).toBe(true)

    // Expand slot detail
    const expandBtn = wrapper.findAll("button").find(b => b.text() === "展开")
    await expandBtn?.trigger("click")
    expect(wrapper.text()).toContain("初始 4 词条强化超越概率")
    expect(wrapper.text()).toContain("候选主词条")
    expect(wrapper.find("[data-testid='upgrade-threshold-panel']").exists()).toBe(true)
    expect(wrapper.text()).toContain("换盘达标门槛")
    expect(wrapper.text()).toContain("最常见达标盘")
  })

  it("renders build trigger conditions, teammate thresholds, and graduation panel reference", async () => {
    const wrapper = mount(DriveDiscAnalysisModal, {
      props: {
        show: true,
        catalog: {},
        meta,
        input,
        initialView: "reference",
      },
    })
    await flushPromises()

    expect(analyzeAgentBuildReference).toHaveBeenCalled()
    expect(wrapper.find("[data-testid='build-conditions-section']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='teammate-threshold-table']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='graduation-reference-section']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='graduation-panel-table']").exists()).toBe(true)
    expect(wrapper.text()).toContain("暴击率上限自检")
    expect(wrapper.text()).toContain("耀嘉音")
    expect(wrapper.text()).toContain("3,250")
    expect(wrapper.text()).toContain("3,020")

    // Switch to in-combat graduation reference scope
    const inCombatBtn = wrapper.findAll("button").find(b => b.text().includes("局内面板参考"))
    await inCombatBtn?.trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain("4,200")
    expect(wrapper.text()).toContain("3,920")
  })
})
