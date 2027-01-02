import "server-only";

import { Prisma } from "@prisma/client";

import { parseCsRoles } from "@/lib/cs/agents";
import { getPrismaClient } from "@/lib/db";
import {
  cairoTodayYmd,
  cairoYmdBounds,
  cairoYmdFromIso,
  waybillOrSettlementCollectSplit,
} from "@/lib/cs/order-window";
import { captureDeskReturnFromConfirmation } from "@/lib/cs/bosta-return-capture";
import { monaShippingCounts } from "@/lib/cs/mona-shipping-multiplier";
import { temimaShippingCountOf, temimaShippingFeeAmount } from "@/lib/cs/temima-shipping-fee";
import { cashAmountOf } from "@/lib/cs/temima-settlement";

export const MONA_COURIER_FEE = 75;
export const MONA_LARGE_FEE = 100;

const DAY_YMD = /^\d{4}-\d{2}-\d{2}$/;

export function resolveMonaDayYmd(input?: string | null) {
  const raw = String(input || "").trim();
  return DAY_YMD.test(raw) ? raw : cairoTodayYmd();
}

type Outcome = "delivered" | "refused" | "postponed";

type OrderRow = {
  id: number;
  wooOrderNumber: string;
  invoiceNumber: string | null;
  customerSnapshot: unknown;
  depositAmount: unknown;
  depositPaid: boolean | number | null;
  depositApprovalStatus?: string | null;
  orderTotalDelta?: unknown;
  discountApprovalStatus?: string | null;
  fulfillmentKind?: string | null;
  parentConfirmationId?: number | null;
  monaCourierId: number | null;
  monaAssignedAt: Date | string | null;
  monaOutcome: string | null;
  monaSupervisorResult: string | null;
  monaRefusalReason: string | null;
  monaIsLarge: boolean | number | null;
  courierName: string | null;
};

type AnswerRow = {
  confirmationId: number;
  itemKey: string;
  value: string | null;
  note: string | null;
};

export type MonaOrderCard = {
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
  items: Array<{ name: string; quantity: number; price: number; lineTotal: number }>;
  total: string;
  cashAmount: number;
  outcome: Outcome | null;
  official: Outcome | null;
  refusalReason: string;
  courierId: number | null;
  courierName: string;
  assignedDay: string;
  orderTotal: number;
  depositAmount: number;
  productNames: string;
  isLarge: boolean;
  shippingCount: number;
  fulfillmentKind?: "return" | "exchange" | null;
  parentConfirmationId?: number | null;
  parentWooOrderNumber?: string | null;
  partialDelivery?: {
    successTotal: number | null;
    refuseTotal: number | null;
    refusedChildId: number | null;
    refusedWooOrderNumber: string | null;
  } | null;
};

export type MonaDayAccount = {
  courierId: number;
  dayYmd: string;
  collected: number | null;
  shipping: number | null;
  remitted: number | null;
};

export type MonaLedgerLine = {
  courierId: number;
  name: string;
  delivered: number;
  postponed: number;
  refused: number;
  goods: number;
  collected: number;
  fee: number;
  remitted: number;
  remaining: number;
  invoiceCollected: number;
  invoiceShipping: number;
  invoiceRemitted: number;
  invoiceRemaining: number;
};

function orderDigits(value: string) {
  const folded = String(value || "")
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
  return folded.replace(/\D/g, "");
}

function snapshotOf(value: unknown) {
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return (value || {}) as Record<string, unknown>;
}

function answerText(answers: AnswerRow[], key: string) {
  const row = answers.find((item) => item.itemKey === key);
  return String(row?.value || row?.note || "").trim();
}

function cardFrom(row: OrderRow, answers: AnswerRow[]): MonaOrderCard {
  const snap = snapshotOf(row.customerSnapshot) as {
    customerName?: string;
    phone?: string;
    address?: string;
    governorate?: string;
    area?: string;
    total?: string;
    waybillTotal?: string;
    wooTotal?: string;
    paymentMethod?: string;
    paymentMethodId?: string | null;
    wooStatus?: string;
    datePaid?: string | null;
    paymentState?: "awaiting_payment" | "paid" | "cod";
    fulfillmentKind?: string;
    parentConfirmationId?: number;
    parentWooOrderNumber?: string;
    partialDelivery?: {
      successTotal?: unknown;
      refuseTotal?: unknown;
      refusedChildId?: unknown;
      refusedWooOrderNumber?: unknown;
    };
    items?: Array<{ name?: string; quantity?: number; price?: number | string; total?: number | string }>;
  };
  const id = Number(row.id);
  const courierId = row.monaCourierId == null ? null : Number(row.monaCourierId);
  const mine = answers.filter((item) => Number(item.confirmationId) === id);
  const outcome =
    row.monaOutcome === "delivered" || row.monaOutcome === "refused" || row.monaOutcome === "postponed"
      ? row.monaOutcome
      : null;
  const official =
    row.monaSupervisorResult === "delivered" || row.monaSupervisorResult === "refused" || row.monaSupervisorResult === "postponed"
      ? row.monaSupervisorResult
      : null;
  // Align with Temima: keep cancelled goods value; prepaid/cancelled via applyWebsiteCollectRules.
  const moneySplit = waybillOrSettlementCollectSplit({
    customerSnapshot: snap,
    depositAmount: row.depositAmount,
    depositPaid: Boolean(row.depositPaid),
    depositApprovalStatus: row.depositApprovalStatus,
    orderTotalDelta: row.orderTotalDelta,
    discountApprovalStatus: row.discountApprovalStatus,
    keepCancelledValue: true,
    freshPaymentState: true,
  });
  const orderTotal = moneySplit.deposit + moneySplit.net;
  return {
    id,
    wooOrderNumber: row.wooOrderNumber,
    invoiceNumber: row.invoiceNumber ? String(row.invoiceNumber) : "",
    customerName: answerText(mine, "customer_name") || snap.customerName || "",
    phone: answerText(mine, "primary_phone") || snap.phone || "",
    altPhone: (() => {
      const extra = String(mine.find((item) => item.itemKey === "extra_phone")?.value || "").trim();
      if (extra) return extra;
      const legacy = mine.find((item) => item.itemKey === "alt_phone");
      if (!legacy || legacy.value === "no") return "";
      return String(legacy.note || "").trim();
    })(),
    governorate: answerText(mine, "governorate_confirm") || snap.governorate || "",
    area: answerText(mine, "area_confirm") || snap.area || "",
    address: answerText(mine, "address_complete") || snap.address || "",
    landmarks: answerText(mine, "address_landmarks"),
    items: (snap.items || [])
      .map((item) => {
        const name = String(item.name || "").trim();
        const quantity = Number(item.quantity || 1) || 1;
        const lineTotal = Number(String(item.total ?? "").replace(/[^\d.]/g, "")) || 0;
        const priceRaw = Number(String(item.price ?? "").replace(/[^\d.]/g, "")) || 0;
        const price = priceRaw || (quantity ? lineTotal / quantity : 0);
        return { name, quantity, price, lineTotal: lineTotal || price * quantity };
      })
      .filter((item) => item.name),
    total: String(orderTotal || snap.waybillTotal || snap.total || ""),
    cashAmount: cashAmountOf({
      customerSnapshot: snap,
      depositAmount: row.depositAmount,
      depositPaid: Boolean(row.depositPaid),
      depositApprovalStatus: row.depositApprovalStatus,
      orderTotalDelta: row.orderTotalDelta,
      discountApprovalStatus: row.discountApprovalStatus,
    }),
    outcome,
    official,
    refusalReason: String(row.monaRefusalReason || "").trim(),
    courierId,
    courierName: row.courierName || "",
    assignedDay: assignedDayOf(row.monaAssignedAt),
    orderTotal,
    depositAmount: moneySplit.deposit,
    productNames: (snap.items || [])
      .map((item) => String(item.name || "").trim())
      .filter(Boolean)
      .join("، "),
    isLarge:
      (official === "delivered" ||
        official === "refused" ||
        outcome === "delivered" ||
        (!official && outcome === "refused")) &&
      Boolean(row.monaIsLarge),
    shippingCount: 1,
    fulfillmentKind:
      row.fulfillmentKind === "exchange" || snap.fulfillmentKind === "exchange"
        ? "exchange"
        : row.fulfillmentKind === "return" || snap.fulfillmentKind === "return"
          ? "return"
          : null,
    parentConfirmationId:
      row.parentConfirmationId == null && snap.parentConfirmationId == null
        ? null
        : Number(row.parentConfirmationId ?? snap.parentConfirmationId) || null,
    parentWooOrderNumber: String(snap.parentWooOrderNumber || "").trim() || null,
    partialDelivery: (() => {
      const partial = snap.partialDelivery as
        | {
            successTotal?: unknown;
            refuseTotal?: unknown;
            refusedChildId?: unknown;
            refusedWooOrderNumber?: unknown;
          }
        | undefined;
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

function monaSheetNet(card: { orderTotal: number; depositAmount: number }) {
  const net = card.orderTotal - card.depositAmount;
  return card.orderTotal < 0 ? net : Math.max(0, net);
}

function assignedDayOf(value: Date | string | null | undefined) {
  if (!value) return "";
  const iso = value instanceof Date ? value.toISOString() : String(value);
  return cairoYmdFromIso(iso);
}

const ORDER_COLUMNS = `c.id, c.wooOrderNumber, c.invoiceNumber, c.customerSnapshot, c.depositAmount, c.depositPaid,
               c.depositApprovalStatus, c.orderTotalDelta, c.discountApprovalStatus,
               c.fulfillmentKind, c.parentConfirmationId,
               c.monaCourierId, c.monaAssignedAt, c.monaOutcome, c.monaSupervisorResult,
               c.monaRefusalReason, c.monaIsLarge, a.name AS courierName`;

let monaLargeColumnReady: Promise<void> | null = null;

export async function ensureMonaLargeColumn() {
  if (!monaLargeColumnReady) {
    monaLargeColumnReady = addMonaLargeColumn().catch((error) => {
      monaLargeColumnReady = null;
      throw error;
    });
  }
  await monaLargeColumnReady;
}

async function addMonaLargeColumn() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  try {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE `CsOrderConfirmation` ADD COLUMN `monaIsLarge` BOOLEAN NOT NULL DEFAULT false",
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/Duplicate column|already exists|1060/i.test(message)) throw error;
  }
}

export function monaCourierBucketFromName(name: string): "eid" | "momen" | null {
  const text = String(name || "").replace(/\s+/g, "");
  if (text.includes("مؤمن")) return "momen";
  if (text.includes("عيد") && !text.includes("بورسعيد")) return "eid";
  return null;
}

export async function listMonaCourierAgents() {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  const rows = await prisma.csAgent.findMany({
    where: { isActive: true },
    select: { id: true, name: true, role: true, roles: true, isSupervisor: true, username: true },
    orderBy: { name: "asc" },
  });
  return rows
    .filter((row) => parseCsRoles(row).includes("mona_courier"))
    .map((row) => ({ id: Number(row.id), name: row.name }));
}

/** Resolve the mona_courier agent id for shippingCompany eid | momen (by name). */
export async function resolveMonaCourierIdForShipping(company: "eid" | "momen") {
  const agents = await listMonaCourierAgents();
  const match = agents.find((agent) => monaCourierBucketFromName(agent.name) === company);
  return match ? match.id : null;
}

async function loadAssignedOrders(courierId?: number, dayYmd?: string | null) {
  const prisma = getPrismaClient();
  if (!prisma) return [] as OrderRow[];
  await ensureMonaLargeColumn();
  const dayFilter = dayYmd ? resolveMonaDayYmd(dayYmd) : null;
  const bounds = dayFilter ? cairoYmdBounds(dayFilter) : null;
  if (dayFilter && !bounds) return [] as OrderRow[];

  if (courierId && bounds) {
    return prisma.$queryRawUnsafe<OrderRow[]>(
      `SELECT ${ORDER_COLUMNS}
       FROM CsOrderConfirmation c
       LEFT JOIN CsAgent a ON a.id = c.monaCourierId
       WHERE c.status = 'CONFIRMED'
         AND c.monaCourierId = ?
         AND c.monaAssignedAt IS NOT NULL
         AND c.monaAssignedAt >= ?
         AND c.monaAssignedAt < ?
       ORDER BY c.monaAssignedAt DESC, c.id DESC`,
      courierId,
      bounds.start,
      bounds.endExclusive,
    );
  }
  if (courierId) {
    return prisma.$queryRawUnsafe<OrderRow[]>(
      `SELECT ${ORDER_COLUMNS}
       FROM CsOrderConfirmation c
       LEFT JOIN CsAgent a ON a.id = c.monaCourierId
       WHERE c.status = 'CONFIRMED'
         AND c.monaCourierId = ?
       ORDER BY c.monaAssignedAt DESC, c.id DESC`,
      courierId,
    );
  }
  if (bounds) {
    return prisma.$queryRawUnsafe<OrderRow[]>(
      `SELECT ${ORDER_COLUMNS}
       FROM CsOrderConfirmation c
       LEFT JOIN CsAgent a ON a.id = c.monaCourierId
       WHERE c.status = 'CONFIRMED'
         AND c.monaCourierId IS NOT NULL
         AND c.monaAssignedAt IS NOT NULL
         AND c.monaAssignedAt >= ?
         AND c.monaAssignedAt < ?
       ORDER BY c.monaAssignedAt DESC, c.id DESC`,
      bounds.start,
      bounds.endExclusive,
    );
  }
  return prisma.$queryRawUnsafe<OrderRow[]>(
    `SELECT ${ORDER_COLUMNS}
     FROM CsOrderConfirmation c
     LEFT JOIN CsAgent a ON a.id = c.monaCourierId
     WHERE c.status = 'CONFIRMED'
       AND c.monaCourierId IS NOT NULL
     ORDER BY c.monaAssignedAt DESC, c.id DESC`,
  );
}

async function loadAnswers(ids: number[]) {
  const prisma = getPrismaClient();
  if (!prisma || !ids.length) return [] as AnswerRow[];
  return prisma.$queryRaw<AnswerRow[]>`
    SELECT confirmationId, itemKey, value, note
    FROM CsChecklistAnswer
    WHERE confirmationId IN (${Prisma.join(ids)})
  `;
}

async function remittedByCourier() {
  const prisma = getPrismaClient();
  if (!prisma) return new Map<number, number>();
  const rows = await prisma.$queryRaw<Array<{ courierAgentId: number; amount: unknown }>>`
    SELECT courierAgentId, SUM(amount) AS amount
    FROM CsMonaCourierRemit
    GROUP BY courierAgentId
  `;
  const map = new Map<number, number>();
  for (const row of rows) {
    map.set(Number(row.courierAgentId), Number(row.amount) || 0);
  }
  return map;
}

type CourierAdjust = {
  collected: number | null;
  shipping: number | null;
  remitted: number | null;
};

async function ensureMonaAdjustTable() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsMonaCourierAdjust\` (
      \`courierAgentId\` INT NOT NULL,
      \`collectedAmount\` DECIMAL(12,2) NULL,
      \`shippingAmount\` DECIMAL(12,2) NULL,
      \`remittedAmount\` DECIMAL(12,2) NULL,
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`courierAgentId\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
}

async function loadMonaAdjusts() {
  const prisma = getPrismaClient();
  const map = new Map<number, CourierAdjust>();
  if (!prisma) return map;
  await ensureMonaAdjustTable();
  const rows = await prisma.$queryRaw<
    Array<{ courierAgentId: number; collectedAmount: unknown; shippingAmount: unknown; remittedAmount: unknown }>
  >`
    SELECT courierAgentId, collectedAmount, shippingAmount, remittedAmount
    FROM CsMonaCourierAdjust
  `;
  for (const row of rows) {
    map.set(Number(row.courierAgentId), {
      collected: row.collectedAmount == null ? null : Number(row.collectedAmount),
      shipping: row.shippingAmount == null ? null : Number(row.shippingAmount),
      remitted: row.remittedAmount == null ? null : Number(row.remittedAmount),
    });
  }
  return map;
}

async function ensureMonaDayTable() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsMonaDayAccount\` (
      \`courierAgentId\` INT NOT NULL,
      \`dayYmd\` VARCHAR(10) NOT NULL,
      \`collectedAmount\` DECIMAL(12,2) NULL,
      \`remittedAmount\` DECIMAL(12,2) NULL,
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`courierAgentId\`, \`dayYmd\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  try {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE `CsMonaDayAccount` ADD COLUMN `shippingAmount` DECIMAL(12,2) NULL",
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/Duplicate column|already exists|1060/i.test(message)) throw error;
  }
}

export async function loadMonaDayAccounts(): Promise<MonaDayAccount[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  await ensureMonaDayTable();
  const rows = await prisma.$queryRawUnsafe<
    Array<{
      courierAgentId: number;
      dayYmd: string;
      collectedAmount: unknown;
      shippingAmount: unknown;
      remittedAmount: unknown;
    }>
  >(`SELECT courierAgentId, dayYmd, collectedAmount, shippingAmount, remittedAmount FROM CsMonaDayAccount`);
  return rows.map((row) => ({
    courierId: Number(row.courierAgentId),
    dayYmd: String(row.dayYmd || ""),
    collected: row.collectedAmount == null ? null : Number(row.collectedAmount),
    shipping: row.shippingAmount == null ? null : Number(row.shippingAmount),
    remitted: row.remittedAmount == null ? null : Number(row.remittedAmount),
  }));
}

function optionalMoney(value: unknown) {
  if (value == null || value === "") return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return undefined;
  return Math.round(amount * 100) / 100;
}

/** التوريد may be negative when the company pays the courier (prepaid days). */
function optionalSignedMoney(value: unknown) {
  if (value == null || value === "") return null;
  const amount = Number(value);
  if (!Number.isFinite(amount)) return undefined;
  return Math.round(amount * 100) / 100;
}

export async function saveMonaDayAccount(
  courierId: number,
  dayYmd: string,
  input: { collected: unknown; shipping: unknown; remitted: unknown },
) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متاحة." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayYmd)) return { ok: false as const, message: "اليوم غير معروف." };
  const couriers = await listMonaCourierAgents();
  if (!couriers.some((row) => row.id === courierId)) {
    return { ok: false as const, message: "المندوب مش موجود." };
  }
  const collected = optionalMoney(input.collected);
  const shipping = optionalMoney(input.shipping);
  const remitted = optionalSignedMoney(input.remitted);
  if (collected === undefined || shipping === undefined || remitted === undefined) {
    return { ok: false as const, message: "اكتب المبالغ بشكل صحيح." };
  }
  await ensureMonaDayTable();
  await prisma.$executeRawUnsafe(
    `INSERT INTO CsMonaDayAccount (courierAgentId, dayYmd, collectedAmount, shippingAmount, remittedAmount)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       collectedAmount = VALUES(collectedAmount),
       shippingAmount = VALUES(shippingAmount),
       remittedAmount = VALUES(remittedAmount)`,
    courierId,
    dayYmd,
    collected,
    shipping,
    remitted,
  );
  return { ok: true as const, message: "اتحفظ حساب اليوم." };
}

function isAccountingRefused(card: { official: Outcome | null; outcome: Outcome | null }) {
  return card.official === "refused" || (!card.official && card.outcome === "refused");
}

function ledgerOf(
  couriers: Array<{ id: number; name: string }>,
  cards: MonaOrderCard[],
  remitted: Map<number, number>,
  adjusts: Map<number, CourierAdjust>,
): MonaLedgerLine[] {
  return couriers.map((courier) => {
    const mine = cards.filter((card) => card.courierId === Number(courier.id));
    const delivered = mine.filter((card) => card.official === "delivered");
    const feeCards = mine.filter(
      (card) => card.official === "delivered" || isAccountingRefused(card),
    );
    const goods = mine
      .filter((card) => !isAccountingRefused(card))
      .reduce((sum, card) => sum + card.cashAmount, 0);
    const collected = delivered.reduce((sum, card) => sum + monaSheetNet(card), 0);
    const fee = feeCards.reduce(
      (sum, card) => sum + temimaShippingFeeAmount(card.isLarge, card.shippingCount),
      0,
    );
    const paid = remitted.get(courier.id) || 0;
    const adjust = adjusts.get(Number(courier.id));
    const invoiceCollected = collected;
    const invoiceShipping = adjust?.shipping ?? fee;
    const invoiceRemitted = adjust?.remitted ?? paid;
    return {
      courierId: courier.id,
      name: courier.name,
      delivered: delivered.length,
      postponed: mine.filter((card) => card.official === "postponed").length,
      refused: mine.filter((card) => isAccountingRefused(card)).length,
      goods,
      collected,
      fee,
      remitted: paid,
      remaining: collected - fee - paid,
      invoiceCollected,
      invoiceShipping,
      invoiceRemitted,
      invoiceRemaining: invoiceCollected - invoiceShipping - invoiceRemitted,
    };
  });
}

async function releasePostponedMona() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  await prisma.$executeRaw`
    UPDATE CsOrderConfirmation
    SET monaCourierId = NULL, monaAssignedAt = NULL
    WHERE monaOutcome = 'postponed' AND monaCourierId IS NOT NULL
  `;
}

async function loadReturnedPostponed() {
  const prisma = getPrismaClient();
  if (!prisma) return [] as OrderRow[];
  return prisma.$queryRawUnsafe<OrderRow[]>(
    `SELECT ${ORDER_COLUMNS}
     FROM CsOrderConfirmation c
     LEFT JOIN CsAgent a ON a.id = c.monaCourierId
     WHERE c.monaOutcome = 'postponed' AND c.monaCourierId IS NULL
     ORDER BY c.id DESC`,
  );
}

export async function loadMonaDesk(
  viewerCourierId?: number,
  opts?: { dayYmd?: string | null; filterByDay?: boolean },
) {
  await releasePostponedMona();
  const couriers = await listMonaCourierAgents();
  const visible = viewerCourierId ? couriers.filter((row) => row.id === viewerCourierId) : couriers;
  /** Courier phone UI: day-scoped. Supervisor desks keep all assigned days. */
  const dayYmd = opts?.filterByDay ? resolveMonaDayYmd(opts.dayYmd) : null;
  const rows = await loadAssignedOrders(viewerCourierId, dayYmd);
  const returnedRows = viewerCourierId ? [] : await loadReturnedPostponed();
  const answers = await loadAnswers([...rows, ...returnedRows].map((row) => row.id));
  const cards = rows.map((row) => cardFrom(row, answers));
  const returned = returnedRows.map((row) => cardFrom(row, answers));
  const shippingCounts = await monaShippingCounts([...cards, ...returned].map((card) => card.id));
  for (const card of [...cards, ...returned]) {
    const shippingCount = shippingCounts.get(card.id) || 1;
    card.shippingCount = shippingCount;
    if (shippingCount > 1) card.isLarge = false;
  }
  const [remitted, adjusts, dayAccounts] = await Promise.all([
    remittedByCourier(),
    loadMonaAdjusts(),
    loadMonaDayAccounts(),
  ]);
  const visibleIds = new Set(visible.map((row) => row.id));
  return {
    day: dayYmd,
    couriers: visible,
    orders: cards,
    returned,
    ledger: ledgerOf(visible, cards, remitted, adjusts),
    dayAccounts: dayAccounts.filter((row) => visibleIds.has(row.courierId)),
  };
}

function moneyAmount(value: number) {
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100) / 100;
}

export async function saveMonaCourierAdjust(
  courierId: number,
  input: { collected: number; shipping: number; remitted: number },
) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متاحة." };
  const couriers = await listMonaCourierAgents();
  if (!couriers.some((row) => row.id === courierId)) {
    return { ok: false as const, message: "المندوب مش موجود." };
  }
  const collected = moneyAmount(input.collected);
  const shipping = moneyAmount(input.shipping);
  const remitted = moneyAmount(input.remitted);
  if (collected == null || shipping == null || remitted == null) {
    return { ok: false as const, message: "اكتب المبالغ بشكل صحيح." };
  }
  await ensureMonaAdjustTable();
  await prisma.$executeRaw`
    INSERT INTO CsMonaCourierAdjust (courierAgentId, collectedAmount, shippingAmount, remittedAmount)
    VALUES (${courierId}, ${collected}, ${shipping}, ${remitted})
    ON DUPLICATE KEY UPDATE
      collectedAmount = ${collected},
      shippingAmount = ${shipping},
      remittedAmount = ${remitted}
  `;
  return { ok: true as const, message: "اتحفظت أرقام الحساب." };
}

export async function assignMonaOrder(orderNumber: string, courierId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متاحة." };
  const digits = orderDigits(orderNumber);
  if (!digits) return { ok: false as const, message: "اكتب رقم الأوردر." };
  const couriers = await listMonaCourierAgents();
  if (!couriers.some((row) => row.id === courierId)) {
    return { ok: false as const, message: "اختار مندوب المشرفة." };
  }
  const found = await prisma.$queryRaw<
    Array<{ id: number; status: string; monaCourierId: number | null; shippingCompany: string | null }>
  >`
    SELECT id, status, monaCourierId, shippingCompany
    FROM CsOrderConfirmation
    WHERE REPLACE(REPLACE(REPLACE(wooOrderNumber, '#', ''), ' ', ''), '-', '') = ${digits}
    ORDER BY id DESC
    LIMIT 1
  `;
  const row = found[0];
  if (!row) return { ok: false as const, message: "الأوردر مش موجود." };
  if (row.status !== "CONFIRMED") return { ok: false as const, message: "الأوردر لازم يكون مؤكد." };
  if (row.shippingCompany === "sayed_temima") {
    return { ok: false as const, message: "تم توزيعه الى سيد تميمة" };
  }
  if (row.shippingCompany === "bosta") {
    return { ok: false as const, message: "الأوردر على بوسطة" };
  }
  if (row.monaCourierId && row.monaCourierId !== courierId) {
    return { ok: false as const, message: "الأوردر متضاف لمندوب تاني." };
  }
  if (row.monaCourierId === courierId) {
    return { ok: true as const, message: "الأوردر موجود عند المندوب." };
  }
  const courier = couriers.find((entry) => entry.id === courierId);
  const bucket = monaCourierBucketFromName(courier?.name || "");
  const shipCompany = bucket === "eid" || bucket === "momen" ? bucket : null;
  const changed = await prisma.$executeRaw`
    UPDATE CsOrderConfirmation
    SET monaCourierId = ${courierId}, monaAssignedAt = NOW(3),
        monaOutcome = NULL, monaRefusalReason = NULL,
        shippingCompany = COALESCE(${shipCompany}, shippingCompany)
    WHERE id = ${row.id} AND monaCourierId IS NULL
      AND (shippingCompany IS NULL OR shippingCompany NOT IN ('sayed_temima', 'bosta'))
  `;
  if (!Number(changed)) {
    return { ok: false as const, message: "تم توزيعه الى سيد تميمة" };
  }
  return { ok: true as const, message: "اتضاف الأوردر للمندوب." };
}

export async function unassignMonaOrder(confirmationId: number, courierId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متاحة." };
  if (!Number.isInteger(confirmationId) || confirmationId <= 0 || !Number.isInteger(courierId) || courierId <= 0) {
    return { ok: false as const, message: "الأوردر مش عند المندوب." };
  }
  await ensureMonaLargeColumn();
  const changed = await prisma.$executeRaw`
    UPDATE CsOrderConfirmation
    SET monaCourierId = NULL,
        monaAssignedAt = NULL,
        monaOutcome = NULL,
        monaRefusalReason = NULL,
        monaSupervisorResult = NULL,
        monaIsLarge = false
    WHERE id = ${confirmationId} AND monaCourierId = ${courierId}
  `;
  if (!Number(changed)) return { ok: false as const, message: "الأوردر مش عند المندوب." };
  return { ok: true as const, message: "اتشال الأوردر من الشيت." };
}

export async function markMonaOutcome(input: {
  confirmationId: number;
  courierId: number;
  outcome: Outcome;
  reason?: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متاحة." };
  const reason = String(input.reason || "").trim();
  if (input.outcome === "refused" && !reason) {
    return { ok: false as const, message: "اكتب سبب رفض الاستلام." };
  }
  const rows = await prisma.$queryRaw<Array<{ monaOutcome: string | null }>>`
    SELECT monaOutcome
    FROM CsOrderConfirmation
    WHERE id = ${input.confirmationId} AND monaCourierId = ${input.courierId}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) return { ok: false as const, message: "الأوردر مش عندك." };
  if (row.monaOutcome === "delivered") return { ok: false as const, message: "الأوردر اتسلم." };
  if (row.monaOutcome === "refused") return { ok: false as const, message: "الأوردر مترفض." };
  if (input.outcome === "postponed") {
    return { ok: false as const, message: "مؤجل مش متاح." };
  }
  if (input.outcome === "refused") {
    await prisma.$executeRaw`
      UPDATE CsOrderConfirmation
      SET monaOutcome = 'refused',
          monaRefusalReason = ${reason},
          monaSupervisorResult = 'refused'
      WHERE id = ${input.confirmationId} AND monaCourierId = ${input.courierId}
    `;
  } else {
    await prisma.$executeRaw`
      UPDATE CsOrderConfirmation
      SET monaOutcome = ${input.outcome},
          monaRefusalReason = NULL
      WHERE id = ${input.confirmationId} AND monaCourierId = ${input.courierId}
    `;
  }
  await captureDeskReturnFromConfirmation(input.confirmationId);
  return { ok: true as const, message: "اتسجل." };
}

export async function markMonaSupervisorResult(confirmationId: number, result: Outcome | null) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متاحة." };
  if (!Number.isInteger(confirmationId)) return { ok: false as const, message: "الأوردر غير موجود." };
  if (result === "postponed") return { ok: false as const, message: "مؤجل مش متاح." };
  await ensureMonaLargeColumn();
  const rows = await prisma.$queryRaw<Array<{ id: number; monaOutcome: string | null }>>`
    SELECT id, monaOutcome
    FROM CsOrderConfirmation
    WHERE id = ${confirmationId}
      AND (monaCourierId IS NOT NULL OR monaOutcome = 'postponed')
    LIMIT 1
  `;
  if (!rows[0]) return { ok: false as const, message: "الأوردر مش من أوردرات المشرفة." };
  const keepLarge =
    rows[0].monaOutcome === "delivered" ||
    rows[0].monaOutcome === "refused" ||
    result === "delivered" ||
    result === "refused";
  if (!result) {
    await prisma.$executeRaw`
      UPDATE CsOrderConfirmation
      SET monaSupervisorResult = NULL
      WHERE id = ${confirmationId}
    `;
    if (!keepLarge) {
      await prisma.$executeRaw`
        UPDATE CsOrderConfirmation
        SET monaIsLarge = false
        WHERE id = ${confirmationId}
      `;
    }
    return { ok: true as const, message: "اتسجل في الحسابات." };
  }
  await prisma.$executeRaw`
    UPDATE CsOrderConfirmation
    SET monaSupervisorResult = ${result}
    WHERE id = ${confirmationId}
  `;
  if (!keepLarge) {
    await prisma.$executeRaw`
      UPDATE CsOrderConfirmation
      SET monaIsLarge = false
      WHERE id = ${confirmationId}
    `;
  }
  await captureDeskReturnFromConfirmation(confirmationId);
  return { ok: true as const, message: "اتسجل في الحسابات." };
}

export async function markMonaLarge(confirmationId: number, isLarge: boolean) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متاحة." };
  await ensureMonaLargeColumn();
  if (isLarge) {
    const counts = await monaShippingCounts([confirmationId]);
    if (temimaShippingCountOf(counts.get(confirmationId)) > 1) {
      return { ok: false as const, message: "اختار كبير لشحنة واحدة فقط، أو اختار عدد الشحنات." };
    }
  }
  const changed = await prisma.$executeRaw`
    UPDATE CsOrderConfirmation
    SET monaIsLarge = ${isLarge}
    WHERE id = ${confirmationId}
      AND (
        monaSupervisorResult IN ('delivered', 'refused')
        OR monaOutcome IN ('delivered', 'refused')
      )
      AND (monaCourierId IS NOT NULL OR monaOutcome = 'postponed')
  `;
  if (!Number(changed)) return { ok: false as const, message: "كبير يتسجل مع تم بنجاح أو الرفض فقط." };
  return { ok: true as const, message: "اتسجل في الحسابات." };
}

export async function recordMonaRemit(courierId: number, amount: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متاحة." };
  const couriers = await listMonaCourierAgents();
  if (!couriers.some((row) => row.id === courierId)) {
    return { ok: false as const, message: "المندوب مش موجود." };
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false as const, message: "اكتب مبلغ التوريد." };
  }
  await prisma.$executeRaw`
    INSERT INTO CsMonaCourierRemit (courierAgentId, amount)
    VALUES (${courierId}, ${amount})
  `;
  return { ok: true as const, message: "اتسجل التوريد." };
}
