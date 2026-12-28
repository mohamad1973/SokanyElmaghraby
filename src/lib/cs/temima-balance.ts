import "server-only";

import { ensureCsTables } from "@/lib/cs/agents";
import { cairoTodayYmd, waybillOrSettlementCollectSplit } from "@/lib/cs/order-window";
import {
  addTemimaBalanceDays,
  isTemimaBalanceMonthOpeningPeriod,
  isTemimaBalanceYmd,
  nextTemimaBalancePeriodBounds,
  resolveTemimaBalancePeriodBounds,
} from "@/lib/cs/temima-balance-period";
import {
  balanceDepositOf,
  preDiscountGoodsOf,
  splitPrepaidForDisplay,
  temimaApprovedDiscountOf,
  temimaIssueNet,
} from "@/lib/cs/temima-money-display";
import { sayedSheetDayMap } from "@/lib/cs/temima-sheet-edits";
import { TEMIMA_COMPANY } from "@/lib/cs/temima-settlement";
import { temimaShippingLabel } from "@/lib/cs/temima-shipping-label";
import { temimaShippingFeeAmount } from "@/lib/cs/temima-shipping-fee";
import { temimaShippingCounts } from "@/lib/cs/temima-shipping-multiplier";
import { getPrismaClient } from "@/lib/db";

export { temimaApprovedDiscountOf, temimaIssueNet } from "@/lib/cs/temima-money-display";

export const TEMIMA_SHIPPING_FEE = 75;
export const TEMIMA_SHIPPING_FEE_LARGE = 100;

export function temimaShippingFeeOf(isLarge: boolean, shippingCount: number = 1) {
  return temimaShippingFeeAmount(Boolean(isLarge), shippingCount);
}

export function temimaShippingKind(isLarge: boolean, shippingCount: number = 1) {
  return {
    isLarge: shippingCount > 1 ? false : Boolean(isLarge),
    fee: temimaShippingFeeOf(Boolean(isLarge), shippingCount),
    label: temimaShippingLabel(Boolean(isLarge), shippingCount),
  };
}

export type TemimaBalanceWeekStatus = "open" | "closed";
export type TemimaBalanceMoveKind = "issue" | "cash" | "return" | "adjust";
export type TemimaCashMethod = "cash" | "wallet" | "instapay";

function addDaysYmd(ymd: string, days: number) {
  return addTemimaBalanceDays(ymd, days);
}

function money(value: unknown) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function isYmd(value?: string): value is string {
  return isTemimaBalanceYmd(value);
}

function ymdText(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
  }
  const text = String(value || "");
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  return match ? match[1] : text.slice(0, 10);
}

let ensured = false;
let repaired = false;

export async function ensureTemimaBalanceTables() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  if (ensured && repaired) return;
  if (!ensured) {
    await ensureCsTables();
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`CsTemimaBalanceWeek\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`sundayYmd\` CHAR(10) NOT NULL,
        \`saturdayYmd\` CHAR(10) NOT NULL,
        \`openingBalance\` DECIMAL(14,2) NOT NULL DEFAULT 0,
        \`issuedTotal\` DECIMAL(14,2) NOT NULL DEFAULT 0,
        \`cashSettledTotal\` DECIMAL(14,2) NOT NULL DEFAULT 0,
        \`returnedTotal\` DECIMAL(14,2) NOT NULL DEFAULT 0,
        \`closingBalance\` DECIMAL(14,2) NOT NULL DEFAULT 0,
        \`status\` VARCHAR(16) NOT NULL DEFAULT 'open',
        \`note\` TEXT NULL,
        \`closedAt\` DATETIME(3) NULL,
        \`closedByAgentId\` INT NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`CsTemimaBalanceWeek_sunday_uid\` (\`sundayYmd\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`CsTemimaBalanceMovement\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`weekId\` INT NOT NULL,
        \`kind\` VARCHAR(16) NOT NULL,
        \`amount\` DECIMAL(14,2) NOT NULL DEFAULT 0,
        \`confirmationId\` INT NULL,
        \`wooOrderNumber\` VARCHAR(64) NULL,
        \`sheetDay\` CHAR(10) NULL,
        \`method\` VARCHAR(16) NULL,
        \`paidAt\` DATETIME(3) NULL,
        \`refText\` VARCHAR(191) NULL,
        \`note\` TEXT NULL,
        \`agentId\` INT NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        KEY \`CsTemimaBalanceMovement_week_idx\` (\`weekId\`),
        KEY \`CsTemimaBalanceMovement_kind_idx\` (\`kind\`),
        UNIQUE KEY \`CsTemimaBalanceMovement_issue_uid\` (\`weekId\`, \`confirmationId\`, \`kind\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    ensured = true;
  }
  if (!repaired) {
    try {
      await repairTemimaBalancePeriods();
    } catch {
      // Period repair must not block sheet/balance GETs.
    }
    repaired = true;
  }
}

async function backfillOpenApprovedDiscountIssues() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const weeks = await prisma.$queryRawUnsafe<Array<{ id: number }>>(
    `SELECT id FROM CsTemimaBalanceWeek WHERE status <> 'closed' ORDER BY sundayYmd ASC`,
  );
  for (const week of weeks) {
    await backfillApprovedDiscountIssues(Number(week.id));
  }
}

/**
 * GET-safe refresh only. Never backfill/rebuild/sync sheet maps here — those timeout on Vercel
 * and starve Sayed sheet + other CS APIs. Full rebuild stays on write paths (cash/close/sync).
 */
export async function refreshTemimaBalanceLedger() {
  await ensureTemimaBalanceTables();
  try {
    await pruneExcludedTemimaBalanceIssues();
  } catch {
    // Exclude prune must not block weekly/monthly load.
  }
}

/** After mutations: discount backfill + carry so weekly/monthly headers stay consistent. */
export async function rebuildTemimaBalanceLedgerAfterWrite() {
  await ensureTemimaBalanceTables();
  try {
    await pruneExcludedTemimaBalanceIssues();
  } catch {
    // ignore
  }
  await backfillOpenApprovedDiscountIssues();
  await rebuildTemimaBalanceCarry();
}

/** Drop all issue rows for a confirmation (ignore sheetDay mismatches / orphans). */
export async function removeTemimaBalanceIssueForConfirmation(confirmationId: number, _sheetDay?: string) {
  const prisma = getPrismaClient();
  if (!prisma || !Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: false as const, message: "أوردر غير صالح.", removed: 0 };
  }
  await ensureTemimaBalanceTables();
  const rows = await prisma.$queryRawUnsafe<Array<{ id: number; weekId: number }>>(
    `SELECT id, weekId FROM CsTemimaBalanceMovement
     WHERE kind = 'issue' AND confirmationId = ?`,
    confirmationId,
  );
  if (!rows.length) return { ok: true as const, removed: 0 };
  for (const row of rows) {
    await prisma.$executeRawUnsafe(`DELETE FROM CsTemimaBalanceMovement WHERE id = ? AND kind = 'issue'`, row.id);
  }
  await rebuildTemimaBalanceCarry();
  return { ok: true as const, removed: rows.length };
}

/** Cheap exclude keys `confirmationId:dayYmd` for filtering ledger sums without sheet maps. */
export async function loadExcludedTemimaSheetKeys(from: string, to: string) {
  const prisma = getPrismaClient();
  const keys = new Set<string>();
  if (!prisma || !isYmd(from) || !isYmd(to) || from > to) return keys;
  const rows = await prisma.$queryRawUnsafe<Array<{ confirmationId: number; dayYmd: string }>>(
    `SELECT confirmationId, dayYmd FROM CsTemimaSheetEdit
     WHERE kind = 'exclude' AND dayYmd >= ? AND dayYmd <= ?`,
    from,
    to,
  );
  for (const row of rows) {
    const id = Number(row.confirmationId || 0);
    const day = ymdText(row.dayYmd);
    if (id > 0 && day) keys.add(`${id}:${day}`);
  }
  return keys;
}

/** Remove issue rows that still sit on a day marked exclude on the Sayed sheet. */
async function pruneExcludedTemimaBalanceIssues() {
  const prisma = getPrismaClient();
  if (!prisma) return 0;
  const result = await prisma.$executeRawUnsafe(`
    DELETE m FROM CsTemimaBalanceMovement m
    INNER JOIN CsTemimaSheetEdit e
      ON e.confirmationId = m.confirmationId
     AND e.kind = 'exclude'
     AND (e.dayYmd = m.sheetDay OR m.sheetDay IS NULL OR m.sheetDay = '')
    WHERE m.kind = 'issue'
  `);
  return Number(result) || 0;
}

async function buildSayedSheetDayMapRange(from: string, to: string) {
  const map = new Map<number, string>();
  if (!isYmd(from) || !isYmd(to) || from > to) return map;
  let cursor = from;
  while (cursor <= to) {
    const chunkEnd = addTemimaBalanceDays(cursor, 7);
    const end = chunkEnd < to ? chunkEnd : to;
    const chunk = await sayedSheetDayMap(cursor, end);
    for (const [id, day] of chunk) {
      if (day < from || day > to || map.has(id)) continue;
      map.set(id, day);
    }
    cursor = addTemimaBalanceDays(end, 1);
  }
  return map;
}

/**
 * Drop (or re-day) ledger issue rows that are not on the visible Sayed sheet for [from, to].
 * Fixes stale excluded orders still inflating monthly/weekly day nets.
 */
export async function pruneTemimaIssuesNotOnSheet(from: string, to: string) {
  const prisma = getPrismaClient();
  if (!prisma || !isYmd(from) || !isYmd(to) || from > to) {
    return { ok: true as const, removed: 0, updated: 0 };
  }
  await ensureTemimaBalanceTables();
  const dayMap = await buildSayedSheetDayMapRange(from, to);

  const weeks = await prisma.$queryRawUnsafe<Array<{ id: number }>>(
    `SELECT id FROM CsTemimaBalanceWeek
     WHERE sundayYmd <= ? AND saturdayYmd >= ?
     ORDER BY sundayYmd ASC`,
    to,
    from,
  );
  const weekIds = weeks.map((week) => Number(week.id)).filter((id) => id > 0);
  if (!weekIds.length) return { ok: true as const, removed: 0, updated: 0 };

  const issues = await prisma.$queryRawUnsafe<
    Array<{ id: number; confirmationId: number | null; sheetDay: string | null }>
  >(
    `SELECT id, confirmationId, sheetDay FROM CsTemimaBalanceMovement
     WHERE kind = 'issue' AND weekId IN (${weekIds.join(",")})`,
  );

  let removed = 0;
  let updated = 0;
  for (const row of issues) {
    const confirmationId = Number(row.confirmationId || 0);
    const sheetDay = ymdText(row.sheetDay);
    const onSheetDay = confirmationId > 0 ? dayMap.get(confirmationId) : undefined;
    if (!confirmationId || !onSheetDay) {
      await prisma.$executeRawUnsafe(`DELETE FROM CsTemimaBalanceMovement WHERE id = ? AND kind = 'issue'`, row.id);
      removed += 1;
      continue;
    }
    if (sheetDay !== onSheetDay) {
      await prisma.$executeRawUnsafe(
        `UPDATE CsTemimaBalanceMovement SET sheetDay = ? WHERE id = ? AND kind = 'issue'`,
        onSheetDay,
        row.id,
      );
      updated += 1;
    }
  }
  if (removed > 0 || updated > 0) await rebuildTemimaBalanceCarry();
  return { ok: true as const, removed, updated };
}

export function resolveTemimaBalanceWeekBounds(weekStartInput?: string) {
  const today = cairoTodayYmd();
  const seed = isYmd(weekStartInput) ? weekStartInput : today;
  return resolveTemimaBalancePeriodBounds(seed);
}

export type TemimaIssueCollect = {
  deposit: number;
  discount: number;
  isLarge: boolean;
  shippingCount?: number;
  disposition: string;
};

async function settlementDepositOverrides(ids: number[]) {
  const prisma = getPrismaClient();
  const map = new Map<number, number | null>();
  if (!prisma || !ids.length) return map;
  const rows = await prisma.$queryRawUnsafe<Array<{ id: number; settlementDepositOverride: unknown }>>(
    `SELECT id, settlementDepositOverride FROM CsOrderConfirmation WHERE id IN (${ids.join(",")})`,
  );
  for (const row of rows) {
    const amount = row.settlementDepositOverride == null ? null : Number(row.settlementDepositOverride);
    map.set(Number(row.id), amount != null && Number.isFinite(amount) ? amount : null);
  }
  return map;
}

/** Deposit on issued Temima orders: frozen sheet deposit when the settlement week is closed, else the same Fawry/deposit split as the sheet. */
export async function temimaIssueCollectByConfirmation(ids: number[]) {
  const prisma = getPrismaClient();
  const map = new Map<number, TemimaIssueCollect>();
  if (!prisma) return map;
  const safe = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  if (!safe.length) return map;

  const [orders, overrides, lines] = await Promise.all([
    prisma.csOrderConfirmation.findMany({
      where: { id: { in: safe } },
      select: {
        id: true,
        customerSnapshot: true,
        depositAmount: true,
        depositPaid: true,
        depositApprovalStatus: true,
        orderTotalDelta: true,
        discountApprovalStatus: true,
      },
    }),
    settlementDepositOverrides(safe),
    prisma.csCarrierWeekLine.findMany({
      where: {
        confirmationId: { in: safe },
        resolvesLineId: null,
        week: { carrierCompany: TEMIMA_COMPANY, carryKey: 0 },
      },
      select: {
        confirmationId: true,
        depositAmount: true,
        isLarge: true,
        disposition: true,
        id: true,
        week: { select: { status: true } },
      },
      orderBy: { id: "desc" },
    }),
  ]);

  const lineById = new Map<number, (typeof lines)[number]>();
  const collectLineById = new Map<number, (typeof lines)[number]>();
  for (const line of lines) {
    if (!lineById.has(line.confirmationId)) lineById.set(line.confirmationId, line);
    if (String(line.disposition || "") === "collect" && !collectLineById.has(line.confirmationId)) {
      collectLineById.set(line.confirmationId, line);
    }
  }
  const orderById = new Map(orders.map((row) => [row.id, row]));
  const shippingCounts = await temimaShippingCounts(safe);

  for (const id of safe) {
    const order = orderById.get(id);
    const line = collectLineById.get(id) || lineById.get(id);
    const collectLine = collectLineById.get(id);
    const live = order
      ? waybillOrSettlementCollectSplit({
          ...order,
          settlementDepositOverride: overrides.get(id) ?? null,
          keepCancelledValue: true,
          freshPaymentState: true,
        })
      : { deposit: 0, net: 0 };
    const closed = String(line?.week.status || "") === "closed";
    const frozen = Number(line?.depositAmount);
    const deposit = closed && Number.isFinite(frozen) ? Math.max(0, frozen) : money(live.deposit);
    const discount = order ? temimaApprovedDiscountOf(order) : 0;
    const issued = order ? preDiscountGoodsOf({ ...order, settlementDepositOverride: overrides.get(id) ?? null }) : 0;
    map.set(id, {
      deposit: balanceDepositOf(deposit, discount, issued > 0 ? issued : deposit + discount),
      discount,
      isLarge: Boolean(collectLine?.isLarge),
      shippingCount: collectLine ? shippingCounts.get(id) || 1 : 1,
      disposition: String(collectLine?.disposition || line?.disposition || ""),
    });
  }
  return map;
}

async function temimaSheetDayMapForRange(from: string, to: string) {
  const map = new Map<number, string>();
  let cursor = from;
  while (cursor <= to) {
    const chunkEnd = addTemimaBalanceDays(cursor, 7);
    const end = chunkEnd < to ? chunkEnd : to;
    const chunk = await sayedSheetDayMap(cursor, end);
    for (const [id, day] of chunk) {
      if (day < from || day > to || map.has(id)) continue;
      map.set(id, day);
    }
    cursor = addTemimaBalanceDays(end, 1);
  }
  return map;
}

export async function temimaShippingFeeForRange(from: string, to: string) {
  const prisma = getPrismaClient();
  if (!prisma || !isTemimaBalanceYmd(from) || !isTemimaBalanceYmd(to) || from > to) return 0;
  const sheetDays = await temimaSheetDayMapForRange(from, to);
  const ids = [...sheetDays.keys()];
  if (!ids.length) return 0;
  const [orders, lines] = await Promise.all([
    prisma.csOrderConfirmation.findMany({
      where: { id: { in: ids } },
      select: { id: true, shippingCompany: true, temimaSupervisorResult: true },
    }),
    prisma.csCarrierWeekLine.findMany({
      where: {
        confirmationId: { in: ids },
        resolvesLineId: null,
        disposition: "collect",
        week: { carrierCompany: TEMIMA_COMPANY, carryKey: 0 },
      },
      select: { confirmationId: true, isLarge: true, id: true },
      orderBy: { id: "desc" },
    }),
  ]);
  const orderById = new Map(orders.map((row) => [row.id, row]));
  const collectById = new Map<number, boolean>();
  for (const line of lines) {
    if (!collectById.has(line.confirmationId)) collectById.set(line.confirmationId, Boolean(line.isLarge));
  }
  const shippingCounts = await temimaShippingCounts([...collectById.keys()]);
  let total = 0;
  for (const id of ids) {
    const order = orderById.get(id);
    if (!order || String(order.shippingCompany || "") !== TEMIMA_COMPANY) continue;
    const collected = collectById.has(id) || String(order.temimaSupervisorResult || "") === "collect";
    if (!collected) continue;
    total = money(total + temimaShippingFeeOf(Boolean(collectById.get(id)), shippingCounts.get(id) || 1));
  }
  return total;
}

export type TemimaShippingConfirmRow = {
  confirmationId: number;
  wooOrderNumber: string;
  customerName: string;
  sheetDay: string;
  isLarge: boolean;
  label: string;
  fee: number;
};

export async function listTemimaShippingConfirmRows() {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const lines = await prisma.csCarrierWeekLine.findMany({
    where: {
      resolvesLineId: null,
      disposition: "collect",
      week: { carrierCompany: TEMIMA_COMPANY, carryKey: 0 },
    },
    select: {
      confirmationId: true,
      wooOrderNumber: true,
      isLarge: true,
      sheetDay: true,
      id: true,
    },
    orderBy: { id: "desc" },
  });
  const seen = new Set<number>();
  const picked = [];
  for (const line of lines) {
    if (seen.has(line.confirmationId)) continue;
    seen.add(line.confirmationId);
    picked.push(line);
  }
  const ids = picked.map((line) => line.confirmationId);
  const orders = ids.length
    ? await prisma.csOrderConfirmation.findMany({
        where: { id: { in: ids }, shippingCompany: TEMIMA_COMPANY },
        select: { id: true, wooOrderNumber: true, customerSnapshot: true },
      })
    : [];
  const orderById = new Map(orders.map((row) => [row.id, row]));
  const shippingCounts = await temimaShippingCounts(ids);
  const rows: TemimaShippingConfirmRow[] = [];
  for (const line of picked) {
    const order = orderById.get(line.confirmationId);
    if (!order) continue;
    const snap = (order.customerSnapshot || {}) as { customerName?: string; name?: string };
    const kind = temimaShippingKind(Boolean(line.isLarge), shippingCounts.get(line.confirmationId) || 1);
    rows.push({
      confirmationId: line.confirmationId,
      wooOrderNumber: order.wooOrderNumber || line.wooOrderNumber || "",
      customerName: String(snap.customerName || snap.name || "").trim() || "—",
      sheetDay: String(line.sheetDay || ""),
      isLarge: kind.isLarge,
      label: kind.label,
      fee: kind.fee,
    });
  }
  return { ok: true as const, rows };
}

async function findWeekByStart(sundayYmd: string) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  const rows = await prisma.$queryRawUnsafe<
    Array<{ id: number; sundayYmd: string; saturdayYmd: string; status: string; openingBalance: unknown }>
  >(
    `SELECT id, sundayYmd, saturdayYmd, status, openingBalance FROM CsTemimaBalanceWeek WHERE sundayYmd = ? LIMIT 1`,
    sundayYmd,
  );
  return rows[0] || null;
}

async function ensureOpenPeriodRow(sundayYmd: string, saturdayYmd: string) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  const existing = await findWeekByStart(sundayYmd);
  if (existing?.id) {
    if (existing.status !== "closed" && ymdText(existing.saturdayYmd) !== saturdayYmd) {
      await prisma.$executeRawUnsafe(
        `UPDATE CsTemimaBalanceWeek SET saturdayYmd = ?, updatedAt = CURRENT_TIMESTAMP(3) WHERE id = ? AND status <> 'closed'`,
        saturdayYmd,
        existing.id,
      );
    }
    return existing.id;
  }
  await prisma.$executeRawUnsafe(
    `INSERT INTO CsTemimaBalanceWeek
      (sundayYmd, saturdayYmd, openingBalance, issuedTotal, cashSettledTotal, returnedTotal, closingBalance, status)
     VALUES (?, ?, 0, 0, 0, 0, 0, 'open')`,
    sundayYmd,
    saturdayYmd,
  );
  const created = await findWeekByStart(sundayYmd);
  return created?.id || null;
}

async function moveIssueMovements(fromWeekId: number, toWeekId: number, fromDay: string, toDay: string) {
  const prisma = getPrismaClient();
  if (!prisma || fromWeekId === toWeekId) return;
  const rows = await prisma.$queryRawUnsafe<Array<{ id: number; confirmationId: number | null }>>(
    `SELECT id, confirmationId FROM CsTemimaBalanceMovement
     WHERE weekId = ? AND kind = 'issue' AND sheetDay >= ? AND sheetDay <= ?`,
    fromWeekId,
    fromDay,
    toDay,
  );
  for (const row of rows) {
    if (row.confirmationId) {
      const clash = await prisma.$queryRawUnsafe<Array<{ id: number }>>(
        `SELECT id FROM CsTemimaBalanceMovement
         WHERE weekId = ? AND confirmationId = ? AND kind = 'issue' LIMIT 1`,
        toWeekId,
        row.confirmationId,
      );
      if (clash[0]?.id) {
        await prisma.$executeRawUnsafe(`DELETE FROM CsTemimaBalanceMovement WHERE id = ?`, row.id);
        continue;
      }
    }
    await prisma.$executeRawUnsafe(
      `UPDATE CsTemimaBalanceMovement SET weekId = ? WHERE id = ?`,
      toWeekId,
      row.id,
    );
  }
}

/** Clip open periods that still cross a month boundary, and move later-month issues forward. */
async function repairTemimaBalancePeriods() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const rows = await prisma.$queryRawUnsafe<
    Array<{ id: number; sundayYmd: string; saturdayYmd: string; status: string }>
  >(`SELECT id, sundayYmd, saturdayYmd, status FROM CsTemimaBalanceWeek ORDER BY sundayYmd ASC`);

  for (const row of rows) {
    if (row.status === "closed") continue;
    const start = ymdText(row.sundayYmd);
    const end = ymdText(row.saturdayYmd);
    if (!isYmd(start) || !isYmd(end)) continue;
    const bounds = resolveTemimaBalancePeriodBounds(start);
    if (start !== bounds.sunday) continue;
    if (end <= bounds.saturday) {
      if (end !== bounds.saturday) {
        await prisma.$executeRawUnsafe(
          `UPDATE CsTemimaBalanceWeek SET saturdayYmd = ?, updatedAt = CURRENT_TIMESTAMP(3) WHERE id = ? AND status <> 'closed'`,
          bounds.saturday,
          row.id,
        );
      }
      continue;
    }

    await prisma.$executeRawUnsafe(
      `UPDATE CsTemimaBalanceWeek SET saturdayYmd = ?, updatedAt = CURRENT_TIMESTAMP(3) WHERE id = ? AND status <> 'closed'`,
      bounds.saturday,
      row.id,
    );

    let cursor = addDaysYmd(bounds.saturday, 1);
    while (cursor <= end) {
      const piece = resolveTemimaBalancePeriodBounds(cursor);
      const pieceEnd = piece.saturday < end ? piece.saturday : end;
      const targetId = await ensureOpenPeriodRow(piece.sunday, piece.saturday);
      if (targetId) {
        await moveIssueMovements(row.id, targetId, piece.sunday, pieceEnd);
      }
      cursor = addDaysYmd(pieceEnd, 1);
    }
  }
}

/** First period of each month opens at 0. Later open periods take the previous closing. */
async function rebuildTemimaBalanceCarry() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const rows = await prisma.$queryRawUnsafe<
    Array<{
      id: number;
      sundayYmd: string;
      saturdayYmd: string;
      openingBalance: unknown;
      status: string;
    }>
  >(
    `SELECT id, sundayYmd, saturdayYmd, openingBalance, status
     FROM CsTemimaBalanceWeek ORDER BY sundayYmd ASC`,
  );
  const byEnd = new Map(rows.map((row) => [ymdText(row.saturdayYmd), row]));

  for (const row of rows) {
    const start = ymdText(row.sundayYmd);
    if (isTemimaBalanceMonthOpeningPeriod(start)) {
      if (money(row.openingBalance) !== 0) {
        await prisma.$executeRawUnsafe(
          `UPDATE CsTemimaBalanceWeek SET openingBalance = 0, updatedAt = CURRENT_TIMESTAMP(3)
           WHERE id = ?`,
          row.id,
        );
        row.openingBalance = 0;
      }
    } else if (row.status !== "closed") {
      const prev = byEnd.get(addDaysYmd(start, -1));
      if (prev) {
        const prevClosingRows = await prisma.$queryRawUnsafe<Array<{ closingBalance: unknown }>>(
          `SELECT closingBalance FROM CsTemimaBalanceWeek WHERE id = ? LIMIT 1`,
          prev.id,
        );
        const opening = money(prevClosingRows[0]?.closingBalance);
        if (money(row.openingBalance) !== opening) {
          await prisma.$executeRawUnsafe(
            `UPDATE CsTemimaBalanceWeek SET openingBalance = ?, updatedAt = CURRENT_TIMESTAMP(3)
             WHERE id = ? AND status <> 'closed'`,
            opening,
            row.id,
          );
          row.openingBalance = opening;
        }
      }
    }
    await refreshWeekTotals(row.id);
  }
}

async function liftDiscountedIssueAmounts(weekId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const rows = await prisma.$queryRawUnsafe<Array<{ id: number; confirmationId: number | null; amount: unknown }>>(
    `SELECT id, confirmationId, amount FROM CsTemimaBalanceMovement WHERE weekId = ? AND kind = 'issue'`,
    weekId,
  );
  const ids = rows.map((row) => Number(row.confirmationId || 0)).filter((id) => id > 0);
  if (!ids.length) return;
  const orders = await prisma.csOrderConfirmation.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      customerSnapshot: true,
      depositAmount: true,
      depositPaid: true,
      depositApprovalStatus: true,
      orderTotalDelta: true,
      discountApprovalStatus: true,
    },
  });
  const overrides = await settlementDepositOverrides(ids);
  const byId = new Map(orders.map((row) => [row.id, row]));
  for (const row of rows) {
    const confirmationId = Number(row.confirmationId || 0);
    const order = byId.get(confirmationId);
    if (!order || temimaApprovedDiscountOf(order) <= 0) continue;
    const next = preDiscountGoodsOf({
      ...order,
      settlementDepositOverride: overrides.get(confirmationId) ?? null,
    });
    if (next <= money(row.amount)) continue;
    await prisma.$executeRawUnsafe(
      `UPDATE CsTemimaBalanceMovement SET amount = ? WHERE id = ? AND kind = 'issue'`,
      next,
      row.id,
    );
  }
}

/** Open weeks: insert sheet orders whose approved discount left them out of the ledger. */
async function backfillApprovedDiscountIssues(weekId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const weekRows = await prisma.$queryRawUnsafe<
    Array<{ sundayYmd: string; saturdayYmd: string; status: string }>
  >(`SELECT sundayYmd, saturdayYmd, status FROM CsTemimaBalanceWeek WHERE id = ? LIMIT 1`, weekId);
  const week = weekRows[0];
  if (!week || week.status === "closed") return;
  const sunday = ymdText(week.sundayYmd);
  const saturday = ymdText(week.saturdayYmd);
  if (!isYmd(sunday) || !isYmd(saturday)) return;

  const dayMap = await sayedSheetDayMap(sunday, saturday);
  const ids = [...dayMap.keys()];
  if (!ids.length) return;

  const orders = await prisma.csOrderConfirmation.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      wooOrderNumber: true,
      customerSnapshot: true,
      depositAmount: true,
      depositPaid: true,
      depositApprovalStatus: true,
      orderTotalDelta: true,
      discountApprovalStatus: true,
    },
  });
  const discounted = orders.filter((order) => temimaApprovedDiscountOf(order) > 0);
  if (!discounted.length) return;

  const discountIds = discounted.map((order) => order.id);
  const existing = await prisma.$queryRawUnsafe<Array<{ confirmationId: number | null }>>(
    `SELECT confirmationId FROM CsTemimaBalanceMovement
     WHERE kind = 'issue' AND confirmationId IN (${discountIds.join(",")})`,
  );
  const have = new Set(existing.map((row) => Number(row.confirmationId || 0)).filter((id) => id > 0));
  const overrides = await settlementDepositOverrides(discountIds);

  for (const order of discounted) {
    if (have.has(order.id)) continue;
    const amount = preDiscountGoodsOf({
      ...order,
      settlementDepositOverride: overrides.get(order.id) ?? null,
    });
    if (amount <= 0) continue;
    const sheetDay = dayMap.get(order.id) || sunday;
    try {
      await prisma.$executeRawUnsafe(
        `INSERT INTO CsTemimaBalanceMovement
          (weekId, kind, amount, confirmationId, wooOrderNumber, sheetDay)
         VALUES (?, 'issue', ?, ?, ?, ?)`,
        weekId,
        amount,
        order.id,
        order.wooOrderNumber,
        sheetDay,
      );
      have.add(order.id);
    } catch {
      // unique race — ignore
    }
  }
}

async function refreshWeekTotals(weekId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  const weekRows = await prisma.$queryRawUnsafe<
    Array<{
      id: number;
      openingBalance: unknown;
      status: string;
    }>
  >(`SELECT id, openingBalance, status FROM CsTemimaBalanceWeek WHERE id = ? LIMIT 1`, weekId);
  const week = weekRows[0];
  if (!week) return null;
  await liftDiscountedIssueAmounts(weekId);

  const sums = await prisma.$queryRawUnsafe<
    Array<{ kind: string; total: unknown }>
  >(
    `SELECT kind, SUM(amount) AS total FROM CsTemimaBalanceMovement WHERE weekId = ? GROUP BY kind`,
    weekId,
  );
  let issued = 0;
  let cash = 0;
  let returned = 0;
  let adjust = 0;
  for (const row of sums) {
    const total = money(row.total);
    if (row.kind === "issue") issued = total;
    else if (row.kind === "cash") cash = total;
    else if (row.kind === "return") returned = total;
    else if (row.kind === "adjust") adjust = total;
  }
  const issueRows = await prisma.$queryRawUnsafe<Array<{ confirmationId: number | null; amount: unknown }>>(
    `SELECT confirmationId, amount FROM CsTemimaBalanceMovement WHERE weekId = ? AND kind = 'issue'`,
    weekId,
  );
  const collect = await temimaIssueCollectByConfirmation(
    issueRows.map((row) => Number(row.confirmationId || 0)).filter((id) => id > 0),
  );
  let deposit = 0;
  for (const row of issueRows) {
    const amount = money(row.amount);
    const raw = row.confirmationId ? collect.get(Number(row.confirmationId))?.deposit || 0 : 0;
    deposit = money(deposit + Math.min(amount, Math.max(0, raw)));
  }
  const netIssued = money(Math.max(0, issued - deposit));
  const opening = money(week.openingBalance);
  // Remaining is owed on net after prepaid deposit/Fawry. adjust: positive increases debt.
  const closing = money(opening + netIssued + adjust - cash - returned);
  await prisma.$executeRawUnsafe(
    `UPDATE CsTemimaBalanceWeek SET
      issuedTotal = ?,
      cashSettledTotal = ?,
      returnedTotal = ?,
      closingBalance = ?,
      updatedAt = CURRENT_TIMESTAMP(3)
     WHERE id = ?`,
    issued,
    cash,
    returned,
    closing,
    weekId,
  );
  return { opening, issued, deposit, netIssued, cash, returned, adjust, closing, status: week.status };
}

export async function getOrCreateTemimaBalanceWeek(weekStartInput?: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureTemimaBalanceTables();
  const { sunday, saturday } = resolveTemimaBalanceWeekBounds(weekStartInput);

  const existing = await findWeekByStart(sunday);
  if (existing?.id) {
    if (existing.status !== "closed" && ymdText(existing.saturdayYmd) !== saturday) {
      await prisma.$executeRawUnsafe(
        `UPDATE CsTemimaBalanceWeek SET saturdayYmd = ?, updatedAt = CURRENT_TIMESTAMP(3) WHERE id = ? AND status <> 'closed'`,
        saturday,
        existing.id,
      );
    }
    await rebuildTemimaBalanceCarry();
    return { ok: true as const, weekId: existing.id, sunday, saturday };
  }

  await prisma.$executeRawUnsafe(
    `INSERT INTO CsTemimaBalanceWeek
      (sundayYmd, saturdayYmd, openingBalance, issuedTotal, cashSettledTotal, returnedTotal, closingBalance, status)
     VALUES (?, ?, 0, 0, 0, 0, 0, 'open')`,
    sunday,
    saturday,
  );
  const created = await findWeekByStart(sunday);
  if (!created?.id) return { ok: false as const, message: "تعذر فتح أسبوع الرصيد." };
  await rebuildTemimaBalanceCarry();
  return { ok: true as const, weekId: created.id, sunday, saturday };
}

/** Sync issue movements from Sayed Temima sheet for the week (idempotent per confirmation). */
export async function syncTemimaBalanceIssues(weekStartInput?: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة.", created: 0, updated: 0, removed: 0 };
  const week = await getOrCreateTemimaBalanceWeek(weekStartInput);
  if (!week.ok) return week;

  const weekRow = await prisma.$queryRawUnsafe<Array<{ status: string }>>(
    `SELECT status FROM CsTemimaBalanceWeek WHERE id = ? LIMIT 1`,
    week.weekId,
  );
  const weekClosed = weekRow[0]?.status === "closed";

  const dayMap = await sayedSheetDayMap(week.sunday, week.saturday);
  const ids = [...dayMap.keys()];

  // Drop issued rows that are no longer on the visible sheet (exclude / cancelled off-sheet).
  const existingIssues = await prisma.$queryRawUnsafe<
    Array<{ id: number; confirmationId: number | null; sheetDay: string | null }>
  >(
    `SELECT id, confirmationId, sheetDay FROM CsTemimaBalanceMovement WHERE weekId = ? AND kind = 'issue'`,
    week.weekId,
  );
  let removed = 0;
  let updated = 0;
  for (const row of existingIssues) {
    const confirmationId = Number(row.confirmationId || 0);
    if (!confirmationId || !dayMap.has(confirmationId)) {
      await prisma.$executeRawUnsafe(`DELETE FROM CsTemimaBalanceMovement WHERE id = ? AND kind = 'issue'`, row.id);
      removed += 1;
      continue;
    }
    if (weekClosed) continue;
    const sheetDay = dayMap.get(confirmationId) || week.sunday;
    if (String(row.sheetDay || "") !== sheetDay) {
      await prisma.$executeRawUnsafe(
        `UPDATE CsTemimaBalanceMovement SET sheetDay = ? WHERE id = ? AND kind = 'issue'`,
        sheetDay,
        row.id,
      );
      updated += 1;
    }
  }

  if (weekClosed) {
    if (removed > 0) await rebuildTemimaBalanceCarry();
    return {
      ok: true as const,
      weekId: week.weekId,
      sunday: week.sunday,
      saturday: week.saturday,
      created: 0,
      updated: 0,
      removed,
      closed: true as const,
    };
  }

  if (!ids.length) {
    await rebuildTemimaBalanceCarry();
    return {
      ok: true as const,
      weekId: week.weekId,
      sunday: week.sunday,
      saturday: week.saturday,
      created: 0,
      updated,
      removed,
    };
  }

  const orders = await prisma.csOrderConfirmation.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      wooOrderNumber: true,
      customerSnapshot: true,
      depositAmount: true,
      depositPaid: true,
      depositApprovalStatus: true,
      orderTotalDelta: true,
      discountApprovalStatus: true,
    },
  });
  const overrides = await prisma.$queryRawUnsafe<
    Array<{ id: number; settlementDepositOverride: unknown }>
  >(
    `SELECT id, settlementDepositOverride FROM CsOrderConfirmation WHERE id IN (${ids.join(",")})`,
  );
  const overrideMap = new Map(
    overrides.map((row) => {
      const n = row.settlementDepositOverride == null ? null : Number(row.settlementDepositOverride);
      return [Number(row.id), n != null && Number.isFinite(n) ? n : null] as const;
    }),
  );

  let created = 0;
  for (const order of orders) {
    const sheetDay = dayMap.get(order.id) || week.sunday;
    const priced = {
      ...order,
      settlementDepositOverride: overrideMap.get(order.id) ?? null,
    };
    const amount = preDiscountGoodsOf(priced);
    if (amount <= 0) continue;

    const prior = await prisma.$queryRawUnsafe<Array<{ id: number; amount: unknown }>>(
      `SELECT id, amount FROM CsTemimaBalanceMovement
       WHERE weekId = ? AND confirmationId = ? AND kind = 'issue' LIMIT 1`,
      week.weekId,
      order.id,
    );
    if (prior[0]) {
      // Keep the first issued amount unless an approved discount left it below the pre-discount value.
      if (temimaApprovedDiscountOf(order) > 0 && money(prior[0].amount) < amount) {
        await prisma.$executeRawUnsafe(
          `UPDATE CsTemimaBalanceMovement SET amount = ? WHERE id = ? AND kind = 'issue'`,
          amount,
          prior[0].id,
        );
        updated += 1;
      }
      continue;
    }
    try {
      await prisma.$executeRawUnsafe(
        `INSERT INTO CsTemimaBalanceMovement
          (weekId, kind, amount, confirmationId, wooOrderNumber, sheetDay)
         VALUES (?, 'issue', ?, ?, ?, ?)`,
        week.weekId,
        amount,
        order.id,
        order.wooOrderNumber,
        sheetDay,
      );
      created += 1;
    } catch {
      // unique race — ignore
    }
  }

  await rebuildTemimaBalanceCarry();
  return {
    ok: true as const,
    weekId: week.weekId,
    sunday: week.sunday,
    saturday: week.saturday,
    created,
    updated,
    removed,
  };
}

export async function postTemimaBalanceCash(input: {
  weekStart?: string;
  amount: number;
  method: TemimaCashMethod;
  paidAt?: string | null;
  refText?: string | null;
  note?: string | null;
  agentId: number;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const week = await getOrCreateTemimaBalanceWeek(input.weekStart);
  if (!week.ok) return week;
  const status = await prisma.$queryRawUnsafe<Array<{ status: string }>>(
    `SELECT status FROM CsTemimaBalanceWeek WHERE id = ? LIMIT 1`,
    week.weekId,
  );
  if (status[0]?.status === "closed") return { ok: false as const, message: "الأسبوع مقفل." };

  const amount = money(input.amount);
  if (amount <= 0) return { ok: false as const, message: "أدخل مبلغ السداد." };
  const method =
    input.method === "wallet" || input.method === "instapay" || input.method === "cash"
      ? input.method
      : null;
  if (!method) return { ok: false as const, message: "اختَر طريقة السداد." };

  let paidAt: Date | null = null;
  if (input.paidAt) {
    const d = new Date(input.paidAt);
    if (!Number.isNaN(d.getTime())) paidAt = d;
  }
  if (!paidAt) paidAt = new Date();

  await prisma.$executeRawUnsafe(
    `INSERT INTO CsTemimaBalanceMovement
      (weekId, kind, amount, method, paidAt, refText, note, agentId)
     VALUES (?, 'cash', ?, ?, ?, ?, ?, ?)`,
    week.weekId,
    amount,
    method,
    paidAt,
    String(input.refText || "").trim().slice(0, 191) || null,
    String(input.note || "").trim().slice(0, 2000) || null,
    input.agentId,
  );
  await rebuildTemimaBalanceCarry();
  return { ok: true as const, weekId: week.weekId };
}

export async function postTemimaBalanceReturn(input: {
  weekStart?: string;
  amount: number;
  confirmationId?: number | null;
  wooOrderNumber?: string | null;
  note?: string | null;
  agentId: number;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const week = await getOrCreateTemimaBalanceWeek(input.weekStart);
  if (!week.ok) return week;
  const status = await prisma.$queryRawUnsafe<Array<{ status: string }>>(
    `SELECT status FROM CsTemimaBalanceWeek WHERE id = ? LIMIT 1`,
    week.weekId,
  );
  if (status[0]?.status === "closed") return { ok: false as const, message: "الأسبوع مقفل." };

  const amount = money(input.amount);
  if (amount <= 0) return { ok: false as const, message: "أدخل قيمة المرتجع المستلم." };
  const confirmationId = Number(input.confirmationId) || null;
  let woo = String(input.wooOrderNumber || "").trim().slice(0, 64) || null;

  if (confirmationId) {
    const order = await prisma.csOrderConfirmation.findUnique({
      where: { id: confirmationId },
      select: { wooOrderNumber: true, customerSnapshot: true, depositAmount: true, depositPaid: true },
    });
    if (order && !woo) woo = order.wooOrderNumber;
  }

  // returns use kind 'return' but unique index is (weekId, confirmationId, kind) —
  // multiple returns without confirmationId need confirmationId NULL — MySQL unique allows multiple NULLs.
  await prisma.$executeRawUnsafe(
    `INSERT INTO CsTemimaBalanceMovement
      (weekId, kind, amount, confirmationId, wooOrderNumber, note, agentId)
     VALUES (?, 'return', ?, ?, ?, ?, ?)`,
    week.weekId,
    amount,
    confirmationId && confirmationId > 0 ? confirmationId : null,
    woo,
    String(input.note || "").trim().slice(0, 2000) || null,
    input.agentId,
  );
  await rebuildTemimaBalanceCarry();
  return { ok: true as const, weekId: week.weekId };
}

export async function deleteTemimaBalanceMovement(input: {
  weekStart?: string;
  movementId: number;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const movementId = Number(input.movementId);
  if (!Number.isInteger(movementId) || movementId <= 0) {
    return { ok: false as const, message: "الحركة غير موجودة." };
  }

  const week = await getOrCreateTemimaBalanceWeek(input.weekStart);
  if (!week.ok) return week;
  const status = await prisma.$queryRawUnsafe<Array<{ status: string }>>(
    `SELECT status FROM CsTemimaBalanceWeek WHERE id = ? LIMIT 1`,
    week.weekId,
  );
  if (status[0]?.status === "closed") return { ok: false as const, message: "الأسبوع مقفل." };

  const rows = await prisma.$queryRawUnsafe<Array<{ id: number; weekId: number; kind: string }>>(
    `SELECT id, weekId, kind FROM CsTemimaBalanceMovement WHERE id = ? LIMIT 1`,
    movementId,
  );
  const row = rows[0];
  if (!row) return { ok: false as const, message: "الحركة غير موجودة." };
  if (Number(row.weekId) !== week.weekId) {
    return { ok: false as const, message: "الحركة ليست من هذه الفترة." };
  }
  if (row.kind !== "cash" && row.kind !== "return") {
    return { ok: false as const, message: "يُحذف السداد والمرتجع فقط." };
  }

  await prisma.$executeRawUnsafe(
    `DELETE FROM CsTemimaBalanceMovement WHERE id = ? AND weekId = ? AND kind IN ('cash', 'return')`,
    movementId,
    week.weekId,
  );
  await rebuildTemimaBalanceCarry();
  return { ok: true as const, weekId: week.weekId, kind: row.kind };
}

export async function closeTemimaBalanceWeek(input: { weekStart?: string; agentId: number; note?: string }) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await syncTemimaBalanceIssues(input.weekStart);
  const week = await getOrCreateTemimaBalanceWeek(input.weekStart);
  if (!week.ok) return week;

  const rows = await prisma.$queryRawUnsafe<Array<{ id: number; status: string; closingBalance: unknown }>>(
    `SELECT id, status, closingBalance FROM CsTemimaBalanceWeek WHERE id = ? LIMIT 1`,
    week.weekId,
  );
  const row = rows[0];
  if (!row) return { ok: false as const, message: "الأسبوع غير موجود." };
  if (row.status === "closed") return { ok: false as const, message: "الأسبوع مقفل بالفعل." };

  await rebuildTemimaBalanceCarry();
  const totals = await refreshWeekTotals(week.weekId);
  const closing = totals?.closing ?? money(row.closingBalance);

  await prisma.$executeRawUnsafe(
    `UPDATE CsTemimaBalanceWeek SET
      status = 'closed',
      closingBalance = ?,
      note = COALESCE(?, note),
      closedAt = CURRENT_TIMESTAMP(3),
      closedByAgentId = ?,
      updatedAt = CURRENT_TIMESTAMP(3)
     WHERE id = ?`,
    closing,
    String(input.note || "").trim().slice(0, 2000) || null,
    input.agentId,
    week.weekId,
  );

  // Next period inside the same month takes this closing. A new month opens at 0.
  const nextBounds = nextTemimaBalancePeriodBounds(week.saturday);
  const nextSunday = nextBounds.sunday;
  const nextOpening = isTemimaBalanceMonthOpeningPeriod(nextSunday) ? 0 : closing;
  const next = await findWeekByStart(nextSunday);
  if (!next) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO CsTemimaBalanceWeek
        (sundayYmd, saturdayYmd, openingBalance, issuedTotal, cashSettledTotal, returnedTotal, closingBalance, status)
       VALUES (?, ?, ?, 0, 0, 0, ?, 'open')`,
      nextSunday,
      nextBounds.saturday,
      nextOpening,
      nextOpening,
    );
  } else if (next.status === "open") {
    await prisma.$executeRawUnsafe(
      `UPDATE CsTemimaBalanceWeek SET openingBalance = ?, saturdayYmd = ?, updatedAt = CURRENT_TIMESTAMP(3) WHERE id = ? AND status <> 'closed'`,
      nextOpening,
      nextBounds.saturday,
      next.id,
    );
  }
  await rebuildTemimaBalanceCarry();

  return { ok: true as const, weekId: week.weekId, closingBalance: closing, nextSunday };
}

export type TemimaBalanceIssueRow = {
  id: number;
  confirmationId: number | null;
  wooOrderNumber: string;
  sheetDay: string;
  amount: number;
  /** Merged prepaid (cash/fawry + approved discount) — unchanged ledger meaning. */
  depositAmount: number;
  /** Display-only: cash/fawry portion of depositAmount. */
  cashDepositAmount: number;
  /** Display-only: approved discount portion of depositAmount. */
  approvedDiscountAmount: number;
  netAmount: number;
  returnedAmount: number;
  openAmount: number;
  shippingLabel: string;
  shippingFee: number;
  shippingCount?: number;
  shippingSpecial: boolean;
};

export async function loadTemimaBalanceWeek(weekStartInput?: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };

  const week = await getOrCreateTemimaBalanceWeek(weekStartInput);
  if (!week.ok) return week;

  // Never auto-sync or rebuild on GET — use action=sync for that. Keeps week load under Vercel limits.
  const syncResult: { created: number; updated: number } = { created: 0, updated: 0 };
  await refreshTemimaBalanceLedger();

  const header = await prisma.$queryRawUnsafe<
    Array<{
      id: number;
      sundayYmd: string;
      saturdayYmd: string;
      openingBalance: unknown;
      issuedTotal: unknown;
      cashSettledTotal: unknown;
      returnedTotal: unknown;
      closingBalance: unknown;
      status: string;
      note: string | null;
      closedAt: Date | string | null;
    }>
  >(
    `SELECT id, sundayYmd, saturdayYmd, openingBalance, issuedTotal, cashSettledTotal, returnedTotal,
            closingBalance, status, note, closedAt
     FROM CsTemimaBalanceWeek WHERE id = ? LIMIT 1`,
    week.weekId,
  );
  const h = header[0];
  if (!h) return { ok: false as const, message: "الأسبوع غير موجود." };

  const moves = await prisma.$queryRawUnsafe<
    Array<{
      id: number;
      kind: string;
      amount: unknown;
      confirmationId: number | null;
      wooOrderNumber: string | null;
      sheetDay: string | null;
      method: string | null;
      paidAt: Date | string | null;
      refText: string | null;
      note: string | null;
      createdAt: Date | string;
    }>
  >(
    `SELECT id, kind, amount, confirmationId, wooOrderNumber, sheetDay, method, paidAt, refText, note, createdAt
     FROM CsTemimaBalanceMovement WHERE weekId = ? ORDER BY id DESC`,
    week.weekId,
  );

  const excludedKeys = await loadExcludedTemimaSheetKeys(week.sunday, week.saturday);
  const issues = moves.filter((m) => {
    if (m.kind !== "issue") return false;
    const confirmationId = Number(m.confirmationId || 0);
    const sheetDay = ymdText(m.sheetDay);
    if (!confirmationId || !sheetDay) return false;
    return !excludedKeys.has(`${confirmationId}:${sheetDay}`);
  });
  const returnsByConf = new Map<number, number>();
  for (const m of moves) {
    if (m.kind !== "return" || !m.confirmationId) continue;
    returnsByConf.set(m.confirmationId, money(returnsByConf.get(m.confirmationId) || 0) + money(m.amount));
  }
  const collect = await temimaIssueCollectByConfirmation(
    issues.map((row) => Number(row.confirmationId || 0)).filter((id) => id > 0),
  );

  let depositTotal = 0;
  let cashDepositTotal = 0;
  let approvedDiscountTotal = 0;
  const issueRows: TemimaBalanceIssueRow[] = issues
    .map((m) => {
      const returnedAmount = m.confirmationId ? money(returnsByConf.get(m.confirmationId) || 0) : 0;
      const amount = money(m.amount);
      const collected = m.confirmationId ? collect.get(m.confirmationId) : undefined;
      const depositAmount = m.confirmationId
        ? Math.min(amount, Math.max(0, collected?.deposit || 0))
        : 0;
      const parts = splitPrepaidForDisplay(depositAmount, collected?.discount || 0);
      const netAmount = temimaIssueNet(amount, depositAmount);
      const shipping = temimaShippingKind(
        Boolean(collected?.isLarge && collected.disposition === "collect"),
        collected?.disposition === "collect" ? collected.shippingCount || 1 : 1,
      );
      depositTotal = money(depositTotal + depositAmount);
      cashDepositTotal = money(cashDepositTotal + parts.cashDeposit);
      approvedDiscountTotal = money(approvedDiscountTotal + parts.approvedDiscount);
      return {
        id: m.id,
        confirmationId: m.confirmationId,
        wooOrderNumber: String(m.wooOrderNumber || ""),
        sheetDay: String(m.sheetDay || ""),
        amount,
        depositAmount,
        cashDepositAmount: parts.cashDeposit,
        approvedDiscountAmount: parts.approvedDiscount,
        netAmount,
        returnedAmount,
        openAmount: Math.max(0, money(netAmount - returnedAmount)),
        shippingLabel: shipping.label,
        shippingFee: collected?.disposition === "collect" ? shipping.fee : 0,
        shippingCount: collected?.disposition === "collect" ? collected.shippingCount || 1 : 1,
        shippingSpecial: Boolean(collected?.isLarge && collected.disposition === "collect"),
      };
    })
    .sort((a, b) => (a.sheetDay < b.sheetDay ? 1 : a.sheetDay > b.sheetDay ? -1 : b.id - a.id));

  const cashMoves = moves.filter((m) => m.kind === "cash");
  const returnMoves = moves.filter((m) => m.kind === "return");
  const shippingFeeTotal = await temimaShippingFeeForRange(ymdText(h.sundayYmd), ymdText(h.saturdayYmd));

  const iso = (value: Date | string | null | undefined) => {
    if (!value) return null;
    if (typeof value === "string") return value;
    return value.toISOString();
  };

  return {
    ok: true as const,
    week: {
      id: h.id,
      sundayYmd: ymdText(h.sundayYmd),
      saturdayYmd: ymdText(h.saturdayYmd),
      openingBalance: money(h.openingBalance),
      issuedTotal: money(h.issuedTotal),
      depositTotal,
      cashDepositTotal,
      approvedDiscountTotal,
      netIssuedTotal: money(Math.max(0, money(h.issuedTotal) - depositTotal)),
      shippingFeeTotal,
      cashSettledTotal: money(h.cashSettledTotal),
      returnedTotal: money(h.returnedTotal),
      closingBalance: money(h.closingBalance),
      status: h.status === "closed" ? ("closed" as const) : ("open" as const),
      note: h.note || "",
      closedAt: iso(h.closedAt),
    },
    issues: issueRows,
    cashMoves: cashMoves.map((m) => ({
      id: m.id,
      amount: money(m.amount),
      method: m.method || "",
      paidAt: iso(m.paidAt),
      refText: m.refText || "",
      note: m.note || "",
      createdAt: iso(m.createdAt),
    })),
    returnMoves: returnMoves.map((m) => ({
      id: m.id,
      amount: money(m.amount),
      confirmationId: m.confirmationId,
      wooOrderNumber: m.wooOrderNumber || "",
      note: m.note || "",
      createdAt: iso(m.createdAt),
    })),
    sync: syncResult,
  };
}
