import "server-only";

import { ensureCsTables } from "@/lib/cs/agents";
import {
  cairoTodayYmd,
  waybillOrSettlementCollectSplit,
} from "@/lib/cs/order-window";
import { sayedSheetDayMap } from "@/lib/cs/temima-sheet-edits";
import { sundayOnOrBefore } from "@/lib/cs/temima-settlement";
import { getPrismaClient } from "@/lib/db";

export type TemimaBalanceWeekStatus = "open" | "closed";
export type TemimaBalanceMoveKind = "issue" | "cash" | "return" | "adjust";
export type TemimaCashMethod = "cash" | "wallet" | "instapay";

function addDaysYmd(ymd: string, days: number) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${d}`;
}

function money(value: unknown) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function isYmd(value?: string): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

let ensured = false;

export async function ensureTemimaBalanceTables() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  if (ensured) return;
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

export function resolveTemimaBalanceWeekBounds(weekStartInput?: string) {
  const today = cairoTodayYmd();
  const seed = isYmd(weekStartInput) ? weekStartInput : today;
  const sunday = sundayOnOrBefore(seed);
  const saturday = addDaysYmd(sunday, 6);
  return { sunday, saturday };
}

function goodsValueOf(row: {
  customerSnapshot: unknown;
  depositAmount: unknown;
  depositPaid: boolean | null;
  depositApprovalStatus?: string | null;
  orderTotalDelta?: unknown;
  discountApprovalStatus?: string | null;
  settlementDepositOverride?: unknown;
}) {
  const override =
    row.settlementDepositOverride == null ? null : Number(row.settlementDepositOverride);
  const split = waybillOrSettlementCollectSplit({
    customerSnapshot: row.customerSnapshot,
    depositAmount: row.depositAmount,
    depositPaid: row.depositPaid,
    depositApprovalStatus: row.depositApprovalStatus,
    orderTotalDelta: row.orderTotalDelta,
    discountApprovalStatus: row.discountApprovalStatus,
    settlementDepositOverride:
      override != null && Number.isFinite(override) ? override : null,
    keepCancelledValue: true,
    freshPaymentState: true,
  });
  return money(split.deposit + split.net);
}

async function previousClosing(sundayYmd: string) {
  const prisma = getPrismaClient();
  if (!prisma) return 0;
  const prevSunday = addDaysYmd(sundayYmd, -7);
  const rows = await prisma.$queryRawUnsafe<Array<{ closingBalance: unknown; status: string }>>(
    `SELECT closingBalance, status FROM CsTemimaBalanceWeek WHERE sundayYmd = ? LIMIT 1`,
    prevSunday,
  );
  if (!rows[0]) return 0;
  // Carry whatever was computed; if previous still open, use live formula later via refreshTotals.
  return money(rows[0].closingBalance);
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
  const opening = money(week.openingBalance);
  // adjust: positive increases debt, negative decreases
  const closing = money(opening + issued + adjust - cash - returned);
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
  return { opening, issued, cash, returned, adjust, closing, status: week.status };
}

export async function getOrCreateTemimaBalanceWeek(weekStartInput?: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureTemimaBalanceTables();
  const { sunday, saturday } = resolveTemimaBalanceWeekBounds(weekStartInput);

  const existing = await prisma.$queryRawUnsafe<Array<{ id: number }>>(
    `SELECT id FROM CsTemimaBalanceWeek WHERE sundayYmd = ? LIMIT 1`,
    sunday,
  );
  if (existing[0]?.id) {
    await refreshWeekTotals(existing[0].id);
    return { ok: true as const, weekId: existing[0].id, sunday, saturday };
  }

  const opening = await previousClosing(sunday);
  // If previous week exists but is still open, recompute its live closing for opening carry.
  const prevSunday = addDaysYmd(sunday, -7);
  const prev = await prisma.$queryRawUnsafe<Array<{ id: number; status: string }>>(
    `SELECT id, status FROM CsTemimaBalanceWeek WHERE sundayYmd = ? LIMIT 1`,
    prevSunday,
  );
  let openBal = opening;
  if (prev[0]?.id) {
    const live = await refreshWeekTotals(prev[0].id);
    if (live) openBal = live.closing;
  }

  await prisma.$executeRawUnsafe(
    `INSERT INTO CsTemimaBalanceWeek
      (sundayYmd, saturdayYmd, openingBalance, issuedTotal, cashSettledTotal, returnedTotal, closingBalance, status)
     VALUES (?, ?, ?, 0, 0, 0, ?, 'open')`,
    sunday,
    saturday,
    openBal,
    openBal,
  );
  const created = await prisma.$queryRawUnsafe<Array<{ id: number }>>(
    `SELECT id FROM CsTemimaBalanceWeek WHERE sundayYmd = ? LIMIT 1`,
    sunday,
  );
  if (!created[0]?.id) return { ok: false as const, message: "تعذر فتح أسبوع الرصيد." };
  return { ok: true as const, weekId: created[0].id, sunday, saturday };
}

/** Sync issue movements from Sayed Temima sheet for the week (idempotent per confirmation). */
export async function syncTemimaBalanceIssues(weekStartInput?: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة.", created: 0, updated: 0 };
  const week = await getOrCreateTemimaBalanceWeek(weekStartInput);
  if (!week.ok) return week;

  const weekRow = await prisma.$queryRawUnsafe<Array<{ status: string }>>(
    `SELECT status FROM CsTemimaBalanceWeek WHERE id = ? LIMIT 1`,
    week.weekId,
  );
  if (weekRow[0]?.status === "closed") {
    return { ok: false as const, message: "الأسبوع مقفل — لا مزامنة إصدار.", created: 0, updated: 0 };
  }

  const dayMap = await sayedSheetDayMap(week.sunday, week.saturday);
  const ids = [...dayMap.keys()];
  if (!ids.length) {
    await refreshWeekTotals(week.weekId);
    return { ok: true as const, weekId: week.weekId, sunday: week.sunday, saturday: week.saturday, created: 0, updated: 0 };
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
    const amount = goodsValueOf({
      ...order,
      settlementDepositOverride: overrideMap.get(order.id) ?? null,
    });
    if (amount <= 0) continue;

    const prior = await prisma.$queryRawUnsafe<Array<{ id: number; amount: unknown }>>(
      `SELECT id, amount FROM CsTemimaBalanceMovement
       WHERE weekId = ? AND confirmationId = ? AND kind = 'issue' LIMIT 1`,
      week.weekId,
      order.id,
    );
    // Freeze amount after first issue — never overwrite on normal sync.
    if (prior[0]) continue;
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

  await refreshWeekTotals(week.weekId);
  return {
    ok: true as const,
    weekId: week.weekId,
    sunday: week.sunday,
    saturday: week.saturday,
    created,
    updated: 0,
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
  await refreshWeekTotals(week.weekId);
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
  await refreshWeekTotals(week.weekId);
  return { ok: true as const, weekId: week.weekId };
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

  // Ensure next week exists with this closing as opening.
  const nextSunday = addDaysYmd(week.sunday, 7);
  const next = await prisma.$queryRawUnsafe<Array<{ id: number; status: string }>>(
    `SELECT id, status FROM CsTemimaBalanceWeek WHERE sundayYmd = ? LIMIT 1`,
    nextSunday,
  );
  if (!next[0]) {
    const nextSat = addDaysYmd(nextSunday, 6);
    await prisma.$executeRawUnsafe(
      `INSERT INTO CsTemimaBalanceWeek
        (sundayYmd, saturdayYmd, openingBalance, issuedTotal, cashSettledTotal, returnedTotal, closingBalance, status)
       VALUES (?, ?, ?, 0, 0, 0, ?, 'open')`,
      nextSunday,
      nextSat,
      closing,
      closing,
    );
  } else if (next[0].status === "open") {
    await prisma.$executeRawUnsafe(
      `UPDATE CsTemimaBalanceWeek SET openingBalance = ?, updatedAt = CURRENT_TIMESTAMP(3) WHERE id = ?`,
      closing,
      next[0].id,
    );
    await refreshWeekTotals(next[0].id);
  }

  return { ok: true as const, weekId: week.weekId, closingBalance: closing, nextSunday };
}

export type TemimaBalanceIssueRow = {
  id: number;
  confirmationId: number | null;
  wooOrderNumber: string;
  sheetDay: string;
  amount: number;
  returnedAmount: number;
  openAmount: number;
};

export async function loadTemimaBalanceWeek(weekStartInput?: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };

  const week = await getOrCreateTemimaBalanceWeek(weekStartInput);
  if (!week.ok) return week;

  // Auto-sync only when the week has no issue lines yet (first open). Otherwise wait for the button.
  const issueCount = await prisma.$queryRawUnsafe<Array<{ c: unknown }>>(
    `SELECT COUNT(*) AS c FROM CsTemimaBalanceMovement WHERE weekId = ? AND kind = 'issue'`,
    week.weekId,
  );
  let syncResult: { created: number; updated: number } = { created: 0, updated: 0 };
  if (Number(issueCount[0]?.c || 0) === 0) {
    const statusRows = await prisma.$queryRawUnsafe<Array<{ status: string }>>(
      `SELECT status FROM CsTemimaBalanceWeek WHERE id = ? LIMIT 1`,
      week.weekId,
    );
    if (statusRows[0]?.status !== "closed") {
      const synced = await syncTemimaBalanceIssues(weekStartInput);
      if (synced.ok) {
        syncResult = { created: synced.created, updated: synced.updated };
      }
    }
  }

  await refreshWeekTotals(week.weekId);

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

  const issues = moves.filter((m) => m.kind === "issue");
  const returnsByConf = new Map<number, number>();
  for (const m of moves) {
    if (m.kind !== "return" || !m.confirmationId) continue;
    returnsByConf.set(m.confirmationId, money(returnsByConf.get(m.confirmationId) || 0) + money(m.amount));
  }

  const issueRows: TemimaBalanceIssueRow[] = issues
    .map((m) => {
      const returnedAmount = m.confirmationId ? money(returnsByConf.get(m.confirmationId) || 0) : 0;
      const amount = money(m.amount);
      return {
        id: m.id,
        confirmationId: m.confirmationId,
        wooOrderNumber: String(m.wooOrderNumber || ""),
        sheetDay: String(m.sheetDay || ""),
        amount,
        returnedAmount,
        openAmount: Math.max(0, money(amount - returnedAmount)),
      };
    })
    .sort((a, b) => (a.sheetDay < b.sheetDay ? 1 : a.sheetDay > b.sheetDay ? -1 : b.id - a.id));

  const cashMoves = moves.filter((m) => m.kind === "cash");
  const returnMoves = moves.filter((m) => m.kind === "return");

  const iso = (value: Date | string | null | undefined) => {
    if (!value) return null;
    if (typeof value === "string") return value;
    return value.toISOString();
  };

  return {
    ok: true as const,
    week: {
      id: h.id,
      sundayYmd: h.sundayYmd,
      saturdayYmd: h.saturdayYmd,
      openingBalance: money(h.openingBalance),
      issuedTotal: money(h.issuedTotal),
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
