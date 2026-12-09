import "server-only";

import { captureDeskReturnFromConfirmation } from "@/lib/cs/bosta-return-capture";
import { getPrismaClient } from "@/lib/db";
import { parseCsRoles } from "@/lib/cs/agents";
import { orderMatchesAreas, parseCourierAreas, serializeCourierAreas } from "@/lib/cs/courier-areas";
import { listCsAreasForGovernorate } from "@/lib/cs/egypt-areas";
import { cairoTodayYmd, cairoYmdBounds } from "@/lib/cs/order-window";
import { cashAmountOf, closedTemimaWeekIds, openSettlementMarks } from "@/lib/cs/temima-settlement";
import { listTemimaCutoffs } from "@/lib/cs/temima-cutoff";
import { listTemimaSheetEdits, listUnifiedSayedSheetIds } from "@/lib/cs/temima-sheet-edits";
import { onUnifiedSayedSheet, type TemimaSheetEdit } from "@/lib/cs/temima-sheet";

const TEMIMA = "sayed_temima";
const CARD_KEYS = [
  "customer_name",
  "primary_phone",
  "extra_phone",
  "alt_phone",
  "governorate_confirm",
  "area_confirm",
  "address_complete",
  "address_landmarks",
] as const;

type AnswerRow = { itemKey: string; value: string | null; note: string | null };

export type CourierOrderCard = {
  id: number;
  wooOrderNumber: string;
  invoiceNumber: string;
  customerName: string;
  phone: string;
  altPhone: string;
  governorate: string;
  area: string;
  address: string;
  landmarks: string;
  items: Array<{ name: string; quantity: number }>;
  total: string;
  cashAmount: number;
  delivered: boolean;
  outcome: "delivered" | "refused" | "postponed" | null;
  refusalReason: string;
  courierId: number | null;
  courierName: string;
  matches: number[];
  official: "" | "collect" | "return" | "postpone";
  parentConfirmationId?: number | null;
  partialDelivery?: {
    successTotal: number | null;
    refuseTotal: number | null;
    refusedChildId: number | null;
    refusedWooOrderNumber: string | null;
  } | null;
};

export type CourierRosterRow = {
  id: number;
  name: string;
  areas: string[];
};

function todayBounds() {
  const bounds = cairoYmdBounds(cairoTodayYmd());
  if (!bounds) throw new Error("cairo day");
  return bounds;
}

function answerText(answers: AnswerRow[], key: string) {
  return String(answers.find((row) => row.itemKey === key)?.value || "").trim();
}

function cardFromRow(row: {
  id: number;
  wooOrderNumber: string;
  invoiceNumber?: string | null;
  customerSnapshot: unknown;
  deliveredToCustomer: boolean;
  courierAgentId: number | null;
  courierOutcome: string | null;
  courierRefusalReason: string | null;
  depositAmount: unknown;
  depositPaid: boolean | null;
  depositApprovalStatus?: string | null;
  orderTotalDelta?: unknown;
  discountApprovalStatus?: string | null;
  answers: AnswerRow[];
  courierAgent: { id: number; name: string } | null;
}): Omit<CourierOrderCard, "matches"> {
  const snap = (row.customerSnapshot || {}) as {
    customerName?: string;
    phone?: string;
    phone2?: string;
    address?: string;
    governorate?: string;
    area?: string;
    total?: string;
    waybillTotal?: string;
    parentConfirmationId?: number;
    partialDelivery?: {
      successTotal?: unknown;
      refuseTotal?: unknown;
      refusedChildId?: unknown;
      refusedWooOrderNumber?: unknown;
    };
    items?: Array<{ name?: string; quantity?: number }>;
  };
  const extra = row.answers.find((item) => item.itemKey === "extra_phone");
  const legacy = row.answers.find((item) => item.itemKey === "alt_phone");
  const altPhone =
    String(extra?.value || "").trim() ||
    (legacy && legacy.value !== "no" ? String(legacy.note || "").trim() : "") ||
    String(snap.phone2 || "").trim();
  const cashAmount = cashAmountOf({
    customerSnapshot: row.customerSnapshot,
    depositAmount: row.depositAmount,
    depositPaid: row.depositPaid,
    depositApprovalStatus: row.depositApprovalStatus,
    orderTotalDelta: row.orderTotalDelta,
    discountApprovalStatus: row.discountApprovalStatus,
  });
  return {
    id: row.id,
    wooOrderNumber: row.wooOrderNumber,
    invoiceNumber: row.invoiceNumber ? String(row.invoiceNumber) : "",
    customerName: answerText(row.answers, "customer_name") || snap.customerName || "",
    phone: answerText(row.answers, "primary_phone") || snap.phone || "",
    altPhone,
    governorate: answerText(row.answers, "governorate_confirm") || snap.governorate || "",
    area: answerText(row.answers, "area_confirm") || snap.area || "",
    address: answerText(row.answers, "address_complete") || snap.address || "",
    landmarks: answerText(row.answers, "address_landmarks"),
    items: (snap.items || [])
      .map((item) => ({ name: String(item.name || "").trim(), quantity: Number(item.quantity || 1) }))
      .filter((item) => item.name),
    total: String(snap.waybillTotal || snap.total || ""),
    cashAmount,
    delivered: row.courierOutcome === "delivered" || Boolean(row.deliveredToCustomer),
    outcome:
      row.courierOutcome === "delivered" || row.courierOutcome === "refused" || row.courierOutcome === "postponed"
        ? row.courierOutcome
        : row.deliveredToCustomer
          ? "delivered"
          : null,
    refusalReason: String(row.courierRefusalReason || "").trim(),
    courierId: row.courierAgentId,
    courierName: row.courierAgent?.name || "",
    official: "",
    parentConfirmationId:
      (row as { parentConfirmationId?: number | null }).parentConfirmationId == null &&
      snap.parentConfirmationId == null
        ? null
        : Number(
            (row as { parentConfirmationId?: number | null }).parentConfirmationId ??
              snap.parentConfirmationId,
          ) || null,
    partialDelivery: (() => {
      const partial = snap.partialDelivery;
      if (!partial || typeof partial !== "object") return null;
      return {
        successTotal: partial.successTotal == null ? null : Number(partial.successTotal),
        refuseTotal: partial.refuseTotal == null ? null : Number(partial.refuseTotal),
        refusedChildId: partial.refusedChildId == null ? null : Number(partial.refusedChildId),
        refusedWooOrderNumber: String(partial.refusedWooOrderNumber || "").trim() || null,
      };
    })(),
  };
}

export async function listCourierAgents() {
  const rows = await loadCouriers();
  return rows.map((row) => ({ id: row.id, name: row.name }));
}

async function loadCouriers(): Promise<CourierRosterRow[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  const rows = await prisma.csAgent.findMany({
    where: { isActive: true },
    select: { id: true, name: true, role: true, roles: true, isSupervisor: true, username: true, courierAreas: true },
    orderBy: { name: "asc" },
  });
  return rows
    .filter((row) => parseCsRoles(row).includes("courier"))
    .map((row) => ({
      id: row.id,
      name: row.name,
      areas: parseCourierAreas(row.courierAreas),
    }));
}

async function loadSheetRows(today: string) {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  const ids = await listUnifiedSayedSheetIds(today, today);
  if (!ids.length) return [];
  return prisma.csOrderConfirmation.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      wooOrderNumber: true,
      invoiceNumber: true,
      customerSnapshot: true,
      deliveredToCustomer: true,
      courierAgentId: true,
      courierOutcome: true,
      courierRefusalReason: true,
      depositAmount: true,
      depositPaid: true,
      depositApprovalStatus: true,
      orderTotalDelta: true,
      discountApprovalStatus: true,
      confirmedAt: true,
      handedToCarrierAt: true,
      courierAssignedAt: true,
      shippingCompany: true,
      handedToCarrier: true,
      parentConfirmationId: true,
      courierAgent: { select: { id: true, name: true } },
      answers: { where: { itemKey: { in: [...CARD_KEYS] } }, select: { itemKey: true, value: true, note: true } },
    },
  });
}

function onTodaySheet(
  row: {
    id: number;
    shippingCompany?: string | null;
    confirmedAt: Date | null;
    confirmationEditedAt?: Date | null;
    shippingAssignedAt?: Date | null;
    handedToCarrier?: boolean | null;
    handedToCarrierAt: Date | null;
  },
  today: string,
  cutoffs: Awaited<ReturnType<typeof listTemimaCutoffs>>,
  edits: TemimaSheetEdit[],
) {
  return onUnifiedSayedSheet(
    {
      id: row.id,
      status: "CONFIRMED",
      shippingCompany: row.shippingCompany,
      confirmedAt: row.confirmedAt,
      confirmationEditedAt: row.confirmationEditedAt,
      shippingAssignedAt: row.shippingAssignedAt,
      handedToCarrier: row.handedToCarrier,
      handedToCarrierAt: row.handedToCarrierAt,
    },
    today,
    today,
    cutoffs,
    edits,
  );
}

async function loadCourierDay(courierId: number, dayYmd?: string) {
  const prisma = getPrismaClient();
  const day = dayYmd && /^\d{4}-\d{2}-\d{2}$/.test(dayYmd) ? dayYmd : cairoTodayYmd();
  const empty = { mode: "courier" as const, day, orders: [] as Array<ReturnType<typeof cardFromRow> & { matches: number[] }> };
  if (!prisma) return empty;
  const ids = await listUnifiedSayedSheetIds(day, day);
  if (!ids.length) return empty;
  const rows = await prisma.csOrderConfirmation.findMany({
    where: {
      id: { in: ids },
      status: "CONFIRMED",
      shippingCompany: TEMIMA,
      courierAgentId: courierId,
    },
    select: {
      id: true,
      wooOrderNumber: true,
      invoiceNumber: true,
      customerSnapshot: true,
      deliveredToCustomer: true,
      courierAgentId: true,
      courierOutcome: true,
      courierRefusalReason: true,
      depositAmount: true,
      depositPaid: true,
      depositApprovalStatus: true,
      orderTotalDelta: true,
      discountApprovalStatus: true,
      confirmedAt: true,
      handedToCarrierAt: true,
      courierAssignedAt: true,
      parentConfirmationId: true,
      courierAgent: { select: { id: true, name: true } },
      answers: { where: { itemKey: { in: [...CARD_KEYS] } }, select: { itemKey: true, value: true, note: true } },
    },
    orderBy: { wooOrderNumber: "desc" },
  });
  return {
    mode: "courier" as const,
    day,
    orders: rows
      .map((row) => ({ ...cardFromRow(row), matches: [] as number[] }))
      .filter((card) => card.outcome !== "delivered"),
  };
}

async function releasePostponedCouriers() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  await prisma.csOrderConfirmation.updateMany({
    where: { courierOutcome: "postponed", courierAgentId: { not: null } },
    data: { courierAgentId: null, courierAssignedAt: null },
  });
}

export async function loadCourierDispatch(viewerId: number, mode: "supervisor" | "courier", dayYmd?: string) {
  await releasePostponedCouriers();
  if (mode === "courier") return loadCourierDay(viewerId, dayYmd);
  const couriers = await loadCouriers();
  const today = cairoTodayYmd();
  const rows = await loadSheetRows(today);
  const cards = rows.map((row) => {
    const card = cardFromRow(row);
    const matches =
      mode === "supervisor"
        ? couriers.filter((courier) => orderMatchesAreas(card.area, courier.areas)).map((courier) => courier.id)
        : [];
    return { ...card, matches };
  });

  const areaOptions = [
    ...new Set([
      ...listCsAreasForGovernorate("القاهرة"),
      ...listCsAreasForGovernorate("الجيزة"),
      ...cards.map((card) => card.area).filter(Boolean),
      ...couriers.flatMap((courier) => courier.areas),
    ]),
  ].sort((a, b) => a.localeCompare(b, "ar"));

  const cardIds = cards.map((card) => card.id);
  const [marks, closedWeeks] = await Promise.all([openSettlementMarks(cardIds), closedTemimaWeekIds(cardIds)]);
  const withOfficial = cards.map((card) => ({
    ...card,
    official: marks.get(card.id) || "",
    weekClosed: closedWeeks.has(card.id),
  }));

  return {
    mode: "supervisor" as const,
    couriers,
    areaOptions,
    pool: withOfficial.filter((card) => !card.courierId),
    assigned: withOfficial.filter((card) => card.courierId),
    collected: await listTodayCourierCash(),
  };
}

function orderDigits(value: string) {
  return value.replace(/\D/g, "");
}

const ASSIGN_SELECT = {
  id: true,
  wooOrderNumber: true,
  shippingCompany: true,
  confirmedAt: true,
  confirmationEditedAt: true,
  shippingAssignedAt: true,
  courierAgentId: true,
  deliveredToCustomer: true,
  deliveredToCustomerAt: true,
  handedToCarrier: true,
  handedToCarrierAt: true,
} as const;

async function findAssignableOrder(confirmationId?: number, orderNumber?: string) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  if (confirmationId) {
    return prisma.csOrderConfirmation.findFirst({
      where: { id: confirmationId, status: "CONFIRMED" },
      select: ASSIGN_SELECT,
    });
  }
  const digits = orderDigits(String(orderNumber || ""));
  if (digits.length < 3) return null;
  const rows = await prisma.csOrderConfirmation.findMany({
    where: { status: "CONFIRMED", wooOrderNumber: { contains: digits } },
    select: ASSIGN_SELECT,
    take: 40,
  });
  return rows.find((row) => orderDigits(row.wooOrderNumber) === digits) || null;
}

export async function assignCourierOrder(input: { confirmationId?: number; orderNumber?: string; courierId: number }) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const couriers = await loadCouriers();
  if (!couriers.some((courier) => courier.id === input.courierId)) {
    return { ok: false as const, message: "المندوب غير موجود." };
  }
  const order = await findAssignableOrder(input.confirmationId, input.orderNumber);
  if (!order) return { ok: false as const, message: "الأوردر مش في شيت تميمة المؤكد النهاردة." };
  const today = cairoTodayYmd();
  const cutoffs = await listTemimaCutoffs();
  const edits = await listTemimaSheetEdits();
  if (!onTodaySheet(order, today, cutoffs, edits)) {
    return { ok: false as const, message: "الأوردر مش في شيت سيد النهاردة." };
  }
  if (order.courierAgentId) return { ok: false as const, message: "الأوردر متوزع بالفعل." };
  const now = new Date();
  const updated = await prisma.csOrderConfirmation.updateMany({
    where: { id: order.id, courierAgentId: null },
    data: {
      courierAgentId: input.courierId,
      courierAssignedAt: now,
      courierOutcome: null,
      courierRefusalReason: null,
    },
  });
  if (!updated.count) return { ok: false as const, message: "الأوردر اتوزع لمندوب تاني." };
  await prisma.csCarrierWeekLine.deleteMany({
    where: {
      confirmationId: order.id,
      disposition: "postpone",
      week: { carrierCompany: TEMIMA, status: "open" },
    },
  });
  await prisma.$executeRaw`
    UPDATE CsOrderConfirmation
    SET temimaSupervisorResult = NULL
    WHERE id = ${order.id} AND temimaSupervisorResult = 'postpone'
  `;
  return { ok: true as const };
}

export async function unassignCourierOrder(confirmationId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const { start, endExclusive } = todayBounds();
  const order = await prisma.csOrderConfirmation.findFirst({
    where: {
      id: confirmationId,
      status: "CONFIRMED",
      shippingCompany: TEMIMA,
      courierAgentId: { not: null },
      OR: [
        { confirmedAt: { gte: start, lt: endExclusive } },
        { courierAssignedAt: { gte: start, lt: endExclusive } },
      ],
    },
    select: { id: true },
  });
  if (!order) return { ok: false as const, message: "الأوردر مش متوزع." };
  await prisma.csOrderConfirmation.update({
    where: { id: order.id },
    data: { courierAgentId: null, courierAssignedAt: null, courierOutcome: null, courierRefusalReason: null },
  });
  return { ok: true as const };
}

export async function saveCourierAreas(courierId: number, areas: string[]) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const couriers = await loadCouriers();
  if (!couriers.some((courier) => courier.id === courierId)) {
    return { ok: false as const, message: "المندوب غير موجود." };
  }
  await prisma.csAgent.update({
    where: { id: courierId },
    data: { courierAreas: serializeCourierAreas(areas) },
  });
  return { ok: true as const };
}

export async function markCourierOutcome(
  confirmationId: number,
  courierId: number,
  outcome: "delivered" | "refused" | "postponed",
  reason?: string,
) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const note = String(reason || "").trim();
  if (outcome === "refused" && !note) return { ok: false as const, message: "اكتب سبب الرفض." };
  const order = await prisma.csOrderConfirmation.findFirst({
    where: { id: confirmationId, courierAgentId: courierId, status: "CONFIRMED", shippingCompany: TEMIMA },
    select: {
      id: true,
      deliveredToCustomerAt: true,
      handedToCarrierAt: true,
    },
  });
  if (!order) return { ok: false as const, message: "الأوردر مش من أوردراتك." };
  if (outcome === "delivered") {
    await prisma.csOrderConfirmation.update({
      where: { id: order.id },
      data: {
        courierOutcome: "delivered",
        courierRefusalReason: null,
      },
    });
  } else if (outcome === "postponed") {
    await prisma.csOrderConfirmation.update({
      where: { id: order.id },
      data: {
        courierOutcome: "postponed",
        courierRefusalReason: null,
        courierAgentId: null,
        courierAssignedAt: null,
      },
    });
  } else {
    await prisma.csOrderConfirmation.update({
      where: { id: order.id },
      data: {
        courierOutcome: outcome,
        courierRefusalReason: note,
      },
    });
  }
  if (outcome !== "postponed") await captureDeskReturnFromConfirmation(order.id);
  return { ok: true as const };
}

export async function markCourierSupervisorDisposition(
  confirmationId: number,
  courierId: number,
  outcome: "refused" | "postponed",
) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const order = await prisma.csOrderConfirmation.findFirst({
    where: { id: confirmationId, courierAgentId: courierId, status: "CONFIRMED", shippingCompany: TEMIMA },
    select: { id: true },
  });
  if (!order) return { ok: false as const, message: "الأوردر مش متوزع للمندوب ده." };
  await prisma.csOrderConfirmation.update({
    where: { id: order.id },
    data: {
      courierOutcome: outcome,
      courierRefusalReason: null,
      ...(outcome === "postponed" ? { courierAgentId: null, courierAssignedAt: null } : {}),
    },
  });
  if (outcome === "refused") await captureDeskReturnFromConfirmation(order.id);
  return { ok: true as const };
}

export async function listTodayCourierCash() {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  const rows = await prisma.csCourierCashDay.findMany({
    where: { dayYmd: cairoTodayYmd() },
    select: { courierAgentId: true, amount: true },
  });
  return rows.map((row) => ({ courierId: row.courierAgentId, amount: Number(row.amount) }));
}

export async function saveCourierCashDay(courierId: number, amount: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const value = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(value) || value < 0) return { ok: false as const, message: "المبلغ غير صحيح." };
  const couriers = await loadCouriers();
  if (!couriers.some((courier) => courier.id === courierId)) {
    return { ok: false as const, message: "المندوب غير موجود." };
  }
  const dayYmd = cairoTodayYmd();
  await prisma.csCourierCashDay.upsert({
    where: { courierAgentId_dayYmd: { courierAgentId: courierId, dayYmd } },
    create: { courierAgentId: courierId, dayYmd, amount: value },
    update: { amount: value },
  });
  return { ok: true as const };
}
