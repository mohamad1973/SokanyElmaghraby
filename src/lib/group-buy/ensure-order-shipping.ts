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

/** Safe ALTER for shipping fields on GbGroupBuyOrder (Hostinger MySQL). */
export async function ensureGbOrderShippingColumns() {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      const prisma = getPrismaClient();
      if (!prisma) return;

      const specs: Array<{ column: string; sql: string }> = [
        {
          column: "customerName",
          sql: "ALTER TABLE `GbGroupBuyOrder` ADD COLUMN `customerName` VARCHAR(191) NULL",
        },
        {
          column: "phone",
          sql: "ALTER TABLE `GbGroupBuyOrder` ADD COLUMN `phone` VARCHAR(32) NULL",
        },
        {
          column: "governorate",
          sql: "ALTER TABLE `GbGroupBuyOrder` ADD COLUMN `governorate` VARCHAR(128) NULL",
        },
        {
          column: "area",
          sql: "ALTER TABLE `GbGroupBuyOrder` ADD COLUMN `area` VARCHAR(128) NULL",
        },
        {
          column: "address",
          sql: "ALTER TABLE `GbGroupBuyOrder` ADD COLUMN `address` TEXT NULL",
        },
        {
          column: "customerNote",
          sql: "ALTER TABLE `GbGroupBuyOrder` ADD COLUMN `customerNote` TEXT NULL",
        },
        {
          column: "toolianoOrderId",
          sql: "ALTER TABLE `GbGroupBuyOrder` ADD COLUMN `toolianoOrderId` INT NULL",
        },
      ];

      for (const spec of specs) {
        if (!(await columnExists("GbGroupBuyOrder", spec.column))) {
          await addColumn(spec.sql);
        }
      }

      try {
        await prisma.$executeRawUnsafe(
          "ALTER TABLE `GbGroupBuyOrder` ADD INDEX `GbGroupBuyOrder_toolianoOrderId_idx`(`toolianoOrderId`)",
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/Duplicate|exists/i.test(message)) {
          throw error;
        }
      }
    })().catch((error) => {
      ensurePromise = null;
      throw error;
    });
  }

  await ensurePromise;
}
