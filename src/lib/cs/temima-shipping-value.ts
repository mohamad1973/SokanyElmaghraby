import "server-only";

import { ensureCsTables } from "@/lib/cs/agents";
import { waybillOrSettlementCollectSplit } from "@/lib/cs/order-window";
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
        },
      })
    : [];
  const orderById = new Map(orders.map((row) => [row.id, row]));
  const shippingCounts = await temimaShippingCounts(orders.map((row) => row.id));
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
  const rows: TemimaShippingValueRow[] = [];
  for (const line of picked) {
    const order = orderById.get(line.confirmationId);
    if (!order) continue;
    const sheetDay = String(line.sheetDay || "");
    if (from && (!sheetDay || sheetDay < from)) continue;
    if (to && (!sheetDay || sheetDay > to)) continue;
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
  return { ok: true as const, rows };
}
