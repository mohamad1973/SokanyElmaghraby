import "server-only";

import { ensureBostaReturnCaptureTable } from "@/lib/cs/bosta-return-capture";
import { getPrismaClient } from "@/lib/db";
import type { BostaHeadingKind } from "@/lib/shipping/bosta-client";

export type ReviewCondition = "sound" | "broken" | "defective";
export type ReviewDefect = "break" | "power" | "disassembled" | "dented" | "manufacturing" | "other";
export type ReviewDestination = "online_warehouse" | "shelf" | "maintenance" | "to_customer";

export function asReviewDestination(value: unknown): ReviewDestination | "" {
  const text = String(value || "").trim();
  return text === "online_warehouse" ||
    text === "shelf" ||
    text === "maintenance" ||
    text === "to_customer"
    ? text
    : "";
}
export type ReviewUsage = "new" | "used";
export type ReviewGrade = "first" | "second" | "scrap";

export type BostaReturnReview = {
  condition: ReviewCondition;
  defects: ReviewDefect[];
  defectOther: string;
  destination: ReviewDestination;
  bostaClaim: boolean;
  usage: ReviewUsage | null;
  label: string;
  grade: ReviewGrade | null;
  techNote: string;
  deliveredToMaintenanceAt: string | null;
  receivedFromMaintenanceAt: string | null;
  shelfAt: string | null;
  priority: boolean;
};

const DEFECTS: ReviewDefect[] = ["break", "power", "disassembled", "dented", "manufacturing", "other"];
export const DEFECT_LABEL: Record<ReviewDefect, string> = {
  break: "كسر",
  power: "فاصل بور",
  disassembled: "مفكك",
  dented: "مخبوط",
  manufacturing: "عيب صناعة",
  other: "أخرى",
};
const USAGE_LABEL: Record<ReviewUsage, string> = {
  new: "جديد",
  used: "مستخدم",
};
const GRADE_LABEL: Record<ReviewGrade, string> = {
  first: "فرز أول",
  second: "فرز ثاني",
  scrap: "هالك",
};

let tableReady: Promise<void> | null = null;

export async function ensureBostaReturnReviewTable() {
  if (!tableReady) {
    tableReady = createBostaReturnReviewTable().catch((error) => {
      tableReady = null;
      throw error;
    });
  }
  await tableReady;
}

async function addColumn(sql: string) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  try {
    await prisma.$executeRawUnsafe(sql);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/Duplicate column|already exists|1060/i.test(message)) throw error;
  }
}

async function createBostaReturnReviewTable() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const ready = await prisma.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT 1 AS n FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'CsBostaReturnReview' LIMIT 1`,
  );
  if (!ready.length) {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`CsBostaReturnReview\` (
        \`trackingNumber\` VARCHAR(64) NOT NULL,
        \`condition\` VARCHAR(16) NOT NULL,
        \`defects\` VARCHAR(64) NOT NULL DEFAULT '',
        \`defectOther\` TEXT NULL,
        \`destination\` VARCHAR(32) NOT NULL,
        \`bostaClaim\` TINYINT NOT NULL DEFAULT 0,
        \`usage\` VARCHAR(16) NULL,
        \`deliveredToMaintenanceAt\` DATETIME(3) NULL,
        \`grade\` VARCHAR(16) NULL,
        \`techNote\` TEXT NULL,
        \`receivedFromMaintenanceAt\` DATETIME(3) NULL,
        \`shelfAt\` DATETIME(3) NULL,
        \`priority\` TINYINT NOT NULL DEFAULT 0,
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`trackingNumber\`)
      ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    return;
  }
  await addColumn("ALTER TABLE `CsBostaReturnReview` ADD COLUMN `usage` VARCHAR(16) NULL");
  await addColumn(
    "ALTER TABLE `CsBostaReturnReview` ADD COLUMN `deliveredToMaintenanceAt` DATETIME(3) NULL",
  );
  await addColumn("ALTER TABLE `CsBostaReturnReview` ADD COLUMN `grade` VARCHAR(16) NULL");
  await addColumn("ALTER TABLE `CsBostaReturnReview` ADD COLUMN `techNote` TEXT NULL");
  await addColumn(
    "ALTER TABLE `CsBostaReturnReview` ADD COLUMN `receivedFromMaintenanceAt` DATETIME(3) NULL",
  );
  await addColumn("ALTER TABLE `CsBostaReturnReview` ADD COLUMN `shelfAt` DATETIME(3) NULL");
  await addColumn("ALTER TABLE `CsBostaReturnReview` ADD COLUMN `inspectedAt` DATETIME(3) NULL");
  await addColumn("ALTER TABLE `CsBostaReturnReview` ADD COLUMN `gradedAt` DATETIME(3) NULL");
  await addColumn("ALTER TABLE `CsBostaReturnReview` ADD COLUMN `outletAt` DATETIME(3) NULL");
  await addColumn("ALTER TABLE `CsBostaReturnReview` ADD COLUMN `scrapAt` DATETIME(3) NULL");
  await addColumn("ALTER TABLE `CsBostaReturnReview` ADD COLUMN `defectOther` TEXT NULL");
  await addColumn("ALTER TABLE `CsBostaReturnReview` ADD COLUMN `priority` TINYINT NOT NULL DEFAULT 0");
}

function isoOrNull(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  if (!text || text.startsWith("0000")) return null;
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function sqlDateTime(value: Date | string | null | undefined) {
  const iso = isoOrNull(value);
  if (!iso) return null;
  return iso.slice(0, 23).replace("T", " ");
}

/** Map Hostinger/Prisma SQL failures to a short Arabic message for CS staff. */
export function maintenanceDbErrorMessage(error: unknown) {
  const detail = error instanceof Error ? error.message : String(error);
  if (/doesn't exist|1146|no such table/i.test(detail)) {
    return { message: "جدول المرتجعات مش موجود في قاعدة البيانات.", detail };
  }
  if (/unknown column|1054/i.test(detail)) {
    return { message: "جدول الصيانة ناقص عمود مطلوب للحفظ.", detail };
  }
  if (/connect|ECONN|ETIMEDOUT|timeout|too many connections|server has gone away/i.test(detail)) {
    return { message: "تعذر الاتصال بقاعدة البيانات. حاول مرة أخرى.", detail };
  }
  if (/Duplicate|1062/i.test(detail)) {
    return { message: "الفحص محفوظ من قبل. حدّث الصفحة وحاول تاني.", detail };
  }
  return { message: "تعذر حفظ العملية بسبب خطأ في السيرفر.", detail };
}

export function formatDefectLabels(defects: ReviewDefect[], defectOther = "") {
  const note = String(defectOther || "").trim();
  return defects
    .map((defect) => {
      if (defect === "other") return note ? `أخرى: ${note}` : DEFECT_LABEL.other;
      return DEFECT_LABEL[defect];
    })
    .filter(Boolean)
    .join("، ");
}

export function reviewLabel(review: Omit<BostaReturnReview, "label">) {
  let base = "";
  if (review.destination === "online_warehouse") base = "مخزن أونلاين";
  else if (review.destination === "shelf") base = "الرف";
  else if (review.destination === "to_customer") base = "يعود إلى العميل";
  else {
    const defects = formatDefectLabels(review.defects, review.defectOther);
    const extra = [defects, review.bostaClaim ? "تعويض بوسطة" : ""].filter(Boolean).join(" · ");
    base = extra ? `صيانة · ${extra}` : "صيانة";
  }
  if (review.usage === "new" || review.usage === "used") {
    base = `${base} · ${USAGE_LABEL[review.usage]}`;
  }
  if (review.grade) {
    base = `${base} · ${GRADE_LABEL[review.grade]}`;
  }
  return base;
}

function parseDefects(value: string): ReviewDefect[] {
  const allowed = new Set(DEFECTS);
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item): item is ReviewDefect => allowed.has(item as ReviewDefect));
}

function packReview(row: {
  condition: string;
  defects: string;
  defectOther?: string | null;
  destination: string;
  bostaClaim: number | bigint | boolean;
  usage?: string | null;
  grade?: string | null;
  techNote?: string | null;
  deliveredToMaintenanceAt?: Date | string | null;
  receivedFromMaintenanceAt?: Date | string | null;
  shelfAt?: Date | string | null;
  priority?: number | bigint | boolean | null;
}): BostaReturnReview | null {
  const condition: ReviewCondition | "" =
    row.condition === "sound" || row.condition === "broken" || row.condition === "defective" ? row.condition : "";
  const destination = asReviewDestination(row.destination);
  if (!condition || !destination) return null;
  const usage: ReviewUsage | null = row.usage === "new" || row.usage === "used" ? row.usage : null;
  const grade: ReviewGrade | null =
    row.grade === "first" || row.grade === "second" || row.grade === "scrap" ? row.grade : null;
  const defects = parseDefects(row.defects || "");
  const defectOther = defects.includes("other") ? String(row.defectOther || "").trim() : "";
  const review: Omit<BostaReturnReview, "label"> = {
    condition,
    defects,
    defectOther,
    destination,
    bostaClaim: Number(row.bostaClaim) === 1,
    usage,
    grade,
    techNote: String(row.techNote || ""),
    deliveredToMaintenanceAt: isoOrNull(row.deliveredToMaintenanceAt),
    receivedFromMaintenanceAt: isoOrNull(row.receivedFromMaintenanceAt),
    shelfAt: isoOrNull(row.shelfAt),
    priority: Number(row.priority) === 1 || row.priority === true,
  };
  return { ...review, label: reviewLabel(review) };
}

export async function listBostaReturnReviews(trackingNumbers: string[]) {
  const found = new Map<string, BostaReturnReview>();
  const prisma = getPrismaClient();
  const trackings = [...new Set(trackingNumbers.map((value) => value.trim()).filter(Boolean))];
  if (!prisma || !trackings.length) return found;
  await ensureBostaReturnReviewTable();
  const marks = trackings.map(() => "?").join(", ");
  const rows = await prisma.$queryRawUnsafe<
    Array<{
      trackingNumber: string;
      condition: string;
      defects: string;
      defectOther: string | null;
      destination: string;
      bostaClaim: number | bigint;
      usage: string | null;
      grade: string | null;
      techNote: string | null;
      deliveredToMaintenanceAt: Date | string | null;
      receivedFromMaintenanceAt: Date | string | null;
      shelfAt: Date | string | null;
      priority: number | bigint | boolean | null;
    }>
  >(
    `SELECT trackingNumber, \`condition\`, defects, defectOther, destination, bostaClaim, \`usage\`,
            grade, techNote, deliveredToMaintenanceAt, receivedFromMaintenanceAt, shelfAt, priority
     FROM CsBostaReturnReview
     WHERE trackingNumber IN (${marks})`,
    ...trackings,
  );
  for (const row of rows) {
    const review = packReview(row);
    if (review) found.set(row.trackingNumber, review);
  }
  return found;
}

/** Priority flag even when review is a stub (empty condition/destination → packReview null). */
export async function listBostaReturnPriorityFlags(trackingNumbers: string[]) {
  const found = new Map<string, boolean>();
  const prisma = getPrismaClient();
  const trackings = [...new Set(trackingNumbers.map((value) => value.trim()).filter(Boolean))];
  if (!prisma || !trackings.length) return found;
  await ensureBostaReturnReviewTable();
  const marks = trackings.map(() => "?").join(", ");
  const rows = await prisma.$queryRawUnsafe<
    Array<{ trackingNumber: string; priority: number | bigint | boolean | null }>
  >(
    `SELECT trackingNumber, priority FROM CsBostaReturnReview WHERE trackingNumber IN (${marks})`,
    ...trackings,
  );
  for (const row of rows) {
    found.set(String(row.trackingNumber), Number(row.priority) === 1 || row.priority === true);
  }
  return found;
}

function decidedReview(kind: BostaHeadingKind, condition: ReviewCondition, defects: ReviewDefect[]) {
  if (kind === "refused" && condition === "sound") {
    return { condition, defects: [] as ReviewDefect[], destination: "online_warehouse" as const, bostaClaim: false };
  }
  if (kind === "refused" && condition === "broken") {
    return { condition, defects: [] as ReviewDefect[], destination: "maintenance" as const, bostaClaim: true };
  }
  if (condition === "sound") {
    return { condition, defects: [] as ReviewDefect[], destination: "shelf" as const, bostaClaim: false };
  }
  if (condition === "defective" && defects.length) {
    return { condition, defects, destination: "maintenance" as const, bostaClaim: false };
  }
  return null;
}

/** Write / refresh tracking-level CsBostaReturnReview from product rows (aggregate). */
export async function syncAggregateReviewFromProducts(trackingNumberRaw: string) {
  const prisma = getPrismaClient();
  const trackingNumber = trackingNumberRaw.trim();
  if (!prisma || !trackingNumber) return null as BostaReturnReview | null;
  const { listBostaReturnProducts, aggregateReviewFromProducts } = await import(
    "@/lib/cs/bosta-return-product"
  );
  await ensureBostaReturnReviewTable();
  const products = (await listBostaReturnProducts([trackingNumber])).get(trackingNumber) || [];
  const agg = aggregateReviewFromProducts(products);
  if (!agg) return null;
  const prevPriority = await prisma.$queryRawUnsafe<Array<{ priority: number | bigint | boolean | null }>>(
    `SELECT priority FROM CsBostaReturnReview WHERE trackingNumber = ? LIMIT 1`,
    trackingNumber,
  );
  const packed = packReview({
    condition: agg.condition,
    defects: agg.defects.join(","),
    defectOther: agg.defectOther,
    destination: agg.destination,
    bostaClaim: agg.bostaClaim ? 1 : 0,
    usage: agg.usage,
    grade: agg.grade,
    techNote: agg.techNote,
    deliveredToMaintenanceAt: agg.deliveredToMaintenanceAt,
    receivedFromMaintenanceAt: agg.receivedFromMaintenanceAt,
    shelfAt: agg.shelfAt,
    priority: agg.priority || Number(prevPriority[0]?.priority) === 1 || prevPriority[0]?.priority === true,
  });
  if (!packed) return null;
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`CsBostaReturnReview\`
        (\`trackingNumber\`, \`condition\`, \`defects\`, \`defectOther\`, \`destination\`, \`bostaClaim\`, \`usage\`,
         \`grade\`, \`techNote\`, \`deliveredToMaintenanceAt\`, \`receivedFromMaintenanceAt\`, \`shelfAt\`,
         \`inspectedAt\`, \`priority\`, \`updatedAt\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3), ?, CURRENT_TIMESTAMP(3))`,
      trackingNumber,
      packed.condition,
      packed.defects.join(","),
      packed.defectOther || null,
      packed.destination,
      packed.bostaClaim ? 1 : 0,
      packed.usage,
      packed.grade,
      packed.techNote || null,
      sqlDateTime(packed.deliveredToMaintenanceAt),
      sqlDateTime(packed.receivedFromMaintenanceAt),
      sqlDateTime(packed.shelfAt),
      packed.priority ? 1 : 0,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/Duplicate|1062/i.test(message)) throw error;
    await prisma.$executeRawUnsafe(
      `UPDATE \`CsBostaReturnReview\`
       SET \`condition\` = ?, \`defects\` = ?, \`defectOther\` = ?, \`destination\` = ?, \`bostaClaim\` = ?, \`usage\` = ?,
           \`grade\` = ?, \`techNote\` = ?, \`deliveredToMaintenanceAt\` = ?, \`receivedFromMaintenanceAt\` = ?,
           \`shelfAt\` = ?, \`priority\` = ?,
           \`inspectedAt\` = COALESCE(\`inspectedAt\`, CURRENT_TIMESTAMP(3)),
           \`updatedAt\` = CURRENT_TIMESTAMP(3)
       WHERE \`trackingNumber\` = ?`,
      packed.condition,
      packed.defects.join(","),
      packed.defectOther || null,
      packed.destination,
      packed.bostaClaim ? 1 : 0,
      packed.usage,
      packed.grade,
      packed.techNote || null,
      sqlDateTime(packed.deliveredToMaintenanceAt),
      sqlDateTime(packed.receivedFromMaintenanceAt),
      sqlDateTime(packed.shelfAt),
      packed.priority ? 1 : 0,
      trackingNumber,
    );
  }
  return packed;
}

export async function saveBostaReturnReview(input: {
  trackingNumber: string;
  condition: string;
  defects: string[];
  defectOther?: string;
  usage: string;
  destinationOverride?: "shelf" | "maintenance" | "to_customer" | null;
  productId?: number | null;
}) {
  const prisma = getPrismaClient();
  const trackingNumber = input.trackingNumber.trim();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  if (!trackingNumber) return { ok: false as const, message: "البوليصة ناقصة." };
  const condition =
    input.condition === "sound" || input.condition === "broken" || input.condition === "defective" ? input.condition : "";
  if (!condition) return { ok: false as const, message: "الاختيار مش واضح." };
  const usage: ReviewUsage | "" = input.usage === "new" || input.usage === "used" ? input.usage : "";
  if (!usage) return { ok: false as const, message: "حدّد المنتج جديد أو مستخدم." };
  try {
    await ensureBostaReturnCaptureTable();
    await ensureBostaReturnReviewTable();
    const stored = await prisma.$queryRawUnsafe<Array<{ kind: string; source: string | null }>>(
      `SELECT kind, \`source\` AS source FROM CsBostaReturnCapture WHERE trackingNumber = ? LIMIT 1`,
      trackingNumber,
    );
    const kind =
      stored[0]?.kind === "refused" || stored[0]?.kind === "return" || stored[0]?.kind === "exchange"
        ? stored[0].kind
        : "";
    if (!kind) return { ok: false as const, message: "الأوردر مش في مرتجعات الصيانة المحفوظة." };
    const defects = [...new Set(parseDefects(input.defects.join(",")))];
    const defectOther = defects.includes("other") ? String(input.defectOther || "").trim() : "";
    if (defects.includes("other") && !defectOther) {
      return { ok: false as const, message: "اكتب ملاحظات العيب عند اختيار أخرى." };
    }
    const base = decidedReview(kind, condition, defects);
    if (!base) return { ok: false as const, message: "الاختيار مش مناسب للتصنيف." };
    const override =
      input.destinationOverride === "shelf" ||
      input.destinationOverride === "maintenance" ||
      input.destinationOverride === "to_customer"
        ? input.destinationOverride
        : null;
    const decided =
      override &&
      condition === "sound" &&
      (kind !== "refused" || override === "maintenance")
        ? { ...base, destination: override }
        : base;
    const source = String(stored[0]?.source || "").trim();
    const deskReturn = source === "temima" || source === "eid" || source === "momen";
    const bostaClaim = deskReturn ? false : decided.bostaClaim;

    const productId =
      Number.isInteger(input.productId) && Number(input.productId) !== 0 ? Number(input.productId) : null;

    if (productId != null) {
      const { listBostaReturnProducts, saveProductReturnReview } = await import(
        "@/lib/cs/bosta-return-product"
      );
      const beforeList = (await listBostaReturnProducts([trackingNumber])).get(trackingNumber) || [];
      const beforeProduct = beforeList.find((item) => item.productId === productId);
      const wasNewDelivery =
        decided.destination === "maintenance" && !beforeProduct?.deliveredToMaintenanceAt;
      const productSaved = await saveProductReturnReview({
        trackingNumber,
        productId,
        condition: decided.condition,
        defects: decided.defects,
        defectOther,
        usage,
        destination: decided.destination,
        bostaClaim,
      });
      if (!productSaved.ok) return { ok: false as const, message: productSaved.message };
      const packed = await syncAggregateReviewFromProducts(trackingNumber);
      if (!packed) return { ok: false as const, message: "تعذر تحديث ملخص الفحص." };
      try {
        const { recordReturnTrackEvent } = await import("@/lib/cs/return-track");
        const capture = await prisma.$queryRawUnsafe<Array<{ confirmationId: number | null }>>(
          `SELECT confirmationId FROM CsBostaReturnCapture WHERE trackingNumber = ? LIMIT 1`,
          trackingNumber,
        );
        const confirmationId = capture[0]?.confirmationId ?? null;
        await recordReturnTrackEvent({
          trackingNumber,
          confirmationId,
          stage: "inspected",
          meta: {
            productId,
            productName: productSaved.product.productName,
            condition: decided.condition,
            usage,
            defects: decided.defects,
            defectOther,
            destination: decided.destination,
            bostaClaim,
          },
        });
        if (decided.destination === "online_warehouse") {
          await recordReturnTrackEvent({
            trackingNumber,
            confirmationId,
            stage: "online_warehouse",
            meta: { productId },
          });
        } else if (decided.destination === "shelf") {
          await recordReturnTrackEvent({
            trackingNumber,
            confirmationId,
            stage: "shelf_direct",
            meta: { productId },
          });
        } else if (decided.destination === "to_customer") {
          await recordReturnTrackEvent({
            trackingNumber,
            confirmationId,
            stage: "out_to_customer",
            meta: { productId },
          });
        } else if (decided.destination === "maintenance" && wasNewDelivery) {
          await recordReturnTrackEvent({
            trackingNumber,
            confirmationId,
            stage: "delivered_to_maintenance",
            meta: { productId },
          });
        }
      } catch (error) {
        console.warn("[return-track] product review events", error instanceof Error ? error.message : error);
      }
      return { ok: true as const, review: packed, product: productSaved.product };
    }

    const prev = await prisma.$queryRawUnsafe<
      Array<{
        grade: string | null;
        techNote: string | null;
        deliveredToMaintenanceAt: Date | string | null;
        receivedFromMaintenanceAt: Date | string | null;
        shelfAt: Date | string | null;
        inspectedAt: Date | string | null;
        priority: number | bigint | boolean | null;
      }>
    >(
      `SELECT grade, techNote, deliveredToMaintenanceAt, receivedFromMaintenanceAt, shelfAt, inspectedAt, priority
       FROM CsBostaReturnReview WHERE trackingNumber = ? LIMIT 1`,
      trackingNumber,
    );
    const prevRow = prev[0];
    const wasNewDelivery =
      decided.destination === "maintenance" && !prevRow?.deliveredToMaintenanceAt;
    const deliveredAt =
      decided.destination === "maintenance"
        ? sqlDateTime(prevRow?.deliveredToMaintenanceAt || new Date())
        : sqlDateTime(prevRow?.deliveredToMaintenanceAt);
    const shelfAt =
      decided.destination === "shelf"
        ? sqlDateTime(prevRow?.shelfAt || new Date())
        : sqlDateTime(prevRow?.shelfAt);
    try {
      await prisma.$executeRawUnsafe(
        `INSERT INTO \`CsBostaReturnReview\`
          (\`trackingNumber\`, \`condition\`, \`defects\`, \`defectOther\`, \`destination\`, \`bostaClaim\`, \`usage\`,
           \`deliveredToMaintenanceAt\`, \`shelfAt\`, \`inspectedAt\`, \`updatedAt\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
        trackingNumber,
        decided.condition,
        decided.defects.join(","),
        defectOther || null,
        decided.destination,
        bostaClaim ? 1 : 0,
        usage,
        deliveredAt,
        shelfAt,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/Duplicate|1062/i.test(message)) throw error;
      await prisma.$executeRawUnsafe(
        `UPDATE \`CsBostaReturnReview\`
         SET \`condition\` = ?, \`defects\` = ?, \`defectOther\` = ?, \`destination\` = ?, \`bostaClaim\` = ?, \`usage\` = ?,
             \`deliveredToMaintenanceAt\` = ?, \`shelfAt\` = ?,
             \`inspectedAt\` = COALESCE(\`inspectedAt\`, CURRENT_TIMESTAMP(3)),
             \`updatedAt\` = CURRENT_TIMESTAMP(3)
         WHERE \`trackingNumber\` = ?`,
        decided.condition,
        decided.defects.join(","),
        defectOther || null,
        decided.destination,
        bostaClaim ? 1 : 0,
        usage,
        deliveredAt,
        shelfAt,
        trackingNumber,
      );
    }
    try {
      const { recordReturnTrackEvent } = await import("@/lib/cs/return-track");
      const capture = await prisma.$queryRawUnsafe<Array<{ confirmationId: number | null }>>(
        `SELECT confirmationId FROM CsBostaReturnCapture WHERE trackingNumber = ? LIMIT 1`,
        trackingNumber,
      );
      const confirmationId = capture[0]?.confirmationId ?? null;
      await recordReturnTrackEvent({
        trackingNumber,
        confirmationId,
        stage: "inspected",
        meta: {
          condition: decided.condition,
          usage,
          defects: decided.defects,
          defectOther,
          destination: decided.destination,
          bostaClaim,
        },
      });
      if (decided.destination === "online_warehouse") {
        await recordReturnTrackEvent({
          trackingNumber,
          confirmationId,
          stage: "online_warehouse",
        });
      } else if (decided.destination === "shelf") {
        await recordReturnTrackEvent({
          trackingNumber,
          confirmationId,
          stage: "shelf_direct",
        });
      } else if (decided.destination === "to_customer") {
        await recordReturnTrackEvent({
          trackingNumber,
          confirmationId,
          stage: "out_to_customer",
        });
      } else if (decided.destination === "maintenance" && wasNewDelivery) {
        await recordReturnTrackEvent({
          trackingNumber,
          confirmationId,
          stage: "delivered_to_maintenance",
        });
      }
    } catch (error) {
      console.warn("[return-track] review events", error instanceof Error ? error.message : error);
    }
    const packed = packReview({
      condition: decided.condition,
      defects: decided.defects.join(","),
      defectOther,
      destination: decided.destination,
      bostaClaim: bostaClaim ? 1 : 0,
      usage,
      grade: prevRow?.grade,
      techNote: prevRow?.techNote,
      deliveredToMaintenanceAt: deliveredAt,
      receivedFromMaintenanceAt: prevRow?.receivedFromMaintenanceAt,
      shelfAt,
      priority: prevRow?.priority,
    });
    return { ok: true as const, review: packed! };
  } catch (error) {
    const mapped = maintenanceDbErrorMessage(error);
    console.error("[cs] saveBostaReturnReview", trackingNumber, mapped.detail);
    return { ok: false as const, message: mapped.message, detail: mapped.detail.slice(0, 200) };
  }
}

export async function saveReturnPriority(trackingNumberRaw: string, priority: boolean) {
  const prisma = getPrismaClient();
  const trackingNumber = trackingNumberRaw.trim();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  if (!trackingNumber) return { ok: false as const, message: "البوليصة ناقصة." };
  try {
    await ensureBostaReturnCaptureTable();
    await ensureBostaReturnReviewTable();
    const { ensureBostaReturnProductTable } = await import("@/lib/cs/bosta-return-product");
    await ensureBostaReturnProductTable();
    const stored = await prisma.$queryRawUnsafe<Array<{ trackingNumber: string }>>(
      `SELECT trackingNumber FROM CsBostaReturnCapture WHERE trackingNumber = ? LIMIT 1`,
      trackingNumber,
    );
    if (!stored.length) return { ok: false as const, message: "الأوردر مش في مرتجعات الصيانة المحفوظة." };
    const flag = priority ? 1 : 0;
    const reviewChanged = await prisma.$executeRawUnsafe(
      `UPDATE \`CsBostaReturnReview\`
       SET \`priority\` = ?, \`updatedAt\` = CURRENT_TIMESTAMP(3)
       WHERE \`trackingNumber\` = ?`,
      flag,
      trackingNumber,
    );
    const productChanged = await prisma.$executeRawUnsafe(
      `UPDATE \`CsBostaReturnProduct\`
       SET \`priority\` = ?, \`updatedAt\` = CURRENT_TIMESTAMP(3)
       WHERE \`trackingNumber\` = ?`,
      flag,
      trackingNumber,
    );
    // No inspection/product row yet: keep a priority-only stub (empty condition/destination so packReview stays null).
    if (!Number(reviewChanged)) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO \`CsBostaReturnReview\`
          (\`trackingNumber\`, \`condition\`, \`defects\`, \`destination\`, \`bostaClaim\`, \`priority\`, \`updatedAt\`)
         VALUES (?, '', '', '', 0, ?, CURRENT_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE
           \`priority\` = VALUES(\`priority\`),
           \`updatedAt\` = CURRENT_TIMESTAMP(3)`,
        trackingNumber,
        flag,
      );
    }
    void productChanged;
    return { ok: true as const, priority: Boolean(flag) };
  } catch (error) {
    const mapped = maintenanceDbErrorMessage(error);
    console.error("[cs] saveReturnPriority", trackingNumber, mapped.detail);
    return { ok: false as const, message: mapped.message, detail: mapped.detail.slice(0, 200) };
  }
}
