import "server-only";

import { cairoTodayYmd, cairoYmdBounds, cairoYmdFromIso, eachCairoYmdInclusive } from "@/lib/cs/order-window";
import { refreshTemimaBalanceLedger, temimaShippingFeeOf } from "@/lib/cs/temima-balance";
import { temimaShippingCounts } from "@/lib/cs/temima-shipping-multiplier";
import { syncTemimaMaintenanceReturns, TEMIMA_AUTO_RETURN_METHOD } from "@/lib/cs/temima-maintenance-returns";
import { temimaDisplayMoneyOf } from "@/lib/cs/temima-money-display";
import {
  addTemimaBalanceDays,
  isTemimaBalanceMonthOpeningPeriod,
  isTemimaBalanceYmd,
  resolveTemimaBalancePeriodBounds,
} from "@/lib/cs/temima-balance-period";
import { sayedSheetDayMap } from "@/lib/cs/temima-sheet-edits";
import { TEMIMA_COMPANY } from "@/lib/cs/temima-settlement";
import { getPrismaClient } from "@/lib/db";

const WEEKDAY_AR = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

export type TemimaMonthDayRow = {
  ymd: string;
  weekday: string;
  issued: number;
  /** Merged prepaid (unchanged). */
  deposit: number;
  /** Display-only cash/fawry portion. */
  cashDeposit: number;
  /** Display-only approved discount portion. */
  approvedDiscount: number;
  net: number;
  cash: number;
  returned: number;
  shippingFee: number;
  issueCount: number;
  cashCount: number;
  returnCount: number;
  sheetCount: number;
  delivered: number;
  refused: number;
  pending: number;
  /** Display-only details of returns recorded on this day. */
  receivedReturns: TemimaMonthReturnDetail[];
};

export type TemimaMonthReturnDetail = {
  confirmationId: number | null;
  wooOrderNumber: string;
  amount: number;
  note: string;
  receiptDay?: string;
};

export type TemimaMonthPeriod = {
  index: number;
  from: string;
  to: string;
  openingBalance: number;
  issuedTotal: number;
  depositTotal: number;
  cashDepositTotal: number;
  approvedDiscountTotal: number;
  netIssuedTotal: number;
  shippingFeeTotal: number;
  cashSettledTotal: number;
  returnedTotal: number;
  closingBalance: number;
  status: "open" | "closed" | "missing";
  days: TemimaMonthDayRow[];
};

export type TemimaMonthDelayRow = {
  confirmationId: number;
  wooOrderNumber: string;
  sheetDay: string;
  successDay: string;
  delayDays: number;
};

export type TemimaMonthStatement = {
  ok: true;
  month: string;
  from: string;
  to: string;
  printedAt: string;
  summary: {
    openingBalance: number;
    issuedTotal: number;
    depositTotal: number;
    cashDepositTotal: number;
    approvedDiscountTotal: number;
    netIssuedTotal: number;
    shippingFeeTotal: number;
    cashSettledTotal: number;
    returnedTotal: number;
    closingBalance: number;
    periodCount: number;
    sheetCount: number;
    deliveredCount: number;
    refusedCount: number;
    pendingCount: number;
    refuseRate: number;
    returnRate: number;
    deskReturnCount: number;
    deskReturnValue: number;
  };
  delivery: {
    deliveredCount: number;
    datedCount: number;
    sameDayCount: number;
    delayedCount: number;
    missingDateCount: number;
    averageDays: number | null;
    longestDays: number | null;
    distribution: Array<{ days: number; label: string; count: number }>;
    delayed: TemimaMonthDelayRow[];
  };
  returns: {
    refusedCount: number;
    refusedValue: number;
    ledgerReturnCount: number;
    ledgerReturnValue: number;
    deskReturnCount: number;
    deskExchangeCount: number;
    deskReturnValue: number;
    reasons: Array<{ key: string; label: string; count: number }>;
  };
  daily: TemimaMonthDayRow[];
  periods: TemimaMonthPeriod[];
};

function money(value: unknown) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function pct(part: number, whole: number) {
  return whole ? Math.round((part / whole) * 1000) / 10 : 0;
}

function ymdText(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return cairoYmdFromIso(value.toISOString()) || "";
  }
  const text = String(value || "");
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  if (match) return match[1];
  return cairoYmdFromIso(text) || "";
}

function weekdayLabel(ymd: string) {
  const [year, month, day] = ymd.split("-").map(Number);
  if (!year || !month || !day) return "";
  return WEEKDAY_AR[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] || "";
}

function monthBounds(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const from = `${month}-01`;
  const [year, mon] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const to = `${month}-${String(last).padStart(2, "0")}`;
  return { from, to };
}

function daysBetween(fromYmd: string, toYmd: string) {
  const from = cairoYmdBounds(fromYmd);
  const to = cairoYmdBounds(toYmd);
  if (!from || !to) return null;
  return Math.round((to.start.getTime() - from.start.getTime()) / 86400000);
}

function emptyDay(ymd: string): TemimaMonthDayRow {
  return {
    ymd,
    weekday: weekdayLabel(ymd),
    issued: 0,
    deposit: 0,
    cashDeposit: 0,
    approvedDiscount: 0,
    net: 0,
    cash: 0,
    returned: 0,
    shippingFee: 0,
    issueCount: 0,
    cashCount: 0,
    returnCount: 0,
    sheetCount: 0,
    delivered: 0,
    refused: 0,
    pending: 0,
    receivedReturns: [],
  };
}

function placeDay(day: string, from: string, to: string, fallback: string) {
  if (isTemimaBalanceYmd(day) && day >= from && day <= to) return day;
  return fallback;
}

/** Same Sayed sheet membership as the daily sheet, chunked by week inside the month. */
async function monthSheetDayMap(from: string, to: string) {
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

export async function loadTemimaBalanceMonth(monthInput?: string): Promise<TemimaMonthStatement | { ok: false; message: string }> {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false, message: "قاعدة البيانات غير متصلة." };

  const today = cairoTodayYmd();
  const month = /^\d{4}-\d{2}$/.test(String(monthInput || "")) ? String(monthInput) : today.slice(0, 7);
  const bounds = monthBounds(month);
  if (!bounds) return { ok: false, message: "الشهر غير صحيح." };

  await refreshTemimaBalanceLedger();
  await syncTemimaMaintenanceReturns();

  const periodsMeta: Array<{ from: string; to: string }> = [];
  let cursor = bounds.from;
  while (cursor <= bounds.to) {
    const period = resolveTemimaBalancePeriodBounds(cursor);
    periodsMeta.push({ from: period.sunday, to: period.saturday });
    cursor = addTemimaBalanceDays(period.saturday, 1);
  }

  const weeks = await prisma.$queryRawUnsafe<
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
    }>
  >(
    `SELECT id, sundayYmd, saturdayYmd, openingBalance, issuedTotal, cashSettledTotal, returnedTotal, closingBalance, status
     FROM CsTemimaBalanceWeek
     WHERE sundayYmd >= ? AND sundayYmd <= ?
     ORDER BY sundayYmd ASC`,
    bounds.from,
    bounds.to,
  );
  const weekByStart = new Map(weeks.map((week) => [ymdText(week.sundayYmd) || String(week.sundayYmd).slice(0, 10), week]));
  const weekIds = weeks.map((week) => Number(week.id)).filter((id) => id > 0);

  const movements = weekIds.length
    ? await prisma.$queryRawUnsafe<
        Array<{
          weekId: number;
          kind: string;
          amount: unknown;
          confirmationId: number | null;
          wooOrderNumber: string | null;
          note: string | null;
          receiptDay: string | null;
          sheetDay: string | null;
          method: string | null;
          paidAt: Date | string | null;
          createdAt: Date | string;
        }>
      >(
        `SELECT m.weekId, m.kind, m.amount, m.confirmationId, m.wooOrderNumber, m.note,
                m.sheetDay, m.method, m.paidAt, m.createdAt, r.receiptDay
         FROM CsTemimaBalanceMovement m
         LEFT JOIN CsTemimaReturnReceipt r ON r.movementId = m.id
         WHERE m.weekId IN (${weekIds.map(() => "?").join(",")})`,
        ...weekIds,
      )
    : [];

  const missingReturnNumbers = [
    ...new Set(
      movements
        .filter((move) => move.kind === "return" && move.confirmationId && !move.wooOrderNumber)
        .map((move) => Number(move.confirmationId)),
    ),
  ];
  const returnOrderNumbers = new Map<number, string>();
  if (missingReturnNumbers.length) {
    const linkedOrders = await prisma.csOrderConfirmation.findMany({
      where: { id: { in: missingReturnNumbers } },
      select: { id: true, wooOrderNumber: true },
    });
    for (const order of linkedOrders) {
      returnOrderNumbers.set(order.id, String(order.wooOrderNumber || ""));
    }
  }

  const dayMap = new Map<string, TemimaMonthDayRow>();
  for (const ymd of eachCairoYmdInclusive(bounds.from, bounds.to)) dayMap.set(ymd, emptyDay(ymd));

  const weekStartById = new Map(
    weeks.map((week) => [Number(week.id), ymdText(week.sundayYmd) || String(week.sundayYmd).slice(0, 10)]),
  );

  // Cash / returns only from ledger. Day issued/net/sheet come from live Sayed sheet below.
  for (const move of movements) {
    if (move.kind !== "cash" && move.kind !== "return") continue;
    const weekStart = weekStartById.get(Number(move.weekId)) || bounds.from;
    const period = resolveTemimaBalancePeriodBounds(weekStart);
    const amount = money(move.amount);
    if (move.kind === "cash") {
      const cashDay = ymdText(move.paidAt) || ymdText(move.createdAt);
      const day = placeDay(cashDay, period.sunday, period.saturday, period.sunday);
      const row = dayMap.get(day);
      if (!row) continue;
      row.cash = money(row.cash + amount);
      row.cashCount += 1;
    } else {
      const returnDay =
        move.method === TEMIMA_AUTO_RETURN_METHOD && move.sheetDay
          ? String(move.sheetDay).slice(0, 10)
          : ymdText(move.createdAt);
      const day = placeDay(returnDay, period.sunday, period.saturday, period.sunday);
      const row = dayMap.get(day);
      if (!row) continue;
      row.returned = money(row.returned + amount);
      row.returnCount += 1;
      const confirmationId = move.confirmationId ? Number(move.confirmationId) : null;
      const receiptDay =
        move.method === TEMIMA_AUTO_RETURN_METHOD
          ? String(move.receiptDay || move.sheetDay || "").slice(0, 10)
          : "";
      const movedReceipt = receiptDay && receiptDay !== day ? receiptDay : "";
      const details = row.receivedReturns;
      const existing = confirmationId
        ? details.find((detail) => detail.confirmationId === confirmationId)
        : undefined;
      if (existing) {
        existing.amount = money(existing.amount + amount);
        if (move.note) existing.note = String(move.note);
        if (movedReceipt) existing.receiptDay = movedReceipt;
      } else {
        details.push({
          confirmationId,
          wooOrderNumber:
            String(move.wooOrderNumber || "") ||
            (confirmationId ? returnOrderNumbers.get(confirmationId) || "" : ""),
          amount,
          note: String(move.note || ""),
          ...(movedReceipt ? { receiptDay: movedReceipt } : {}),
        });
      }
    }
  }

  // Exact same membership + money formula as the daily Sayed sheet.
  const sheetDays = await monthSheetDayMap(bounds.from, bounds.to);
  const sheetIds = [...sheetDays.keys()];
  const orders = sheetIds.length
    ? await prisma.csOrderConfirmation.findMany({
        where: { id: { in: sheetIds } },
        select: {
          id: true,
          wooOrderNumber: true,
          shippingCompany: true,
          temimaSupervisorResult: true,
          deliveredToCustomerAt: true,
          customerSnapshot: true,
          depositAmount: true,
          depositPaid: true,
          depositApprovalStatus: true,
          orderTotalDelta: true,
          discountApprovalStatus: true,
        },
      })
    : [];
  const overrideRows = sheetIds.length
    ? await prisma.$queryRawUnsafe<Array<{ id: number; settlementDepositOverride: unknown }>>(
        `SELECT id, settlementDepositOverride FROM CsOrderConfirmation WHERE id IN (${sheetIds.join(",")})`,
      )
    : [];
  const overrideMap = new Map(
    overrideRows.map((row) => {
      const n = row.settlementDepositOverride == null ? null : Number(row.settlementDepositOverride);
      return [Number(row.id), n != null && Number.isFinite(n) ? n : null] as const;
    }),
  );
  const orderById = new Map(orders.map((row) => [row.id, row]));

  for (const [id, sheetDay] of sheetDays) {
    const order = orderById.get(id);
    if (!order || String(order.shippingCompany || "") !== TEMIMA_COMPANY) continue;
    const dayRow = dayMap.get(sheetDay);
    if (!dayRow) continue;
    const moneyRow = temimaDisplayMoneyOf({
      customerSnapshot: order.customerSnapshot,
      depositAmount: order.depositAmount,
      depositPaid: order.depositPaid,
      depositApprovalStatus: order.depositApprovalStatus,
      orderTotalDelta: order.orderTotalDelta,
      discountApprovalStatus: order.discountApprovalStatus,
      settlementDepositOverride: overrideMap.get(id) ?? null,
    });
    dayRow.issued = money(dayRow.issued + moneyRow.issued);
    dayRow.deposit = money(dayRow.deposit + moneyRow.prepaidTotal);
    dayRow.cashDeposit = money(dayRow.cashDeposit + moneyRow.cashDeposit);
    dayRow.approvedDiscount = money(dayRow.approvedDiscount + moneyRow.approvedDiscount);
    dayRow.net = money(dayRow.net + moneyRow.net);
    dayRow.issueCount += 1;
  }

  const lines = sheetIds.length
    ? await prisma.csCarrierWeekLine.findMany({
        where: {
          confirmationId: { in: sheetIds },
          resolvesLineId: null,
          week: { carrierCompany: TEMIMA_COMPANY, carryKey: 0 },
        },
        select: { confirmationId: true, disposition: true, createdAt: true, id: true, isLarge: true },
        orderBy: { id: "desc" },
      })
    : [];
  const lineById = new Map<number, { disposition: string; createdAt: Date; isLarge: boolean }>();
  const collectById = new Map<number, { createdAt: Date; isLarge: boolean }>();
  for (const line of lines) {
    if (!lineById.has(line.confirmationId)) {
      lineById.set(line.confirmationId, {
        disposition: String(line.disposition || ""),
        createdAt: line.createdAt,
        isLarge: Boolean(line.isLarge),
      });
    }
    if (String(line.disposition || "") === "collect" && !collectById.has(line.confirmationId)) {
      collectById.set(line.confirmationId, {
        createdAt: line.createdAt,
        isLarge: Boolean(line.isLarge),
      });
    }
  }

  const shippingCounts = await temimaShippingCounts([...collectById.keys()]);
  const delayed: TemimaMonthDelayRow[] = [];
  const delayCounts = new Map<number, number>();
  let deliveredCount = 0;
  let refusedCount = 0;
  let pendingCount = 0;
  let datedCount = 0;
  let sameDayCount = 0;
  let delayedCount = 0;
  let missingDateCount = 0;
  let delaySum = 0;
  let longestDays: number | null = null;
  let refusedValue = 0;
  let unmarkedPrevThuSat = 0;
  let unmarkedCurrSunWed = 0;

  for (const [id, sheetDay] of sheetDays) {
    const order = orderById.get(id);
    if (!order || String(order.shippingCompany || "") !== TEMIMA_COMPANY) continue;
    const dayRow = dayMap.get(sheetDay);
    if (dayRow) dayRow.sheetCount += 1;

    const line = lineById.get(id);
    const mark = String(line?.disposition || order.temimaSupervisorResult || "");
    if (mark === "collect") {
      deliveredCount += 1;
      if (dayRow) {
        dayRow.delivered += 1;
        dayRow.shippingFee = money(
          dayRow.shippingFee +
            temimaShippingFeeOf(Boolean(collectById.get(id)?.isLarge), shippingCounts.get(id) || 1),
        );
      }
      const successDay =
        (order.deliveredToCustomerAt ? cairoYmdFromIso(order.deliveredToCustomerAt.toISOString()) : "") ||
        (collectById.get(id) ? cairoYmdFromIso(collectById.get(id)!.createdAt.toISOString()) : "");
      if (!successDay) {
        missingDateCount += 1;
        continue;
      }
      const delay = daysBetween(sheetDay, successDay);
      if (delay == null || delay < 0) {
        missingDateCount += 1;
        continue;
      }
      datedCount += 1;
      delaySum += delay;
      longestDays = longestDays == null ? delay : Math.max(longestDays, delay);
      delayCounts.set(delay, (delayCounts.get(delay) || 0) + 1);
      if (delay === 0) sameDayCount += 1;
      else {
        delayedCount += 1;
        delayed.push({
          confirmationId: id,
          wooOrderNumber: order.wooOrderNumber,
          sheetDay,
          successDay,
          delayDays: delay,
        });
      }
    } else if (mark === "return") {
      refusedCount += 1;
      if (dayRow) dayRow.refused += 1;
      const snap = (order.customerSnapshot || {}) as { orderTotal?: unknown };
      refusedValue = money(refusedValue + money(snap.orderTotal || order.depositAmount || 0));
    } else {
      pendingCount += 1;
      if (dayRow) dayRow.pending += 1;
      const weekday = new Date(Date.UTC(
        Number(sheetDay.slice(0, 4)),
        Number(sheetDay.slice(5, 7)) - 1,
        Number(sheetDay.slice(8, 10)),
      )).getUTCDay();
      if (weekday >= 4) unmarkedPrevThuSat += 1;
      else unmarkedCurrSunWed += 1;
    }
  }

  delayed.sort((a, b) => b.delayDays - a.delayDays || (a.sheetDay < b.sheetDay ? -1 : 1));

  const monthStartBounds = cairoYmdBounds(bounds.from);
  const monthEndBounds = cairoYmdBounds(bounds.to);
  let deskReturnCount = 0;
  let deskExchangeCount = 0;
  let deskReturnValue = 0;
  if (monthStartBounds && monthEndBounds) {
    const children = await prisma.csOrderConfirmation.findMany({
      where: {
        parentConfirmationId: { not: null },
        fulfillmentKind: { in: ["return", "exchange"] },
        createdAt: { gte: monthStartBounds.start, lt: monthEndBounds.endExclusive },
      },
      select: {
        id: true,
        fulfillmentKind: true,
        customerSnapshot: true,
        parentConfirmationId: true,
        shippingCompany: true,
        depositAmount: true,
        createdAt: true,
      },
      take: 4000,
    });
    const parentIds = [
      ...new Set(children.map((row) => Number(row.parentConfirmationId || 0)).filter((id) => id > 0)),
    ];
    const parents = parentIds.length
      ? await prisma.csOrderConfirmation.findMany({
          where: { id: { in: parentIds } },
          select: { id: true, shippingCompany: true },
        })
      : [];
    const parentCompany = new Map(parents.map((row) => [row.id, String(row.shippingCompany || "")]));
    for (const child of children) {
      const day = cairoYmdFromIso(child.createdAt.toISOString());
      if (!day || day < bounds.from || day > bounds.to) continue;
      const company = parentCompany.get(Number(child.parentConfirmationId || 0)) || String(child.shippingCompany || "");
      if (company !== TEMIMA_COMPANY && company !== "eid" && company !== "momen") continue;
      const kind =
        child.fulfillmentKind === "exchange" ||
        String((child.customerSnapshot as { fulfillmentKind?: string } | null)?.fulfillmentKind || "") === "exchange"
          ? "exchange"
          : "return";
      const snap = (child.customerSnapshot || {}) as { orderTotal?: unknown };
      const value = money(snap.orderTotal || child.depositAmount || 0);
      deskReturnValue = money(deskReturnValue + value);
      if (kind === "exchange") deskExchangeCount += 1;
      else deskReturnCount += 1;
    }
  }

  // Statement closing follows the live Sayed sheet net, not the stored weekly ledger.
  // GET must stay light: do not sync/rebuild the ledger here.
  let carriedClosing = 0;
  const periods: TemimaMonthPeriod[] = periodsMeta.map((meta, index) => {
    const week = weekByStart.get(meta.from);
    const days = eachCairoYmdInclusive(meta.from, meta.to).map((ymd) => dayMap.get(ymd) || emptyDay(ymd));
    // Period issued/deposit/discount/net = sum of daily sheet columns (same as Sayed daily sheet).
    const issuedTotal = money(days.reduce((sum, day) => sum + day.issued, 0));
    const depositTotal = money(days.reduce((sum, day) => sum + day.deposit, 0));
    const cashDepositTotal = money(days.reduce((sum, day) => sum + day.cashDeposit, 0));
    const approvedDiscountTotal = money(days.reduce((sum, day) => sum + day.approvedDiscount, 0));
    const netIssuedTotal = money(days.reduce((sum, day) => sum + day.net, 0));
    const cashSettledTotal = week
      ? money(week.cashSettledTotal)
      : money(days.reduce((sum, day) => sum + day.cash, 0));
    const returnedTotal = week
      ? money(week.returnedTotal)
      : money(days.reduce((sum, day) => sum + day.returned, 0));
    const openingBalance =
      index === 0 || isTemimaBalanceMonthOpeningPeriod(meta.from) ? 0 : carriedClosing;
    const closingBalance = money(openingBalance + netIssuedTotal - cashSettledTotal - returnedTotal);
    carriedClosing = closingBalance;
    return {
      index: index + 1,
      from: meta.from,
      to: meta.to,
      openingBalance,
      issuedTotal,
      depositTotal,
      cashDepositTotal,
      approvedDiscountTotal,
      netIssuedTotal,
      shippingFeeTotal: money(days.reduce((sum, day) => sum + day.shippingFee, 0)),
      cashSettledTotal,
      returnedTotal,
      closingBalance,
      status: week ? (week.status === "closed" ? "closed" : "open") : "missing",
      days,
    };
  });

  const issuedTotal = money(periods.reduce((sum, period) => sum + period.issuedTotal, 0));
  const depositTotal = money(periods.reduce((sum, period) => sum + period.depositTotal, 0));
  const cashDepositTotal = money(periods.reduce((sum, period) => sum + period.cashDepositTotal, 0));
  const approvedDiscountTotal = money(periods.reduce((sum, period) => sum + period.approvedDiscountTotal, 0));
  const netIssuedTotal = money(periods.reduce((sum, period) => sum + period.netIssuedTotal, 0));
  const shippingFeeTotal = money(periods.reduce((sum, period) => sum + period.shippingFeeTotal, 0));
  const cashSettledTotal = money(periods.reduce((sum, period) => sum + period.cashSettledTotal, 0));
  const returnedTotal = money(periods.reduce((sum, period) => sum + period.returnedTotal, 0));
  const ledgerReturnCount = new Set(
    movements
      .filter((move) => move.kind === "return")
      .map((move, index) =>
        move.method === TEMIMA_AUTO_RETURN_METHOD && move.confirmationId
          ? `auto:${move.confirmationId}`
          : `manual:${index}`,
      ),
  ).size;
  const sheetCount = deliveredCount + refusedCount + pendingCount;

  const distributionKeys = [...delayCounts.keys()].sort((a, b) => a - b);
  const distribution = distributionKeys.map((days) => ({
    days,
    label: days === 0 ? "نفس اليوم" : days === 1 ? "يوم واحد" : `${days} أيام`,
    count: delayCounts.get(days) || 0,
  }));

  return {
    ok: true,
    month,
    from: bounds.from,
    to: bounds.to,
    printedAt: today,
    summary: {
      openingBalance: periods[0]?.openingBalance ?? 0,
      issuedTotal,
      depositTotal,
      cashDepositTotal,
      approvedDiscountTotal,
      netIssuedTotal,
      shippingFeeTotal,
      cashSettledTotal,
      returnedTotal,
      closingBalance: periods[periods.length - 1]?.closingBalance ?? 0,
      periodCount: periods.length,
      sheetCount,
      deliveredCount,
      refusedCount,
      pendingCount,
      refuseRate: pct(refusedCount, sheetCount),
      returnRate: pct(returnedTotal, issuedTotal),
      deskReturnCount: deskReturnCount + deskExchangeCount,
      deskReturnValue,
    },
    delivery: {
      deliveredCount,
      datedCount,
      sameDayCount,
      delayedCount,
      missingDateCount,
      averageDays: datedCount ? Math.round((delaySum / datedCount) * 10) / 10 : null,
      longestDays,
      distribution,
      delayed: delayed.slice(0, 200),
    },
    returns: {
      refusedCount,
      refusedValue,
      ledgerReturnCount,
      ledgerReturnValue: returnedTotal,
      deskReturnCount,
      deskExchangeCount,
      deskReturnValue,
      reasons: [
        { key: "temima_cancel", label: "إلغاءات سيد تميمة", count: refusedCount },
        { key: "unmarked_prev_thu_sat", label: "لم يُحسم خميس–سبت", count: unmarkedPrevThuSat },
        { key: "unmarked_curr_sun_wed", label: "لم يُحسم أحد–أربعاء", count: unmarkedCurrSunWed },
        {
          key: "customer_return_exchange",
          label: "استرجاع أو استبدال استقبال",
          count: deskReturnCount + deskExchangeCount,
        },
      ],
    },
    daily: eachCairoYmdInclusive(bounds.from, bounds.to).map((ymd) => dayMap.get(ymd) || emptyDay(ymd)),
    periods,
  };
}
