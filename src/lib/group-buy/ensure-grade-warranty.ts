import "server-only";

import { getPrismaClient } from "@/lib/db";

let ensurePromise: Promise<void> | null = null;

async function columnExists(table: string, column: string) {
  const prisma = getPrismaClient();
  if (!prisma) return false;
  const rows = (await prisma.$queryRawUnsafe(
    `SELECT 1 AS n FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
     LIMIT 1`,
    table,
    column,
  )) as Array<{ n: number }>;
  return Array.isArray(rows) && rows.length > 0;
}

async function addColumn(sql: string) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  try {
    await prisma.$executeRawUnsafe(sql);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/Duplicate column/i.test(message)) {
      throw error;
    }
  }
}

/** Safe ALTER for vendor grade and warranty fields on GbProductSubmission. */
export async function ensureGbGradeWarrantyColumns() {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      const prisma = getPrismaClient();
      if (!prisma) return;

      const specs: Array<{ column: string; sql: string }> = [
        {
          column: "warrantyPeriod",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `warrantyPeriod` VARCHAR(191) NULL",
        },
        {
          column: "warrantyType",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `warrantyType` VARCHAR(191) NULL",
        },
        {
          column: "defectNature",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `defectNature` VARCHAR(32) NULL",
        },
      ];

      for (const spec of specs) {
        if (!(await columnExists("GbProductSubmission", spec.column))) {
          await addColumn(spec.sql);
        }
      }
    })().catch((error) => {
      ensurePromise = null;
      throw error;
    });
  }

  await ensurePromise;
}
