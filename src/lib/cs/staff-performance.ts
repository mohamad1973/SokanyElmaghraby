import "server-only";

import { cairoTodayYmd } from "@/lib/cs/order-window";
import {
  listMatrixAgents,
  listMatrixAssignments,
  listTaskCatalog,
  type AssignmentRole,
  type TaskCatalogItem,
} from "@/lib/cs/task-catalog";
import { getPrismaClient } from "@/lib/db";

export type TaskStatusValue = "done" | "partial" | "skipped";

export type TaskStatusEntry = {
  status: TaskStatusValue;
  note?: string;
};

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

export function computeCompletionPct(
  assignments: Array<{ catalogKey: string; role: AssignmentRole; weight: number }>,
  statuses: Record<string, TaskStatusEntry>,
) {
  const primary = assignments.filter((row) => row.role === "primary");
  const pool = primary.length ? primary : assignments;
  if (!pool.length) return null;
  let earned = 0;
  let total = 0;
  for (const row of pool) {
    const w = Math.max(1, row.weight || 1);
    total += w;
    earned += w * statusScore(statuses[row.catalogKey]?.status);
  }
  if (!total) return null;
  return Math.round((earned / total) * 1000) / 10;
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
  maxQualityExclusive?: number;
  amountEgp: number;
};

/** Default fixed EGP bands — admin can override later via settings table if needed. */
export const DEFAULT_INCENTIVE_BANDS: IncentiveBand[] = [
  { id: "excellent", label: "ممتاز", minCompletion: 90, minQuality: 4, amountEgp: 500 },
  { id: "good", label: "جيد", minCompletion: 70, minQuality: 3, amountEgp: 200 },
  { id: "fair", label: "مقبول", minCompletion: 50, minQuality: 1, amountEgp: 0 },
  { id: "weak", label: "ضعيف", minCompletion: 0, minQuality: 0, amountEgp: -200 },
];

export function suggestIncentiveAmount(input: {
  completionPct: number | null;
  avgQuality: number | null;
}) {
  const completion = input.completionPct == null ? 0 : Number(input.completionPct);
  const quality = input.avgQuality == null ? 0 : Number(input.avgQuality);
  if (completion < 50 || quality <= 2) {
    return { bandId: "weak", amountEgp: -200, label: "ضعيف — خصم مقترح" };
  }
  for (const band of DEFAULT_INCENTIVE_BANDS) {
    if (band.amountEgp < 0) continue;
    if (completion >= band.minCompletion && quality >= band.minQuality) {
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
  primary: Array<{ catalogKey: string; name: string; expectedMinutes: number }>;
  backup: Array<{ catalogKey: string; name: string; expectedMinutes: number }>;
  href: string;
};

export async function getDutyBriefingForAgent(agentId: number, date = cairoTodayYmd()): Promise<DutyBriefing | null> {
  const tasks = await listAssignmentsDetailedForAgent(agentId);
  if (!tasks.length) return null;
  const primary = tasks
    .filter((row) => row.role === "primary")
    .map((row) => ({
      catalogKey: row.key,
      name: row.name,
      expectedMinutes: row.expectedMinutes,
    }));
  const backup = tasks
    .filter((row) => row.role === "backup")
    .map((row) => ({
      catalogKey: row.key,
      name: row.name,
      expectedMinutes: row.expectedMinutes,
    }));
  return {
    date: date.slice(0, 10),
    primary,
    backup,
    href: "/cs/daily-report",
  };
}

export type DailyPerformanceRow = {
  agentId: number;
  agentName: string;
  department: string | null;
  hasReport: boolean;
  reportId: number | null;
  completionPct: number | null;
  qualityScore: number | null;
  qualityNote: string | null;
  taskStatuses: Record<string, TaskStatusEntry>;
  doneToday: string;
  blockers: string;
};

export async function listDailyPerformanceBoard(reportDate = cairoTodayYmd()): Promise<DailyPerformanceRow[]> {
  const { listDailyReports } = await import("@/lib/cs/daily-reports");
  const [duties, reports] = await Promise.all([
    listStaffDutiesBoard(),
    listDailyReports({ reportDate: reportDate.slice(0, 10), limit: 500 }),
  ]);
  const reportByAgent = new Map(reports.map((row) => [row.agentId, row]));

  return duties.map((duty) => {
    const report = reportByAgent.get(duty.agentId);
    const assignments = [...duty.primary, ...duty.backup].map((task) => ({
      catalogKey: task.catalogKey,
      role: task.role,
      weight: task.weight,
    }));
    const statuses = parseTaskStatusJson(report?.taskStatusJson);
    return {
      agentId: duty.agentId,
      agentName: duty.agentName,
      department: duty.department,
      hasReport: Boolean(report),
      reportId: report?.id ?? null,
      completionPct: report ? computeCompletionPct(assignments, statuses) : null,
      qualityScore: report?.qualityScore ?? null,
      qualityNote: report?.qualityNote ?? null,
      taskStatuses: statuses,
      doneToday: report?.doneToday || "",
      blockers: report?.blockers || "",
    };
  });
}

export type MonthlyIncentiveRow = {
  agentId: number;
  agentName: string;
  department: string | null;
  periodYm: string;
  daysReported: number;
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
  const [duties, reports, ledgerRows] = await Promise.all([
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
  ]);

  const ledgerByAgent = new Map(ledgerRows.map((row) => [row.agentId, row]));
  const assignmentByAgent = new Map(
    duties.map((duty) => [
      duty.agentId,
      [...duty.primary, ...duty.backup].map((task) => ({
        catalogKey: task.catalogKey,
        role: task.role,
        weight: task.weight,
      })),
    ]),
  );

  return duties.map((duty) => {
    const mine = reports.filter((row) => row.agentId === duty.agentId);
    const assignments = assignmentByAgent.get(duty.agentId) || [];
    const completions: number[] = [];
    const qualities: number[] = [];
    for (const report of mine) {
      const pct = computeCompletionPct(assignments, parseTaskStatusJson(report.taskStatusJson));
      if (pct != null) completions.push(pct);
      if (report.qualityScore != null) qualities.push(Number(report.qualityScore));
    }
    const avgCompletionPct = completions.length
      ? Math.round((completions.reduce((a, b) => a + b, 0) / completions.length) * 10) / 10
      : null;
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
