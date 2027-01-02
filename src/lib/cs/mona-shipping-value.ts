import "server-only";

import { ensureCsTables } from "@/lib/cs/agents";
import {
  ensureMonaLargeColumn,
  markMonaLarge,
  monaCourierBucketFromName,
} from "@/lib/cs/mona-courier";
import {
  ensureMonaShippingMultiplierTable,
  monaShippingCounts,
} from "@/lib/cs/mona-shipping-multiplier";
import { cairoYmdFromIso, waybillOrSettlementCollectSplit } from "@/lib/cs/order-window";
import {
  isValidTemimaShippingCount,
  temimaShippingCountOf,
  temimaShippingFeeAmount,
} from "@/lib/cs/temima-shipping-fee";
import { getPrismaClient } from "@/lib/db";

function money(value: number) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export type MonaShippingValueItem = {
  name: string;
  quantity: number;
};

export type MonaShippingValueRow = {
  confirmationId: number;
  wooOrderNumber: string;
  customerName: string;
  sheetDay: string;
  items: MonaShippingValueItem[];
  orderValue: number;
  isLarge: boolean;
  shippingCount: number;
  monthClosed: boolean;
  fee: number;
  outcomeLabel: string;
};

function itemsFromSnapshot(snapshot: unknown): MonaShippingValueItem[] {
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

function isFeeOutcome(official: string | null, outcome: string | null) {
  if (official === "delivered" || outcome === "delivered") return true;
  if (official === "refused") return true;
  return !official && outcome === "refused";
}

function outcomeLabel(official: string | null, outcome: string | null) {
  if (official === "delivered" || outcome === "delivered") return "تم بنجاح";
  return "رفض";
}

function assignedDayOf(value: Date | string | null | undefined) {
  if (!value) return "";
  const iso = value instanceof Date ? value.toISOString() : String(value);
  return cairoYmdFromIso(iso);
}

export async function listMonaShippingValueRows(
  company: "eid" | "momen",
  range?: { from?: string | null; to?: string | null },
) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();
  await ensureMonaLargeColumn();
  await ensureMonaShippingMultiplierTable();

  const agents = await prisma.csAgent.findMany({
    select: { id: true, name: true },
  });
  const courierIds = agents
    .filter((agent) => monaCourierBucketFromName(agent.name) === company)
    .map((agent) => agent.id);
  if (!courierIds.length) return { ok: true as const, rows: [] as MonaShippingValueRow[] };

  let from = ymdOrEmpty(range?.from);
  let to = ymdOrEmpty(range?.to);
  if (from && to && from > to) {
    const swap = from;
    from = to;
    to = swap;
  }

  const placeholders = courierIds.map(() => "?").join(",");
  const orders = await prisma.$queryRawUnsafe<
    Array<{
      id: number;
      wooOrderNumber: string;
      customerSnapshot: unknown;
      depositAmount: unknown;
      depositPaid: boolean | number | null;
      depositApprovalStatus: string | null;
      orderTotalDelta: unknown;
      discountApprovalStatus: string | null;
      monaAssignedAt: Date | string | null;
      monaOutcome: string | null;
      monaSupervisorResult: string | null;
      monaIsLarge: boolean | number | null;
      courierName: string | null;
    }>
  >(
    `SELECT c.id, c.wooOrderNumber, c.customerSnapshot, c.depositAmount, c.depositPaid,
            c.depositApprovalStatus, c.orderTotalDelta, c.discountApprovalStatus,
            c.monaAssignedAt, c.monaOutcome, c.monaSupervisorResult, c.monaIsLarge,
            a.name AS courierName
     FROM CsOrderConfirmation c
     LEFT JOIN CsAgent a ON a.id = c.monaCourierId
     WHERE c.status = 'CONFIRMED'
       AND c.monaCourierId IN (${placeholders})
       AND c.monaAssignedAt IS NOT NULL
     ORDER BY c.monaAssignedAt DESC, c.id DESC`,
    ...courierIds,
  );

  const selected: typeof orders = [];
  for (const order of orders) {
    if (monaCourierBucketFromName(String(order.courierName || "")) !== company) continue;
    const official = String(order.monaSupervisorResult || "").trim() || null;
    const outcome = String(order.monaOutcome || "").trim() || null;
    if (!isFeeOutcome(official, outcome)) continue;
    const sheetDay = assignedDayOf(order.monaAssignedAt);
    if (from && (!sheetDay || sheetDay < from)) continue;
    if (to && (!sheetDay || sheetDay > to)) continue;
    selected.push(order);
  }
  const shippingCounts = await monaShippingCounts(selected.map((order) => order.id));

  const rows: MonaShippingValueRow[] = [];
  for (const order of selected) {
    const official = String(order.monaSupervisorResult || "").trim() || null;
    const outcome = String(order.monaOutcome || "").trim() || null;
    const sheetDay = assignedDayOf(order.monaAssignedAt);
    const snap = (order.customerSnapshot || {}) as { customerName?: string; name?: string };
    const split = waybillOrSettlementCollectSplit({
      customerSnapshot: order.customerSnapshot,
      depositAmount: order.depositAmount,
      depositPaid: Boolean(order.depositPaid),
      depositApprovalStatus: order.depositApprovalStatus,
      orderTotalDelta: order.orderTotalDelta,
      discountApprovalStatus: order.discountApprovalStatus,
      keepCancelledValue: true,
      freshPaymentState: true,
    });
    const shippingCount = shippingCounts.get(order.id) || 1;
    const isLarge = shippingCount > 1 ? false : Boolean(order.monaIsLarge);
    rows.push({
      confirmationId: order.id,
      wooOrderNumber: order.wooOrderNumber || "",
      customerName: String(snap.customerName || snap.name || "").trim() || "—",
      sheetDay,
      items: itemsFromSnapshot(order.customerSnapshot),
      orderValue: money(split.deposit + split.net),
      isLarge,
      shippingCount,
      monthClosed: false,
      fee: temimaShippingFeeAmount(isLarge, shippingCount),
      outcomeLabel: outcomeLabel(official, outcome),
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

async function orderCompanyOrNull(confirmationId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  const rows = await prisma.$queryRaw<Array<{ id: number; courierName: string | null; monaIsLarge: boolean | number | null }>>`
    SELECT c.id, a.name AS courierName, c.monaIsLarge
    FROM CsOrderConfirmation c
    LEFT JOIN CsAgent a ON a.id = c.monaCourierId
    WHERE c.id = ${confirmationId}
    LIMIT 1
  `;
  return rows[0] || null;
}

export async function saveMonaShipping(
  confirmationId: number,
  input: { isLarge?: boolean; shippingCount?: unknown },
  company: "eid" | "momen",
  agentId?: number | null,
) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  if (!Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: false as const, message: "الأوردر غير موجود." };
  }
  const changesCount = input.shippingCount !== undefined;
  if (changesCount && !isValidTemimaShippingCount(input.shippingCount)) {
    return { ok: false as const, message: "عدد الشحنات لازم يكون رقم صحيح من 1 إلى 10." };
  }
  if (changesCount && Number(input.shippingCount) > 1 && input.isLarge === true) {
    return { ok: false as const, message: "اختار كبير لشحنة واحدة فقط، أو اختار عدد الشحنات." };
  }
  if (!changesCount && typeof input.isLarge !== "boolean") {
    return { ok: false as const, message: "طلب غير صالح." };
  }
  await ensureCsTables();
  await ensureMonaLargeColumn();
  await ensureMonaShippingMultiplierTable();

  const order = await orderCompanyOrNull(confirmationId);
  if (!order || monaCourierBucketFromName(String(order.courierName || "")) !== company) {
    return { ok: false as const, message: "الأوردر مش تابع للشركة دي." };
  }

  const existing = await prisma.$queryRaw<Array<{ shippingCount: number }>>`
    SELECT shippingCount FROM CsMonaShippingMultiplier WHERE confirmationId = ${confirmationId}
  `;
  const previousCount = temimaShippingCountOf(existing[0]?.shippingCount);
  let shippingCount = previousCount;
  let isLarge = Boolean(order.monaIsLarge);
  if (changesCount) {
    shippingCount = Number(input.shippingCount);
    if (shippingCount > 1) isLarge = false;
    else if (input.isLarge !== undefined) isLarge = Boolean(input.isLarge);
    else isLarge = previousCount > 1 ? false : Boolean(order.monaIsLarge);
  } else {
    isLarge = Boolean(input.isLarge);
    if (isLarge) shippingCount = 1;
    else if (previousCount > 1) {
      return { ok: false as const, message: "اختار كبير لشحنة واحدة فقط، أو اختار عدد الشحنات." };
    }
  }

  if (changesCount || shippingCount !== previousCount) {
    const agent = agentId != null && Number.isInteger(Number(agentId)) ? Number(agentId) : null;
    await prisma.$executeRaw`
      INSERT INTO CsMonaShippingMultiplier (confirmationId, shippingCount, updatedByAgentId, updatedAt)
      VALUES (${confirmationId}, ${shippingCount}, ${agent}, CURRENT_TIMESTAMP(3))
      ON DUPLICATE KEY UPDATE
        shippingCount = VALUES(shippingCount),
        updatedByAgentId = VALUES(updatedByAgentId),
        updatedAt = CURRENT_TIMESTAMP(3)
    `;
  }

  const marked = await markMonaLarge(confirmationId, isLarge);
  if (!marked.ok) return marked;

  const fee = temimaShippingFeeAmount(isLarge, shippingCount);
  return {
    ok: true as const,
    isLarge: shippingCount > 1 ? false : isLarge,
    shippingCount,
    fee,
    message: shippingCount > 1 ? `اتأكد شحن 75 × ${shippingCount} = ${fee}.` : `اتأكد شحن ${fee}.`,
  };
}
