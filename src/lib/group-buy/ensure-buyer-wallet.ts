import "server-only";

import { getPrismaClient } from "@/lib/db";
import { GB_ORDER_STATUS, GB_ROLES, GB_WALLET_LEDGER } from "@/lib/group-buy/constants";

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

async function tableExists(table: string) {
  const prisma = getPrismaClient();
  if (!prisma) return false;
  if (!/^[A-Za-z0-9_]+$/.test(table)) return false;
  const rows = (await prisma.$queryRawUnsafe(`SHOW TABLES LIKE '${table}'`)) as unknown[];
  return Array.isArray(rows) && rows.length > 0;
}

async function execIgnoreDuplicate(sql: string) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  try {
    await prisma.$executeRawUnsafe(sql);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/Duplicate|exists|already/i.test(message)) {
      throw error;
    }
  }
}

async function addColumnIfMissing(table: string, column: string, sql: string) {
  if (!(await columnExists(table, column))) {
    await execIgnoreDuplicate(sql);
  }
}

async function backfillBuyerWallets() {
  const prisma = getPrismaClient();
  if (!prisma) return;

  const buyers = await prisma.gbUser.findMany({
    where: { role: GB_ROLES.BUYER },
    select: { id: true },
  });

  for (const buyer of buyers) {
    await prisma.gbWallet.upsert({
      where: { userId: buyer.id },
      create: { userId: buyer.id },
      update: {},
    });
  }

  const orders = await prisma.gbGroupBuyOrder.findMany({
    where: {
      status: {
        in: [
          GB_ORDER_STATUS.RESERVED_COD,
          GB_ORDER_STATUS.CAMPAIGN_ACTIVE,
          GB_ORDER_STATUS.SUCCEEDED,
          GB_ORDER_STATUS.FAILED,
        ],
      },
    },
    select: {
      id: true,
      buyerId: true,
      depositAmount: true,
      status: true,
    },
  });

  const { lockDepositForOrder, unlockDepositForOrder, applyDepositForOrder } = await import(
    "@/lib/group-buy/wallet"
  );

  for (const order of orders) {
    const locked = await prisma.gbWalletLedger.findFirst({
      where: { orderId: order.id, kind: GB_WALLET_LEDGER.DEPOSIT_LOCK },
      select: { id: true },
    });
    if (!locked) {
      await lockDepositForOrder(order.id);
    }

    if (order.status === GB_ORDER_STATUS.SUCCEEDED) {
      await applyDepositForOrder(order.id);
    } else if (order.status === GB_ORDER_STATUS.FAILED) {
      await unlockDepositForOrder(order.id);
    }
  }
}

/** Safe Hostinger ALTERs/CREATEs for buyer wallet + OTP columns. */
export async function ensureBuyerWalletSchema() {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      const prisma = getPrismaClient();
      if (!prisma) return;

      await addColumnIfMissing(
        "GbUser",
        "displayName",
        "ALTER TABLE `GbUser` ADD COLUMN `displayName` VARCHAR(191) NULL",
      );
      await addColumnIfMissing(
        "GbUser",
        "phoneVerifiedAt",
        "ALTER TABLE `GbUser` ADD COLUMN `phoneVerifiedAt` DATETIME(3) NULL",
      );
      await addColumnIfMissing(
        "GbUser",
        "referredByUserId",
        "ALTER TABLE `GbUser` ADD COLUMN `referredByUserId` VARCHAR(191) NULL",
      );
      await execIgnoreDuplicate("ALTER TABLE `GbUser` ADD INDEX `GbUser_phone_idx`(`phone`)");
      await execIgnoreDuplicate(
        "ALTER TABLE `GbUser` ADD INDEX `GbUser_referredByUserId_idx`(`referredByUserId`)",
      );

      await addColumnIfMissing(
        "GbGroupBuyOrder",
        "otpVerifiedAt",
        "ALTER TABLE `GbGroupBuyOrder` ADD COLUMN `otpVerifiedAt` DATETIME(3) NULL",
      );
      await addColumnIfMissing(
        "GbGroupBuyOrder",
        "depositPaidViaWallet",
        "ALTER TABLE `GbGroupBuyOrder` ADD COLUMN `depositPaidViaWallet` BOOLEAN NOT NULL DEFAULT false",
      );

      if (!(await tableExists("GbWallet"))) {
        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS \`GbWallet\` (
            \`id\` VARCHAR(191) NOT NULL,
            \`userId\` VARCHAR(191) NOT NULL,
            \`availableBalance\` DOUBLE NOT NULL DEFAULT 0,
            \`lockedBalance\` DOUBLE NOT NULL DEFAULT 0,
            \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            \`updatedAt\` DATETIME(3) NOT NULL,
            UNIQUE INDEX \`GbWallet_userId_key\`(\`userId\`),
            PRIMARY KEY (\`id\`)
          ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
        `);
      }

      if (!(await tableExists("GbWalletLedger"))) {
        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS \`GbWalletLedger\` (
            \`id\` VARCHAR(191) NOT NULL,
            \`walletId\` VARCHAR(191) NOT NULL,
            \`userId\` VARCHAR(191) NOT NULL,
            \`orderId\` VARCHAR(191) NULL,
            \`withdrawalId\` VARCHAR(191) NULL,
            \`kind\` VARCHAR(191) NOT NULL,
            \`amount\` DOUBLE NOT NULL,
            \`availableAfter\` DOUBLE NOT NULL,
            \`lockedAfter\` DOUBLE NOT NULL,
            \`note\` TEXT NULL,
            \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            INDEX \`GbWalletLedger_walletId_createdAt_idx\`(\`walletId\`, \`createdAt\`),
            INDEX \`GbWalletLedger_userId_createdAt_idx\`(\`userId\`, \`createdAt\`),
            INDEX \`GbWalletLedger_orderId_kind_idx\`(\`orderId\`, \`kind\`),
            PRIMARY KEY (\`id\`)
          ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
        `);
      }

      if (!(await tableExists("GbWalletWithdrawal"))) {
        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS \`GbWalletWithdrawal\` (
            \`id\` VARCHAR(191) NOT NULL,
            \`userId\` VARCHAR(191) NOT NULL,
            \`amount\` DOUBLE NOT NULL,
            \`method\` VARCHAR(191) NOT NULL,
            \`destination\` VARCHAR(191) NOT NULL,
            \`status\` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
            \`adminNote\` TEXT NULL,
            \`reviewedAt\` DATETIME(3) NULL,
            \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            \`updatedAt\` DATETIME(3) NOT NULL,
            INDEX \`GbWalletWithdrawal_userId_status_idx\`(\`userId\`, \`status\`),
            INDEX \`GbWalletWithdrawal_status_createdAt_idx\`(\`status\`, \`createdAt\`),
            PRIMARY KEY (\`id\`)
          ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
        `);
      }

      await backfillBuyerWallets();
    })().catch((error) => {
      ensurePromise = null;
      throw error;
    });
  }

  await ensurePromise;
}
