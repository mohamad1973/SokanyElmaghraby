import "server-only";

import { ensureCsTables } from "@/lib/cs/agents";
import { cairoTodayYmd, cairoYmdFromIso, waybillOrSettlementCollectSplit } from "@/lib/cs/order-window";
import { addTemimaBalanceDays } from "@/lib/cs/temima-balance-period";
import { listTemimaCutoffs } from "@/lib/cs/temima-cutoff";
import { sayedSheetYmd, type TemimaSheetEdit } from "@/lib/cs/temima-sheet";
import { listTemimaSheetEdits, sayedSheetDayMap } from "@/lib/cs/temima-sheet-edits";
import { listEarliestFreezeDays } from "@/lib/cs/temima-sheet-freeze";
import { temimaShippingFeeAmount } from "@/lib/cs/temima-shipping-fee";
import { temimaShippingCounts } from "@/lib/cs/temima-shipping-multiplier";
import { TEMIMA_COMPANY } from "@/lib/cs/temima-settlement";
import { getPrismaClient } from "@/lib/db";

function money(value: number) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export type TemimaShippingValueItem = {
  name: string;
  quantity: number;
};

export type TemimaShippingValueRow = {
  confirmationId: number;
  wooOrderNumber: string;
  customerName: string;
  sheetDay: string;
  items: TemimaShippingValueItem[];
  orderValue: number;
  isLarge: boolean;
  shippingCount: number;
  monthClosed: boolean;
  fee: number;
};

function itemsFromSnapshot(snapshot: unknown): TemimaShippingValueItem[] {
  const snap = (snapshot || {}) as { items?: Array<{ name?: unknown; quantity?: unknown }> };
  if (!Array.isArray(snap.items)) return [];
  return snap.items
    .map((item) => {
      const name = String(item?.name || "").trim();
      const quantity = Number(item?.quantity || 1) || 1;
      return { name, quantity };
    })
    .filter((item) => item.name);
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function ymdOrEmpty(value?: string | null) {
  const day = String(value || "").trim();
  return YMD.test(day) ? day : "";
}

export async function listTemimaShippingValueRows(range?: { from?: string | null; to?: string | null }) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();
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
      week: { select: { monthId: true } },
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
        select: {
          id: true,
          wooOrderNumber: true,
          customerSnapshot: true,
          depositAmount: true,
          depositPaid: true,
          depositApprovalStatus: true,
          orderTotalDelta: true,
          discountApprovalStatus: true,
          shippingCompany: true,
          status: true,
          confirmedAt: true,
          confirmationEditedAt: true,
          shippingAssignedAt: true,
          handedToCarrier: true,
          handedToCarrierAt: true,
        },
      })
    : [];
  const orderById = new Map(orders.map((row) => [row.id, row]));
  const closedIds = new Set(
    picked.filter((line) => line.week.monthId != null).map((line) => line.confirmationId),
  );
  for (const line of lines) {
    if (line.week.monthId != null) closedIds.add(line.confirmationId);
  }
  let from = ymdOrEmpty(range?.from);
  let to = ymdOrEmpty(range?.to);
  if (from && to && from > to) {
    const swap = from;
    from = to;
    to = swap;
  }
  const [cutoffs, edits, frozenDays] = await Promise.all([
    listTemimaCutoffs(),
    listTemimaSheetEdits(),
    listEarliestFreezeDays(orders.map((order) => order.id)),
  ]);
  const editsById = new Map<number, TemimaSheetEdit[]>();
  for (const edit of edits) {
    const list = editsById.get(edit.confirmationId) || [];
    list.push(edit);
    editsById.set(edit.confirmationId, list);
  }

  const fallbackDays = new Map<number, { day: string; hidden: boolean }>();
  for (const line of picked) {
    const order = orderById.get(line.confirmationId);
    if (!order) continue;
    const own = editsById.get(order.id) || [];
    const excluded = (day: string) =>
      own.some((edit) => edit.kind === "exclude" && edit.dayYmd === day);
    const frozen = frozenDays.get(order.id) || "";
    const included = own
      .filter((edit) => edit.kind === "include" && !excluded(edit.dayYmd))
      .map((edit) => edit.dayYmd)
      .sort();
    const stored = ymdOrEmpty(String(line.sheetDay || ""));
    const natural = sayedSheetYmd(order, cutoffs) || "";
    const confirmed = order.confirmedAt ? cairoYmdFromIso(order.confirmedAt.toISOString()) : "";
    const day = frozen || included[0] || stored || natural || confirmed;
    fallbackDays.set(order.id, { day, hidden: Boolean(day && excluded(day)) });
  }

  const filtered = Boolean(from || to);
  const sheetDays = new Map<number, string>();
  if (filtered && orders.length) {
    const known = new Set<string>([cairoTodayYmd()]);
    for (const value of fallbackDays.values()) if (YMD.test(value.day)) known.add(value.day);
    for (const edit of edits) {
      if (orderById.has(edit.confirmationId) && YMD.test(edit.dayYmd)) known.add(edit.dayYmd);
    }
    for (const order of orders) {
      for (const value of [order.confirmedAt, order.confirmationEditedAt, order.handedToCarrierAt]) {
        if (value) known.add(cairoYmdFromIso(value.toISOString()));
      }
    }
    const sortedKnown = [...known].sort();
    const earliest = sortedKnown[0];
    const latest = sortedKnown[sortedKnown.length - 1];
    const scanFrom = from && from > earliest ? from : earliest;
    const scanTo = to && to < latest ? to : latest;
    let cursor = scanFrom;
    while (cursor <= scanTo) {
      const chunkEnd = addTemimaBalanceDays(cursor, 7);
      const end = chunkEnd < scanTo ? chunkEnd : scanTo;
      const chunk = await sayedSheetDayMap(cursor, end);
      for (const [id, day] of chunk) {
        if (day >= cursor && day <= end && !sheetDays.has(id)) sheetDays.set(id, day);
      }
      cursor = addTemimaBalanceDays(end, 1);
    }
  }

  const selectedDays = new Map<number, string>();
  for (const line of picked) {
    const order = orderById.get(line.confirmationId);
    if (!order) continue;
    const fallback = fallbackDays.get(order.id);
    const onSheet = sheetDays.get(order.id);
    if (filtered && !onSheet && fallback?.hidden) continue;
    const sheetDay = onSheet || fallback?.day || "";
    if (from && (!sheetDay || sheetDay < from)) continue;
    if (to && (!sheetDay || sheetDay > to)) continue;
    selectedDays.set(order.id, sheetDay);
  }
  const shippingCounts = await temimaShippingCounts([...selectedDays.keys()]);

  const rows: TemimaShippingValueRow[] = [];
  for (const line of picked) {
    const order = orderById.get(line.confirmationId);
    if (!order) continue;
    const sheetDay = selectedDays.get(order.id);
    if (sheetDay === undefined) continue;
    const snap = (order.customerSnapshot || {}) as { customerName?: string; name?: string };
    const split = waybillOrSettlementCollectSplit({
      customerSnapshot: order.customerSnapshot,
      depositAmount: order.depositAmount,
      depositPaid: order.depositPaid,
      depositApprovalStatus: order.depositApprovalStatus,
      orderTotalDelta: order.orderTotalDelta,
      discountApprovalStatus: order.discountApprovalStatus,
      keepCancelledValue: true,
      freshPaymentState: true,
    });
    const shippingCount = shippingCounts.get(line.confirmationId) || 1;
    const isLarge = shippingCount > 1 ? false : Boolean(line.isLarge);
    rows.push({
      confirmationId: line.confirmationId,
      wooOrderNumber: order.wooOrderNumber || line.wooOrderNumber || "",
      customerName: String(snap.customerName || snap.name || "").trim() || "—",
      sheetDay,
      items: itemsFromSnapshot(order.customerSnapshot),
      orderValue: money(split.deposit + split.net),
      isLarge,
      shippingCount,
      monthClosed: closedIds.has(line.confirmationId),
      fee: temimaShippingFeeAmount(isLarge, shippingCount),
    });
  }
  rows.sort(
    (a, b) =>
      b.sheetDay.localeCompare(a.sheetDay) ||
      Number(String(b.wooOrderNumber).replace(/\D/g, "")) -
        Number(String(a.wooOrderNumber).replace(/\D/g, "")),
  );
  return { ok: true as const, rows };
}
