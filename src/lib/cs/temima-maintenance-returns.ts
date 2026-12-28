import "server-only";

import type { Prisma } from "@prisma/client";
import { ensureBostaReturnCaptureTable } from "@/lib/cs/bosta-return-capture";
import { ensureBostaReturnProductTable } from "@/lib/cs/bosta-return-product";
import { ensureBostaReturnReviewTable } from "@/lib/cs/bosta-return-review";
import { cairoTodayYmd, cairoYmdBounds, cairoYmdFromIso } from "@/lib/cs/order-window";
import {
  addTemimaBalanceDays,
  isTemimaBalanceMonthOpeningPeriod,
  resolveTemimaBalancePeriodBounds,
} from "@/lib/cs/temima-balance-period";
import { temimaDisplayMoneyOf } from "@/lib/cs/temima-money-display";
import {
  resolveTemimaReturnSheetDays,
  temimaReturnAccountingDay,
} from "@/lib/cs/temima-return-sheet-day";
import { getPrismaClient } from "@/lib/db";

/** Earlier months keep the returns that were entered manually. */
export const TEMIMA_AUTO_RETURNS_FROM = "2026-12-01";
export const TEMIMA_AUTO_RETURN_METHOD = "maintenance";

type Tx = Prisma.TransactionClient;
type Db = Tx | NonNullable<ReturnType<typeof getPrismaClient>>;

type Product = {
  trackingNumber: string;
  productName: string;
  productCode: string | null;
  condition: string | null;
  destination: string | null;
  inspectedAt: Date | string | null;
};

type Candidate = {
  trackingNumber: string;
  confirmationId: number;
  inspectedAt: Date | string;
};

type Week = {
  id: number;
  sundayYmd: string;
  saturdayYmd: string;
  status: string;
  closingBalance: unknown;
};

function money(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function ymd(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value || "").slice(0, 10);
}

function dateOf(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const text = String(value);
  const normalized = /^\d{4}-\d{2}-\d{2} \d/.test(text) ? text.replace(" ", "T") + "Z" : text;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function sqlDate(date: Date) {
  return date.toISOString().slice(0, 23).replace("T", " ");
}

function dayOf(value: Date | string | null | undefined) {
  const d = dateOf(value);
  return d ? cairoYmdFromIso(d.toISOString()) : "";
}

function snapshotOf(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      return snapshotOf(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return value as Record<string, unknown>;
}

function norm(value: unknown) {
  return String(value || "").trim().slice(0, 191).toLowerCase();
}

function reviewed(product: Product) {
  return (
    ["sound", "broken", "defective"].includes(String(product.condition || "")) &&
    ["online_warehouse", "shelf", "maintenance", "to_customer"].includes(String(product.destination || ""))
  );
}

/** Fraction of an order that maintenance has actually inspected. */
export function temimaReceivedFraction(
  customerSnapshot: unknown,
  products: Array<Pick<Product, "productName" | "productCode" | "condition" | "destination">>,
  wholeOrderReviewed: boolean,
) {
  const received = products.filter((p) => reviewed(p as Product));
  if (wholeOrderReviewed || !received.length) return 1;

  const snap = snapshotOf(customerSnapshot);
  const items = Array.isArray(snap.items)
    ? (snap.items as Array<{ name?: unknown; sku?: unknown; quantity?: unknown; total?: unknown; price?: unknown }>)
    : [];
  const groups = new Map<string, { sku: string; value: number; quantity: number }>();
  for (const item of items) {
    const name = norm(item?.name);
    if (!name) continue;
    const quantity = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
    const lineTotal = Number(item.total);
    const value =
      Number.isFinite(lineTotal) && lineTotal > 0
        ? lineTotal
        : Math.max(0, Number(item.price) || 0) * quantity;
    const group = groups.get(name) || { sku: norm(item.sku), value: 0, quantity: 0 };
    group.value += value;
    group.quantity += quantity;
    groups.set(name, group);
  }

  if (!groups.size) {
    const total = products.length;
    return total ? Math.min(1, received.length / total) : 1;
  }

  const entries = [...groups.entries()];
  const useValue = entries.every(([, group]) => group.value > 0);
  let total = 0;
  let got = 0;
  for (const [name, group] of entries) {
    const weight = useValue ? group.value : group.quantity;
    total += weight;
    const found = received.some(
      (p) =>
        norm(p.productName) === name ||
        (Boolean(group.sku) && norm(p.productCode) === group.sku),
    );
    if (found) got += weight;
  }
  return total > 0 ? Math.min(1, got / total) : 0;
}

let ready: Promise<void> | null = null;

async function ensureTables() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  if (!ready) {
    ready = (async () => {
      await ensureBostaReturnCaptureTable();
      await ensureBostaReturnReviewTable();
      await ensureBostaReturnProductTable();
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`CsTemimaMaintenanceReturnState\` (
          \`id\` INT NOT NULL,
          \`initialized\` TINYINT NOT NULL DEFAULT 0,
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`CsTemimaMaintenanceReturn\` (
          \`confirmationId\` INT NOT NULL,
          \`baseAmount\` DECIMAL(14,2) NOT NULL DEFAULT 0,
          \`postedAmount\` DECIMAL(14,2) NOT NULL DEFAULT 0,
          \`completed\` TINYINT NOT NULL DEFAULT 0,
          \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
          PRIMARY KEY (\`confirmationId\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`CsTemimaReturnBackup\` (
          \`movementId\` INT NOT NULL,
          \`weekId\` INT NOT NULL,
          \`amount\` DECIMAL(14,2) NOT NULL,
          \`confirmationId\` INT NULL,
          \`wooOrderNumber\` VARCHAR(64) NULL,
          \`note\` TEXT NULL,
          \`agentId\` INT NULL,
          \`createdAt\` DATETIME(3) NOT NULL,
          \`archivedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          PRIMARY KEY (\`movementId\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`CsTemimaReturnReceipt\` (
          \`movementId\` INT NOT NULL,
          \`receiptDay\` CHAR(10) NOT NULL,
          PRIMARY KEY (\`movementId\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`CsTemimaReturnMoveBackup\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`movementId\` INT NOT NULL,
          \`snapshot\` LONGTEXT NOT NULL,
          \`targetWeekId\` INT NOT NULL,
          \`targetDay\` CHAR(10) NOT NULL,
          \`movedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          PRIMARY KEY (\`id\`),
          KEY \`CsTemimaReturnMoveBackup_movement_idx\` (\`movementId\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);
      await prisma.$executeRawUnsafe(
        "INSERT IGNORE INTO CsTemimaMaintenanceReturnState (id, initialized) VALUES (1, 0)",
      );
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  await ready;
}

async function loadCandidates(db: Db) {
  const start = cairoYmdBounds(TEMIMA_AUTO_RETURNS_FROM)!.start;
  return db.$queryRawUnsafe<Candidate[]>(
    `SELECT c.trackingNumber, c.confirmationId,
            COALESCE(r.inspectedAt, r.updatedAt) AS inspectedAt
       FROM CsBostaReturnCapture c
       INNER JOIN CsBostaReturnReview r ON r.trackingNumber = c.trackingNumber
       INNER JOIN CsOrderConfirmation o ON o.id = c.confirmationId
       LEFT JOIN CsOrderConfirmation parent ON parent.id = o.parentConfirmationId
       LEFT JOIN CsTemimaMaintenanceReturn a ON a.confirmationId = c.confirmationId
      WHERE c.source = 'temima'
        AND c.kind IN ('refused', 'return', 'exchange')
        AND (
          o.shippingCompany = 'sayed_temima'
          OR (o.parentConfirmationId IS NOT NULL AND parent.shippingCompany = 'sayed_temima'
              AND COALESCE(o.shippingCompany, '') = '')
        )
        AND r.\`condition\` IN ('sound', 'broken', 'defective')
        AND r.destination IN ('online_warehouse', 'shelf', 'maintenance', 'to_customer')
        AND COALESCE(r.inspectedAt, r.updatedAt) >= ?
        AND (a.confirmationId IS NULL OR a.completed = 0)
      ORDER BY COALESCE(r.inspectedAt, r.updatedAt) ASC, c.confirmationId ASC`,
    sqlDate(start),
  );
}

function chunks<T>(rows: T[], size = 200) {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

type AutomaticReturn = {
  id: number;
  weekId: number;
  confirmationId: number;
  amount: unknown;
  sheetDay: string | null;
  createdAt: Date | string;
  receiptDay: string | null;
  sundayYmd: string;
  saturdayYmd: string;
};

type ReturnMove = AutomaticReturn & { actualReceiptDay: string; targetDay: string };

async function loadReturnMoves(db: Db): Promise<ReturnMove[]> {
  const rows = await db.$queryRawUnsafe<AutomaticReturn[]>(
    `SELECT m.id, m.weekId, m.confirmationId, m.amount, m.sheetDay, m.createdAt,
            r.receiptDay, w.sundayYmd, w.saturdayYmd
       FROM CsTemimaBalanceMovement m
       INNER JOIN CsTemimaBalanceWeek w ON w.id = m.weekId
       LEFT JOIN CsTemimaReturnReceipt r ON r.movementId = m.id
      WHERE m.kind = 'return' AND m.method = ? AND m.confirmationId IS NOT NULL
      ORDER BY m.id ASC`,
    TEMIMA_AUTO_RETURN_METHOD,
  );
  if (!rows.length) return [];
  const sheetDays = await resolveTemimaReturnSheetDays(
    db,
    rows.map((row) => Number(row.confirmationId)),
  );
  const moves: ReturnMove[] = [];
  for (const row of rows) {
    const currentDay = ymd(row.sheetDay) || dayOf(row.createdAt);
    const receiptDay = row.receiptDay ? ymd(row.receiptDay) : currentDay;
    const sheetDay = sheetDays.get(Number(row.confirmationId));
    if (!sheetDay || !receiptDay) continue;
    const desired = temimaReturnAccountingDay(receiptDay, sheetDay);
    const currentMonth = ymd(row.sundayYmd).slice(0, 7);
    // A return may have been posted later in the same month because its week was closed.
    const sameMonth = currentMonth === desired.slice(0, 7);
    const keep =
      sameMonth &&
      (currentDay === desired ||
        (receiptDay.slice(0, 7) === desired.slice(0, 7) && currentDay > receiptDay));
    if (keep) continue;
    moves.push({ ...row, actualReceiptDay: receiptDay, targetDay: desired });
  }
  return moves;
}

async function saveReturnReceipt(db: Db, movementId: number, receiptDay: string) {
  await db.$executeRawUnsafe(
    `INSERT INTO CsTemimaReturnReceipt (movementId, receiptDay) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE receiptDay = VALUES(receiptDay)`,
    movementId,
    receiptDay,
  );
}

async function runSync() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  await ensureTables();

  const initial = await prisma.$queryRawUnsafe<Array<{ initialized: number }>>(
    "SELECT initialized FROM CsTemimaMaintenanceReturnState WHERE id = 1",
  );
  if (Number(initial[0]?.initialized) === 1) {
    const pending = await loadCandidates(prisma);
    if (!pending.length) {
      const moves = await loadReturnMoves(prisma);
      if (!moves.length) return;
    }
  }

  await prisma.$transaction(
    async (tx) => {
      const state = await tx.$queryRawUnsafe<Array<{ initialized: number }>>(
        "SELECT initialized FROM CsTemimaMaintenanceReturnState WHERE id = 1 FOR UPDATE",
      );
      const firstRun = Number(state[0]?.initialized) !== 1;
      const candidates = await loadCandidates(tx);
      const initialMoves = await loadReturnMoves(tx);
      if (!firstRun && !candidates.length && !initialMoves.length) return;

      const weekRows = await tx.$queryRawUnsafe<Week[]>(
        `SELECT id, sundayYmd, saturdayYmd, status, closingBalance
           FROM CsTemimaBalanceWeek ORDER BY sundayYmd ASC FOR UPDATE`,
      );
      const weeks = weekRows.map((w) => ({
        ...w,
        id: Number(w.id),
        sundayYmd: ymd(w.sundayYmd),
        saturdayYmd: ymd(w.saturdayYmd),
      }));

      const findWeek = (day: string) =>
        weeks.find((w) => w.sundayYmd <= day && w.saturdayYmd >= day);

      const applyDelta = async (week: Week, deltaInput: number, includeClosed = false) => {
        const delta = money(deltaInput);
        if (!delta) return;
        await tx.$executeRawUnsafe(
          `UPDATE CsTemimaBalanceWeek
              SET returnedTotal = returnedTotal + ?, closingBalance = closingBalance - ?,
                  updatedAt = CURRENT_TIMESTAMP(3)
            WHERE id = ?`,
          delta,
          delta,
          week.id,
        );
        week.closingBalance = money(Number(week.closingBalance) - delta);
        let previous = week;
        while (previous) {
          const nextStart = addTemimaBalanceDays(previous.saturdayYmd, 1);
          if (isTemimaBalanceMonthOpeningPeriod(nextStart)) break;
          const next = weeks.find((w) => w.sundayYmd === nextStart);
          if (!next || (!includeClosed && next.status === "closed")) break;
          await tx.$executeRawUnsafe(
            `UPDATE CsTemimaBalanceWeek
                SET openingBalance = openingBalance - ?, closingBalance = closingBalance - ?,
                    updatedAt = CURRENT_TIMESTAMP(3)
              WHERE id = ?`,
            delta,
            delta,
            next.id,
          );
          next.closingBalance = money(Number(next.closingBalance) - delta);
          previous = next;
        }
      };

      if (firstRun) {
        for (const week of weeks) {
          if (week.status === "closed" || week.sundayYmd < TEMIMA_AUTO_RETURNS_FROM) continue;
          const manual = await tx.$queryRawUnsafe<Array<{ total: unknown; n: unknown }>>(
            `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n
               FROM CsTemimaBalanceMovement
              WHERE weekId = ? AND kind = 'return'
                AND (method IS NULL OR method <> ?)`,
            week.id,
            TEMIMA_AUTO_RETURN_METHOD,
          );
          if (!Number(manual[0]?.n)) continue;
          await tx.$executeRawUnsafe(
            `INSERT INTO CsTemimaReturnBackup
               (movementId, weekId, amount, confirmationId, wooOrderNumber, note, agentId, createdAt)
             SELECT id, weekId, amount, confirmationId, wooOrderNumber, note, agentId, createdAt
               FROM CsTemimaBalanceMovement
              WHERE weekId = ? AND kind = 'return'
                AND (method IS NULL OR method <> ?)`,
            week.id,
            TEMIMA_AUTO_RETURN_METHOD,
          );
          await tx.$executeRawUnsafe(
            `DELETE FROM CsTemimaBalanceMovement
              WHERE weekId = ? AND kind = 'return'
                AND (method IS NULL OR method <> ?)`,
            week.id,
            TEMIMA_AUTO_RETURN_METHOD,
          );
          await applyDelta(week, -money(manual[0].total));
        }
      }

      const targetFor = async (day: string, allowClosed = false) => {
        let cursor = day;
        for (let guard = 0; guard < 120; guard += 1) {
          const existing = findWeek(cursor);
          if (existing) {
            if (allowClosed || existing.status !== "closed") {
              return { week: existing, day: cursor };
            }
            const nextDay = addTemimaBalanceDays(existing.saturdayYmd, 1);
            if (nextDay.slice(0, 7) !== day.slice(0, 7)) {
              return { week: existing, day: cursor };
            }
            cursor = nextDay;
            continue;
          }
          const bounds = resolveTemimaBalancePeriodBounds(cursor);
          const previous = weeks.find(
            (w) => w.saturdayYmd === addTemimaBalanceDays(bounds.sunday, -1),
          );
          const opening = isTemimaBalanceMonthOpeningPeriod(bounds.sunday)
            ? 0
            : money(previous?.closingBalance);
          await tx.$executeRawUnsafe(
            `INSERT INTO CsTemimaBalanceWeek
               (sundayYmd, saturdayYmd, openingBalance, issuedTotal, cashSettledTotal,
                returnedTotal, closingBalance, status)
             VALUES (?, ?, ?, 0, 0, 0, ?, 'open')`,
            bounds.sunday,
            bounds.saturday,
            opening,
            opening,
          );
          const created = await tx.$queryRawUnsafe<Array<{ id: number }>>(
            "SELECT id FROM CsTemimaBalanceWeek WHERE sundayYmd = ? LIMIT 1",
            bounds.sunday,
          );
          const week: Week = {
            id: Number(created[0].id),
            sundayYmd: bounds.sunday,
            saturdayYmd: bounds.saturday,
            status: "open",
            closingBalance: opening,
          };
          weeks.push(week);
          weeks.sort((a, b) => a.sundayYmd.localeCompare(b.sundayYmd));
          return { week, day: cursor };
        }
        throw new Error("تعذر تحديد فترة مفتوحة لتسجيل مرتجع تميمة.");
      };

      const reconcileReturnMonths = async () => {
        const moves = await loadReturnMoves(tx);
        for (const move of moves) {
          const source = weeks.find((week) => week.id === Number(move.weekId));
          if (!source) continue;
          const crossMonth = move.targetDay.slice(0, 7) !== move.actualReceiptDay.slice(0, 7);
          const target = await targetFor(move.targetDay, crossMonth);
          const collision = await tx.$queryRawUnsafe<Array<{ id: number; method: string | null }>>(
            `SELECT id, method FROM CsTemimaBalanceMovement
              WHERE weekId = ? AND confirmationId = ? AND kind = 'return' AND id <> ?
              LIMIT 1`,
            target.week.id,
            Number(move.confirmationId),
            Number(move.id),
          );
          if (collision[0] && collision[0].method !== TEMIMA_AUTO_RETURN_METHOD) {
            console.warn(
              `[temima-returns] manual return prevents moving movement ${Number(move.id)}`,
            );
            continue;
          }
          const snapshot = await tx.$queryRawUnsafe<Array<Record<string, unknown>>>(
            "SELECT * FROM CsTemimaBalanceMovement WHERE id = ? FOR UPDATE",
            Number(move.id),
          );
          if (!snapshot[0]) continue;
          await tx.$executeRawUnsafe(
            `INSERT INTO CsTemimaReturnMoveBackup (movementId, snapshot, targetWeekId, targetDay)
             VALUES (?, ?, ?, ?)`,
            Number(move.id),
            JSON.stringify(snapshot[0], (_, value) =>
              typeof value === "bigint" ? Number(value) : value,
            ),
            target.week.id,
            target.day,
          );
          if (collision[0]) {
            const destinationId = Number(collision[0].id);
            const destination = await tx.$queryRawUnsafe<Array<Record<string, unknown>>>(
              "SELECT * FROM CsTemimaBalanceMovement WHERE id = ? FOR UPDATE",
              destinationId,
            );
            await tx.$executeRawUnsafe(
              `INSERT INTO CsTemimaReturnMoveBackup (movementId, snapshot, targetWeekId, targetDay)
               VALUES (?, ?, ?, ?)`,
              destinationId,
              JSON.stringify(destination[0] || {}, (_, value) =>
                typeof value === "bigint" ? Number(value) : value,
              ),
              target.week.id,
              target.day,
            );
            await tx.$executeRawUnsafe(
              `UPDATE CsTemimaBalanceMovement
                  SET amount = amount + ?,
                      note = ?
                WHERE id = ?`,
              money(move.amount),
              String(snapshot[0].note || "").includes("جزئي")
                ? String(destination[0]?.note || "")
                : String(snapshot[0].note || ""),
              destinationId,
            );
            await tx.$executeRawUnsafe(
              "DELETE FROM CsTemimaBalanceMovement WHERE id = ?",
              Number(move.id),
            );
            await tx.$executeRawUnsafe(
              "DELETE FROM CsTemimaReturnReceipt WHERE movementId = ?",
              Number(move.id),
            );
            const saved = await tx.$queryRawUnsafe<Array<{ receiptDay: string }>>(
              "SELECT receiptDay FROM CsTemimaReturnReceipt WHERE movementId = ?",
              destinationId,
            );
            const otherReceipt = saved[0]
              ? ymd(saved[0].receiptDay)
              : ymd(destination[0]?.sheetDay);
            await saveReturnReceipt(
              tx,
              destinationId,
              otherReceipt > move.actualReceiptDay ? otherReceipt : move.actualReceiptDay,
            );
          } else {
            await tx.$executeRawUnsafe(
              "UPDATE CsTemimaBalanceMovement SET weekId = ?, sheetDay = ? WHERE id = ?",
              target.week.id,
              target.day,
              Number(move.id),
            );
            await saveReturnReceipt(tx, Number(move.id), move.actualReceiptDay);
          }
          await applyDelta(source, -money(move.amount), true);
          await applyDelta(target.week, money(move.amount), true);
        }
      };
      await reconcileReturnMonths();

      const seen = new Set<number>();
      for (const chunk of chunks(candidates)) {
        const ids = [...new Set(chunk.map((c) => Number(c.confirmationId)))];
        const trackings = [...new Set(chunk.map((c) => c.trackingNumber))];
        const idMarks = ids.map(() => "?").join(",");
        const trackingMarks = trackings.map(() => "?").join(",");

        const orders = await tx.csOrderConfirmation.findMany({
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
            settlementDepositOverride: true,
          },
        });
        const orderById = new Map(orders.map((o) => [o.id, o]));
        const products = await tx.$queryRawUnsafe<Product[]>(
          `SELECT trackingNumber, productName, productCode, \`condition\`, destination, inspectedAt
             FROM CsBostaReturnProduct WHERE trackingNumber IN (${trackingMarks})`,
          ...trackings,
        );
        const events = await tx.$queryRawUnsafe<
          Array<{ trackingNumber: string; meta: string | null; at: Date | string }>
        >(
          `SELECT trackingNumber, meta, \`at\` FROM CsReturnTrackEvent
            WHERE stage = 'inspected' AND trackingNumber IN (${trackingMarks})`,
          ...trackings,
        );
        const tracked = await tx.$queryRawUnsafe<
          Array<{ confirmationId: number; baseAmount: unknown; postedAmount: unknown; completed: number }>
        >(
          `SELECT confirmationId, baseAmount, postedAmount, completed
             FROM CsTemimaMaintenanceReturn WHERE confirmationId IN (${idMarks})`,
          ...ids,
        );
        const trackedById = new Map(tracked.map((t) => [Number(t.confirmationId), t]));
        const sheetDays = await resolveTemimaReturnSheetDays(tx, ids);

        for (const candidate of chunk) {
          const id = Number(candidate.confirmationId);
          if (seen.has(id)) continue;
          seen.add(id);
          const order = orderById.get(id);
          if (!order) continue;
          const previous = trackedById.get(id);
          if (previous && Number(previous.completed)) continue;

          const linked = products.filter((p) => p.trackingNumber === candidate.trackingNumber);
          const wholeEvents = events.filter((e) => {
            if (e.trackingNumber !== candidate.trackingNumber) return false;
            try {
              const meta = JSON.parse(e.meta || "{}") as { productId?: unknown };
              return meta.productId == null;
            } catch {
              return false;
            }
          });
          const fraction = temimaReceivedFraction(order.customerSnapshot, linked, wholeEvents.length > 0);
          const baseAmount = previous
            ? money(previous.baseAmount)
            : money(
                temimaDisplayMoneyOf({
                  customerSnapshot: snapshotOf(order.customerSnapshot),
                  depositAmount: order.depositAmount,
                  depositPaid: order.depositPaid,
                  depositApprovalStatus: order.depositApprovalStatus,
                  orderTotalDelta: order.orderTotalDelta,
                  discountApprovalStatus: order.discountApprovalStatus,
                  settlementDepositOverride:
                    order.settlementDepositOverride == null
                      ? null
                      : Number(order.settlementDepositOverride),
                }).net,
              );
          const desired = money(baseAmount * fraction);
          const posted = money(previous?.postedAmount);
          const increment = money(desired - posted);
          const completed = fraction >= 0.999999 || baseAmount <= 0;

          const receiptDates = [
            ...linked.filter(reviewed).map((p) => dateOf(p.inspectedAt)),
            ...wholeEvents.map((e) => dateOf(e.at)),
          ].filter((d): d is Date => Boolean(d));
          const firstReceipt = dateOf(candidate.inspectedAt) || new Date();
          let receipt = firstReceipt;
          if (previous && receiptDates.length) {
            receipt = new Date(Math.max(...receiptDates.map((d) => d.getTime())));
          } else if (!previous && completed && receiptDates.length) {
            // The full order becomes a complete return when its last product is received.
            receipt = new Date(Math.max(...receiptDates.map((d) => d.getTime())));
          }
          let receiptDay = dayOf(receipt) || cairoTodayYmd();
          if (receiptDay < TEMIMA_AUTO_RETURNS_FROM) receiptDay = dayOf(firstReceipt);

          const accountingDay = temimaReturnAccountingDay(receiptDay, sheetDays.get(id));
          const crossMonth = accountingDay.slice(0, 7) !== receiptDay.slice(0, 7);
          const originalWeek = findWeek(accountingDay);
          if (firstRun && !previous && !crossMonth && originalWeek?.status === "closed") {
            await tx.$executeRawUnsafe(
              `INSERT INTO CsTemimaMaintenanceReturn (confirmationId, baseAmount, postedAmount, completed)
               VALUES (?, ?, 0, 1)`,
              id,
              baseAmount,
            );
            continue;
          }

          if (increment > 0) {
            const target = await targetFor(accountingDay, crossMonth);
            const moved = target.day !== receiptDay;
            const createdAt =
              moved && !crossMonth
                ? sqlDate(new Date(cairoYmdBounds(target.day)!.start.getTime() + 12 * 60 * 60 * 1000))
                : sqlDate(receipt);
            const note = completed
              ? "مرتجع استلمته الصيانة — تسجيل تلقائي"
              : "مرتجع جزئي استلمته الصيانة — تسجيل تلقائي";
            const existing = await tx.$queryRawUnsafe<Array<{ id: number; method: string | null }>>(
              `SELECT id, method FROM CsTemimaBalanceMovement
                WHERE weekId = ? AND confirmationId = ? AND kind = 'return' LIMIT 1`,
              target.week.id,
              id,
            );
            if (existing[0]) {
              if (existing[0].method !== TEMIMA_AUTO_RETURN_METHOD) {
                throw new Error("يوجد مرتجع يدوي لنفس الأوردر في هذه الفترة.");
              }
              await tx.$executeRawUnsafe(
                `UPDATE CsTemimaBalanceMovement
                    SET amount = amount + ?, note = ?, sheetDay = ?, createdAt = ?
                  WHERE id = ?`,
                increment,
                note,
                target.day,
                createdAt,
                Number(existing[0].id),
              );
              await saveReturnReceipt(tx, Number(existing[0].id), receiptDay);
            } else {
              await tx.$executeRawUnsafe(
                `INSERT INTO CsTemimaBalanceMovement
                   (weekId, kind, amount, confirmationId, wooOrderNumber, sheetDay, method, note, createdAt)
                 VALUES (?, 'return', ?, ?, ?, ?, ?, ?, ?)`,
                target.week.id,
                increment,
                id,
                String(order.wooOrderNumber || "").slice(0, 64) || null,
                target.day,
                TEMIMA_AUTO_RETURN_METHOD,
                note,
                createdAt,
              );
              const inserted = await tx.$queryRawUnsafe<Array<{ id: number }>>(
                `SELECT id FROM CsTemimaBalanceMovement
                  WHERE weekId = ? AND confirmationId = ? AND kind = 'return' LIMIT 1`,
                target.week.id,
                id,
              );
              if (inserted[0]) await saveReturnReceipt(tx, Number(inserted[0].id), receiptDay);
            }
            await applyDelta(target.week, increment, true);
          }

          const nextPosted = increment > 0 ? desired : posted;
          await tx.$executeRawUnsafe(
            `INSERT INTO CsTemimaMaintenanceReturn (confirmationId, baseAmount, postedAmount, completed)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE postedAmount = VALUES(postedAmount), completed = VALUES(completed)`,
            id,
            baseAmount,
            nextPosted,
            completed ? 1 : 0,
          );
        }
      }

      if (candidates.length) await reconcileReturnMonths();

      if (firstRun) {
        await tx.$executeRawUnsafe(
          "UPDATE CsTemimaMaintenanceReturnState SET initialized = 1 WHERE id = 1",
        );
      }
    },
    { maxWait: 10000, timeout: 45000 },
  );
}

let inFlight: Promise<void> | null = null;

export async function syncTemimaMaintenanceReturns() {
  if (inFlight) {
    await inFlight;
    // A review may have been saved after the running sync read its data.
    return syncTemimaMaintenanceReturns();
  }
  inFlight = runSync().finally(() => {
    inFlight = null;
  });
  await inFlight;
}

export type TemimaCancellationRow = {
  confirmationId: number;
  wooOrderNumber: string;
  day: string;
  amount: number;
  received: boolean;
};

export async function loadTemimaCancellations(from: string, to: string): Promise<TemimaCancellationRow[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  const captured = await prisma.$queryRawUnsafe<Array<{ confirmationId: number; seenDay: string }>>(
    `SELECT confirmationId, seenDay FROM CsBostaReturnCapture
      WHERE source = 'temima' AND kind = 'refused'
        AND confirmationId IS NOT NULL AND seenDay >= ? AND seenDay <= ?`,
    from,
    to,
  );
  const sheet = new Map(captured.map((row) => [Number(row.confirmationId), ymd(row.seenDay)]));
  const ids = [...sheet.keys()];
  if (!ids.length) return [];

  const orders = await prisma.csOrderConfirmation.findMany({
    where: { id: { in: ids }, shippingCompany: "sayed_temima" },
    select: {
      id: true,
      wooOrderNumber: true,
      temimaSupervisorResult: true,
      customerSnapshot: true,
      depositAmount: true,
      depositPaid: true,
      depositApprovalStatus: true,
      orderTotalDelta: true,
      discountApprovalStatus: true,
      settlementDepositOverride: true,
    },
  });
  const lines = await prisma.csCarrierWeekLine.findMany({
    where: {
      confirmationId: { in: ids },
      resolvesLineId: null,
      week: { carrierCompany: "sayed_temima", carryKey: 0 },
    },
    select: { confirmationId: true, disposition: true },
    orderBy: { id: "desc" },
  });
  const dispositions = new Map<number, string>();
  for (const line of lines) {
    if (!dispositions.has(line.confirmationId)) {
      dispositions.set(line.confirmationId, String(line.disposition || ""));
    }
  }
  const cancelled = orders.filter(
    (o) => (dispositions.get(o.id) || String(o.temimaSupervisorResult || "")) === "return",
  );
  if (!cancelled.length) return [];

  const marks = cancelled.map(() => "?").join(",");
  const captures = await prisma.$queryRawUnsafe<
    Array<{ trackingNumber: string; confirmationId: number; condition: string | null; destination: string | null }>
  >(
    `SELECT c.trackingNumber, c.confirmationId, r.\`condition\`, r.destination
       FROM CsBostaReturnCapture c
       LEFT JOIN CsBostaReturnReview r ON r.trackingNumber = c.trackingNumber
      WHERE c.source = 'temima' AND c.confirmationId IN (${marks})`,
    ...cancelled.map((o) => o.id),
  );
  const trackings = captures.map((c) => c.trackingNumber);
  const products = trackings.length
    ? await prisma.$queryRawUnsafe<Product[]>(
        `SELECT trackingNumber, productName, productCode, \`condition\`, destination, inspectedAt
           FROM CsBostaReturnProduct
          WHERE trackingNumber IN (${trackings.map(() => "?").join(",")})`,
        ...trackings,
      )
    : [];

  return cancelled
    .map((order) => {
      const capture = captures.find((c) => Number(c.confirmationId) === order.id);
      const hasReview = Boolean(
        capture &&
          reviewed({
            trackingNumber: capture.trackingNumber,
            productName: "",
            productCode: null,
            condition: capture.condition,
            destination: capture.destination,
            inspectedAt: null,
          }),
      );
      const linked = capture ? products.filter((p) => p.trackingNumber === capture.trackingNumber) : [];
      const received =
        hasReview && temimaReceivedFraction(order.customerSnapshot, linked, false) >= 0.999999;
      return {
        confirmationId: order.id,
        wooOrderNumber: order.wooOrderNumber,
        day: sheet.get(order.id) || from,
        amount: money(
          temimaDisplayMoneyOf({
            ...order,
            customerSnapshot: snapshotOf(order.customerSnapshot),
            settlementDepositOverride:
              order.settlementDepositOverride == null
                ? null
                : Number(order.settlementDepositOverride),
          }).net,
        ),
        received,
      };
    })
    .sort((a, b) => b.day.localeCompare(a.day) || b.confirmationId - a.confirmationId);
}
