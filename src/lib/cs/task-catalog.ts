import "server-only";

import { getPrismaClient } from "@/lib/db";

export type TaskStage = {
  id: number;
  key: string;
  label: string;
};

export type TaskCatalogItem = {
  key: string;
  stageId: number;
  sortOrder: number;
  name: string;
  kpiKey: string;
  kpiLabel: string;
  expectedMinutes: number;
  weight: number;
};

export const DEFAULT_TASK_MINUTES = 30;
export const DEFAULT_TASK_WEIGHT = 1;

export type AssignmentRole = "primary" | "backup";

export type MatrixAssignment = {
  agentId: number;
  catalogKey: string;
  role: AssignmentRole;
};

type TaskCatalogSeed = Omit<TaskCatalogItem, "expectedMinutes" | "weight">;

export const TASK_STAGES: TaskStage[] = [
  { id: 0, key: "ops", label: "0 — قيادة التشغيل" },
  { id: 1, key: "sales", label: "1 — استقبال المبيعات" },
  { id: 2, key: "confirm", label: "2 — تأكيد الأوردر" },
  { id: 3, key: "invoice", label: "3 — مراجعة وفواتير" },
  { id: 4, key: "stock", label: "4 — حركة مخزون ERP" },
  { id: 5, key: "pack", label: "5 — تغليف وبوالص" },
  { id: 6, key: "ship", label: "6 — شحن وتسليم" },
  { id: 7, key: "after", label: "7 — بعد البيع والصيانة" },
  { id: 8, key: "finance", label: "8 — مالية وتسويات" },
];

/** Canonical catalog derived from registered employee duties, ordered end-to-end. */
export const TASK_CATALOG: TaskCatalogSeed[] = [
  { key: "ops_dispatch", stageId: 0, sortOrder: 1, name: "توزيع الحمل اليومي وتغطية الغياب", kpiKey: "ops_coverage", kpiLabel: "تغطيات غياب" },
  { key: "ops_sla", stageId: 0, sortOrder: 2, name: "متابعة SLA (تأكيد→فاتورة→بوليصة→تسليم)", kpiKey: "ops_sla_issues", kpiLabel: "اختناقات مُغلقة" },
  { key: "ops_escalate", stageId: 0, sortOrder: 3, name: "تصعيد الاستثناءات ومراجعة تقرير اليوم", kpiKey: "ops_escalations", kpiLabel: "تصعيدات محلولة" },

  { key: "sales_whatsapp", stageId: 1, sortOrder: 1, name: "واتساب مبيعات / هوت لاين", kpiKey: "sales_chats", kpiLabel: "محادثات/مكالمات" },
  { key: "sales_register", stageId: 1, sortOrder: 2, name: "تسجيل أوردرات على السايت", kpiKey: "sales_orders", kpiLabel: "أوردرات مُسجلة" },
  { key: "sales_upsell", stageId: 1, sortOrder: 3, name: "إضافة منتجات / استفسارات مبيعات", kpiKey: "sales_adds", kpiLabel: "إضافات/استفسارات" },

  { key: "confirm_orders", stageId: 2, sortOrder: 1, name: "تأكيد الأوردرات مع العملاء", kpiKey: "confirm_done", kpiLabel: "أوردرات مؤكدة" },
  { key: "confirm_accept", stageId: 2, sortOrder: 2, name: "Accept / Waiting / Reject", kpiKey: "confirm_accept", kpiLabel: "Accept" },
  { key: "confirm_deposit", stageId: 2, sortOrder: 3, name: "متابعة ديبوزيت وفوري", kpiKey: "confirm_deposit", kpiLabel: "ديبوزيت/فوري" },
  { key: "confirm_swap", stageId: 2, sortOrder: 4, name: "تبديل منتجات غير متوفرة", kpiKey: "confirm_swap", kpiLabel: "تبديلات" },
  { key: "confirm_late", stageId: 2, sortOrder: 5, name: "متابعة الأوردرات المتأخرة", kpiKey: "confirm_late", kpiLabel: "متأخر متابع" },
  { key: "confirm_moderator", stageId: 2, sortOrder: 6, name: "متابعة جروب CS ↔ مودريتور", kpiKey: "confirm_mod", kpiLabel: "حالات مودريتور" },

  { key: "inv_sheet", stageId: 3, sortOrder: 1, name: "سحب ومراجعة شيت الأوردرات", kpiKey: "inv_sheets", kpiLabel: "شيتات راجعة" },
  { key: "inv_abbas", stageId: 3, sortOrder: 2, name: "فواتير سيد عباس + إدخال على الأبلكيشن", kpiKey: "inv_abbas", kpiLabel: "فواتير عباس" },
  { key: "inv_site", stageId: 3, sortOrder: 3, name: "فواتير السايت على Tooliano CS", kpiKey: "inv_site", kpiLabel: "فواتير سايت" },
  { key: "inv_couriers", stageId: 3, sortOrder: 4, name: "فواتير مؤمن / عيد / تميمة", kpiKey: "inv_couriers", kpiLabel: "فواتير مناديب" },
  { key: "inv_shortage", stageId: 3, sortOrder: 5, name: "شيت النواقص والعمل عليها", kpiKey: "inv_shortage", kpiLabel: "نواقص مُغلقة" },
  { key: "inv_catalog", stageId: 3, sortOrder: 6, name: "ظهور منتجات/صور على السايت", kpiKey: "inv_catalog", kpiLabel: "منتجات/صور" },
  { key: "inv_dupes", stageId: 3, sortOrder: 7, name: "منع تكرار الأوردر بعد cancel/reject", kpiKey: "inv_dupes", kpiLabel: "تكرارات معالجة" },

  { key: "erp_issue", stageId: 4, sortOrder: 1, name: "أذون الصرف على ERP", kpiKey: "erp_issue", kpiLabel: "أذون صرف" },
  { key: "erp_stock_check", stageId: 4, sortOrder: 2, name: "مراجعة أوامر بدون حركة مخزن", kpiKey: "erp_pending", kpiLabel: "أوامر راجعة" },
  { key: "erp_returns", stageId: 4, sortOrder: 3, name: "مرتجعات/استبدالات على السيستم", kpiKey: "erp_returns", kpiLabel: "مرتجعات سيستم" },

  { key: "pack_waybill", stageId: 5, sortOrder: 1, name: "طباعة البوالص", kpiKey: "pack_waybill", kpiLabel: "بوالص مطبوعة" },
  { key: "pack_rana", stageId: 5, sortOrder: 2, name: "إنشاء/طباعة بوالص رنا", kpiKey: "pack_rana", kpiLabel: "بوالص رنا" },
  { key: "pack_prep", stageId: 5, sortOrder: 3, name: "التغليف وتجهيز الطرود", kpiKey: "pack_prep", kpiLabel: "طرود مُجهّزة" },

  { key: "ship_wh", stageId: 6, sortOrder: 1, name: "إدارة المخزن واستلام التحويلات", kpiKey: "ship_wh", kpiLabel: "تحويلات مستلمة" },
  { key: "ship_handoff", stageId: 6, sortOrder: 2, name: "تسليم لشركة الشحن / المناديب", kpiKey: "ship_handoff", kpiLabel: "مُسلَّم للشحن" },
  { key: "ship_bosta", stageId: 6, sortOrder: 3, name: "متابعة بوسطه (يومي/أسبوعي/مشاكل)", kpiKey: "ship_bosta", kpiLabel: "مشاكل بوسطه مغلقة" },

  { key: "after_problems", stageId: 7, sortOrder: 1, name: "مشاكل ما بعد البيع + واتساب المشاكل", kpiKey: "after_tickets", kpiLabel: "تذاكر مغلقة" },
  { key: "after_maint", stageId: 7, sortOrder: 2, name: "تحويل للصيانة + استرداد بعد القرار", kpiKey: "after_maint", kpiLabel: "محوّل/مسترد" },
  { key: "after_physical", stageId: 7, sortOrder: 3, name: "سلسلة المرتجع الفعلي ↔ صيانة ↔ فرز2/هالك", kpiKey: "after_physical", kpiLabel: "مرتجعات فيزيائية" },
  { key: "after_exchange", stageId: 7, sortOrder: 4, name: "استبدالات/استرجاعات للعملاء", kpiKey: "after_exchange", kpiLabel: "استبدالات" },

  { key: "fin_moves", stageId: 8, sortOrder: 1, name: "الحركة المالية اليومية", kpiKey: "fin_moves", kpiLabel: "حركات مُسجلة" },
  { key: "fin_ledger", stageId: 8, sortOrder: 2, name: "مراجعة كشف حساب العميل", kpiKey: "fin_ledger", kpiLabel: "كشوف راجعة" },
  { key: "fin_tax", stageId: 8, sortOrder: 3, name: "إيصال ضريبي", kpiKey: "fin_tax", kpiLabel: "إيصالات" },
  { key: "fin_refund", stageId: 8, sortOrder: 4, name: "تحويلات فلوس للعملاء", kpiKey: "fin_refund", kpiLabel: "تحويلات" },
];

function withTaskDefaults(
  item: TaskCatalogSeed & Partial<Pick<TaskCatalogItem, "expectedMinutes" | "weight">>,
): TaskCatalogItem {
  return {
    ...item,
    expectedMinutes: Math.max(1, Number(item.expectedMinutes) || DEFAULT_TASK_MINUTES),
    weight: Math.max(1, Number(item.weight) || DEFAULT_TASK_WEIGHT),
  };
}

const catalogByKey = new Map(TASK_CATALOG.map((item) => [item.key, withTaskDefaults(item)]));
const stageById = new Map(TASK_STAGES.map((stage) => [stage.id, stage]));

export function getCatalogItem(key: string) {
  return catalogByKey.get(key) || null;
}

let ensurePromise: Promise<void> | null = null;

export async function ensureTaskMatrixTables() {
  if (!ensurePromise) {
    ensurePromise = runEnsureTaskMatrixTables().catch((error) => {
      ensurePromise = null;
      throw error;
    });
  }
  await ensurePromise;
}

async function runEnsureTaskMatrixTables() {
  const prisma = getPrismaClient();
  if (!prisma) return;

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsTaskStage\` (
      \`stageId\` INT NOT NULL,
      \`stageKey\` VARCHAR(32) NOT NULL,
      \`label\` VARCHAR(255) NOT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`stageId\`),
      UNIQUE KEY \`CsTaskStage_stageKey_key\` (\`stageKey\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsTaskCatalog\` (
      \`catalogKey\` VARCHAR(64) NOT NULL,
      \`stageId\` INT NOT NULL DEFAULT 0,
      \`sortOrder\` INT NOT NULL DEFAULT 1,
      \`name\` VARCHAR(255) NOT NULL,
      \`kpiKey\` VARCHAR(64) NOT NULL,
      \`kpiLabel\` VARCHAR(128) NOT NULL,
      \`active\` TINYINT(1) NOT NULL DEFAULT 1,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`catalogKey\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsEmployeeTask\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`agentId\` INT NOT NULL,
      \`sortOrder\` INT NOT NULL DEFAULT 1,
      \`taskType\` VARCHAR(16) NOT NULL DEFAULT 'primary',
      \`taskName\` VARCHAR(255) NOT NULL,
      \`frequency\` VARCHAR(32) NOT NULL DEFAULT 'يومي',
      \`approxDailyCount\` VARCHAR(64) NOT NULL DEFAULT '',
      \`approxTime\` VARCHAR(64) NOT NULL DEFAULT '',
      \`toolUsed\` VARCHAR(128) NOT NULL DEFAULT '',
      \`qualityCheck\` TEXT NULL,
      \`skillLevel\` VARCHAR(32) NOT NULL DEFAULT '',
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`id\`),
      INDEX \`CsEmployeeTask_agentId_idx\` (\`agentId\`),
      INDEX \`CsEmployeeTask_taskType_idx\` (\`taskType\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  for (const sql of [
    "ALTER TABLE `CsDailyReport` ADD COLUMN `kpiJson` TEXT NULL",
    "ALTER TABLE `CsEmployeeTask` ADD UNIQUE INDEX `CsEmployeeTask_agent_task_key` (`agentId`, `taskName`(191))",
    "ALTER TABLE `CsTaskCatalog` ADD COLUMN `expectedMinutes` INT NOT NULL DEFAULT 30",
    "ALTER TABLE `CsTaskCatalog` ADD COLUMN `weight` INT NOT NULL DEFAULT 1",
  ]) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/Duplicate column|already exists|1060|1061/i.test(message)) {
        console.warn("[cs] task matrix ensure:", message.slice(0, 200));
      }
    }
  }

  for (const stage of TASK_STAGES) {
    try {
      await prisma.$executeRawUnsafe(
        `INSERT INTO \`CsTaskStage\`
          (\`stageId\`, \`stageKey\`, \`label\`, \`createdAt\`, \`updatedAt\`)
         VALUES (?, ?, ?, NOW(3), NOW(3))
         ON DUPLICATE KEY UPDATE
           \`stageKey\` = VALUES(\`stageKey\`),
           \`updatedAt\` = NOW(3)`,
        stage.id,
        stage.key,
        stage.label,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn("[cs] seed task stages:", message.slice(0, 200));
    }
  }

  for (const item of TASK_CATALOG) {
    try {
      await prisma.$executeRawUnsafe(
        `INSERT INTO \`CsTaskCatalog\`
          (\`catalogKey\`, \`stageId\`, \`sortOrder\`, \`name\`, \`kpiKey\`, \`kpiLabel\`, \`active\`, \`createdAt\`, \`updatedAt\`)
         VALUES (?, ?, ?, ?, ?, ?, 1, NOW(3), NOW(3))
         ON DUPLICATE KEY UPDATE
           \`stageId\` = VALUES(\`stageId\`),
           \`sortOrder\` = VALUES(\`sortOrder\`),
           \`kpiKey\` = VALUES(\`kpiKey\`),
           \`kpiLabel\` = VALUES(\`kpiLabel\`),
           \`updatedAt\` = NOW(3)`,
        item.key,
        item.stageId,
        item.sortOrder,
        item.name,
        item.kpiKey,
        item.kpiLabel,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn("[cs] seed task catalog:", message.slice(0, 200));
    }
  }
}

export async function listTaskStages(): Promise<TaskStage[]> {
  const prisma = getPrismaClient();
  if (!prisma) return TASK_STAGES.map((stage) => ({ ...stage }));
  await ensureTaskMatrixTables();

  const rows = await prisma.$queryRawUnsafe<
    Array<{ stageId: number; stageKey: string; label: string }>
  >(
    `SELECT \`stageId\`, \`stageKey\`, \`label\`
     FROM \`CsTaskStage\`
     ORDER BY \`stageId\` ASC`,
  );

  if (!rows.length) return TASK_STAGES.map((stage) => ({ ...stage }));

  return rows.map((row) => {
    const fallback = stageById.get(Number(row.stageId));
    return {
      id: Number(row.stageId),
      key: String(row.stageKey || fallback?.key || `stage_${row.stageId}`),
      label: String(row.label || fallback?.label || `مرحلة ${row.stageId}`).trim() || `مرحلة ${row.stageId}`,
    };
  });
}

export async function renameTaskStage(stageId: number, label: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };

  const id = Number(stageId);
  const nextLabel = String(label || "").trim();
  if (!Number.isFinite(id) || !stageById.has(id)) {
    return { ok: false as const, message: "المرحلة غير موجودة." };
  }
  if (nextLabel.length < 2) {
    return { ok: false as const, message: "عنوان المرحلة قصير." };
  }
  if (nextLabel.length > 255) {
    return { ok: false as const, message: "عنوان المرحلة طويل جدًا." };
  }

  await ensureTaskMatrixTables();
  try {
    await prisma.$executeRawUnsafe(
      `UPDATE \`CsTaskStage\`
       SET \`label\` = ?, \`updatedAt\` = NOW(3)
       WHERE \`stageId\` = ?`,
      nextLabel,
      id,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] renameTaskStage:", message.slice(0, 240));
    return { ok: false as const, message: "تعذر حفظ عنوان المرحلة." };
  }

  return { ok: true as const, stageId: id, label: nextLabel };
}

export async function listTaskCatalog(): Promise<TaskCatalogItem[]> {
  const prisma = getPrismaClient();
  if (!prisma) return TASK_CATALOG.map((item) => withTaskDefaults(item));
  await ensureTaskMatrixTables();

  const rows = await prisma.$queryRawUnsafe<
    Array<{
      catalogKey: string;
      stageId: number;
      sortOrder: number;
      name: string;
      kpiKey: string;
      kpiLabel: string;
      expectedMinutes: number | null;
      weight: number | null;
    }>
  >(
    `SELECT \`catalogKey\`, \`stageId\`, \`sortOrder\`, \`name\`, \`kpiKey\`, \`kpiLabel\`,
            \`expectedMinutes\`, \`weight\`
     FROM \`CsTaskCatalog\`
     WHERE \`active\` = 1
     ORDER BY \`stageId\` ASC, \`sortOrder\` ASC, \`catalogKey\` ASC`,
  );

  if (!rows.length) return TASK_CATALOG.map((item) => withTaskDefaults(item));

  return rows.map((row) => {
    const fallback = catalogByKey.get(row.catalogKey);
    return withTaskDefaults({
      key: row.catalogKey,
      stageId: Number(row.stageId),
      sortOrder: Number(row.sortOrder),
      name: String(row.name || fallback?.name || row.catalogKey).trim() || row.catalogKey,
      kpiKey: String(row.kpiKey || fallback?.kpiKey || ""),
      kpiLabel: String(row.kpiLabel || fallback?.kpiLabel || ""),
      expectedMinutes: Number(row.expectedMinutes) || fallback?.expectedMinutes || DEFAULT_TASK_MINUTES,
      weight: Number(row.weight) || fallback?.weight || DEFAULT_TASK_WEIGHT,
    });
  });
}

export async function renameTaskCatalogItem(catalogKey: string, name: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };

  const key = String(catalogKey || "").trim();
  const nextName = String(name || "").trim();
  if (!key) {
    return { ok: false as const, message: "المهمة غير موجودة." };
  }
  if (nextName.length < 2) {
    return { ok: false as const, message: "المسمّى الوظيفي قصير." };
  }
  if (nextName.length > 255) {
    return { ok: false as const, message: "المسمّى الوظيفي طويل جدًا." };
  }

  await ensureTaskMatrixTables();
  try {
    const existing = await prisma.$queryRawUnsafe<Array<{ catalogKey: string }>>(
      `SELECT \`catalogKey\` FROM \`CsTaskCatalog\` WHERE \`catalogKey\` = ? AND \`active\` = 1 LIMIT 1`,
      key,
    );
    if (!existing.length) {
      return { ok: false as const, message: "المهمة غير موجودة." };
    }
    await prisma.$executeRawUnsafe(
      `UPDATE \`CsTaskCatalog\`
       SET \`name\` = ?, \`updatedAt\` = NOW(3)
       WHERE \`catalogKey\` = ? AND \`active\` = 1`,
      nextName,
      key,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] renameTaskCatalogItem:", message.slice(0, 240));
    return { ok: false as const, message: "تعذر حفظ المسمّى." };
  }

  return { ok: true as const, catalogKey: key, name: nextName };
}

export async function addTaskCatalogItem(stageId: number, name?: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };

  const id = Number(stageId);
  if (!Number.isFinite(id) || !stageById.has(id)) {
    return { ok: false as const, message: "المرحلة غير موجودة." };
  }

  const nextName = String(name || "مهمة جديدة").trim() || "مهمة جديدة";
  if (nextName.length < 2) {
    return { ok: false as const, message: "المسمّى الوظيفي قصير." };
  }
  if (nextName.length > 255) {
    return { ok: false as const, message: "المسمّى الوظيفي طويل جدًا." };
  }

  await ensureTaskMatrixTables();

  const maxRows = await prisma.$queryRawUnsafe<Array<{ maxSort: number | null }>>(
    `SELECT MAX(\`sortOrder\`) AS \`maxSort\`
     FROM \`CsTaskCatalog\`
     WHERE \`stageId\` = ? AND \`active\` = 1`,
    id,
  );
  const sortOrder = Number(maxRows[0]?.maxSort || 0) + 1;
  const catalogKey = `custom_${id}_${Date.now().toString(36)}`.slice(0, 64);
  const kpiKey = `kpi_${catalogKey}`.slice(0, 64);
  const kpiLabel = nextName.slice(0, 128);

  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`CsTaskCatalog\`
        (\`catalogKey\`, \`stageId\`, \`sortOrder\`, \`name\`, \`kpiKey\`, \`kpiLabel\`, \`expectedMinutes\`, \`weight\`, \`active\`, \`createdAt\`, \`updatedAt\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NOW(3), NOW(3))`,
      catalogKey,
      id,
      sortOrder,
      nextName,
      kpiKey,
      kpiLabel,
      DEFAULT_TASK_MINUTES,
      DEFAULT_TASK_WEIGHT,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] addTaskCatalogItem:", message.slice(0, 240));
    return { ok: false as const, message: "تعذر إضافة المهمة." };
  }

  return {
    ok: true as const,
    item: withTaskDefaults({
      key: catalogKey,
      stageId: id,
      sortOrder,
      name: nextName,
      kpiKey,
      kpiLabel,
      expectedMinutes: DEFAULT_TASK_MINUTES,
      weight: DEFAULT_TASK_WEIGHT,
    }),
  };
}

export async function updateTaskCatalogMeta(
  catalogKey: string,
  input: { expectedMinutes?: number; weight?: number },
) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };

  const key = String(catalogKey || "").trim();
  if (!key) return { ok: false as const, message: "المهمة غير موجودة." };

  const minutes =
    input.expectedMinutes != null ? Math.round(Number(input.expectedMinutes)) : null;
  const weight = input.weight != null ? Math.round(Number(input.weight)) : null;
  if (minutes != null && (!Number.isFinite(minutes) || minutes < 1 || minutes > 24 * 60)) {
    return { ok: false as const, message: "الوقت المتوقع غير صالح (بالدقائق)." };
  }
  if (weight != null && (!Number.isFinite(weight) || weight < 1 || weight > 100)) {
    return { ok: false as const, message: "الوزن غير صالح (1–100)." };
  }
  if (minutes == null && weight == null) {
    return { ok: false as const, message: "لا يوجد تعديل." };
  }

  await ensureTaskMatrixTables();
  try {
    const existing = await prisma.$queryRawUnsafe<Array<{ catalogKey: string }>>(
      `SELECT \`catalogKey\` FROM \`CsTaskCatalog\` WHERE \`catalogKey\` = ? AND \`active\` = 1 LIMIT 1`,
      key,
    );
    if (!existing.length) return { ok: false as const, message: "المهمة غير موجودة." };

    if (minutes != null && weight != null) {
      await prisma.$executeRawUnsafe(
        `UPDATE \`CsTaskCatalog\` SET \`expectedMinutes\` = ?, \`weight\` = ?, \`updatedAt\` = NOW(3) WHERE \`catalogKey\` = ?`,
        minutes,
        weight,
        key,
      );
    } else if (minutes != null) {
      await prisma.$executeRawUnsafe(
        `UPDATE \`CsTaskCatalog\` SET \`expectedMinutes\` = ?, \`updatedAt\` = NOW(3) WHERE \`catalogKey\` = ?`,
        minutes,
        key,
      );
    } else if (weight != null) {
      await prisma.$executeRawUnsafe(
        `UPDATE \`CsTaskCatalog\` SET \`weight\` = ?, \`updatedAt\` = NOW(3) WHERE \`catalogKey\` = ?`,
        weight,
        key,
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] updateTaskCatalogMeta:", message.slice(0, 240));
    return { ok: false as const, message: "تعذر حفظ الوقت/الوزن." };
  }

  return { ok: true as const, catalogKey: key, expectedMinutes: minutes, weight };
}

export async function deactivateTaskCatalogItem(catalogKey: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };

  const key = String(catalogKey || "").trim();
  if (!key) return { ok: false as const, message: "المهمة غير موجودة." };

  await ensureTaskMatrixTables();
  try {
    const existing = await prisma.$queryRawUnsafe<Array<{ catalogKey: string }>>(
      `SELECT \`catalogKey\` FROM \`CsTaskCatalog\` WHERE \`catalogKey\` = ? AND \`active\` = 1 LIMIT 1`,
      key,
    );
    if (!existing.length) {
      return { ok: false as const, message: "المهمة غير موجودة." };
    }
    await prisma.$executeRawUnsafe(
      `UPDATE \`CsTaskCatalog\`
       SET \`active\` = 0, \`updatedAt\` = NOW(3)
       WHERE \`catalogKey\` = ?`,
      key,
    );
    await prisma.$executeRawUnsafe(
      `DELETE FROM \`CsEmployeeTask\` WHERE \`taskName\` = ?`,
      key,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] deactivateTaskCatalogItem:", message.slice(0, 240));
    return { ok: false as const, message: "تعذر إلغاء المهمة." };
  }

  return { ok: true as const, catalogKey: key };
}

export async function listMatrixAgents() {
  const prisma = getPrismaClient();
  if (!prisma) return [] as Array<{ id: number; name: string; department: string | null }>;
  await ensureTaskMatrixTables();

  const rows = await prisma.$queryRawUnsafe<
    Array<{ id: number; name: string; department: string | null; role: string | null; roles: string | null }>
  >(
    `SELECT \`id\`, \`name\`, \`department\`, COALESCE(\`role\`, 'agent') AS \`role\`, \`roles\`
     FROM \`CsAgent\`
     WHERE \`isActive\` = true
     ORDER BY \`name\` ASC`,
  );

  return rows
    .filter((row) => {
      const blob = `${row.role || ""},${row.roles || ""}`.toLowerCase();
      // Keep ops staff; drop pure SC-only and bootstrap admin display noise if named أدمن only — keep all active for assignment flexibility
      if (blob.includes("sc_staff") && !blob.includes("agent") && !blob.includes("admin") && !blob.includes("supervisor")) {
        return false;
      }
      return true;
    })
    .map((row) => ({
      id: Number(row.id),
      name: row.name,
      department: row.department,
    }));
}

export async function listMatrixAssignments(): Promise<MatrixAssignment[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  await ensureTaskMatrixTables();

  const catalog = await listTaskCatalog();
  const activeKeys = new Set(catalog.map((item) => item.key));

  const rows = await prisma.$queryRawUnsafe<
    Array<{ agentId: number; taskName: string; taskType: string }>
  >(
    `SELECT \`agentId\`, \`taskName\`, \`taskType\`
     FROM \`CsEmployeeTask\`
     WHERE \`taskType\` IN ('primary', 'backup')`,
  );

  return rows
    .filter((row) => activeKeys.has(row.taskName))
    .map((row) => ({
      agentId: Number(row.agentId),
      catalogKey: row.taskName,
      role: row.taskType === "backup" ? ("backup" as const) : ("primary" as const),
    }));
}

export async function saveMatrixAssignments(assignments: MatrixAssignment[]) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureTaskMatrixTables();

  const catalog = await listTaskCatalog();
  const catalogMap = new Map(catalog.map((item) => [item.key, item]));

  const cleaned: MatrixAssignment[] = [];
  const seen = new Set<string>();
  for (const row of assignments) {
    const agentId = Number(row.agentId);
    const catalogKey = String(row.catalogKey || "").trim();
    const role = row.role === "backup" ? "backup" : "primary";
    if (!Number.isFinite(agentId) || agentId <= 0) continue;
    if (!catalogMap.has(catalogKey)) continue;
    const dedupe = `${agentId}:${catalogKey}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    cleaned.push({ agentId, catalogKey, role });
  }

  try {
    // Replace matrix-managed rows for all known catalog keys (active + inactive).
    const allKeys = await prisma.$queryRawUnsafe<Array<{ catalogKey: string }>>(
      `SELECT \`catalogKey\` FROM \`CsTaskCatalog\``,
    );
    const keys = allKeys.map((row) => row.catalogKey);
    if (keys.length) {
      const placeholders = keys.map(() => "?").join(",");
      await prisma.$executeRawUnsafe(
        `DELETE FROM \`CsEmployeeTask\` WHERE \`taskName\` IN (${placeholders})`,
        ...keys,
      );
    }

    for (const row of cleaned) {
      const item = catalogMap.get(row.catalogKey)!;
      await prisma.$executeRawUnsafe(
        `INSERT INTO \`CsEmployeeTask\`
          (\`agentId\`, \`sortOrder\`, \`taskType\`, \`taskName\`, \`frequency\`, \`approxDailyCount\`, \`approxTime\`, \`toolUsed\`, \`qualityCheck\`, \`skillLevel\`, \`createdAt\`, \`updatedAt\`)
         VALUES (?, ?, ?, ?, 'يومي', '', '', ?, ?, '', NOW(3), NOW(3))`,
        row.agentId,
        item.sortOrder + item.stageId * 100,
        row.role,
        row.catalogKey,
        String(item.stageId),
        item.kpiKey,
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] saveMatrixAssignments:", message.slice(0, 240));
    return { ok: false as const, message: "تعذر حفظ المصفوفة." };
  }

  return { ok: true as const, count: cleaned.length };
}

export async function listAssignmentsForAgent(agentId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return [] as Array<TaskCatalogItem & { role: AssignmentRole }>;
  await ensureTaskMatrixTables();

  const catalog = await listTaskCatalog();
  const catalogMap = new Map(catalog.map((item) => [item.key, item]));

  const rows = await prisma.$queryRawUnsafe<
    Array<{ taskName: string; taskType: string }>
  >(
    `SELECT \`taskName\`, \`taskType\`
     FROM \`CsEmployeeTask\`
     WHERE \`agentId\` = ? AND \`taskType\` IN ('primary', 'backup')
     ORDER BY \`sortOrder\` ASC, \`id\` ASC`,
    agentId,
  );

  return rows
    .map((row) => {
      const item = catalogMap.get(row.taskName);
      if (!item) return null;
      return {
        ...item,
        role: (row.taskType === "backup" ? "backup" : "primary") as AssignmentRole,
      };
    })
    .filter(Boolean) as Array<TaskCatalogItem & { role: AssignmentRole }>;
}

export function parseKpiJson(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed || {})) {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 0) out[key] = n;
    }
    return out;
  } catch {
    return {};
  }
}
