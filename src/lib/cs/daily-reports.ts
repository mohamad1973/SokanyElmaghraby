import "server-only";

import { getPrismaClient } from "@/lib/db";
import { cairoTodayYmd } from "@/lib/cs/order-window";
import {
  computeCompletionPct,
  ensureStaffPerformanceTables,
  parseTaskStatusJson,
  type TaskStatusEntry,
} from "@/lib/cs/staff-performance";
import { listAssignmentsForAgent } from "@/lib/cs/task-catalog";

export type DailyReportRow = {
  id: number;
  agentId: number;
  agentName: string;
  reportDate: string;
  doneToday: string;
  planTomorrow: string;
  blockers: string;
  department: string | null;
  workLocation: string | null;
  kpiJson: string | null;
  taskStatusJson: string | null;
  qualityScore: number | null;
  qualityNote: string | null;
  reviewedByAgentId: number | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type DailyReportDbRow = {
  id: number;
  agentId: number;
  reportDate: string;
  doneToday: string;
  planTomorrow: string;
  blockers: string;
  department: string | null;
  workLocation: string | null;
  kpiJson: string | null;
  taskStatusJson: string | null;
  qualityScore: number | null;
  qualityNote: string | null;
  reviewedByAgentId: number | null;
  reviewedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  agentName: string;
};

let ensurePromise: Promise<void> | null = null;

export async function ensureDailyReportTables() {
  if (!ensurePromise) {
    ensurePromise = runEnsureDailyReportTables().catch((error) => {
      ensurePromise = null;
      throw error;
    });
  }
  await ensurePromise;
}

async function runEnsureDailyReportTables() {
  const prisma = getPrismaClient();
  if (!prisma) return;

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsDailyReport\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`agentId\` INT NOT NULL,
      \`reportDate\` VARCHAR(10) NOT NULL,
      \`doneToday\` TEXT NOT NULL,
      \`planTomorrow\` TEXT NOT NULL,
      \`blockers\` TEXT NOT NULL,
      \`department\` VARCHAR(64) NULL,
      \`workLocation\` VARCHAR(32) NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE INDEX \`CsDailyReport_agent_date_key\` (\`agentId\`, \`reportDate\`),
      INDEX \`CsDailyReport_reportDate_idx\` (\`reportDate\`),
      INDEX \`CsDailyReport_agentId_idx\` (\`agentId\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  for (const sql of [
    "ALTER TABLE `CsAgent` ADD COLUMN `department` VARCHAR(64) NULL",
    "ALTER TABLE `CsAgent` ADD COLUMN `workLocation` VARCHAR(32) NULL",
    "ALTER TABLE `CsDailyReport` ADD COLUMN `kpiJson` TEXT NULL",
  ]) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/Duplicate column|already exists|1060/i.test(message)) {
        console.warn("[cs] daily report agent column:", message.slice(0, 200));
      }
    }
  }

  await ensureStaffPerformanceTables();
}

function toIso(value: Date | string) {
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}

function mapDailyReportRow(row: DailyReportDbRow): DailyReportRow {
  return {
    id: row.id,
    agentId: row.agentId,
    agentName: row.agentName,
    reportDate: row.reportDate,
    doneToday: row.doneToday || "",
    planTomorrow: row.planTomorrow || "",
    blockers: row.blockers || "",
    department: row.department,
    workLocation: row.workLocation,
    kpiJson: row.kpiJson || null,
    taskStatusJson: row.taskStatusJson || null,
    qualityScore: row.qualityScore == null ? null : Number(row.qualityScore),
    qualityNote: row.qualityNote || null,
    reviewedByAgentId: row.reviewedByAgentId == null ? null : Number(row.reviewedByAgentId),
    reviewedAt: row.reviewedAt ? toIso(row.reviewedAt) : null,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

const DAILY_REPORT_SELECT = `SELECT r.\`id\`, r.\`agentId\`, r.\`reportDate\`, r.\`doneToday\`, r.\`planTomorrow\`, r.\`blockers\`,
            r.\`department\`, r.\`workLocation\`, r.\`kpiJson\`, r.\`taskStatusJson\`,
            r.\`qualityScore\`, r.\`qualityNote\`, r.\`reviewedByAgentId\`, r.\`reviewedAt\`,
            r.\`createdAt\`, r.\`updatedAt\`,
            COALESCE(a.\`name\`, CONCAT('#', r.\`agentId\`)) AS \`agentName\`
     FROM \`CsDailyReport\` r
     LEFT JOIN \`CsAgent\` a ON a.\`id\` = r.\`agentId\``;

function summarizeDoneToday(
  statuses: Record<string, TaskStatusEntry>,
  assignments: Array<{ key: string; name: string; role: string }>,
  fallback: string,
) {
  if (!assignments.length) return fallback;
  const lines = assignments.map((task) => {
    const status = statuses[task.key]?.status || "skipped";
    const label = status === "done" ? "تم" : status === "partial" ? "جزئي" : "لم يتم";
    const note = statuses[task.key]?.note;
    return `${task.role === "primary" ? "P" : "B"} · ${task.name}: ${label}${note ? ` — ${note}` : ""}`;
  });
  return lines.join("\n");
}

export async function getMyDailyReport(agentId: number, reportDate = cairoTodayYmd()) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  await ensureDailyReportTables();

  const rows = await prisma.$queryRawUnsafe<DailyReportDbRow[]>(
    `${DAILY_REPORT_SELECT}
     WHERE r.\`agentId\` = ? AND r.\`reportDate\` = ?
     LIMIT 1`,
    agentId,
    reportDate,
  );

  const row = rows[0];
  if (!row) return null;
  return mapDailyReportRow(row);
}

export async function upsertDailyReport(input: {
  agentId: number;
  reportDate?: string;
  doneToday: string;
  planTomorrow: string;
  blockers: string;
  department?: string | null;
  workLocation?: string | null;
  kpiValues?: Record<string, number> | null;
  taskStatuses?: Record<string, TaskStatusEntry> | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureDailyReportTables();

  const reportDate = (input.reportDate || cairoTodayYmd()).slice(0, 10);
  const planTomorrow = String(input.planTomorrow || "").trim();
  const blockers = String(input.blockers || "").trim() || "لا يوجد";
  const department = String(input.department || "").trim() || null;
  const workLocation = String(input.workLocation || "").trim() || null;
  const kpiClean: Record<string, number> = {};
  if (input.kpiValues && typeof input.kpiValues === "object") {
    for (const [key, value] of Object.entries(input.kpiValues)) {
      const n = Number(value);
      if (!key || !Number.isFinite(n) || n < 0) continue;
      kpiClean[key] = Math.round(n);
    }
  }
  const kpiJson = Object.keys(kpiClean).length ? JSON.stringify(kpiClean) : null;

  const assignments = await listAssignmentsForAgent(input.agentId);
  const statuses = input.taskStatuses ? parseTaskStatusJson(JSON.stringify(input.taskStatuses)) : {};
  const primaryMissing = assignments
    .filter((task) => task.role === "primary")
    .filter((task) => !statuses[task.key]?.status);
  if (primaryMissing.length) {
    return {
      ok: false as const,
      message: `حدّد حالة المهام الأساسية: ${primaryMissing.map((t) => t.name).join("، ")}`,
    };
  }

  let doneToday = String(input.doneToday || "").trim();
  if (assignments.length && Object.keys(statuses).length) {
    doneToday = summarizeDoneToday(statuses, assignments, doneToday);
  }

  if (doneToday.length < 3) {
    return { ok: false as const, message: "اكتب اللي اتعمل النهاردة أو حدّد حالات المهام." };
  }
  if (planTomorrow.length < 3) {
    return { ok: false as const, message: "اكتب خطة بكرة باختصار." };
  }

  const taskStatusJson = Object.keys(statuses).length ? JSON.stringify(statuses) : null;

  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`CsDailyReport\`
        (\`agentId\`, \`reportDate\`, \`doneToday\`, \`planTomorrow\`, \`blockers\`, \`department\`, \`workLocation\`,
         \`kpiJson\`, \`taskStatusJson\`, \`createdAt\`, \`updatedAt\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), NOW(3))
       ON DUPLICATE KEY UPDATE
         \`doneToday\` = VALUES(\`doneToday\`),
         \`planTomorrow\` = VALUES(\`planTomorrow\`),
         \`blockers\` = VALUES(\`blockers\`),
         \`department\` = VALUES(\`department\`),
         \`workLocation\` = VALUES(\`workLocation\`),
         \`kpiJson\` = VALUES(\`kpiJson\`),
         \`taskStatusJson\` = VALUES(\`taskStatusJson\`),
         \`updatedAt\` = NOW(3)`,
      input.agentId,
      reportDate,
      doneToday,
      planTomorrow,
      blockers,
      department,
      workLocation,
      kpiJson,
      taskStatusJson,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] upsert daily report:", message.slice(0, 200));
    return { ok: false as const, message: "تعذر حفظ التقرير." };
  }

  if (department || workLocation) {
    try {
      await prisma.$executeRawUnsafe(
        `UPDATE \`CsAgent\` SET
           \`department\` = COALESCE(?, \`department\`),
           \`workLocation\` = COALESCE(?, \`workLocation\`),
           \`updatedAt\` = NOW(3)
         WHERE \`id\` = ?`,
        department,
        workLocation,
        input.agentId,
      );
    } catch {
      // optional profile columns
    }
  }

  const saved = await getMyDailyReport(input.agentId, reportDate);
  return { ok: true as const, report: saved };
}

export async function reviewDailyReport(input: {
  reportId: number;
  reviewerAgentId: number;
  qualityScore: number;
  qualityNote?: string | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureDailyReportTables();

  const score = Math.round(Number(input.qualityScore));
  if (!Number.isFinite(score) || score < 1 || score > 5) {
    return { ok: false as const, message: "درجة الجودة من 1 إلى 5." };
  }
  const note = String(input.qualityNote || "").trim() || null;

  try {
    await prisma.$executeRawUnsafe(
      `UPDATE \`CsDailyReport\` SET
         \`qualityScore\` = ?,
         \`qualityNote\` = ?,
         \`reviewedByAgentId\` = ?,
         \`reviewedAt\` = NOW(3),
         \`updatedAt\` = NOW(3)
       WHERE \`id\` = ?`,
      score,
      note,
      input.reviewerAgentId,
      input.reportId,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] review daily report:", message.slice(0, 200));
    return { ok: false as const, message: "تعذر حفظ التقييم." };
  }

  const rows = await prisma.$queryRawUnsafe<DailyReportDbRow[]>(
    `${DAILY_REPORT_SELECT}
     WHERE r.\`id\` = ?
     LIMIT 1`,
    input.reportId,
  );
  const row = rows[0];
  if (!row) return { ok: false as const, message: "التقرير غير موجود." };
  return { ok: true as const, report: mapDailyReportRow(row) };
}

export async function listDailyReports(opts: {
  reportDate?: string;
  dateFrom?: string;
  dateTo?: string;
  agentId?: number;
  limit?: number;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return [] as DailyReportRow[];
  await ensureDailyReportTables();

  const limit = Math.min(Math.max(opts.limit || 200, 1), 500);
  const params: Array<string | number> = [];
  const where: string[] = ["1=1"];

  if (opts.agentId) {
    where.push("r.`agentId` = ?");
    params.push(opts.agentId);
  }
  if (opts.reportDate) {
    where.push("r.`reportDate` = ?");
    params.push(opts.reportDate.slice(0, 10));
  } else {
    if (opts.dateFrom) {
      where.push("r.`reportDate` >= ?");
      params.push(opts.dateFrom.slice(0, 10));
    }
    if (opts.dateTo) {
      where.push("r.`reportDate` <= ?");
      params.push(opts.dateTo.slice(0, 10));
    }
  }

  params.push(limit);

  const rows = await prisma.$queryRawUnsafe<DailyReportDbRow[]>(
    `${DAILY_REPORT_SELECT}
     WHERE ${where.join(" AND ")}
     ORDER BY r.\`reportDate\` DESC, a.\`name\` ASC
     LIMIT ?`,
    ...params,
  );

  return rows.map(mapDailyReportRow);
}

export async function getAgentProfileExtras(agentId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { department: null as string | null, workLocation: null as string | null };
  await ensureDailyReportTables();
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ department: string | null; workLocation: string | null }>>(
      `SELECT \`department\`, \`workLocation\` FROM \`CsAgent\` WHERE \`id\` = ? LIMIT 1`,
      agentId,
    );
    return {
      department: rows[0]?.department || null,
      workLocation: rows[0]?.workLocation || null,
    };
  } catch {
    return { department: null, workLocation: null };
  }
}

export function profileExtrasComplete(profile: {
  department?: string | null;
  workLocation?: string | null;
}) {
  return Boolean(String(profile.department || "").trim() && String(profile.workLocation || "").trim());
}

const SIMPLE_ROLES = new Set(["staff", "agent", "home_confirm"]);

function roleFromDepartment(department: string) {
  const value = department.trim();
  if (value === "خدمة عملاء") return "agent" as const;
  if (value === "مودريشن") return "home_confirm" as const;
  return "staff" as const;
}

export async function updateAgentProfileExtras(input: {
  agentId: number;
  department: string;
  workLocation: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureDailyReportTables();

  const department = String(input.department || "").trim();
  const workLocation = String(input.workLocation || "").trim();
  if (!department) return { ok: false as const, message: "اختر القسم." };
  if (!workLocation) return { ok: false as const, message: "اختر مكان العمل." };

  try {
    await prisma.$executeRawUnsafe(
      `UPDATE \`CsAgent\` SET \`department\` = ?, \`workLocation\` = ?, \`updatedAt\` = NOW(3) WHERE \`id\` = ?`,
      department,
      workLocation,
      input.agentId,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] updateAgentProfileExtras:", message.slice(0, 200));
    return { ok: false as const, message: "تعذر حفظ البيانات." };
  }

  // Soft role sync only for simple operational accounts (no admin/supervisor/etc).
  try {
    const { getCsAgentById, csFlagsFromRoles, parseCsRoles } = await import("@/lib/cs/agents");
    const agent = await getCsAgentById(input.agentId);
    if (agent) {
      const roles = parseCsRoles(
        agent as { role?: string; roles?: string | string[] | null; isSupervisor?: boolean; username?: string },
      );
      const onlySimple = roles.length > 0 && roles.every((role) => SIMPLE_ROLES.has(role));
      // Never remap home_confirm accounts via department — that hid the home dialer sheet.
      const isHomeConfirmAccount = roles.includes("home_confirm");
      if (onlySimple && !isHomeConfirmAccount) {
        const nextRole = roleFromDepartment(department);
        const flags = csFlagsFromRoles([nextRole]);
        await prisma.$executeRawUnsafe(
          `UPDATE \`CsAgent\` SET \`role\` = ?, \`roles\` = ?, \`isSupervisor\` = ?, \`updatedAt\` = NOW(3) WHERE \`id\` = ?`,
          flags.role,
          flags.roles.join(","),
          flags.isSupervisor,
          input.agentId,
        );
      }
    }
  } catch {
    // keep department/location even if role sync fails
  }

  return {
    ok: true as const,
    profile: { department, workLocation },
  };
}

export function completionFromReport(
  assignments: Array<{ catalogKey: string; role: "primary" | "backup"; weight: number }>,
  report: Pick<DailyReportRow, "taskStatusJson"> | null | undefined,
) {
  return computeCompletionPct(assignments, parseTaskStatusJson(report?.taskStatusJson));
}
