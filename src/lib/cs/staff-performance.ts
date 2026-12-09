import "server-only";

import { cairoTodayYmd, cairoYmdBounds } from "@/lib/cs/order-window";
import {
  listMatrixAgents,
  listMatrixAssignments,
  listTaskCatalog,
  parseKpiJson,
  type AssignmentRole,
  type TaskCatalogItem,
} from "@/lib/cs/task-catalog";
import { getPrismaClient } from "@/lib/db";

export type TaskStatusValue = "done" | "partial" | "skipped";

export type TaskStatusEntry = {
  status: TaskStatusValue;
  note?: string;
};

export type DayLoadBand = "calm" | "normal" | "pressure" | "peak";

export type StaffDutyTask = {
  catalogKey: string;
  name: string;
  role: AssignmentRole;
  expectedMinutes: number;
  weight: number;
  kpiKey: string;
  kpiLabel: string;
};

export type StaffDutiesRow = {
  agentId: number;
  agentName: string;
  department: string | null;
  primary: StaffDutyTask[];
  backup: StaffDutyTask[];
  primaryMinutes: number;
  backupMinutes: number;
  totalMinutes: number;
};

export function parseTaskStatusJson(raw: string | null | undefined): Record<string, TaskStatusEntry> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, TaskStatusEntry> = {};
    for (const [key, value] of Object.entries(parsed || {})) {
      if (!value || typeof value !== "object") continue;
      const row = value as { status?: string; note?: string };
      const status = row.status === "done" || row.status === "partial" || row.status === "skipped" ? row.status : null;
      if (!status) continue;
      out[key] = { status, note: String(row.note || "").trim() || undefined };
    }
    return out;
  } catch {
    return {};
  }
}

export function statusScore(status: TaskStatusValue | undefined) {
  if (status === "done") return 1;
  if (status === "partial") return 0.5;
  return 0;
}

/** @deprecated Equal-status rate only — demand model uses effort share instead. Kept for any legacy callers. */
export function computeCompletionPct(
  assignments: Array<{ catalogKey: string; role: AssignmentRole; weight?: number }>,
  statuses: Record<string, TaskStatusEntry>,
) {
  const primary = assignments.filter((row) => row.role === "primary");
  const pool = primary.length ? primary : assignments;
  if (!pool.length) return null;
  let earned = 0;
  for (const row of pool) {
    earned += statusScore(statuses[row.catalogKey]?.status);
  }
  return Math.round((earned / pool.length) * 1000) / 10;
}

export function classifyDayLoad(orderCount: number): DayLoadBand {
  if (orderCount < 150) return "calm";
  if (orderCount < 300) return "normal";
  if (orderCount < 500) return "pressure";
  return "peak";
}

export function dayLoadLabel(band: DayLoadBand) {
  if (band === "calm") return "هادئ";
  if (band === "normal") return "عادي";
  if (band === "pressure") return "ضغط";
  return "ذروة";
}

/** Peak days weigh more in the monthly average. */
export function dayLoadWeight(band: DayLoadBand) {
  if (band === "peak") return 2;
  if (band === "pressure") return 1.5;
  if (band === "normal") return 1;
  return 0.5;
}

export function computeEffortUnits(input: {
  primaryTasks: Array<{ catalogKey: string; kpiKey: string }>;
  kpiValues: Record<string, number>;
  statuses: Record<string, TaskStatusEntry>;
  systemUnits?: number;
}) {
  const system = Math.max(0, Number(input.systemUnits) || 0);
  let fromKpi = 0;
  let hasKpi = false;
  for (const task of input.primaryTasks) {
    const n = Number(input.kpiValues[task.kpiKey]);
    if (Number.isFinite(n) && n > 0) {
      fromKpi += n;
      hasKpi = true;
    }
  }
  if (hasKpi || system > 0) return fromKpi + system;
  let earned = 0;
  for (const task of input.primaryTasks) {
    earned += statusScore(input.statuses[task.catalogKey]?.status);
  }
  return earned;
}

export function computeDailyEffortScore(input: {
  loadBand: DayLoadBand;
  hasReport: boolean;
  effortSharePct: number | null;
  peerCount: number;
  qualityScore: number | null;
}) {
  const { loadBand, hasReport, effortSharePct, peerCount, qualityScore } = input;

  // Calm/normal: do not punish low absolute output — reward reporting + quality.
  if (loadBand === "calm" || loadBand === "normal") {
    if (!hasReport) return loadBand === "calm" ? 70 : 55;
    const qualityBoost = qualityScore != null ? (qualityScore - 3) * 5 : 0;
    return Math.min(100, Math.max(0, Math.round(75 + qualityBoost)));
  }

  // Pressure/peak: peer share drives the score.
  if (!hasReport) return 25;
  const fair = peerCount > 0 ? 100 / peerCount : 100;
  const share = effortSharePct == null ? 0 : Number(effortSharePct);
  const relative = fair > 0 ? share / fair : 0;
  let score = Math.min(100, Math.round(relative * 70));
  if (qualityScore != null) {
    score = Math.round(score * 0.7 + (qualityScore / 5) * 100 * 0.3);
  }
  return Math.min(100, Math.max(0, score));
}

export async function countDayOrders(reportDate = cairoTodayYmd()) {
  const prisma = getPrismaClient();
  if (!prisma) return 0;
  const bounds = cairoYmdBounds(reportDate.slice(0, 10));
  if (!bounds) return 0;
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ n: number | bigint }>>(
      `SELECT COUNT(*) AS n FROM \`CsOrderConfirmation\`
       WHERE \`createdAt\` >= ? AND \`createdAt\` < ?`,
      bounds.start,
      bounds.endExclusive,
    );
    return Number(rows[0]?.n) || 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] countDayOrders:", message.slice(0, 200));
    return 0;
  }
}

async function countOrdersByCairoDay(dateFrom: string, dateTo: string) {
  const prisma = getPrismaClient();
  if (!prisma) return new Map<string, number>();
  const from = cairoYmdBounds(dateFrom.slice(0, 10));
  const to = cairoYmdBounds(dateTo.slice(0, 10));
  if (!from || !to) return new Map<string, number>();
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ day: string; n: number | bigint }>>(
      `SELECT DATE_FORMAT(\`createdAt\`, '%Y-%m-%d') AS \`day\`, COUNT(*) AS n
       FROM \`CsOrderConfirmation\`
       WHERE \`createdAt\` >= ? AND \`createdAt\` < ?
       GROUP BY \`day\``,
      from.start,
      to.endExclusive,
    );
    return new Map(rows.map((row) => [String(row.day), Number(row.n) || 0]));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] countOrdersByCairoDay:", message.slice(0, 200));
    // Fallback: per-day counts (slower).
    const { eachCairoYmdInclusive } = await import("@/lib/cs/order-window");
    const days = eachCairoYmdInclusive(dateFrom, dateTo);
    const out = new Map<string, number>();
    for (const day of days) out.set(day, await countDayOrders(day));
    return out;
  }
}

async function countConfirmationsByAgent(reportDate: string) {
  const prisma = getPrismaClient();
  if (!prisma) return new Map<number, number>();
  const bounds = cairoYmdBounds(reportDate.slice(0, 10));
  if (!bounds) return new Map<number, number>();
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ agentId: number; n: number | bigint }>>(
      `SELECT \`assignedAgentId\` AS \`agentId\`, COUNT(*) AS n
       FROM \`CsOrderConfirmation\`
       WHERE \`createdAt\` >= ? AND \`createdAt\` < ?
         AND \`assignedAgentId\` IS NOT NULL
       GROUP BY \`assignedAgentId\``,
      bounds.start,
      bounds.endExclusive,
    );
    return new Map(rows.map((row) => [Number(row.agentId), Number(row.n) || 0]));
  } catch {
    return new Map<number, number>();
  }
}

export async function listStaffDutiesBoard(): Promise<StaffDutiesRow[]> {
  const [agents, assignments, catalog] = await Promise.all([
    listMatrixAgents(),
    listMatrixAssignments(),
    listTaskCatalog(),
  ]);
  const catalogMap = new Map(catalog.map((item) => [item.key, item]));

  return agents.map((agent) => {
    const mine = assignments.filter((row) => row.agentId === agent.id);
    const mapTask = (row: { catalogKey: string; role: AssignmentRole }): StaffDutyTask | null => {
      const item = catalogMap.get(row.catalogKey);
      if (!item) return null;
      return {
        catalogKey: row.catalogKey,
        name: item.name,
        role: row.role,
        expectedMinutes: item.expectedMinutes,
        weight: item.weight,
        kpiKey: item.kpiKey,
        kpiLabel: item.kpiLabel,
      };
    };
    const primary = mine
      .filter((row) => row.role === "primary")
      .map(mapTask)
      .filter(Boolean) as StaffDutyTask[];
    const backup = mine
      .filter((row) => row.role === "backup")
      .map(mapTask)
      .filter(Boolean) as StaffDutyTask[];
    const primaryMinutes = primary.reduce((sum, row) => sum + row.expectedMinutes, 0);
    const backupMinutes = backup.reduce((sum, row) => sum + row.expectedMinutes, 0);
    return {
      agentId: agent.id,
      agentName: agent.name,
      department: agent.department,
      primary,
      backup,
      primaryMinutes,
      backupMinutes,
      totalMinutes: primaryMinutes + backupMinutes,
    };
  });
}

export async function listAssignmentsDetailedForAgent(agentId: number) {
  const [assignments, catalog] = await Promise.all([listMatrixAssignments(), listTaskCatalog()]);
  const catalogMap = new Map(catalog.map((item) => [item.key, item]));
  return assignments
    .filter((row) => row.agentId === agentId)
    .map((row) => {
      const item = catalogMap.get(row.catalogKey);
      if (!item) return null;
      return { ...item, role: row.role } as TaskCatalogItem & { role: AssignmentRole };
    })
    .filter(Boolean) as Array<TaskCatalogItem & { role: AssignmentRole }>;
}

export type IncentiveBand = {
  id: string;
  label: string;
  minCompletion: number;
  minQuality: number;
  amountEgp: number;
};

/** Bands now key off effortScore (demand-adjusted), not fixed-minute completion. */
export const DEFAULT_INCENTIVE_BANDS: IncentiveBand[] = [
  { id: "excellent", label: "ممتاز", minCompletion: 85, minQuality: 4, amountEgp: 500 },
  { id: "good", label: "جيد", minCompletion: 70, minQuality: 3, amountEgp: 200 },
  { id: "fair", label: "مقبول", minCompletion: 50, minQuality: 1, amountEgp: 0 },
  { id: "weak", label: "ضعيف", minCompletion: 0, minQuality: 0, amountEgp: -200 },
];

export function suggestIncentiveAmount(input: {
  completionPct: number | null;
  avgQuality: number | null;
}) {
  const score = input.completionPct == null ? 0 : Number(input.completionPct);
  const quality = input.avgQuality == null ? 0 : Number(input.avgQuality);
  if (score < 50 || quality <= 2) {
    return { bandId: "weak", amountEgp: -200, label: "ضعيف — خصم مقترح" };
  }
  for (const band of DEFAULT_INCENTIVE_BANDS) {
    if (band.amountEgp < 0) continue;
    if (score >= band.minCompletion && quality >= band.minQuality) {
      return { bandId: band.id, amountEgp: band.amountEgp, label: band.label };
    }
  }
  return { bandId: "fair", amountEgp: 0, label: "مقبول" };
}

let performanceEnsure: Promise<void> | null = null;

export async function ensureStaffPerformanceTables() {
  if (!performanceEnsure) {
    performanceEnsure = runEnsureStaffPerformanceTables().catch((error) => {
      performanceEnsure = null;
      throw error;
    });
  }
  await performanceEnsure;
}

async function runEnsureStaffPerformanceTables() {
  const prisma = getPrismaClient();
  if (!prisma) return;

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsIncentiveLedger\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`agentId\` INT NOT NULL,
      \`periodYm\` VARCHAR(7) NOT NULL,
      \`completionPct\` DOUBLE NULL,
      \`avgQuality\` DOUBLE NULL,
      \`suggestedAmountEgp\` INT NOT NULL DEFAULT 0,
      \`approvedAmountEgp\` INT NULL,
      \`status\` VARCHAR(24) NOT NULL DEFAULT 'proposed',
      \`note\` TEXT NULL,
      \`decidedByAgentId\` INT NULL,
      \`decidedAt\` DATETIME(3) NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`CsIncentiveLedger_agent_period\` (\`agentId\`, \`periodYm\`),
      INDEX \`CsIncentiveLedger_periodYm_idx\` (\`periodYm\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);

  for (const sql of [
    "ALTER TABLE `CsDailyReport` ADD COLUMN `taskStatusJson` TEXT NULL",
    "ALTER TABLE `CsDailyReport` ADD COLUMN `qualityScore` INT NULL",
    "ALTER TABLE `CsDailyReport` ADD COLUMN `qualityNote` TEXT NULL",
    "ALTER TABLE `CsDailyReport` ADD COLUMN `reviewedByAgentId` INT NULL",
    "ALTER TABLE `CsDailyReport` ADD COLUMN `reviewedAt` DATETIME(3) NULL",
  ]) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/Duplicate column|already exists|1060/i.test(message)) {
        console.warn("[cs] staff performance ensure:", message.slice(0, 200));
      }
    }
  }
}

export function currentPeriodYm(date = cairoTodayYmd()) {
  return date.slice(0, 7);
}

export type DutyBriefing = {
  date: string;
  primary: Array<{ catalogKey: string; name: string }>;
  backup: Array<{ catalogKey: string; name: string }>;
  href: string;
};

export async function getDutyBriefingForAgent(agentId: number, date = cairoTodayYmd()): Promise<DutyBriefing | null> {
  const tasks = await listAssignmentsDetailedForAgent(agentId);
  if (!tasks.length) return null;
  const primary = tasks
    .filter((row) => row.role === "primary")
    .map((row) => ({ catalogKey: row.key, name: row.name }));
  const backup = tasks
    .filter((row) => row.role === "backup")
    .map((row) => ({ catalogKey: row.key, name: row.name }));
  return {
    date: date.slice(0, 10),
    primary,
    backup,
    href: "/cs/daily-report",
  };
}

function peerKeyForDuty(duty: StaffDutiesRow) {
  const keys = duty.primary.map((task) => task.catalogKey).sort();
  if (keys.length) return `p:${keys.join(",")}`;
  if (duty.department) return `d:${duty.department}`;
  return "all";
}

export type DailyPerformanceRow = {
  agentId: number;
  agentName: string;
  department: string | null;
  hasReport: boolean;
  reportId: number | null;
  dayOrderCount: number;
  loadBand: DayLoadBand;
  loadLabel: string;
  effortUnits: number;
  effortSharePct: number | null;
  peerCount: number;
  effortScore: number | null;
  /** Alias for UI/API backward compat — same as effortScore. */
  completionPct: number | null;
  qualityScore: number | null;
  qualityNote: string | null;
  taskStatuses: Record<string, TaskStatusEntry>;
  doneToday: string;
  blockers: string;
};

export async function listDailyPerformanceBoard(reportDate = cairoTodayYmd()): Promise<{
  dayOrderCount: number;
  loadBand: DayLoadBand;
  loadLabel: string;
  rows: DailyPerformanceRow[];
}> {
  const { listDailyReports } = await import("@/lib/cs/daily-reports");
  const date = reportDate.slice(0, 10);
  const [duties, reports, dayOrderCount, confirmByAgent] = await Promise.all([
    listStaffDutiesBoard(),
    listDailyReports({ reportDate: date, limit: 500 }),
    countDayOrders(date),
    countConfirmationsByAgent(date),
  ]);
  const loadBand = classifyDayLoad(dayOrderCount);
  const loadLabel = dayLoadLabel(loadBand);
  const reportByAgent = new Map(reports.map((row) => [row.agentId, row]));

  const unitsByAgent = new Map<number, number>();
  for (const duty of duties) {
    const report = reportByAgent.get(duty.agentId);
    const statuses = parseTaskStatusJson(report?.taskStatusJson);
    const kpiValues = parseKpiJson(report?.kpiJson);
    const hasConfirmPrimary = duty.primary.some((task) => task.catalogKey.startsWith("confirm_"));
    const systemUnits = hasConfirmPrimary ? confirmByAgent.get(duty.agentId) || 0 : 0;
    const units = computeEffortUnits({
      primaryTasks: duty.primary,
      kpiValues,
      statuses,
      systemUnits,
    });
    unitsByAgent.set(duty.agentId, units);
  }

  const peersByKey = new Map<string, number[]>();
  for (const duty of duties) {
    const key = peerKeyForDuty(duty);
    const list = peersByKey.get(key) || [];
    list.push(duty.agentId);
    peersByKey.set(key, list);
  }

  const rows = duties.map((duty) => {
    const report = reportByAgent.get(duty.agentId);
    const statuses = parseTaskStatusJson(report?.taskStatusJson);
    const peers = peersByKey.get(peerKeyForDuty(duty)) || [duty.agentId];
    const peerCount = peers.length;
    const peerTotal = peers.reduce((sum, id) => sum + (unitsByAgent.get(id) || 0), 0);
    const effortUnits = unitsByAgent.get(duty.agentId) || 0;
    const effortSharePct =
      peerTotal > 0 ? Math.round((effortUnits / peerTotal) * 1000) / 10 : report ? 0 : null;
    const effortScore = computeDailyEffortScore({
      loadBand,
      hasReport: Boolean(report),
      effortSharePct,
      peerCount,
      qualityScore: report?.qualityScore ?? null,
    });
    return {
      agentId: duty.agentId,
      agentName: duty.agentName,
      department: duty.department,
      hasReport: Boolean(report),
      reportId: report?.id ?? null,
      dayOrderCount,
      loadBand,
      loadLabel,
      effortUnits,
      effortSharePct,
      peerCount,
      effortScore,
      completionPct: effortScore,
      qualityScore: report?.qualityScore ?? null,
      qualityNote: report?.qualityNote ?? null,
      taskStatuses: statuses,
      doneToday: report?.doneToday || "",
      blockers: report?.blockers || "",
    };
  });

  return { dayOrderCount, loadBand, loadLabel, rows };
}

export type MonthlyIncentiveRow = {
  agentId: number;
  agentName: string;
  department: string | null;
  periodYm: string;
  daysReported: number;
  peakDays: number;
  avgCompletionPct: number | null;
  avgQuality: number | null;
  suggestedAmountEgp: number;
  bandLabel: string;
  ledgerId: number | null;
  status: string;
  approvedAmountEgp: number | null;
  note: string | null;
};

export async function listMonthlyIncentiveBoard(periodYm: string): Promise<MonthlyIncentiveRow[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  await ensureStaffPerformanceTables();

  const ym = periodYm.slice(0, 7);
  const dateFrom = `${ym}-01`;
  const [y, m] = ym.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dateTo = `${ym}-${String(lastDay).padStart(2, "0")}`;

  const { listDailyReports } = await import("@/lib/cs/daily-reports");
  const { eachCairoYmdInclusive } = await import("@/lib/cs/order-window");
  const days = eachCairoYmdInclusive(dateFrom, dateTo);

  const [duties, reports, ledgerRows, ordersByDay] = await Promise.all([
    listStaffDutiesBoard(),
    listDailyReports({ dateFrom, dateTo, limit: 500 }),
    prisma.$queryRawUnsafe<
      Array<{
        id: number;
        agentId: number;
        suggestedAmountEgp: number;
        approvedAmountEgp: number | null;
        status: string;
        note: string | null;
      }>
    >(
      `SELECT \`id\`, \`agentId\`, \`suggestedAmountEgp\`, \`approvedAmountEgp\`, \`status\`, \`note\`
       FROM \`CsIncentiveLedger\` WHERE \`periodYm\` = ?`,
      ym,
    ),
    countOrdersByCairoDay(dateFrom, dateTo),
  ]);

  const loadByDay = new Map(
    days.map((day) => [day, classifyDayLoad(ordersByDay.get(day) || 0)] as const),
  );
  const ledgerByAgent = new Map(ledgerRows.map((row) => [row.agentId, row]));

  // Build per-day boards is heavy; approximate monthly from reports + day load + KPI peer share within each day group.
  const reportsByDay = new Map<string, typeof reports>();
  for (const report of reports) {
    const list = reportsByDay.get(report.reportDate) || [];
    list.push(report);
    reportsByDay.set(report.reportDate, list);
  }

  return duties.map((duty) => {
    const mine = reports.filter((row) => row.agentId === duty.agentId);
    let weightedScore = 0;
    let weightSum = 0;
    let peakDays = 0;
    const qualities: number[] = [];

    for (const report of mine) {
      const band = loadByDay.get(report.reportDate) || "normal";
      if (band === "peak" || band === "pressure") peakDays += 1;
      const w = dayLoadWeight(band);
      const dayReports = reportsByDay.get(report.reportDate) || [];
      const peerDuties = duties.filter((d) => peerKeyForDuty(d) === peerKeyForDuty(duty));
      const peerIds = new Set(peerDuties.map((d) => d.agentId));
      const peerReports = dayReports.filter((r) => peerIds.has(r.agentId));

      let peerTotal = 0;
      let myUnits = 0;
      for (const peer of peerDuties) {
        const peerReport = peerReports.find((r) => r.agentId === peer.agentId);
        const units = computeEffortUnits({
          primaryTasks: peer.primary,
          kpiValues: parseKpiJson(peerReport?.kpiJson),
          statuses: parseTaskStatusJson(peerReport?.taskStatusJson),
        });
        peerTotal += units;
        if (peer.agentId === duty.agentId) myUnits = units;
      }
      const effortSharePct = peerTotal > 0 ? (myUnits / peerTotal) * 100 : peerReportMissingShare(peerReports, duty.agentId);
      const score = computeDailyEffortScore({
        loadBand: band,
        hasReport: true,
        effortSharePct,
        peerCount: Math.max(1, peerDuties.length),
        qualityScore: report.qualityScore,
      });
      weightedScore += score * w;
      weightSum += w;
      if (report.qualityScore != null) qualities.push(Number(report.qualityScore));
    }

    // Missing report on peak/pressure days pulls the average down.
    for (const day of days) {
      const band = loadByDay.get(day) || "normal";
      if (band !== "peak" && band !== "pressure") continue;
      const filed = mine.some((r) => r.reportDate === day);
      if (filed) continue;
      const w = dayLoadWeight(band);
      weightedScore += 25 * w;
      weightSum += w;
      peakDays += 1;
    }

    const avgCompletionPct = weightSum > 0 ? Math.round((weightedScore / weightSum) * 10) / 10 : null;
    const avgQuality = qualities.length
      ? Math.round((qualities.reduce((a, b) => a + b, 0) / qualities.length) * 10) / 10
      : null;
    const suggestion = suggestIncentiveAmount({ completionPct: avgCompletionPct, avgQuality });
    const ledger = ledgerByAgent.get(duty.agentId);
    return {
      agentId: duty.agentId,
      agentName: duty.agentName,
      department: duty.department,
      periodYm: ym,
      daysReported: mine.length,
      peakDays,
      avgCompletionPct,
      avgQuality,
      suggestedAmountEgp: suggestion.amountEgp,
      bandLabel: suggestion.label,
      ledgerId: ledger?.id ?? null,
      status: ledger?.status || "proposed",
      approvedAmountEgp: ledger?.approvedAmountEgp ?? null,
      note: ledger?.note ?? null,
    };
  });
}

function peerReportMissingShare(peerReports: Array<{ agentId: number }>, agentId: number) {
  if (!peerReports.length) return 0;
  return peerReports.some((r) => r.agentId === agentId) ? 0 : 0;
}

export async function upsertIncentiveProposal(input: {
  agentId: number;
  periodYm: string;
  completionPct: number | null;
  avgQuality: number | null;
  suggestedAmountEgp: number;
  note?: string | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureStaffPerformanceTables();
  const periodYm = input.periodYm.slice(0, 7);
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`CsIncentiveLedger\`
        (\`agentId\`, \`periodYm\`, \`completionPct\`, \`avgQuality\`, \`suggestedAmountEgp\`, \`status\`, \`note\`, \`createdAt\`, \`updatedAt\`)
       VALUES (?, ?, ?, ?, ?, 'proposed', ?, NOW(3), NOW(3))
       ON DUPLICATE KEY UPDATE
         \`completionPct\` = VALUES(\`completionPct\`),
         \`avgQuality\` = VALUES(\`avgQuality\`),
         \`suggestedAmountEgp\` = VALUES(\`suggestedAmountEgp\`),
         \`note\` = COALESCE(VALUES(\`note\`), \`note\`),
         \`updatedAt\` = NOW(3)`,
      input.agentId,
      periodYm,
      input.completionPct,
      input.avgQuality,
      Math.round(input.suggestedAmountEgp),
      input.note || null,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] upsertIncentiveProposal:", message.slice(0, 200));
    return { ok: false as const, message: "تعذر حفظ المقترح." };
  }
  return { ok: true as const };
}

export async function decideIncentiveLedger(input: {
  agentId: number;
  periodYm: string;
  decidedByAgentId: number;
  status: "approved" | "rejected" | "adjusted";
  approvedAmountEgp?: number | null;
  note?: string | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureStaffPerformanceTables();
  const periodYm = input.periodYm.slice(0, 7);
  const status = input.status;
  const amount =
    input.approvedAmountEgp == null || status === "rejected"
      ? null
      : Math.round(Number(input.approvedAmountEgp));
  if (status !== "rejected" && (amount == null || !Number.isFinite(amount))) {
    return { ok: false as const, message: "حدد المبلغ المعتمد." };
  }
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`CsIncentiveLedger\`
        (\`agentId\`, \`periodYm\`, \`suggestedAmountEgp\`, \`approvedAmountEgp\`, \`status\`, \`note\`,
         \`decidedByAgentId\`, \`decidedAt\`, \`createdAt\`, \`updatedAt\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW(3), NOW(3), NOW(3))
       ON DUPLICATE KEY UPDATE
         \`approvedAmountEgp\` = VALUES(\`approvedAmountEgp\`),
         \`status\` = VALUES(\`status\`),
         \`note\` = VALUES(\`note\`),
         \`decidedByAgentId\` = VALUES(\`decidedByAgentId\`),
         \`decidedAt\` = NOW(3),
         \`updatedAt\` = NOW(3)`,
      input.agentId,
      periodYm,
      amount ?? 0,
      amount,
      status,
      input.note || null,
      input.decidedByAgentId,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] decideIncentiveLedger:", message.slice(0, 200));
    return { ok: false as const, message: "تعذر اعتماد الحافز." };
  }
  return { ok: true as const };
}
