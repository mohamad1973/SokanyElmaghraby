import "server-only";

import { ensureCsTables } from "@/lib/cs/agents";
import { waybillOrSettlementCollectSplit } from "@/lib/cs/order-window";
import { temimaShippingFeeAmount } from "@/lib/cs/temima-shipping-fee";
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

export async function listTemimaShippingValueRows() {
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
  const rows: TemimaShippingValueRow[] = [];
  for (const line of picked) {
    const order = orderById.get(line.confirmationId);
    if (!order) continue;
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
    const isLarge = Boolean(line.isLarge);
    rows.push({
      confirmationId: line.confirmationId,
      wooOrderNumber: order.wooOrderNumber || line.wooOrderNumber || "",
      customerName: String(snap.customerName || snap.name || "").trim() || "—",
      sheetDay: String(line.sheetDay || ""),
      items: itemsFromSnapshot(order.customerSnapshot),
      orderValue: money(split.deposit + split.net),
      isLarge,
      fee: temimaShippingFeeAmount(isLarge),
    });
  }
  return { ok: true as const, rows };
}
