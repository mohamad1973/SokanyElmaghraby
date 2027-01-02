import "server-only";

import { getPrismaClient } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/security";
import {
  forceSetStoreAdminPassword,
  getStoreAdminEnvIdentity,
  verifyStoreAdminLogin,
} from "@/lib/store-admin-auth";
import { ensureSokanyAwbTables } from "@/lib/cs/sokany-waybill";
import {
  ensureTemimaShippingMultiplierTable,
  TEMIMA_SHIPPING_MULTIPLIER_SQL,
} from "@/lib/cs/temima-shipping-multiplier";
import {
  ensureMonaShippingMultiplierTable,
  MONA_SHIPPING_MULTIPLIER_SQL,
} from "@/lib/cs/mona-shipping-multiplier";

export type CsRole =
  | "agent"
  | "supervisor"
  | "admin"
  | "transfers"
  | "shipping"
  | "accounting"
  | "maintenance"
  | "maintenance_tech"
  | "courier_supervisor"
  | "courier"
  | "mona_courier"
  | "sc_manager"
  | "sc_staff"
  | "home_confirm"
  | "staff";

export const CS_ROLES: CsRole[] = [
  "agent",
  "supervisor",
  "admin",
  "transfers",
  "shipping",
  "accounting",
  "maintenance",
  "maintenance_tech",
  "courier_supervisor",
  "courier",
  "mona_courier",
  "sc_manager",
  "sc_staff",
  "home_confirm",
  "staff",
];

export function normalizeCsUsername(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, "");
}

export function syntheticCsEmail(username: string) {
  return `${normalizeCsUsername(username)}@cs.local`;
}

export function isElevatedCsRole(role: string | null | undefined) {
  return role === "supervisor" || role === "admin";
}

export function isCsAdminRole(role: string | null | undefined) {
  return role === "admin";
}

export function isTransfersRole(role: string | null | undefined) {
  return role === "transfers";
}

export function isShippingRole(role: string | null | undefined) {
  return role === "shipping";
}

export function isAccountingRole(role: string | null | undefined) {
  return role === "accounting";
}

/** رصيد تميمة / قيمة شحن أوردرات: أدمن · مشرف · حسابات — مش حساب سيد تميمة (shipping فقط). */
export function canAccessTemimaLedgerAccounts(input: {
  isAdmin?: boolean;
  isSupervisor?: boolean;
  isAccounting?: boolean;
  csIsSupervisor?: boolean;
}) {
  return Boolean(input.isAdmin || input.isSupervisor || input.isAccounting || input.csIsSupervisor);
}

export function parseCsRoles(raw: {
  role?: string | null;
  roles?: string | string[] | null;
  isSupervisor?: boolean;
  username?: string | null;
  email?: string | null;
}): CsRole[] {
  const listed = (Array.isArray(raw.roles) ? raw.roles.join(",") : String(raw.roles || ""))
    .split(",")
    .map((part) => part.trim())
    .filter((part): part is CsRole => CS_ROLES.includes(part as CsRole));
  const unique = [...new Set(listed)];
  if (unique.length) return unique;
  const single = CS_ROLES.includes(raw.role as CsRole) ? (raw.role as CsRole) : roleFromLegacy(raw);
  return [single];
}

const ADMIN_ALL_ROLES: CsRole[] = [
  "admin",
  "agent",
  "supervisor",
  "transfers",
  "shipping",
  "accounting",
  "maintenance",
  "maintenance_tech",
];

export function csFlagsFromRoles(roles: CsRole[]) {
  const hasAdmin = roles.includes("admin");
  const list = hasAdmin ? ADMIN_ALL_ROLES : roles.length ? roles : (["agent"] as CsRole[]);
  const isAccounting = hasAdmin || list.includes("accounting");
  const isHomeConfirm = roles.includes("home_confirm") || list.includes("home_confirm");
  const isAgent = hasAdmin || list.includes("agent");
  const isSupervisor = hasAdmin || list.includes("supervisor");
  return {
    roles: list,
    role: hasAdmin ? ("admin" as const) : list[0],
    isSupervisor,
    isAdmin: hasAdmin,
    isAgent,
    isTransfers: hasAdmin || list.includes("transfers"),
    isShipping: hasAdmin || list.includes("shipping"),
    isAccounting,
    isMaintenance: hasAdmin || list.includes("maintenance"),
    isMaintenanceTech: hasAdmin || list.includes("maintenance_tech"),
    isCourierSupervisor: list.includes("courier_supervisor"),
    isCourier: list.includes("courier"),
    isMonaCourier: list.includes("mona_courier"),
    isScManager: hasAdmin || list.includes("sc_manager"),
    isScStaff: list.includes("sc_staff"),
    isHomeConfirm,
    isStaff: list.includes("staff"),
    isHomeConfirmOnly: isHomeConfirm && !hasAdmin && !isSupervisor && !isAgent,
    isStaffOnly:
      list.includes("staff") &&
      !hasAdmin &&
      !isSupervisor &&
      !isAgent &&
      !isHomeConfirm &&
      !list.includes("transfers") &&
      !list.includes("shipping") &&
      !list.includes("accounting") &&
      !list.includes("maintenance") &&
      !list.includes("maintenance_tech") &&
      !list.includes("courier") &&
      !list.includes("courier_supervisor") &&
      !list.includes("mona_courier") &&
      !list.includes("sc_manager") &&
      !list.includes("sc_staff"),
    canAccessScCenters: hasAdmin || list.includes("sc_manager") || list.includes("sc_staff"),
    canAccessTransfers: hasAdmin || list.includes("transfers") || list.includes("supervisor"),
    canSeeOrders:
      hasAdmin ||
      isHomeConfirm ||
      list.some((role) => role === "agent" || role === "supervisor" || role === "admin" || role === "accounting"),
    canAccessMaintenanceHub:
      hasAdmin ||
      list.includes("maintenance") ||
      list.includes("maintenance_tech") ||
      isAccounting,
  };
}

export function normalizeCsRoles(input: string[] | undefined): CsRole[] {
  const unique = [...new Set((input || []).filter((role): role is CsRole => CS_ROLES.includes(role as CsRole)))];
  return unique;
}

export function canAccessTransfers(role: string | null | undefined) {
  return role === "transfers" || role === "supervisor" || role === "admin";
}

export function normalizeAgentPhone(value: string | null | undefined) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length < 10) return null;
  return digits;
}

/** @deprecated use role — kept for gradual migration of callers */
export function isSupervisorAgent(agent: {
  name?: string;
  email?: string;
  username?: string | null;
  role?: string | null;
  isSupervisor?: boolean;
}) {
  if (agent.role) return isElevatedCsRole(agent.role);
  if (agent.isSupervisor) return true;
  const u = normalizeCsUsername(agent.username || "");
  if (u === "mm") return true;
  return false;
}

function roleFromLegacy(agent: { isSupervisor?: boolean; username?: string | null; email?: string | null }): CsRole {
  const u = normalizeCsUsername(agent.username || agent.email?.split("@")[0] || "");
  if (u === "mm") return "admin";
  if (agent.isSupervisor) return "supervisor";
  return "agent";
}

let ensureCsTablesPromise: Promise<void> | null = null;
let bootstrapCsAdminPromise: Promise<void> | null = null;
/** After first successful light ensure in this process, skip ALTER/index probes. */
let csSchemaLightReady = false;

async function ensureCsSpeedIndexes(prisma: NonNullable<ReturnType<typeof getPrismaClient>>) {
  const wanted = [
    {
      name: "CsOrderConfirmation_confirmedAt_idx",
      sql: "CREATE INDEX `CsOrderConfirmation_confirmedAt_idx` ON `CsOrderConfirmation` (`confirmedAt`)",
    },
    {
      name: "CsOrderConfirmation_handedToCarrierAt_idx",
      sql: "CREATE INDEX `CsOrderConfirmation_handedToCarrierAt_idx` ON `CsOrderConfirmation` (`handedToCarrierAt`)",
    },
    {
      name: "CsOrderConfirmation_invoiceNumberAt_idx",
      sql: "CREATE INDEX `CsOrderConfirmation_invoiceNumberAt_idx` ON `CsOrderConfirmation` (`invoiceNumberAt`)",
    },
    {
      name: "CsOrderConfirmation_warehouseSheetPrinted_idx",
      sql: "CREATE INDEX `CsOrderConfirmation_warehouseSheetPrinted_idx` ON `CsOrderConfirmation` (`warehouseSheetPrinted`)",
    },
    {
      name: "CsOrderConfirmation_ship_status_confirmed_idx",
      sql: "CREATE INDEX `CsOrderConfirmation_ship_status_confirmed_idx` ON `CsOrderConfirmation` (`shippingCompany`, `status`, `confirmedAt`)",
    },
  ];
  const present = await prisma.$queryRawUnsafe<Array<{ INDEX_NAME: string }>>(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'CsOrderConfirmation'
       AND INDEX_NAME IN (${wanted.map(() => "?").join(", ")})`,
    ...wanted.map((index) => index.name),
  );
  const have = new Set(present.map((row) => row.INDEX_NAME));
  for (const index of wanted) {
    if (have.has(index.name)) continue;
    try {
      await prisma.$executeRawUnsafe(index.sql);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/Duplicate|already exists|1061/i.test(message)) {
        console.warn("[cs] speed index:", message.slice(0, 200));
      }
    }
  }
}

async function ensureCarrierWeekExtraColumns(prisma: NonNullable<ReturnType<typeof getPrismaClient>>) {
  for (const sql of [
    "ALTER TABLE `CsCarrierWeek` ADD COLUMN `carryKey` INT NOT NULL DEFAULT 0",
    "ALTER TABLE `CsCarrierWeek` ADD COLUMN `sourceWeekId` INT NULL",
    "ALTER TABLE `CsCarrierWeekLine` ADD COLUMN `orderTotal` DECIMAL(12,2) NOT NULL DEFAULT 0",
    "ALTER TABLE `CsCarrierWeekLine` ADD COLUMN `depositAmount` DECIMAL(12,2) NOT NULL DEFAULT 0",
    "ALTER TABLE `CsCarrierWeekLine` ADD COLUMN `sheetDay` VARCHAR(10) NULL",
  ]) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/Duplicate column|already exists|1060/i.test(message)) {
        console.warn("[cs] carrier week column:", message.slice(0, 200));
      }
    }
  }
  try {
    await prisma.$executeRawUnsafe("ALTER TABLE `CsCarrierWeek` DROP INDEX `CsCarrierWeek_company_week_key`");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/check that it exists|1091|Can't DROP|Unknown key|doesn't exist/i.test(message)) {
      console.warn("[cs] carry week old unique:", message.slice(0, 200));
    }
  }
  try {
    await prisma.$executeRawUnsafe(
      "CREATE UNIQUE INDEX `CsCarrierWeek_company_week_carry_key` ON `CsCarrierWeek` (`carrierCompany`, `weekStart`, `carryKey`)",
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/Duplicate|already exists|1061/i.test(message)) {
      console.warn("[cs] carry week unique:", message.slice(0, 200));
    }
  }
}

async function runEnsureCsTables() {
  const prisma = getPrismaClient();
  if (!prisma) return;

  const ready = await prisma.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT 1 AS n FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'CsOrderConfirmation'
       AND COLUMN_NAME = 'temimaSupervisorResult'
     LIMIT 1`,
  );
  if (ready.length) {
    const t0 = Date.now();
    if (!csSchemaLightReady) {
      await ensureCriticalCsOrderConfirmationColumns(prisma);
      await ensureCarrierWeekExtraColumns(prisma);
      await ensureTemimaShippingMultiplierTable(prisma);
      await ensureMonaShippingMultiplierTable(prisma);
      await ensureCsSpeedIndexes(prisma);
      csSchemaLightReady = true;
    }
    // KPI tables are lazy — only from /cs/my-tasks, /cs/daily-report, job-profile APIs.
    await ensureSokanyAwbTables();
    const { ensureScCenterTables } = await import("@/lib/cs/sc-centers");
    await ensureScCenterTables();
    const { ensureHomeConfirmTables } = await import("@/lib/cs/home-confirm");
    await ensureHomeConfirmTables();
    if (process.env.CS_PERF_LOG === "1") {
      console.info("[cs-perf] ensureCsTables fast-path ms=", Date.now() - t0);
    }
    return;
  }

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsAgent\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(191) NOT NULL,
      \`email\` VARCHAR(191) NOT NULL,
      \`username\` VARCHAR(191) NULL,
      \`passwordHash\` VARCHAR(191) NOT NULL,
      \`isActive\` BOOLEAN NOT NULL DEFAULT true,
      \`isSupervisor\` BOOLEAN NOT NULL DEFAULT false,
      \`role\` VARCHAR(32) NOT NULL DEFAULT 'agent',
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL,
      UNIQUE INDEX \`CsAgent_email_key\`(\`email\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsOrderConfirmation\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`wooOrderId\` INT NOT NULL,
      \`wooOrderNumber\` VARCHAR(191) NOT NULL,
      \`status\` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
      \`assignedAgentId\` INT NULL,
      \`customerSnapshot\` JSON NULL,
      \`failReason\` TEXT NULL,
      \`shippingCompany\` VARCHAR(64) NULL,
      \`handedToCarrier\` BOOLEAN NOT NULL DEFAULT false,
      \`deliveredToCustomer\` BOOLEAN NOT NULL DEFAULT false,
      \`customerFollowUp\` BOOLEAN NOT NULL DEFAULT false,
      \`handedToCarrierAt\` DATETIME(3) NULL,
      \`deliveredToCustomerAt\` DATETIME(3) NULL,
      \`customerFollowUpAt\` DATETIME(3) NULL,
      \`startedAt\` DATETIME(3) NULL,
      \`confirmedAt\` DATETIME(3) NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL,
      UNIQUE INDEX \`CsOrderConfirmation_wooOrderId_key\`(\`wooOrderId\`),
      INDEX \`CsOrderConfirmation_status_idx\`(\`status\`),
      INDEX \`CsOrderConfirmation_assignedAgentId_idx\`(\`assignedAgentId\`),
      INDEX \`CsOrderConfirmation_createdAt_idx\`(\`createdAt\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsChecklistAnswer\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`confirmationId\` INT NOT NULL,
      \`itemKey\` VARCHAR(191) NOT NULL,
      \`confirmed\` BOOLEAN NOT NULL DEFAULT false,
      \`value\` TEXT NULL,
      \`note\` TEXT NULL,
      \`updatedAt\` DATETIME(3) NOT NULL,
      UNIQUE INDEX \`CsChecklistAnswer_confirmationId_itemKey_key\`(\`confirmationId\`, \`itemKey\`),
      INDEX \`CsChecklistAnswer_confirmationId_idx\`(\`confirmationId\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsOrderAssignment\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`agentId\` INT NOT NULL,
      \`wooOrderNumberFrom\` INT NOT NULL,
      \`wooOrderNumberTo\` INT NOT NULL,
      \`createdById\` INT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      INDEX \`CsOrderAssignment_agentId_idx\`(\`agentId\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsStockAlert\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`productId\` INT NOT NULL,
      \`productName\` VARCHAR(191) NOT NULL,
      \`sku\` VARCHAR(191) NOT NULL DEFAULT '',
      \`model\` VARCHAR(191) NULL,
      \`stockQuantity\` INT NOT NULL DEFAULT 0,
      \`threshold\` INT NOT NULL DEFAULT 0,
      \`whatsappSent\` BOOLEAN NOT NULL DEFAULT false,
      \`notifiedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`resolvedAt\` DATETIME(3) NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL,
      INDEX \`CsStockAlert_productId_idx\`(\`productId\`),
      INDEX \`CsStockAlert_resolvedAt_idx\`(\`resolvedAt\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsReturnEvent\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`wooOrderId\` INT NULL,
      \`wooOrderNumber\` VARCHAR(191) NOT NULL DEFAULT '',
      \`productId\` INT NOT NULL,
      \`productName\` VARCHAR(191) NOT NULL,
      \`sku\` VARCHAR(191) NOT NULL DEFAULT '',
      \`quantity\` INT NOT NULL DEFAULT 1,
      \`reason\` VARCHAR(191) NOT NULL,
      \`reasonNote\` TEXT NULL,
      \`isManufacturingDefect\` BOOLEAN NOT NULL DEFAULT false,
      \`source\` VARCHAR(32) NOT NULL DEFAULT 'manual',
      \`createdByAgentId\` INT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL,
      INDEX \`CsReturnEvent_productId_idx\`(\`productId\`),
      INDEX \`CsReturnEvent_createdAt_idx\`(\`createdAt\`),
      INDEX \`CsReturnEvent_isManufacturingDefect_idx\`(\`isManufacturingDefect\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`AdminNotification\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`type\` VARCHAR(64) NOT NULL,
      \`refId\` INT NOT NULL,
      \`title\` VARCHAR(255) NOT NULL,
      \`body\` JSON NULL,
      \`status\` VARCHAR(32) NOT NULL DEFAULT 'unread',
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      INDEX \`AdminNotification_status_idx\`(\`status\`),
      INDEX \`AdminNotification_type_refId_idx\`(\`type\`, \`refId\`),
      INDEX \`AdminNotification_createdAt_idx\`(\`createdAt\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsCarrierWeek\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`carrierCompany\` VARCHAR(32) NOT NULL DEFAULT 'sayed_temima',
      \`weekStart\` DATETIME(3) NOT NULL,
      \`weekEnd\` DATETIME(3) NOT NULL,
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'open',
      \`cashDue\` DECIMAL(12,2) NOT NULL DEFAULT 0,
      \`cashPaid\` DECIMAL(12,2) NOT NULL DEFAULT 0,
      \`closedById\` INT NULL,
      \`closedAt\` DATETIME(3) NULL,
      \`monthId\` INT NULL,
      \`carryKey\` INT NOT NULL DEFAULT 0,
      \`sourceWeekId\` INT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE INDEX \`CsCarrierWeek_company_week_carry_key\`(\`carrierCompany\`, \`weekStart\`, \`carryKey\`),
      INDEX \`CsCarrierWeek_monthId_idx\`(\`monthId\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsCarrierWeekLine\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`weekId\` INT NOT NULL,
      \`confirmationId\` INT NOT NULL,
      \`wooOrderNumber\` VARCHAR(64) NOT NULL,
      \`disposition\` VARCHAR(24) NOT NULL,
      \`cashAmount\` DECIMAL(12,2) NOT NULL DEFAULT 0,
      \`orderTotal\` DECIMAL(12,2) NOT NULL DEFAULT 0,
      \`depositAmount\` DECIMAL(12,2) NOT NULL DEFAULT 0,
      \`sheetDay\` VARCHAR(10) NULL,
      \`isLarge\` BOOLEAN NOT NULL DEFAULT false,
      \`resolvesLineId\` INT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      INDEX \`CsCarrierWeekLine_weekId_idx\`(\`weekId\`),
      INDEX \`CsCarrierWeekLine_confirmationId_idx\`(\`confirmationId\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(TEMIMA_SHIPPING_MULTIPLIER_SQL);
  await prisma.$executeRawUnsafe(MONA_SHIPPING_MULTIPLIER_SQL);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsCarrierMonth\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`carrierCompany\` VARCHAR(32) NOT NULL DEFAULT 'sayed_temima',
      \`closeDate\` DATETIME(3) NOT NULL,
      \`shippingTotal\` DECIMAL(12,2) NOT NULL DEFAULT 0,
      \`shippingPaid\` DECIMAL(12,2) NOT NULL DEFAULT 0,
      \`closedById\` INT NULL,
      \`closedAt\` DATETIME(3) NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      UNIQUE INDEX \`CsCarrierMonth_company_close_key\`(\`carrierCompany\`, \`closeDate\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsCourierCashDay\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`courierAgentId\` INT NOT NULL,
      \`dayYmd\` VARCHAR(10) NOT NULL,
      \`amount\` DECIMAL(12,2) NOT NULL DEFAULT 0,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE INDEX \`CsCourierCashDay_courier_day_key\`(\`courierAgentId\`, \`dayYmd\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsTemimaSheetEdit\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`dayYmd\` VARCHAR(10) NOT NULL,
      \`confirmationId\` INT NOT NULL,
      \`kind\` VARCHAR(16) NOT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      UNIQUE INDEX \`CsTemimaSheetEdit_day_order_key\`(\`dayYmd\`, \`confirmationId\`),
      INDEX \`CsTemimaSheetEdit_dayYmd_idx\`(\`dayYmd\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsAssignmentRestamp\` (
      \`dayYmd\` VARCHAR(10) NOT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`dayYmd\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsOrderSyncState\` (
      \`id\` INT NOT NULL,
      \`nextPage\` INT NOT NULL DEFAULT 1,
      \`slowPage\` INT NOT NULL DEFAULT 1,
      \`historyDone\` BOOLEAN NOT NULL DEFAULT false,
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsTemimaSheetFreezeDay\` (
      \`dayYmd\` VARCHAR(10) NOT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`dayYmd\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsTemimaSheetFreeze\` (
      \`dayYmd\` VARCHAR(10) NOT NULL,
      \`confirmationId\` INT NOT NULL,
      PRIMARY KEY (\`dayYmd\`, \`confirmationId\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsOrderItemAdd\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`confirmationId\` INT NOT NULL,
      \`wooProductId\` INT NOT NULL,
      \`kind\` VARCHAR(16) NOT NULL DEFAULT 'add',
      \`productName\` VARCHAR(191) NOT NULL,
      \`quantity\` INT NOT NULL,
      \`unitPrice\` DECIMAL(12,2) NOT NULL,
      \`lineTotal\` DECIMAL(12,2) NOT NULL,
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'pending',
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`decidedAt\` DATETIME(3) NULL,
      INDEX \`CsOrderItemAdd_confirmationId_idx\`(\`confirmationId\`),
      INDEX \`CsOrderItemAdd_status_idx\`(\`status\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsMonaCourierAdjust\` (
      \`courierAgentId\` INT NOT NULL,
      \`collectedAmount\` DECIMAL(12,2) NULL,
      \`shippingAmount\` DECIMAL(12,2) NULL,
      \`remittedAmount\` DECIMAL(12,2) NULL,
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`courierAgentId\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsMonaCourierRemit\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`courierAgentId\` INT NOT NULL,
      \`amount\` DECIMAL(12,2) NOT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      INDEX \`CsMonaCourierRemit_courierAgentId_idx\`(\`courierAgentId\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsTemimaSheetCutoff\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`dayYmd\` VARCHAR(10) NOT NULL,
      \`minutes\` INT NOT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      UNIQUE INDEX \`CsTemimaSheetCutoff_dayYmd_key\`(\`dayYmd\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsAdSpendEntry\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`dateFrom\` VARCHAR(10) NOT NULL,
      \`dateTo\` VARCHAR(10) NOT NULL,
      \`amountEgp\` DECIMAL(12,2) NOT NULL,
      \`channel\` VARCHAR(64) NOT NULL DEFAULT '',
      \`note\` VARCHAR(255) NOT NULL DEFAULT '',
      \`createdBy\` INT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      INDEX \`CsAdSpendEntry_dateFrom_dateTo_idx\`(\`dateFrom\`, \`dateTo\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  const alters = [
    "ALTER TABLE `CsAgent` ADD COLUMN `isSupervisor` BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE `CsAgent` ADD COLUMN `username` VARCHAR(191) NULL",
    "ALTER TABLE `CsAgent` ADD COLUMN `role` VARCHAR(32) NOT NULL DEFAULT 'agent'",
    "ALTER TABLE `CsAgent` ADD COLUMN `phone` VARCHAR(32) NULL",
    "ALTER TABLE `CsAgent` ADD COLUMN `roles` VARCHAR(191) NULL",
    "ALTER TABLE `CsAgent` ADD COLUMN `courierAreas` TEXT NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `courierAgentId` INT NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `courierAssignedAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `courierOutcome` VARCHAR(16) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `courierRefusalReason` TEXT NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `shippingCompany` VARCHAR(64) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `handedToCarrier` BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `deliveredToCustomer` BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `customerFollowUp` BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `handedToCarrierAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `deliveredToCustomerAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `customerFollowUpAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `trackingNumber` VARCHAR(191) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `waybillPrinted` BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositAmount` DECIMAL(12,2) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositPaid` BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositPayMethod` VARCHAR(32) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositFromNumber` VARCHAR(32) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositInstapayName` VARCHAR(191) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositToPhone` VARCHAR(32) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositToMethod` VARCHAR(32) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositPaidAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositProofUrl` VARCHAR(512) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositApprovalStatus` VARCHAR(32) NOT NULL DEFAULT 'none'",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositApprovalRequestedAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositApprovalDecidedAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `depositAgentDecisionSeenAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `shippingAssignedAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `confirmationEditedAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `orderTotalDelta` DECIMAL(12,2) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `discountApprovalStatus` VARCHAR(32) NOT NULL DEFAULT 'none'",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `discountApprovalRequestedAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `discountApprovalDecidedAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `discountAgentDecisionSeenAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `salesOrderNumber` VARCHAR(64) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `postCancelInvoice` VARCHAR(16) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `postCancelSystemNo` VARCHAR(64) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `postCancelRefundPaid` BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `postCancelAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `invoiceNumber` VARCHAR(64) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `invoiceNumberAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `warehouseSheetPrinted` TINYINT(1) NOT NULL DEFAULT 0",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `bostaStatus` VARCHAR(64) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `bostaShippingFee` DECIMAL(12,2) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `bostaSyncedAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `bostaSyncError` VARCHAR(255) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `monaCourierId` INT NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `monaAssignedAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `monaOutcome` VARCHAR(16) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `monaRefusalReason` TEXT NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `monaSupervisorResult` VARCHAR(16) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `temimaSupervisorResult` VARCHAR(16) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `settlementDepositOverride` DECIMAL(12,2) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `parentConfirmationId` INT NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `fulfillmentKind` VARCHAR(16) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `assignedAt` DATETIME(3) NULL",
    "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `confirmedByAgentId` INT NULL",
    "ALTER TABLE `CsCarrierWeek` ADD COLUMN `carryKey` INT NOT NULL DEFAULT 0",
    "ALTER TABLE `CsCarrierWeek` ADD COLUMN `sourceWeekId` INT NULL",
    "ALTER TABLE `CsCarrierWeekLine` ADD COLUMN `orderTotal` DECIMAL(12,2) NOT NULL DEFAULT 0",
    "ALTER TABLE `CsCarrierWeekLine` ADD COLUMN `depositAmount` DECIMAL(12,2) NOT NULL DEFAULT 0",
    "ALTER TABLE `CsCarrierWeekLine` ADD COLUMN `sheetDay` VARCHAR(10) NULL",
  ];

  for (const sql of alters) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/Duplicate column|already exists|1060/i.test(message)) {
        console.warn("[cs] ensureCsTables ALTER warning:", message.slice(0, 200));
      }
    }
  }

  await ensureCriticalCsOrderConfirmationColumns(prisma);

  try {
    await prisma.$executeRawUnsafe(
      "CREATE UNIQUE INDEX `CsAgent_username_key` ON `CsAgent`(`username`)",
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/Duplicate|already exists|1061/i.test(message)) {
      console.warn("[cs] username index:", message.slice(0, 200));
    }
  }

  try {
    await prisma.$executeRawUnsafe(
      "CREATE INDEX `CsOrderConfirmation_confirmedByAgentId_idx` ON `CsOrderConfirmation` (`confirmedByAgentId`)",
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/Duplicate|already exists|1061/i.test(message)) {
      console.warn("[cs] confirmedByAgentId index:", message.slice(0, 200));
    }
  }

  try {
    await prisma.$executeRawUnsafe("ALTER TABLE `CsCarrierWeek` DROP INDEX `CsCarrierWeek_company_week_key`");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/check that it exists|1091|Can't DROP|Unknown key|doesn't exist/i.test(message)) {
      console.warn("[cs] carry week old unique:", message.slice(0, 200));
    }
  }
  try {
    await prisma.$executeRawUnsafe(
      "CREATE UNIQUE INDEX `CsCarrierWeek_company_week_carry_key` ON `CsCarrierWeek` (`carrierCompany`, `weekStart`, `carryKey`)",
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/Duplicate|already exists|1061/i.test(message)) {
      console.warn("[cs] carry week unique:", message.slice(0, 200));
    }
  }

  // Backfill username from email local-part when missing
  try {
    await prisma.$executeRawUnsafe(`
      UPDATE \`CsAgent\`
      SET \`username\` = LOWER(SUBSTRING_INDEX(\`email\`, '@', 1))
      WHERE (\`username\` IS NULL OR \`username\` = '') AND \`email\` IS NOT NULL AND \`email\` <> ''
    `);
  } catch {
    // ignore
  }

  // Sync role from legacy isSupervisor when still default agent
  try {
    await prisma.$executeRawUnsafe(`
      UPDATE \`CsAgent\` SET \`role\` = 'supervisor'
      WHERE \`isSupervisor\` = true AND (\`role\` IS NULL OR \`role\` = '' OR \`role\` = 'agent')
        AND LOWER(COALESCE(\`username\`, '')) <> 'mm'
    `);
    await prisma.$executeRawUnsafe(`
      UPDATE \`CsAgent\` SET \`role\` = 'admin',
        \`roles\` = 'admin,agent,supervisor,transfers,shipping,accounting,maintenance,maintenance_tech',
        \`isSupervisor\` = true
      WHERE LOWER(COALESCE(\`username\`, '')) = 'mm'
        OR \`role\` = 'admin'
        OR CONCAT(',', REPLACE(COALESCE(\`roles\`, ''), ' ', ''), ',') LIKE '%,admin,%'
    `);
    await prisma.$executeRawUnsafe(`
      UPDATE \`CsAgent\` SET \`roles\` = \`role\`
      WHERE \`roles\` IS NULL OR \`roles\` = ''
    `);
  } catch {
    // ignore
  }

  await ensureCsSpeedIndexes(prisma);
  await ensureSokanyAwbTables();
  const { ensureWarehouseSheetPrintBatchTable } = await import("@/lib/cs/warehouse-sheet-print");
  await ensureWarehouseSheetPrintBatchTable();
  const { ensureScCenterTables } = await import("@/lib/cs/sc-centers");
  await ensureScCenterTables();
  const { ensureHomeConfirmTables } = await import("@/lib/cs/home-confirm");
  await ensureHomeConfirmTables();
  // Daily report / job profile: lazy via their own ensure* on feature routes only.
  const { ensureOrderActivityTables, cleanupGuessedOrderActivityAttribution } = await import(
    "@/lib/cs/order-activity"
  );
  await ensureOrderActivityTables();
  await cleanupGuessedOrderActivityAttribution();
  csSchemaLightReady = true;
}

async function ensureCriticalCsOrderConfirmationColumns(
  prisma: NonNullable<ReturnType<typeof getPrismaClient>>,
) {
  const required = [
    {
      name: "invoiceNumberAt",
      sql: "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `invoiceNumberAt` DATETIME(3) NULL",
    },
    {
      name: "warehouseSheetPrinted",
      sql: "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `warehouseSheetPrinted` TINYINT(1) NOT NULL DEFAULT 0",
    },
    {
      name: "assignedAt",
      sql: "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `assignedAt` DATETIME(3) NULL",
    },
    {
      name: "confirmedByAgentId",
      sql: "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `confirmedByAgentId` INT NULL",
    },
  ] as const;

  async function presentColumns() {
    const rows = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT COLUMN_NAME AS colName FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'CsOrderConfirmation'
         AND COLUMN_NAME IN (${required.map(() => "?").join(", ")})`,
      ...required.map((col) => col.name),
    );
    return new Set(
      rows.map((row) => String(row.colName ?? row.COLNAME ?? row.COLUMN_NAME ?? Object.values(row)[0] ?? "")),
    );
  }

  let have = await presentColumns();
  for (const col of required) {
    if (have.has(col.name)) continue;
    try {
      console.error("[cs] adding critical column:", col.name);
      await prisma.$executeRawUnsafe(col.sql);
      have.add(col.name);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/Duplicate column|already exists|1060/i.test(message)) {
        have.add(col.name);
        continue;
      }
      console.error("[cs] critical column ALTER failed:", col.name, message.slice(0, 300));
      throw new Error(`فشل إضافة عمود ${col.name} على CsOrderConfirmation.`);
    }
  }

  have = await presentColumns();
  const missing = required.filter((col) => !have.has(col.name)).map((col) => col.name);
  if (missing.length) {
    console.error("[cs] critical columns still missing after ALTER:", missing.join(", "));
    // Do not cache a successful ensure when required columns are absent.
    throw new Error(`أعمدة CsOrderConfirmation ناقصة: ${missing.join(", ")}`);
  }

  try {
    await prisma.$executeRawUnsafe(`
      UPDATE \`CsOrderConfirmation\`
      SET \`invoiceNumberAt\` = COALESCE(\`updatedAt\`, \`confirmedAt\`, \`createdAt\`)
      WHERE \`invoiceNumber\` IS NOT NULL AND TRIM(\`invoiceNumber\`) <> ''
        AND \`invoiceNumberAt\` IS NULL
    `);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[cs] invoiceNumberAt backfill failed:", message.slice(0, 300));
  }
}

/** Idempotent schema migration for CS tables — safe to call before every CS query. */
export async function ensureCsTables(opts?: { force?: boolean }) {
  if (opts?.force) {
    ensureCsTablesPromise = null;
    csSchemaLightReady = false;
  }
  if (!ensureCsTablesPromise) {
    ensureCsTablesPromise = runEnsureCsTables().catch((error) => {
      ensureCsTablesPromise = null;
      csSchemaLightReady = false;
      throw error;
    });
  }
  await ensureCsTablesPromise;
}

type AgentRow = {
  id: number;
  name: string;
  email: string;
  username: string | null;
  passwordHash: string;
  isActive: boolean;
  isSupervisor: boolean;
  role: string;
  roles?: string | null;
  phone?: string | null;
};

async function findAgentByUsername(username: string): Promise<AgentRow | null> {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  const u = normalizeCsUsername(username);
  if (!u) return null;

  try {
    const rows = await prisma.$queryRawUnsafe<AgentRow[]>(
      `SELECT \`id\`, \`name\`, \`email\`, \`username\`, \`passwordHash\`, \`isActive\`, \`isSupervisor\`,
              COALESCE(\`role\`, 'agent') AS \`role\`, \`roles\`, \`phone\`
       FROM \`CsAgent\` WHERE LOWER(\`username\`) = ? LIMIT 1`,
      u,
    );
    if (rows[0]) return rows[0];
  } catch {
    // fall through
  }

  // Legacy: email local-part or full email
  try {
    const byEmail = await prisma.csAgent.findFirst({
      where: {
        OR: [{ email: u }, { email: syntheticCsEmail(u) }, { email: { startsWith: `${u}@` } }],
      },
    });
    if (byEmail) {
      return {
        id: byEmail.id,
        name: byEmail.name,
        email: byEmail.email,
        username: (byEmail as { username?: string | null }).username || u,
        passwordHash: byEmail.passwordHash,
        isActive: byEmail.isActive,
        isSupervisor: Boolean((byEmail as { isSupervisor?: boolean }).isSupervisor),
        role: (byEmail as { role?: string }).role || roleFromLegacy(byEmail as { isSupervisor?: boolean; username?: string }),
        roles: (byEmail as { roles?: string | null }).roles || null,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export async function authenticateCsAgent(usernameOrEmail: string, password: string) {
  const prisma = getPrismaClient();
  if (!prisma) return null;

  await ensureCsTables();
  await ensureCsAdminBootstrap();

  const agent = await findAgentByUsername(usernameOrEmail);
  if (!agent || !agent.isActive) return null;
  const agentUsername = normalizeCsUsername(agent.username || agent.email?.split("@")[0] || "");
  // The mm admin shares one password record with the store admin panel.
  const ok =
    agentUsername === "mm"
      ? await verifyStoreAdminLogin(getStoreAdminEnvIdentity().username, password)
      : await verifyPassword(password, agent.passwordHash);
  if (!ok) return null;

  const roles = parseCsRoles(agent);
  const flags = csFlagsFromRoles(roles);
  return {
    ...agent,
    username: agent.username || normalizeCsUsername(usernameOrEmail),
    role: flags.role,
    roles: flags.roles,
    isSupervisor: flags.isSupervisor,
  };
}

/**
 * Ensure a bootstrap CS admin (`mm`) exists once.
 * Never overwrites an existing password hash on later boots.
 */
export async function ensureCsAdminBootstrap() {
  if (!bootstrapCsAdminPromise) {
    bootstrapCsAdminPromise = runCsAdminBootstrap().catch((error) => {
      bootstrapCsAdminPromise = null;
      throw error;
    });
  }
  await bootstrapCsAdminPromise;
}

/** @deprecated use ensureCsAdminBootstrap */
export async function ensureDefaultCsAgent() {
  await ensureCsAdminBootstrap();
}

async function runCsAdminBootstrap() {
  const prisma = getPrismaClient();
  if (!prisma) return;

  await ensureCsTables();

  const existing = await findAgentByUsername("mm");
  if (existing) {
    // Keep existing credentials; only ensure admin flags without resetting password.
    try {
      await prisma.$executeRawUnsafe(
        `UPDATE \`CsAgent\` SET \`username\` = 'mm', \`isActive\` = true, \`isSupervisor\` = true,
         \`role\` = 'admin', \`updatedAt\` = NOW(3) WHERE \`id\` = ?`,
        existing.id,
      );
    } catch {
      await prisma.csAgent.update({
        where: { id: existing.id },
        data: { isActive: true, isSupervisor: true },
      });
    }
    return;
  }

  const email = syntheticCsEmail("mm");
  const bootstrapPassword =
    process.env.CS_BOOTSTRAP_ADMIN_PASSWORD || process.env.ADMIN_PASSWORD_MM || process.env.ADMIN_PASSWORD || "123456";
  const passwordHash = await hashPassword(bootstrapPassword);

  // First install only: create mm admin (does not wipe other agents if somehow present).
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`CsAgent\` (\`name\`, \`email\`, \`username\`, \`passwordHash\`, \`isActive\`, \`isSupervisor\`, \`role\`, \`createdAt\`, \`updatedAt\`)
       VALUES (?, ?, 'mm', ?, true, true, 'admin', NOW(3), NOW(3))`,
      "أدمن",
      email,
      passwordHash,
    );
  } catch {
    await prisma.csAgent.create({
      data: {
        name: "أدمن",
        email,
        passwordHash,
        isActive: true,
        isSupervisor: true,
      },
    });
    try {
      await prisma.$executeRawUnsafe(
        `UPDATE \`CsAgent\` SET \`username\` = 'mm', \`role\` = 'admin' WHERE \`email\` = ?`,
        email,
      );
    } catch {
      // ignore
    }
  }
}

export async function createCsAgent(input: {
  name: string;
  username: string;
  password: string;
  role?: CsRole;
  roles?: CsRole[];
  phone?: string | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };

  await ensureCsTables();
  const username = normalizeCsUsername(input.username);
  if (!username || username.length < 2) {
    return { ok: false as const, message: "اليوزرنيم قصير جداً." };
  }
  if (username === "mm") {
    return { ok: false as const, message: "هذا اليوزرنيم محجوز للأدمن." };
  }

  const exists = await findAgentByUsername(username);
  if (exists) return { ok: false as const, message: "اليوزرنيم مستخدم بالفعل." };

  const name = input.name.trim();
  if (name.length < 2) return { ok: false as const, message: "الاسم قصير جداً." };

  const roles = normalizeCsRoles(input.roles?.length ? input.roles : input.role ? [input.role] : ["agent"]);
  if (!roles.length) return { ok: false as const, message: "اختر صلاحية واحدة على الأقل." };
  const flags = csFlagsFromRoles(roles);
  const email = syntheticCsEmail(username);
  const passwordHash = await hashPassword(input.password);
  const phone = normalizeAgentPhone(input.phone);

  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`CsAgent\` (\`name\`, \`email\`, \`username\`, \`passwordHash\`, \`isActive\`, \`isSupervisor\`, \`role\`, \`roles\`, \`phone\`, \`createdAt\`, \`updatedAt\`)
       VALUES (?, ?, ?, ?, true, ?, ?, ?, ?, NOW(3), NOW(3))`,
      name,
      email,
      username,
      passwordHash,
      flags.isSupervisor,
      flags.role,
      flags.roles.join(","),
      phone,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/Duplicate|1062/i.test(message)) {
      return { ok: false as const, message: "اليوزرنيم مستخدم بالفعل." };
    }
    return { ok: false as const, message: "تعذر إنشاء الحساب." };
  }

  const agent = await findAgentByUsername(username);
  if (!agent) return { ok: false as const, message: "تم الإنشاء لكن تعذر الجلب." };
  return {
    ok: true as const,
    agent: { ...agent, role: flags.role, roles: flags.roles, isSupervisor: flags.isSupervisor, username, phone },
  };
}

export async function listCsAgents() {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  await ensureCsTables();
  try {
    const rows = await prisma.$queryRawUnsafe<
      Array<{
        id: number;
        name: string;
        email: string;
        username: string | null;
        isActive: boolean;
        isSupervisor: boolean;
        role: string;
        roles: string | null;
        phone: string | null;
        createdAt: Date;
      }>
    >(
      `SELECT \`id\`, \`name\`, \`email\`, \`username\`, \`isActive\`, \`isSupervisor\`,
              COALESCE(\`role\`, 'agent') AS \`role\`, \`roles\`, \`phone\`, \`createdAt\`
       FROM \`CsAgent\` ORDER BY \`name\` ASC`,
    );
    return rows.map((r) => {
      const flags = csFlagsFromRoles(parseCsRoles(r));
      return {
        ...r,
        username: r.username || normalizeCsUsername(r.email.split("@")[0] || ""),
        role: flags.role,
        roles: flags.roles,
        isSupervisor: flags.isSupervisor,
        phone: r.phone || null,
      };
    });
  } catch {
    await ensureCsTables();
    const fallback = await prisma.csAgent.findMany({ orderBy: { name: "asc" } });
    return fallback.map((r) => {
      const username =
        (r as { username?: string | null }).username ||
        normalizeCsUsername(r.email.split("@")[0] || "");
      const flags = csFlagsFromRoles(
        parseCsRoles({
          role: (r as { role?: string }).role,
          roles: (r as { roles?: string | null }).roles,
          isSupervisor: (r as { isSupervisor?: boolean }).isSupervisor,
          username,
        }),
      );
      return {
        ...r,
        username,
        role: flags.role,
        roles: flags.roles,
        isSupervisor: flags.isSupervisor,
      };
    });
  }
}

export async function listActiveCsAgents() {
  const all = await listCsAgents();
  return all.filter((a) => {
    if (!a.isActive) return false;
    const roles = ((a as { roles?: CsRole[] }).roles || [a.role]) as CsRole[];
    if (roles.includes("sc_staff") || (roles.includes("sc_manager") && !roles.some((role) => role === "agent" || role === "supervisor" || role === "admin"))) {
      return false;
    }
    return true;
  });
}

export async function getCsAgentById(id: number) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  await ensureCsTables();
  try {
    const rows = await prisma.$queryRawUnsafe<AgentRow[]>(
      `SELECT \`id\`, \`name\`, \`email\`, \`username\`, \`passwordHash\`, \`isActive\`, \`isSupervisor\`,
              COALESCE(\`role\`, 'agent') AS \`role\`, \`roles\`, \`phone\`
       FROM \`CsAgent\` WHERE \`id\` = ? LIMIT 1`,
      id,
    );
    const r = rows[0];
    if (!r) return null;
    const flags = csFlagsFromRoles(parseCsRoles(r));
    return {
      ...r,
      role: flags.role,
      roles: flags.roles,
      isSupervisor: flags.isSupervisor,
      username: r.username || "",
      phone: r.phone || null,
    };
  } catch {
    return prisma.csAgent.findUnique({ where: { id } });
  }
}

export async function updateCsAgentByAdmin(input: {
  id: number;
  role?: CsRole;
  roles?: CsRole[];
  isActive?: boolean;
  name?: string;
  password?: string;
  phone?: string | null;
  actorId?: number;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();

  const agent = await getCsAgentById(input.id);
  if (!agent) return { ok: false as const, message: "المستخدم غير موجود." };

  const username = normalizeCsUsername(
    (agent as { username?: string }).username || agent.email?.split("@")[0] || "",
  );
  if (username === "mm" && input.roles && !input.roles.includes("admin")) {
    return { ok: false as const, message: "لا يمكن تغيير دور الأدمن mm." };
  }
  if (username === "mm" && input.role && input.role !== "admin") {
    return { ok: false as const, message: "لا يمكن تغيير دور الأدمن mm." };
  }
  if (username === "mm" && input.isActive === false) {
    return { ok: false as const, message: "لا يمكن تعطيل الأدمن mm." };
  }

  const currentRoles = parseCsRoles(agent as { role?: string; roles?: string | null; isSupervisor?: boolean; username?: string });
  const nextRoles = input.roles?.length
    ? normalizeCsRoles(input.roles)
    : input.role
      ? normalizeCsRoles([input.role])
      : currentRoles;
  if (!nextRoles.length) return { ok: false as const, message: "اختر صلاحية واحدة على الأقل." };
  const flags = csFlagsFromRoles(nextRoles);
  const name = input.name?.trim() || agent.name;
  const isActive = input.isActive ?? agent.isActive;
  const phone =
    input.phone !== undefined
      ? normalizeAgentPhone(input.phone)
      : ((agent as { phone?: string | null }).phone || null);
  let passwordHash = agent.passwordHash;
  const sharedPassword = username === "mm" && input.password ? String(input.password) : "";
  if (sharedPassword) {
    if (Number(input.actorId) !== Number(agent.id)) {
      return { ok: false as const, message: "تغيير باسورد الأدمن mm متاح لحساب mm نفسه فقط." };
    }
    if (sharedPassword.length < 8) {
      return { ok: false as const, message: "باسورد الأدمن mm لازم 8 أحرف على الأقل." };
    }
  } else if (input.password && input.password.length >= 6) {
    passwordHash = await hashPassword(input.password);
  }

  try {
    await prisma.$executeRawUnsafe(
      `UPDATE \`CsAgent\` SET \`name\` = ?, \`role\` = ?, \`roles\` = ?, \`isSupervisor\` = ?, \`isActive\` = ?,
       \`passwordHash\` = ?, \`phone\` = ?, \`updatedAt\` = NOW(3) WHERE \`id\` = ?`,
      name,
      flags.role,
      flags.roles.join(","),
      flags.isSupervisor,
      isActive,
      passwordHash,
      phone,
      input.id,
    );
  } catch {
    return { ok: false as const, message: "تعذر التحديث." };
  }

  if (sharedPassword) {
    const saved = await forceSetStoreAdminPassword(sharedPassword);
    if (!saved.ok) return saved;
  }

  const updated = await getCsAgentById(input.id);
  return { ok: true as const, agent: updated };
}

export async function deleteCsAgentByAdmin(id: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();
  const agent = await getCsAgentById(id);
  if (!agent) return { ok: false as const, message: "المستخدم غير موجود." };
  const username = normalizeCsUsername(
    (agent as { username?: string }).username || agent.email?.split("@")[0] || "",
  );
  if (username === "mm") return { ok: false as const, message: "لا يمكن حذف الأدمن mm." };

  try {
    await prisma.csAgent.delete({ where: { id } });
  } catch {
    return { ok: false as const, message: "تعذر الحذف." };
  }
  return { ok: true as const };
}
