import "server-only";

import { getPrismaClient } from "@/lib/db";
import { waybillOrSettlementCollectSplit } from "@/lib/cs/order-window";
import { usesSokanyWaybillPrint } from "@/lib/cs/sokany-waybill-types";
import {
  buildSokanyTracking,
  code128Svg,
  ensureSokanyAwbTables,
  getCsCarrierByCode,
  toSokanyPrintPayload,
} from "@/lib/cs/sokany-waybill";
import { stampCsActorOnNotes } from "@/lib/cs/bosta-waybill";
import {
  cancelBostaDelivery,
  createBostaDelivery,
  fetchCsBostaDelivery,
  findBostaDeliveryByBusinessReference,
  readBostaLiveDetails,
  readBostaPackageDescription,
  updateBostaDeliveryCod,
} from "@/lib/shipping/bosta-client";
import { getAdminOrder } from "@/lib/orders";

export type WaybillPackageLine = {
  index: number;
  name: string;
  quantity: number;
  lineTotal: number;
  sku: string;
};

export type WaybillPackageAllocation = {
  lineIndex: number;
  quantity: number;
};

export type WaybillPackageRow = {
  id: number;
  confirmationId: number;
  packageIndex: number;
  tracking: string;
  carrierCode: string;
  provider: "bosta" | "sokany";
  cod: number;
  description: string;
  itemsCount: number;
  lines: WaybillPackageLine[];
  bostaDeliveryId: string | null;
  status: string;
  printedAt: string | null;
  packageCount: number;
};

export function catalogTotalUnits(lines: WaybillPackageLine[]) {
  return lines.reduce((sum, line) => sum + Math.max(1, Math.floor(Number(line.quantity) || 1)), 0);
}

function sliceCatalogLine(line: WaybillPackageLine, quantity: number): WaybillPackageLine {
  const qty = Math.max(1, Math.floor(quantity));
  const unit = line.quantity > 0 ? line.lineTotal / line.quantity : 0;
  return {
    index: line.index,
    name: line.name,
    quantity: qty,
    lineTotal: Math.round(unit * qty * 100) / 100,
    sku: line.sku,
  };
}

let tableReady: Promise<void> | null = null;

export async function ensureWaybillPackageTable() {
  if (!tableReady) {
    tableReady = (async () => {
      const prisma = getPrismaClient();
      if (!prisma) return;
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`CsWaybillPackage\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`confirmationId\` INT NOT NULL,
          \`packageIndex\` INT NOT NULL,
          \`tracking\` VARCHAR(64) NOT NULL,
          \`carrierCode\` VARCHAR(32) NOT NULL,
          \`provider\` VARCHAR(16) NOT NULL,
          \`cod\` DECIMAL(12,2) NOT NULL DEFAULT 0,
          \`description\` TEXT NOT NULL,
          \`itemsCount\` INT NOT NULL DEFAULT 1,
          \`lines\` JSON NOT NULL,
          \`bostaDeliveryId\` VARCHAR(64) NULL,
          \`status\` VARCHAR(24) NOT NULL DEFAULT 'draft',
          \`printedAt\` DATETIME(3) NULL,
          \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`CsWaybillPackage_tracking_key\` (\`tracking\`),
          UNIQUE KEY \`CsWaybillPackage_conf_pkg\` (\`confirmationId\`, \`packageIndex\`),
          INDEX \`CsWaybillPackage_confirmationId_idx\` (\`confirmationId\`)
        ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
      `);
      try {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE \`CsWaybillPackage\` ADD COLUMN \`printedAt\` DATETIME(3) NULL`,
        );
      } catch {
        /* column already exists */
      }
    })().catch((error) => {
      tableReady = null;
      throw error;
    });
  }
  await tableReady;
}

function moneyOf(value: unknown) {
  const n = Number(String(value ?? "").replace(/,/g, "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

export function extractOrderLines(snapshot: Record<string, unknown> | null | undefined): WaybillPackageLine[] {
  const items = Array.isArray(snapshot?.items) ? (snapshot!.items as Array<Record<string, unknown>>) : [];
  const lines: WaybillPackageLine[] = [];
  items.forEach((item, index) => {
    if (!item || typeof item !== "object") return;
    const role = String(item.role || "").trim();
    if (role === "returning") return;
    const name = String(item.name || "").replace(/\s+/g, " ").trim();
    if (!name) return;
    const quantity = Math.max(1, Math.floor(Number(item.quantity) || 1));
    let lineTotal = moneyOf(item.total);
    if (lineTotal <= 0) {
      const unit = moneyOf(item.price ?? item.unitPrice);
      lineTotal = Math.round(unit * quantity * 100) / 100;
    }
    lines.push({
      index,
      name,
      quantity,
      lineTotal,
      sku: String(item.sku || "").trim(),
    });
  });
  return lines;
}

/** Package item totals (or unit counts as fallback weights). */
function packageGrosses(packages: Array<{ lines: WaybillPackageLine[] }>) {
  return packages.map((pkg) => {
    const sum = pkg.lines.reduce((acc, line) => acc + Math.max(0, Number(line.lineTotal) || 0), 0);
    if (sum > 0) return Math.round(sum * 100) / 100;
    return pkg.lines.reduce((acc, line) => acc + Math.max(1, Number(line.quantity) || 0), 0);
  });
}

/**
 * Split net COD across packages.
 * With deposit + depositPackageIndex: other packages keep full item totals;
 * the chosen package absorbs the deposit (COD = its items − deposit), rounded so sum = net.
 */
export function allocatePackageCods(
  packages: Array<{ lines: WaybillPackageLine[] }>,
  netCollect: number,
  opts?: { deposit?: number; depositPackageIndex?: number },
): number[] {
  const net = Math.max(0, Math.round(Number(netCollect) * 100) / 100);
  if (packages.length === 0) return [];

  const deposit = Math.max(0, Math.round(Number(opts?.deposit || 0) * 100) / 100);
  const bearerRaw = Number(opts?.depositPackageIndex);
  const bearerIndex =
    deposit > 0 && Number.isInteger(bearerRaw) && bearerRaw >= 0 && bearerRaw < packages.length
      ? bearerRaw
      : -1;

  if (bearerIndex >= 0) {
    const grosses = packageGrosses(packages);
    const codes = grosses.map((gross, index) => (index === bearerIndex ? 0 : gross));
    const othersSum = Math.round(codes.reduce((a, b) => a + b, 0) * 100) / 100;
    codes[bearerIndex] = Math.max(0, Math.round((net - othersSum) * 100) / 100);
    return codes;
  }

  const weights = packageGrosses(packages);
  const weightTotal = weights.reduce((a, b) => a + b, 0);
  if (weightTotal <= 0) return packages.map(() => 0);
  const codes: number[] = [];
  let assigned = 0;
  for (let i = 0; i < packages.length; i += 1) {
    if (i === packages.length - 1) {
      codes.push(Math.round((net - assigned) * 100) / 100);
      break;
    }
    const share = Math.round(((net * weights[i]) / weightTotal) * 100) / 100;
    codes.push(share);
    assigned += share;
  }
  return codes;
}

/**
 * Recompute frozen package COD from live deposit/net without deleting packages.
 * Fixes splits saved before deposit was paid/approved (e.g. 4125+4125 instead of net 7750).
 */
export async function reallocateWaybillPackageCodsFromLiveMoney(confirmationId: number): Promise<{
  ok: boolean;
  changed: boolean;
  netCollect: number | null;
  message?: string;
}> {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false, changed: false, netCollect: null, message: "قاعدة البيانات غير متصلة." };
  if (!Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: false, changed: false, netCollect: null, message: "الأوردر غير موجود." };
  }

  await ensureWaybillPackageTable();
  const packages = await queryWaybillPackages(confirmationId);
  if (packages.length < 2) {
    return { ok: true, changed: false, netCollect: null };
  }

  const confirmation = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    select: {
      customerSnapshot: true,
      depositAmount: true,
      depositPaid: true,
      depositApprovalStatus: true,
      orderTotalDelta: true,
      discountApprovalStatus: true,
      invoiceNumber: true,
    } as never,
  });
  if (!confirmation) {
    return { ok: false, changed: false, netCollect: null, message: "الأوردر غير موجود." };
  }
  const typed = confirmation as {
    customerSnapshot: unknown;
    depositAmount?: unknown;
    depositPaid?: boolean | null;
    depositApprovalStatus?: string | null;
    orderTotalDelta?: unknown;
    discountApprovalStatus?: string | null;
    invoiceNumber?: string | null;
  };

  const split = waybillOrSettlementCollectSplit({
    customerSnapshot: typed.customerSnapshot,
    depositAmount: typed.depositAmount,
    depositPaid: typed.depositPaid,
    depositApprovalStatus: typed.depositApprovalStatus,
    orderTotalDelta: typed.orderTotalDelta,
    discountApprovalStatus: typed.discountApprovalStatus,
    keepCancelledValue: true,
    freshPaymentState: true,
  });
  const net = split.net;
  const deposit = Math.max(0, Math.round(Number(split.deposit || 0) * 100) / 100);
  const currentSum = Math.round(packages.reduce((sum, pkg) => sum + pkg.cod, 0) * 100) / 100;
  if (Math.abs(currentSum - net) < 0.02) {
    return { ok: true, changed: false, netCollect: net };
  }

  const builtPkgs = packages.map((pkg) => ({ lines: pkg.lines }));
  const grosses = packageGrosses(builtPkgs);
  let depositPackageIndex: number | undefined;
  if (deposit > 0) {
    let bestIndex = 0;
    let bestGap = -1;
    for (let i = 0; i < packages.length; i += 1) {
      const gap = Math.round((grosses[i] - packages[i].cod) * 100) / 100;
      if (gap > bestGap) {
        bestGap = gap;
        bestIndex = i;
      }
    }
    depositPackageIndex = Math.abs(bestGap - deposit) <= 1 || bestGap > 0 ? bestIndex : 0;
  }

  const cods = allocatePackageCods(builtPkgs, net, {
    deposit,
    depositPackageIndex,
  });
  const codSum = Math.round(cods.reduce((a, b) => a + b, 0) * 100) / 100;
  if (Math.abs(codSum - net) > 0.02) {
    return {
      ok: false,
      changed: false,
      netCollect: net,
      message: "تعذر إعادة توزيع قيم البوالص لتساوي صافي الأوردر.",
    };
  }

  for (let i = 0; i < packages.length; i += 1) {
    if (Math.abs(packages[i].cod - cods[i]) < 0.02) continue;
    await prisma.$executeRawUnsafe(
      `UPDATE \`CsWaybillPackage\` SET \`cod\` = ?, \`updatedAt\` = NOW(3) WHERE \`id\` = ?`,
      cods[i],
      packages[i].id,
    );
    packages[i] = { ...packages[i], cod: cods[i] };
  }

  const snap = (typed.customerSnapshot || {}) as Record<string, unknown>;
  const invoiceNumber = String(typed.invoiceNumber || "").trim() || null;
  for (const pkg of packages) {
    if (pkg.provider !== "sokany") continue;
    await upsertSokanyPackageWaybill({
      confirmationId,
      pkg,
      snap,
      invoiceNumber,
      packageCount: packages.length,
    });
  }

  return { ok: true, changed: true, netCollect: net };
}

function describeLines(lines: WaybillPackageLine[]) {
  const parts = lines.map((line) => (line.quantity > 1 ? `${line.name} ×${line.quantity}` : line.name));
  const count = lines.reduce((acc, line) => acc + line.quantity, 0);
  return {
    description: parts.join(" — ").replace(/\s+/g, " ").trim().slice(0, 500) || "شحنة مقسّمة",
    itemsCount: Math.max(1, count || 1),
  };
}

export function buildPackageTracking(input: {
  provider: "bosta" | "sokany";
  carrierCode: string;
  wooOrderNumber: string;
  packageIndex: number;
}) {
  const order = String(input.wooOrderNumber || "").replace(/^#/, "").replace(/\s+/g, "").slice(0, 28) || "0";
  if (input.provider === "sokany") {
    const base = buildSokanyTracking(input.carrierCode, order);
    return `${base}-P${input.packageIndex}`;
  }
  return `WB-${order}-P${input.packageIndex}`;
}

function mapRow(row: {
  id: number | bigint;
  confirmationId: number | bigint;
  packageIndex: number | bigint;
  tracking: string;
  carrierCode: string;
  provider: string;
  cod: unknown;
  description: string;
  itemsCount: number | bigint;
  lines: unknown;
  bostaDeliveryId: string | null;
  status: string;
  printedAt?: Date | string | null;
  packageCount?: number;
}): WaybillPackageRow {
  let lines: WaybillPackageLine[] = [];
  try {
    const parsed = typeof row.lines === "string" ? JSON.parse(row.lines) : row.lines;
    if (Array.isArray(parsed)) lines = parsed as WaybillPackageLine[];
  } catch {
    lines = [];
  }
  const printedRaw = row.printedAt;
  const printedAt =
    printedRaw instanceof Date
      ? printedRaw.toISOString()
      : printedRaw
        ? String(printedRaw)
        : null;
  return {
    id: Number(row.id),
    confirmationId: Number(row.confirmationId),
    packageIndex: Number(row.packageIndex),
    tracking: row.tracking,
    carrierCode: row.carrierCode,
    provider: row.provider === "bosta" ? "bosta" : "sokany",
    cod: moneyOf(row.cod),
    description: row.description || "",
    itemsCount: Number(row.itemsCount) || 1,
    lines,
    bostaDeliveryId: row.bostaDeliveryId || null,
    status: row.status || "draft",
    printedAt,
    packageCount: row.packageCount || 0,
  };
}

async function queryWaybillPackages(confirmationId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return [] as WaybillPackageRow[];
  await ensureWaybillPackageTable();
  const rows = await prisma.$queryRawUnsafe<
    Array<{
      id: number;
      confirmationId: number;
      packageIndex: number;
      tracking: string;
      carrierCode: string;
      provider: string;
      cod: unknown;
      description: string;
      itemsCount: number;
      lines: unknown;
      bostaDeliveryId: string | null;
      status: string;
      printedAt?: Date | string | null;
    }>
  >(
    `SELECT * FROM \`CsWaybillPackage\` WHERE \`confirmationId\` = ? ORDER BY \`packageIndex\` ASC`,
    confirmationId,
  );
  const count = rows.length;
  return rows.map((row) => mapRow({ ...row, packageCount: count }));
}

async function upsertSokanyPackageWaybill(input: {
  confirmationId: number;
  pkg: WaybillPackageRow;
  snap: Record<string, unknown>;
  invoiceNumber: string | null;
  packageCount: number;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  await ensureSokanyAwbTables();
  const carrier = await getCsCarrierByCode(input.pkg.carrierCode);
  const returnFee = carrier?.defaultReturnFee ?? 75;
  const printSnap = {
    ...input.snap,
    items: input.pkg.lines.map((line) => ({
      name: line.name,
      quantity: line.quantity,
      total: String(line.lineTotal),
      sku: line.sku,
    })),
    waybillPackageIndex: input.pkg.packageIndex,
    waybillPackageCount: input.packageCount,
    waybillPackageLabel: `مقسّم · جزء ${input.pkg.packageIndex} من ${input.packageCount}`,
  };
  const existing = await prisma.$queryRawUnsafe<Array<{ id: number }>>(
    `SELECT id FROM CsSokanyWaybill WHERE tracking = ? LIMIT 1`,
    input.pkg.tracking,
  );
  if (existing[0]) {
    await prisma.$executeRawUnsafe(
      `UPDATE CsSokanyWaybill
       SET description = ?, itemsCount = ?, cod = ?, snapshot = ?, invoiceNumber = COALESCE(?, invoiceNumber),
           confirmationId = ?, carrierCode = ?, updatedAt = NOW(3)
       WHERE tracking = ?`,
      input.pkg.description,
      input.pkg.itemsCount,
      input.pkg.cod,
      JSON.stringify(printSnap),
      input.invoiceNumber,
      input.confirmationId,
      input.pkg.carrierCode,
      input.pkg.tracking,
    );
    return;
  }
  await prisma.$executeRawUnsafe(
    `INSERT INTO CsSokanyWaybill
      (tracking, confirmationId, carrierCode, kind, cod, returnFee, description, itemsCount, snapshot, invoiceNumber, barcodePayload, status, createdAt, updatedAt)
     VALUES (?, ?, ?, 'delivery', ?, ?, ?, ?, ?, ?, ?, 'created', NOW(3), NOW(3))`,
    input.pkg.tracking,
    input.confirmationId,
    input.pkg.carrierCode,
    input.pkg.cod,
    returnFee,
    input.pkg.description,
    input.pkg.itemsCount,
    JSON.stringify(printSnap),
    input.invoiceNumber,
    input.pkg.tracking,
  );
}

/** Keep split packages on the confirmation's current shipping company. */
export async function alignWaybillPackagesToShippingCompany(confirmationId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  await ensureWaybillPackageTable();
  const packages = await queryWaybillPackages(confirmationId);
  if (packages.length < 2) return;

  const confirmation = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    select: {
      shippingCompany: true,
      wooOrderNumber: true,
      customerSnapshot: true,
      invoiceNumber: true,
    } as never,
  });
  if (!confirmation) return;
  const typed = confirmation as {
    shippingCompany: string | null;
    wooOrderNumber: string;
    customerSnapshot: unknown;
    invoiceNumber?: string | null;
  };
  const carrierCode = String(typed.shippingCompany || "").trim();
  if (!carrierCode) return;

  const provider: "bosta" | "sokany" = usesSokanyWaybillPrint(carrierCode) ? "sokany" : "bosta";
  const snap = (typed.customerSnapshot || {}) as Record<string, unknown>;
  const invoiceNumber = String(typed.invoiceNumber || "").trim() || null;

  for (const pkg of packages) {
    if (provider === "sokany") {
      const tracking = buildPackageTracking({
        provider,
        carrierCode,
        wooOrderNumber: typed.wooOrderNumber,
        packageIndex: pkg.packageIndex,
      });
      const needsRewrite =
        pkg.provider !== "sokany" ||
        pkg.carrierCode !== carrierCode ||
        pkg.tracking !== tracking ||
        Boolean(pkg.bostaDeliveryId);
      if (needsRewrite) {
        await prisma.$executeRawUnsafe(
          `UPDATE \`CsWaybillPackage\`
           SET \`tracking\` = ?, \`carrierCode\` = ?, \`provider\` = 'sokany', \`bostaDeliveryId\` = NULL,
               \`status\` = IF(\`status\` = 'draft', 'created', \`status\`), \`updatedAt\` = NOW(3)
           WHERE \`id\` = ?`,
          tracking,
          carrierCode,
          pkg.id,
        );
      }
      const aligned = {
        ...pkg,
        tracking,
        carrierCode,
        provider: "sokany" as const,
        bostaDeliveryId: null,
        status: pkg.status === "draft" ? "created" : pkg.status,
      };
      await upsertSokanyPackageWaybill({
        confirmationId,
        pkg: aligned,
        snap,
        invoiceNumber,
        packageCount: packages.length,
      });
      continue;
    }

    const alreadyBosta =
      pkg.provider === "bosta" &&
      pkg.carrierCode === "bosta" &&
      !String(pkg.tracking || "").startsWith("SK-");
    if (alreadyBosta) continue;

    const tracking = buildPackageTracking({
      provider: "bosta",
      carrierCode: "bosta",
      wooOrderNumber: typed.wooOrderNumber,
      packageIndex: pkg.packageIndex,
    });
    await prisma.$executeRawUnsafe(
      `UPDATE \`CsWaybillPackage\`
       SET \`tracking\` = ?, \`carrierCode\` = 'bosta', \`provider\` = 'bosta', \`bostaDeliveryId\` = NULL,
           \`status\` = 'draft', \`printedAt\` = NULL, \`updatedAt\` = NOW(3)
       WHERE \`id\` = ?`,
      tracking,
      pkg.id,
    );
  }
}

export async function listWaybillPackages(confirmationId: number) {
  await alignWaybillPackagesToShippingCompany(confirmationId);
  return queryWaybillPackages(confirmationId);
}

function normalizePackageInput(
  pkg: { allocations?: WaybillPackageAllocation[]; lineIndexes?: number[] },
  catalog: WaybillPackageLine[],
): WaybillPackageAllocation[] {
  if (Array.isArray(pkg.allocations) && pkg.allocations.length) {
    return pkg.allocations
      .map((row) => ({
        lineIndex: Number(row.lineIndex),
        quantity: Math.max(0, Math.floor(Number(row.quantity) || 0)),
      }))
      .filter((row) => Number.isFinite(row.lineIndex) && row.quantity > 0);
  }
  // Backward compatible: whole-line assignment → full catalog quantity.
  const indexes = Array.isArray(pkg.lineIndexes) ? pkg.lineIndexes.map(Number) : [];
  return indexes
    .map((lineIndex) => {
      const line = catalog.find((row) => row.index === lineIndex);
      if (!line) return null;
      return { lineIndex, quantity: line.quantity };
    })
    .filter((row): row is WaybillPackageAllocation => Boolean(row));
}

export async function saveWaybillPackages(input: {
  confirmationId: number;
  packages: Array<{ allocations?: WaybillPackageAllocation[]; lineIndexes?: number[] }>;
  /** 0-based index of the package that absorbs the approved deposit. */
  depositPackageIndex?: number;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureWaybillPackageTable();
  await ensureSokanyAwbTables();

  const confirmationId = Number(input.confirmationId);
  if (!Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: false as const, message: "الأوردر غير موجود." };
  }

  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    select: {
      id: true,
      status: true,
      shippingCompany: true,
      wooOrderNumber: true,
      customerSnapshot: true,
      depositAmount: true,
      depositPaid: true,
      depositApprovalStatus: true,
      orderTotalDelta: true,
      discountApprovalStatus: true,
    } as never,
  });
  if (!row) return { ok: false as const, message: "الأوردر غير موجود." };
  const typed = row as {
    status: string;
    shippingCompany: string | null;
    wooOrderNumber: string;
    customerSnapshot: unknown;
    depositAmount?: unknown;
    depositPaid?: boolean | null;
    depositApprovalStatus?: string | null;
    orderTotalDelta?: unknown;
    discountApprovalStatus?: string | null;
  };
  if (typed.status === "CANCELLED" || typed.status === "FAILED_CONTACT") {
    return { ok: false as const, message: "مش هينفع تقسيم بوليصة لأوردر ملغى أو لم يرد." };
  }
  const snap = (typed.customerSnapshot || {}) as Record<string, unknown>;
  if (String(snap.fulfillmentKind || "").trim()) {
    return { ok: false as const, message: "تقسيم البوليصة للتوصيل العادي فقط." };
  }
  const carrierCode = String(typed.shippingCompany || "").trim();
  if (!carrierCode) return { ok: false as const, message: "حدّد شركة الشحن أولاً." };
  const provider: "bosta" | "sokany" = usesSokanyWaybillPrint(carrierCode) ? "sokany" : "bosta";

  const catalog = extractOrderLines(snap);
  if (catalogTotalUnits(catalog) < 2) {
    return { ok: false as const, message: "التقسيم يحتاج قطعتين على الأقل (صنفين أو كمية أكتر من 1)." };
  }
  if (!Array.isArray(input.packages) || input.packages.length < 2) {
    return { ok: false as const, message: "اختَر حزمتين على الأقل." };
  }

  const allocatedByLine = new Map<number, number>();
  const builtPkgs: Array<{ lines: WaybillPackageLine[] }> = [];
  for (const pkg of input.packages) {
    const allocations = normalizePackageInput(pkg, catalog);
    const lines: WaybillPackageLine[] = [];
    for (const alloc of allocations) {
      const catalogLine = catalog.find((line) => line.index === alloc.lineIndex);
      if (!catalogLine) return { ok: false as const, message: "فيه صنف مش موجود في الأوردر." };
      lines.push(sliceCatalogLine(catalogLine, alloc.quantity));
      allocatedByLine.set(alloc.lineIndex, (allocatedByLine.get(alloc.lineIndex) || 0) + alloc.quantity);
    }
    if (!lines.length) return { ok: false as const, message: "كل حزمة لازم فيها منتج واحد على الأقل." };
    builtPkgs.push({ lines });
  }
  for (const line of catalog) {
    const used = allocatedByLine.get(line.index) || 0;
    if (used !== line.quantity) {
      return {
        ok: false as const,
        message: `وزّع كل كمية «${line.name}» (${used}/${line.quantity}).`,
      };
    }
  }

  const split = waybillOrSettlementCollectSplit({
    customerSnapshot: snap,
    depositAmount: typed.depositAmount,
    depositPaid: typed.depositPaid,
    depositApprovalStatus: typed.depositApprovalStatus,
    orderTotalDelta: typed.orderTotalDelta,
    discountApprovalStatus: typed.discountApprovalStatus,
    keepCancelledValue: true,
    freshPaymentState: true,
  });
  const net = split.net;
  const deposit = Math.max(0, Math.round(Number(split.deposit || 0) * 100) / 100);
  const depositPackageIndexRaw = Number(input.depositPackageIndex);
  let depositPackageIndex =
    deposit > 0 &&
    Number.isInteger(depositPackageIndexRaw) &&
    depositPackageIndexRaw >= 0 &&
    depositPackageIndexRaw < builtPkgs.length
      ? depositPackageIndexRaw
      : deposit > 0
        ? 0
        : -1;
  if (deposit > 0 && depositPackageIndex < 0) depositPackageIndex = 0;
  const cods = allocatePackageCods(builtPkgs, net, {
    deposit,
    depositPackageIndex: deposit > 0 ? depositPackageIndex : undefined,
  });
  const codSum = Math.round(cods.reduce((a, b) => a + b, 0) * 100) / 100;
  if (Math.abs(codSum - net) > 0.02) {
    return { ok: false as const, message: "مجموع قيم البوالص لازم يساوي قيمة الأوردر." };
  }

  const existing = await listWaybillPackages(confirmationId);
  const lockedOnCarrier = existing.filter(
    (pkg) =>
      Boolean(pkg.bostaDeliveryId) ||
      /picked|transit|deliver|return|terminat|cancel/i.test(pkg.status),
  );
  if (lockedOnCarrier.length) {
    return {
      ok: false as const,
      message:
        "فيه بوليصة مقسّمة اتعملت على بوسطة أو اتلمّت. امسحها من بوسطة الأول، أو امسح المسودات فقط من هنا.",
    };
  }

  await prisma.$executeRawUnsafe(`DELETE FROM \`CsWaybillPackage\` WHERE \`confirmationId\` = ?`, confirmationId);

  const packageCount = builtPkgs.length;
  for (let i = 0; i < builtPkgs.length; i += 1) {
    const packageIndex = i + 1;
    const lines = builtPkgs[i].lines;
    const meta = describeLines(lines);
    const tracking = buildPackageTracking({
      provider,
      carrierCode,
      wooOrderNumber: typed.wooOrderNumber,
      packageIndex,
    });
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`CsWaybillPackage\`
        (\`confirmationId\`, \`packageIndex\`, \`tracking\`, \`carrierCode\`, \`provider\`, \`cod\`,
         \`description\`, \`itemsCount\`, \`lines\`, \`bostaDeliveryId\`, \`status\`, \`printedAt\`, \`createdAt\`, \`updatedAt\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'draft', NULL, NOW(3), NOW(3))`,
      confirmationId,
      packageIndex,
      tracking,
      carrierCode,
      provider,
      cods[i],
      meta.description,
      meta.itemsCount,
      JSON.stringify(lines),
    );
  }

  await alignWaybillPackagesToShippingCompany(confirmationId);
  const packages = await listWaybillPackages(confirmationId);
  return {
    ok: true as const,
    packages,
    netCollect: net,
    packageCount,
  };
}

export async function clearWaybillPackages(confirmationId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureWaybillPackageTable();
  const existing = await listWaybillPackages(confirmationId);
  if (!existing.length) {
    return { ok: true as const, remaining: [] as WaybillPackageRow[] };
  }

  const failedTrackings: string[] = [];
  for (const pkg of existing) {
    const isBostaLive =
      pkg.provider === "bosta" && (Boolean(pkg.bostaDeliveryId) || isRealBostaTracking(pkg.tracking));
    if (isBostaLive) {
      const cancelled = await cancelBostaDelivery({
        trackingNumber: isRealBostaTracking(pkg.tracking) ? pkg.tracking : null,
        deliveryId: pkg.bostaDeliveryId,
      });
      if (!cancelled.ok) {
        // Already terminated/cancelled on Bosta is fine to wipe locally.
        const msg = String(cancelled.message || "").toLowerCase();
        const alreadyGone = /terminat|cancel|already|not found|404|منتهي|ملغ/i.test(msg);
        if (!alreadyGone) {
          failedTrackings.push(pkg.tracking || String(pkg.bostaDeliveryId || pkg.packageIndex));
          continue;
        }
      }
    }
    await prisma.$executeRawUnsafe(`DELETE FROM \`CsWaybillPackage\` WHERE \`id\` = ?`, pkg.id);
  }

  const remaining = await listWaybillPackages(confirmationId);
  if (failedTrackings.length && remaining.length) {
    return {
      ok: false as const,
      message: `اتمسحت الأجزاء المتاحة. بوسطة رفضت إلغاء: ${failedTrackings.join(" · ")}. الغيها من بوسطة أو بعد ما حالتها تسمح بالإلغاء.`,
      remaining,
    };
  }
  if (failedTrackings.length && !remaining.length) {
    return {
      ok: false as const,
      message: `تعذر إلغاء بوالص بوسطة: ${failedTrackings.join(" · ")}.`,
      remaining,
    };
  }
  return {
    ok: true as const,
    remaining,
    message: remaining.length ? `اتمسحت الأجزاء المتاحة. متبقي ${remaining.length}.` : undefined,
  };
}

export async function markWaybillPackagePrinted(input: {
  confirmationId: number;
  packageIndex: number;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureWaybillPackageTable();
  const packages = await listWaybillPackages(input.confirmationId);
  const pkg = packages.find((row) => row.packageIndex === input.packageIndex);
  if (!pkg) return { ok: false as const, message: "الحزمة غير موجودة." };
  await prisma.$executeRawUnsafe(
    `UPDATE \`CsWaybillPackage\`
     SET \`printedAt\` = NOW(3), \`status\` = 'printed', \`updatedAt\` = NOW(3)
     WHERE \`id\` = ?`,
    pkg.id,
  );
  const refreshed = (await listWaybillPackages(input.confirmationId)).find(
    (row) => row.packageIndex === input.packageIndex,
  );
  return { ok: true as const, package: refreshed || { ...pkg, status: "printed", printedAt: new Date().toISOString() } };
}

function isRealBostaTracking(tracking: string | null | undefined) {
  const value = String(tracking || "").trim();
  return Boolean(value) && !value.startsWith("WB-");
}

async function persistCreatedBostaPackage(input: {
  confirmationId: number;
  packageId: number;
  tracking: string;
  deliveryId?: string | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  await prisma.$executeRawUnsafe(
    `UPDATE \`CsWaybillPackage\`
     SET \`tracking\` = ?, \`bostaDeliveryId\` = ?, \`status\` = 'created', \`printedAt\` = NULL, \`updatedAt\` = NOW(3)
     WHERE \`id\` = ?`,
    input.tracking,
    input.deliveryId || null,
    input.packageId,
  );
  const confTrack = await prisma.csOrderConfirmation.findUnique({
    where: { id: input.confirmationId },
    select: { trackingNumber: true },
  });
  if (!String((confTrack as { trackingNumber?: string | null } | null)?.trackingNumber || "").trim()) {
    await prisma.csOrderConfirmation.update({
      where: { id: input.confirmationId },
      data: { trackingNumber: input.tracking } as never,
    });
  }
}

/** Align each split package AWB to that package COD. One failure does not block the rest. */
export async function ensureSplitBostaCodAligned(confirmationId: number): Promise<{
  ok: boolean;
  printableTrackings: string[];
  failed: Array<{ tracking: string; message: string }>;
}> {
  const packages = await listWaybillPackages(confirmationId);
  const printableTrackings: string[] = [];
  const failed: Array<{ tracking: string; message: string }> = [];
  for (const pkg of packages) {
    if (pkg.provider !== "bosta" || !isRealBostaTracking(pkg.tracking)) continue;
    const tracking = pkg.tracking.trim();
    const live = await fetchCsBostaDelivery(tracking);
    if (!live.ok) {
      failed.push({ tracking, message: live.message || "تعذر قراءة بوليصة الجزء." });
      continue;
    }
    const liveCod = readBostaLiveDetails(live.data).cod;
    const liveDescription = readBostaPackageDescription(live.data);
    const wantedDescription = String(pkg.description || liveDescription || "").trim();
    if (liveCod != null && Math.abs(liveCod - pkg.cod) < 1 && liveDescription) {
      printableTrackings.push(tracking);
      continue;
    }
    const pushed = await updateBostaDeliveryCod(
      tracking,
      liveCod != null && Math.abs(liveCod - pkg.cod) < 1 ? liveCod : pkg.cod,
      pkg.itemsCount,
      wantedDescription,
    );
    if (!pushed.ok) {
      failed.push({ tracking, message: pushed.message || "تعذر تحديث تحصيل الجزء." });
      continue;
    }
    const after = await fetchCsBostaDelivery(tracking);
    if (!after.ok || !readBostaPackageDescription(after.data)) {
      failed.push({ tracking, message: "وصف الشحنة لسه فاضي على بوسطة." });
      continue;
    }
    printableTrackings.push(tracking);
  }
  return { ok: printableTrackings.length > 0, printableTrackings, failed };
}

export async function createWaybillPackageDelivery(input: {
  confirmationId: number;
  packageIndex: number;
  /** When true, create a new Bosta delivery even if this package already has one. */
  force?: boolean;
  /** CS agent display name stamped into Bosta notes. */
  actorName?: string | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureWaybillPackageTable();

  try {
    await reallocateWaybillPackageCodsFromLiveMoney(input.confirmationId);
  } catch (error) {
    console.error("[waybill-packages] package COD reallocate before create failed", error);
  }
  await alignWaybillPackagesToShippingCompany(input.confirmationId);
  const packages = await listWaybillPackages(input.confirmationId);
  const pkg = packages.find((row) => row.packageIndex === input.packageIndex);
  if (!pkg) return { ok: false as const, message: "الحزمة غير موجودة." };
  const force = Boolean(input.force);

  const confirmation = await prisma.csOrderConfirmation.findUnique({
    where: { id: input.confirmationId },
    select: {
      wooOrderId: true,
      wooOrderNumber: true,
      customerSnapshot: true,
      invoiceNumber: true,
      shippingCompany: true,
    } as never,
  });
  if (!confirmation) return { ok: false as const, message: "الأوردر غير موجود." };
  const typed = confirmation as {
    wooOrderId: number;
    wooOrderNumber: string;
    customerSnapshot: unknown;
    invoiceNumber?: string | null;
    shippingCompany: string | null;
  };
  const snap = (typed.customerSnapshot || {}) as Record<string, unknown>;
  const packageCount = packages.length;
  const shippingCompany = String(typed.shippingCompany || "").trim();
  const sokanyDesk = usesSokanyWaybillPrint(shippingCompany);

  if (sokanyDesk || pkg.provider === "sokany") {
    if (!sokanyDesk) {
      return { ok: false as const, message: "شركة الشحن الحالية بوسطة. التقسيم يتطبع على بوسطة." };
    }
    await ensureSokanyAwbTables();
    const carrier = (await getCsCarrierByCode(pkg.carrierCode || shippingCompany)) || {
      id: 0,
      code: pkg.carrierCode || shippingCompany,
      nameAr: pkg.carrierCode || shippingCompany,
      waybillProvider: "sokany" as const,
      printHubLabel: `مندوب ${pkg.carrierCode || shippingCompany}`,
      returnAddress: "",
      senderName: "Sokany Elmaghraby",
      allowOpenPackage: true,
      defaultReturnFee: 75,
      isActive: true,
    };
    // Keep CsSokanyWaybill in sync for this package tracking (upsert by tracking).
    const existing = await prisma.$queryRawUnsafe<Array<{ id: number }>>(
      `SELECT id FROM CsSokanyWaybill WHERE tracking = ? LIMIT 1`,
      pkg.tracking,
    );
    const printSnap = {
      ...snap,
      items: pkg.lines.map((line) => ({
        name: line.name,
        quantity: line.quantity,
        total: String(line.lineTotal),
        sku: line.sku,
      })),
      waybillPackageIndex: pkg.packageIndex,
      waybillPackageCount: packageCount,
      waybillPackageLabel: `مقسّم · جزء ${pkg.packageIndex} من ${packageCount}`,
    };
    if (existing[0]) {
      await prisma.$executeRawUnsafe(
        `UPDATE CsSokanyWaybill
         SET description = ?, itemsCount = ?, cod = ?, snapshot = ?, invoiceNumber = COALESCE(?, invoiceNumber), updatedAt = NOW(3)
         WHERE tracking = ?`,
        pkg.description,
        pkg.itemsCount,
        pkg.cod,
        JSON.stringify(printSnap),
        typed.invoiceNumber || null,
        pkg.tracking,
      );
    } else {
      await prisma.$executeRawUnsafe(
        `INSERT INTO CsSokanyWaybill
          (tracking, confirmationId, carrierCode, kind, cod, returnFee, description, itemsCount, snapshot, invoiceNumber, barcodePayload, status, createdAt, updatedAt)
         VALUES (?, ?, ?, 'delivery', ?, ?, ?, ?, ?, ?, ?, 'created', NOW(3), NOW(3))`,
        pkg.tracking,
        input.confirmationId,
        pkg.carrierCode,
        pkg.cod,
        carrier.defaultReturnFee,
        pkg.description,
        pkg.itemsCount,
        JSON.stringify(printSnap),
        typed.invoiceNumber || null,
        pkg.tracking,
      );
    }
    await prisma.$executeRawUnsafe(
      `UPDATE \`CsWaybillPackage\` SET \`status\` = 'created', \`updatedAt\` = NOW(3) WHERE \`id\` = ?`,
      pkg.id,
    );
    return {
      ok: true as const,
      package: { ...pkg, status: "created" },
      printUrl: `/cs/print/sokany-awb/${input.confirmationId}?package=${pkg.packageIndex}`,
      tracking: pkg.tracking,
    };
  }

  if (shippingCompany !== "bosta") {
    return { ok: false as const, message: "شركة الشحن مش بوسطة. التقسيم يتطبع على نفس شركة الشحن." };
  }

  const wooClean = String(typed.wooOrderNumber).replace(/^#/, "");
  const stableRef = `Woocommerce_${wooClean}-P${pkg.packageIndex}`;

  // Reuse local or Bosta-side package AWB. Never POST a second delivery on print/retry.
  if (!force) {
    if (isRealBostaTracking(pkg.tracking)) {
      return {
        ok: true as const,
        package: pkg,
        tracking: pkg.tracking,
        alreadyExists: true as const,
        message: "بوليصة بوسطة الجزء دي موجودة.",
      };
    }
    const existing = await findBostaDeliveryByBusinessReference(stableRef);
    const existingTracking = String(existing.details?.trackingNumber || "").trim();
    if (existingTracking) {
      await persistCreatedBostaPackage({
        confirmationId: input.confirmationId,
        packageId: pkg.id,
        tracking: existingTracking,
        deliveryId: existing.details?.deliveryId || pkg.bostaDeliveryId || null,
      });
      const refreshedExisting = (await listWaybillPackages(input.confirmationId)).find(
        (row) => row.packageIndex === pkg.packageIndex,
      );
      return {
        ok: true as const,
        package: refreshedExisting || { ...pkg, tracking: existingTracking, status: "created" },
        tracking: existingTracking,
        alreadyExists: true as const,
        message: "بوليصة بوسطة الجزء دي موجودة واتربطت من غير إنشاء جديد.",
      };
    }
    if (pkg.bostaDeliveryId) {
      return {
        ok: true as const,
        package: pkg,
        tracking: isRealBostaTracking(pkg.tracking) ? pkg.tracking : "",
        alreadyExists: true as const,
        message: "البوليصة اتعملت على بوسطة. اضغطي إنشاء تاني عشان نربط رقم التتبع من غير شحنة جديدة.",
      };
    }
  }

  const order = await getAdminOrder(String(typed.wooOrderId));
  if (!order) return { ok: false as const, message: "تعذر تحميل الأوردر من المتجر." };

  const orderNumber = force
    ? `${wooClean}-P${pkg.packageIndex}-R${Date.now().toString(36)}`
    : `${wooClean}-P${pkg.packageIndex}`;
  const businessRef = `Woocommerce_${orderNumber}`;
  // Reuse createBostaDelivery with override via a patched order shape.
  const created = await createBostaDelivery(
    {
      ...order,
      total: String(pkg.cod),
      items: pkg.lines.map((line) => ({
        id: line.index,
        name: line.name,
        quantity: line.quantity,
        total: String(line.lineTotal),
        sku: line.sku,
        price: String(line.lineTotal / Math.max(1, line.quantity)),
      })),
      number: orderNumber,
      customerName: String(snap.customerName || order.customerName || ""),
      phone: String(snap.phone || order.phone || ""),
      address: String(snap.address || order.address || ""),
      governorate: String(snap.governorate || order.governorate || ""),
      area: String(snap.area || order.area || ""),
    } as never,
    pkg.cod,
    {
      notes: stampCsActorOnNotes(
        `جزء ${pkg.packageIndex} من ${packageCount} · أوردر #${wooClean} · ${pkg.description}`,
        input.actorName,
      ),
    },
  );

  let trackingNumber = String(created.trackingNumber || "").trim();
  let deliveryId = created.deliveryId || null;
  if (!trackingNumber) {
    for (let attempt = 0; attempt < 4 && !trackingNumber; attempt += 1) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 700));
      const recovered = await findBostaDeliveryByBusinessReference(businessRef);
      trackingNumber = String(recovered.details?.trackingNumber || "").trim();
      deliveryId = recovered.details?.deliveryId || deliveryId;
    }
  }
  if (!created.ok && !trackingNumber) {
    return { ok: false as const, message: created.message || "تعذر إنشاء بوليصة بوسطة للجزء." };
  }
  if (!trackingNumber) {
    // Bosta already created the shipment. Returning a create failure would make the
    // next click POST again. The next click looks the same reference up first.
    return {
      ok: true as const,
      package: pkg,
      tracking: "",
      alreadyExists: true as const,
      message: "البوليصة اتعملت على بوسطة. اضغطي إنشاء تاني عشان نربط رقم التتبع من غير شحنة جديدة.",
    };
  }

  await persistCreatedBostaPackage({
    confirmationId: input.confirmationId,
    packageId: pkg.id,
    tracking: trackingNumber,
    deliveryId,
  });

  const refreshed = (await listWaybillPackages(input.confirmationId)).find(
    (row) => row.packageIndex === pkg.packageIndex,
  );
  return {
    ok: true as const,
    package: refreshed || { ...pkg, tracking: trackingNumber, status: "created", bostaDeliveryId: deliveryId },
    tracking: trackingNumber,
    businessReference: businessRef,
    message: `تم إنشاء بوليصة بوسطة · جزء ${pkg.packageIndex} من ${packageCount}.`,
  };
}

export async function loadSokanyPackagePrint(confirmationId: number, packageIndex: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };

  // Sticker COD comes from live card money (total − deposit), not frozen package.cod.
  await reallocateWaybillPackageCodsFromLiveMoney(confirmationId);
  await alignWaybillPackagesToShippingCompany(confirmationId);

  const confirmation = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    select: {
      wooOrderNumber: true,
      customerSnapshot: true,
      invoiceNumber: true,
      depositAmount: true,
      depositPaid: true,
      depositApprovalStatus: true,
      orderTotalDelta: true,
      discountApprovalStatus: true,
    } as never,
  });
  if (!confirmation) return { ok: false as const, message: "الأوردر غير موجود." };
  const typedConf = confirmation as {
    wooOrderNumber: string;
    customerSnapshot: unknown;
    invoiceNumber?: string | null;
    depositAmount?: unknown;
    depositPaid?: boolean | null;
    depositApprovalStatus?: string | null;
    orderTotalDelta?: unknown;
    discountApprovalStatus?: string | null;
  };

  const packagesBefore = await queryWaybillPackages(confirmationId);
  const liveSplit = waybillOrSettlementCollectSplit({
    customerSnapshot: typedConf.customerSnapshot,
    depositAmount: typedConf.depositAmount,
    depositPaid: typedConf.depositPaid,
    depositApprovalStatus: typedConf.depositApprovalStatus,
    orderTotalDelta: typedConf.orderTotalDelta,
    discountApprovalStatus: typedConf.discountApprovalStatus,
    keepCancelledValue: true,
    freshPaymentState: true,
  });
  const liveDeposit = Math.max(0, Math.round(Number(liveSplit.deposit || 0) * 100) / 100);
  const liveCods =
    packagesBefore.length >= 2
      ? allocatePackageCods(
          packagesBefore.map((row) => ({ lines: row.lines })),
          liveSplit.net,
          {
            deposit: liveDeposit,
            depositPackageIndex: liveDeposit > 0 ? 0 : undefined,
          },
        )
      : packagesBefore.map((row) => row.cod);

  const created = await createWaybillPackageDelivery({ confirmationId, packageIndex });
  if (!created.ok) return created;

  const packages = await listWaybillPackages(confirmationId);
  const pkgRow = packages.find((row) => row.packageIndex === packageIndex);
  if (!pkgRow) return { ok: false as const, message: "الحزمة غير موجودة." };

  const liveCodIndex = packages.findIndex((row) => row.packageIndex === packageIndex);
  const liveCod =
    liveCodIndex >= 0 && liveCods[liveCodIndex] != null
      ? Math.max(0, Math.round(Number(liveCods[liveCodIndex]) * 100) / 100)
      : pkgRow.cod;
  const pkg = { ...pkgRow, cod: liveCod };

  if (Math.abs(pkgRow.cod - liveCod) >= 0.02) {
    await prisma.$executeRawUnsafe(
      `UPDATE \`CsWaybillPackage\` SET \`cod\` = ?, \`updatedAt\` = NOW(3) WHERE \`id\` = ?`,
      liveCod,
      pkgRow.id,
    );
  }

  const carrier = (await getCsCarrierByCode(pkg.carrierCode)) || {
    id: 0,
    code: pkg.carrierCode,
    nameAr: pkg.carrierCode,
    waybillProvider: "sokany" as const,
    printHubLabel: `مندوب ${pkg.carrierCode}`,
    returnAddress: "",
    senderName: "Sokany Elmaghraby",
    allowOpenPackage: true,
    defaultReturnFee: 75,
    isActive: true,
  };

  const snap = (typedConf.customerSnapshot || {}) as Record<string, unknown>;
  if (pkg.provider === "sokany") {
    await upsertSokanyPackageWaybill({
      confirmationId,
      pkg,
      snap,
      invoiceNumber: String(typedConf.invoiceNumber || "").trim() || null,
      packageCount: packages.length,
    });
  }

  const waybill = {
    tracking: pkg.tracking,
    kind: "delivery",
    cod: liveCod,
    returnFee: carrier.defaultReturnFee,
    description: `${pkg.description} · مقسّم جزء ${pkg.packageIndex} من ${packages.length}`,
    itemsCount: pkg.itemsCount,
    snapshot: {
      ...snap,
      items: pkg.lines.map((line) => ({
        name: line.name,
        quantity: line.quantity,
        total: String(line.lineTotal),
        sku: line.sku,
      })),
      waybillPackageIndex: pkg.packageIndex,
      waybillPackageCount: packages.length,
      waybillPackageLabel: `مقسّم · جزء ${pkg.packageIndex} من ${packages.length}`,
    },
    invoiceNumber: typedConf.invoiceNumber || null,
    barcodePayload: pkg.tracking,
    createdAt: new Date().toISOString(),
  };

  const payload = toSokanyPrintPayload(waybill, carrier, typedConf.wooOrderNumber);
  payload.notes = [payload.notes, `مقسّم · جزء ${pkg.packageIndex} من ${packages.length}`]
    .filter(Boolean)
    .join(" · ");
  payload.barcodeSvg = code128Svg(pkg.tracking);
  payload.tracking = pkg.tracking;
  payload.cod = liveCod;
  payload.description = waybill.description;
  payload.itemsCount = pkg.itemsCount;

  return { ok: true as const, payload, carrier, package: pkg };
}
