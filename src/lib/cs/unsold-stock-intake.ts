import "server-only";

import { ensureBostaReturnCaptureTable } from "@/lib/cs/bosta-return-capture";
import { ensureBostaReturnProductTable } from "@/lib/cs/bosta-return-product";
import { ensureBostaReturnReviewTable } from "@/lib/cs/bosta-return-review";
import { ensureMaintenanceLifecycleColumns } from "@/lib/cs/bosta-return-lifecycle";
import { customReturnProductId } from "@/lib/cs/custom-return-product-id";
import { cairoTodayYmd } from "@/lib/cs/order-window";
import { getPrismaClient } from "@/lib/db";

function stamp() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const h = String(now.getUTCHours()).padStart(2, "0");
  const min = String(now.getUTCMinutes()).padStart(2, "0");
  const s = String(now.getUTCSeconds()).padStart(2, "0");
  return `${y}${m}${d}${h}${min}${s}`;
}

function buildTracking(index: number) {
  const suffix = `${Math.floor(Math.random() * 900 + 100)}${index}`;
  return `STK-${stamp()}-${suffix}`.slice(0, 64);
}

/** Register never-sold defective shelf/import units into the shared maintenance pipeline. */
const ALLOWED_DEFECTS = new Set([
  "break",
  "power",
  "disassembled",
  "dented",
  "manufacturing",
  "other",
]);

export async function registerUnsoldStockDefects(input: {
  productId: number;
  productName: string;
  productCode?: string;
  quantity: number;
  note?: string;
  defect?: string;
  defectOther?: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة.", count: 0 };

  const productName = String(input.productName || "").trim().slice(0, 191);
  const rawId = Number(input.productId);
  const productId =
    Number.isInteger(rawId) && rawId > 0 ? rawId : customReturnProductId(productName);
  const productCode = String(input.productCode || "").trim().slice(0, 64);
  const quantity = Math.min(50, Math.max(1, Math.floor(Number(input.quantity) || 0)));
  const note = String(input.note || "").trim().slice(0, 2000);
  const defectRaw = String(input.defect || "manufacturing").trim() || "manufacturing";
  const defect = ALLOWED_DEFECTS.has(defectRaw) ? defectRaw : "manufacturing";
  const defectOther =
    defect === "other" ? String(input.defectOther || note || "").trim().slice(0, 500) : "";

  if (productName.length < 2) {
    return { ok: false as const, message: "اسم المنتج ناقص.", count: 0 };
  }
  if (!Number.isInteger(productId) || productId === 0) {
    return { ok: false as const, message: "اختَر منتجًا أو اكتب اسمًا واضحًا.", count: 0 };
  }
  if (!quantity) {
    return { ok: false as const, message: "حدّد الكمية (1–50).", count: 0 };
  }
  if (defect === "other" && !defectOther) {
    return { ok: false as const, message: "اكتب وصف العيب عند اختيار «أخرى».", count: 0 };
  }

  await ensureMaintenanceLifecycleColumns();
  await ensureBostaReturnCaptureTable();
  await ensureBostaReturnReviewTable();
  await ensureBostaReturnProductTable();

  const day = cairoTodayYmd();
  const trackings: string[] = [];

  for (let i = 1; i <= quantity; i += 1) {
    const tracking = buildTracking(i);
    trackings.push(tracking);

    await prisma.$executeRawUnsafe(
      `INSERT INTO \`CsBostaReturnCapture\`
        (\`trackingNumber\`, \`seenDay\`, \`kind\`, \`reasonText\`, \`customerName\`, \`phone\`,
         \`businessReference\`, \`wooOrderNumber\`, \`confirmationId\`, \`source\`, \`note\`, \`openedAt\`, \`capturedAt\`)
       VALUES (?, ?, 'unsold', ?, '', '', ?, '', NULL, 'unsold_stock', ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
      tracking,
      day,
      "مخزن أونلاين · معيب قبل التغليف",
      productCode || productName,
      note || null,
    );

    await prisma.$executeRawUnsafe(
      `INSERT INTO \`CsBostaReturnReview\`
        (\`trackingNumber\`, \`condition\`, \`defects\`, \`defectOther\`, \`destination\`, \`bostaClaim\`, \`usage\`,
         \`deliveredToMaintenanceAt\`, \`inspectedAt\`, \`updatedAt\`)
       VALUES (?, 'defective', ?, ?, 'maintenance', 0, 'new', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))
       ON DUPLICATE KEY UPDATE
         \`condition\` = 'defective',
         \`defects\` = VALUES(\`defects\`),
         \`defectOther\` = VALUES(\`defectOther\`),
         \`destination\` = 'maintenance',
         \`usage\` = 'new',
         \`deliveredToMaintenanceAt\` = COALESCE(\`deliveredToMaintenanceAt\`, CURRENT_TIMESTAMP(3)),
         \`inspectedAt\` = COALESCE(\`inspectedAt\`, CURRENT_TIMESTAMP(3)),
         \`updatedAt\` = CURRENT_TIMESTAMP(3)`,
      tracking,
      defect,
      defectOther || null,
    );

    await prisma.$executeRawUnsafe(
      `INSERT INTO \`CsBostaReturnProduct\`
        (\`trackingNumber\`, \`productId\`, \`productName\`, \`productCode\`,
         \`condition\`, \`defects\`, \`defectOther\`, \`destination\`, \`usage\`,
         \`deliveredToMaintenanceAt\`, \`inspectedAt\`, \`updatedAt\`)
       VALUES (?, ?, ?, ?, 'defective', ?, ?, 'maintenance', 'new',
               CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))
       ON DUPLICATE KEY UPDATE
         \`productName\` = VALUES(\`productName\`),
         \`productCode\` = VALUES(\`productCode\`),
         \`condition\` = 'defective',
         \`defects\` = VALUES(\`defects\`),
         \`defectOther\` = VALUES(\`defectOther\`),
         \`destination\` = 'maintenance',
         \`usage\` = 'new',
         \`deliveredToMaintenanceAt\` = COALESCE(\`deliveredToMaintenanceAt\`, CURRENT_TIMESTAMP(3)),
         \`inspectedAt\` = COALESCE(\`inspectedAt\`, CURRENT_TIMESTAMP(3)),
         \`updatedAt\` = CURRENT_TIMESTAMP(3)`,
      tracking,
      productId,
      productName,
      productCode,
      defect,
      defectOther || null,
    );

    try {
      const { recordReturnTrackEvent } = await import("@/lib/cs/return-track");
      await recordReturnTrackEvent({
        trackingNumber: tracking,
        stage: "warehouse_captured",
        meta: { source: "unsold_stock", origin: "unsold_stock", productId, productName },
      });
    } catch (error) {
      console.warn("[return-track] unsold stock", error instanceof Error ? error.message : error);
    }
  }

  return { ok: true as const, count: trackings.length, trackings };
}

/** Remove a mistaken unsold-stock unit before tech grading. */
export async function deleteUnsoldStockLine(trackingNumberInput: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };

  const trackingNumber = String(trackingNumberInput || "").trim().slice(0, 64);
  if (!trackingNumber) return { ok: false as const, message: "رقم التتبع ناقص." };

  await ensureMaintenanceLifecycleColumns();
  await ensureBostaReturnCaptureTable();
  await ensureBostaReturnReviewTable();
  await ensureBostaReturnProductTable();

  const captures = await prisma.$queryRawUnsafe<Array<{ source: string | null }>>(
    `SELECT \`source\` FROM \`CsBostaReturnCapture\` WHERE \`trackingNumber\` = ? LIMIT 1`,
    trackingNumber,
  );
  const capture = captures[0];
  if (!capture) return { ok: false as const, message: "السطر مش موجود." };
  if (String(capture.source || "").trim() !== "unsold_stock") {
    return { ok: false as const, message: "الحذف لمخزون معيب (مخزن أونلاين) فقط." };
  }

  const graded = await prisma.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT 1 AS n FROM \`CsBostaReturnReview\`
      WHERE \`trackingNumber\` = ? AND \`gradedAt\` IS NOT NULL
      LIMIT 1`,
    trackingNumber,
  );
  if (graded[0]) {
    return { ok: false as const, message: "ممنوع الحذف بعد تقييم الفني." };
  }
  const gradedProduct = await prisma.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT 1 AS n FROM \`CsBostaReturnProduct\`
      WHERE \`trackingNumber\` = ? AND \`gradedAt\` IS NOT NULL
      LIMIT 1`,
    trackingNumber,
  );
  if (gradedProduct[0]) {
    return { ok: false as const, message: "ممنوع الحذف بعد تقييم الفني." };
  }

  await prisma.$executeRawUnsafe(
    `DELETE FROM \`CsBostaReturnProduct\` WHERE \`trackingNumber\` = ?`,
    trackingNumber,
  );
  await prisma.$executeRawUnsafe(
    `DELETE FROM \`CsBostaReturnReview\` WHERE \`trackingNumber\` = ?`,
    trackingNumber,
  );
  try {
    await prisma.$executeRawUnsafe(
      `DELETE FROM \`CsReturnTrackEvent\` WHERE \`trackingNumber\` = ?`,
      trackingNumber,
    );
  } catch {
    // Track table may be missing on older DBs.
  }
  await prisma.$executeRawUnsafe(
    `DELETE FROM \`CsBostaReturnCapture\` WHERE \`trackingNumber\` = ? AND \`source\` = 'unsold_stock'`,
    trackingNumber,
  );

  return { ok: true as const, message: "اتشال السطر من مخزون معيب.", trackingNumber };
}
