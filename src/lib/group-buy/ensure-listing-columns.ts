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

/** Safe ALTER for vendor listing kind and menu category on GbProductSubmission. */
export async function ensureGbListingColumns() {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      const prisma = getPrismaClient();
      if (!prisma) return;

      const specs: Array<{ column: string; sql: string }> = [
        {
          column: "listingKind",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `listingKind` VARCHAR(32) NOT NULL DEFAULT 'GROUP_BUY'",
        },
        {
          column: "menuCategoryId",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `menuCategoryId` INT NULL",
        },
        {
          column: "menuCategorySlug",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `menuCategorySlug` VARCHAR(191) NULL",
        },
        {
          column: "menuCategoryTitle",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `menuCategoryTitle` VARCHAR(191) NULL",
        },
        {
          column: "fakeReservedQuantity",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `fakeReservedQuantity` INT NOT NULL DEFAULT 0",
        },
        {
          column: "toolianoProductId",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `toolianoProductId` INT NULL",
        },
        {
          column: "storeSlug",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `storeSlug` VARCHAR(191) NULL",
        },
        {
          column: "galleryJson",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `galleryJson` TEXT NULL",
        },
        {
          column: "descriptionHtml",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `descriptionHtml` MEDIUMTEXT NULL",
        },
        {
          column: "specsJson",
          sql: "ALTER TABLE `GbProductSubmission` ADD COLUMN `specsJson` MEDIUMTEXT NULL",
        },
      ];

      for (const spec of specs) {
        if (!(await columnExists("GbProductSubmission", spec.column))) {
          await addColumn(spec.sql);
        }
      }

      try {
        await prisma.$executeRawUnsafe(
          "CREATE UNIQUE INDEX `GbProductSubmission_toolianoProductId_key` ON `GbProductSubmission` (`toolianoProductId`)",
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
