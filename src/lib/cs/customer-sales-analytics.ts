import "server-only";

import { sumAdSpendOverlapping, type AdSpendEntry } from "@/lib/cs/ad-spend";
import { ensureCsTables } from "@/lib/cs/agents";
import { parseBostaCityId, parseBostaDistrictId } from "@/lib/cs/bosta-place-ids";
import {
  cairoTodayYmd,
  cairoYmdBounds,
  isFawryMethod,
  isPaidOnlineHighlight,
  resolvePaymentState,
} from "@/lib/cs/order-window";
import { getPrismaClient } from "@/lib/db";
import { getReorderProducts } from "@/lib/reorder-report";
import { fetchBostaDashboardAnalytics, listBostaDeliveredDeliveries, type BostaDashboardAnalytics } from "@/lib/shipping/bosta-client";
import { getBostaStatusLabelAr, normalizeArabicCityKey, normalizeBostaStatus } from "@/lib/shipping/bosta-zones";

export type SalesOutcomeFilter = "all" | "delivered" | "cancelled" | "refused" | "return" | "exchange";
export type SalesValueBucket = "all" | "lt5000" | "5to10" | "gt10000";
export type SalesCarrierFilter = "all" | "bosta" | "temima" | "couriers" | "eid" | "momen";
export type SalesPaymentFilter = "all" | "cod" | "fawry" | "card" | "prepaid" | "deposit";

export type CustomerSalesAnalyticsInput = {
  dateFrom?: string;
  dateTo?: string;
  outcome?: string;
  valueBucket?: string;
  governorate?: string;
  area?: string;
  cityId?: string;
  districtId?: string;
  carrier?: string;
  payment?: string;
  part?: string;
};

export type BostaMatchStatus = "pending" | "complete" | "failed";

export type SalesOutcome = "delivered" | "cancelled" | "refused" | "return" | "exchange" | "other";

export type ProductMotionRow = {
  name: string;
  sku: string;
  stockQuantity: number;
  soldInPeriod: number;
  value: number;
  turnover: number;
  isStagnant: boolean;
};

export type CustomerSalesAnalyticsResult = {
  ok: true;
  dateFrom: string;
  dateTo: string;
  outcome: SalesOutcomeFilter;
  valueBucket: SalesValueBucket;
  governorate: string;
  area: string;
  cityId: string;
  districtId: string;
  carrier: SalesCarrierFilter;
  payment: SalesPaymentFilter;
  truncated: boolean;
  warning: string;
  bostaNote: string;
  bostaDeliveredMatched: number;
  bostaMatchStatus: BostaMatchStatus;
  bostaPlatform: BostaDashboardAnalytics | null;
  bostaPlatformError: string;
  kpis: {
    orderCount: number;
    totalValue: number;
    averageValue: number;
  };
  adSpend: {
    total: number;
    soldPieces: number;
    deliveredRevenue: number;
    costPerPiece: number | null;
    spendToSalesPct: number | null;
    entries: AdSpendEntry[];
  };
  byOutcome: Array<{ outcome: SalesOutcome; label: string; count: number; value: number }>;
  byArea: Array<{
    governorate: string;
    area: string;
    count: number;
    value: number;
    cancelled: number;
    refused: number;
    cancelRate: number;
    refuseRate: number;
  }>;
  byProduct: Array<{ name: string; sku: string; quantity: number; value: number }>;
  leastSold: ProductMotionRow[];
  stagnant: ProductMotionRow[];
  motion: ProductMotionRow[];
  sample: Array<{
    confirmationId: number;
    wooOrderNumber: string;
    customerName: string;
    phone: string;
    governorate: string;
    area: string;
    outcome: SalesOutcome;
    outcomeLabel: string;
    amount: number;
    createdAt: string | null;
  }>;
  returns: {
    deliveredCount: number;
    deliveredRate: number;
    refusedCount: number;
    refusedValue: number;
    refusedCountRate: number;
    refusedValueRate: number;
    cancelledCount: number;
    cancelledValue: number;
    cancelledCountRate: number;
    returnCount: number;
    returnValue: number;
    returnCountRate: number;
    exchangeCount: number;
    exchangeValue: number;
    exchangeCountRate: number;
    temimaUnmarkedCount: number;
    byCarrier: Array<{
      key: string;
      label: string;
      shipped: number;
      delivered: number;
      refused: number;
      cancelled: number;
      returned: number;
      exchanged: number;
      refuseRate: number;
      value: number;
      marked: number;
      confirmed: number;
      invoiced: number;
      handed: number;
      notLeft: number;
      succeeded: number;
      shippingOther: number;
      shippingGap: number;
      statusBreakdown: Array<{ label: string; count: number }>;
    }>;
    byArea: Array<{
      governorate: string;
      area: string;
      count: number;
      refused: number;
      returned: number;
      refuseRate: number;
      returnRate: number;
    }>;
    byReason: Array<{
      carrier: string;
      reason: string;
      count: number;
      pct: number;
    }>;
    byProduct: Array<{
      name: string;
      sku: string;
      refused: number;
      returned: number;
      sold: number;
      refuseRate: number;
    }>;
    depositCompare: {
      withDeposit: { count: number; refused: number; refuseRate: number };
      withoutDeposit: { count: number; refused: number; refuseRate: number };
    };
    paymentCompare: {
      cod: { count: number; refused: number; refuseRate: number };
      prepaid: { count: number; refused: number; refuseRate: number };
    };
  };
  payments: {
    prepaidFullCount: number;
    prepaidFullValue: number;
    fawryPaidCount: number;
    fawryAttemptedCount: number;
    fawryFailedCount: number;
    cardCount: number;
    cardValue: number;
    cardNote: string;
    depositOrderCount: number;
    depositApprovedCount: number;
    depositRejectedCount: number;
    depositPendingCount: number;
    depositTotal: number;
    depositRemaining: number;
    byMethod: Array<{
      key: string;
      label: string;
      count: number;
      value: number;
      average: number;
      countRate: number;
      valueRate: number;
      refused: number;
      cancelled: number;
      refuseRate: number;
    }>;
    byGovernorate: Array<{
      governorate: string;
      count: number;
      cod: number;
      fawry: number;
      prepaid: number;
      deposit: number;
      card: number;
    }>;
  };
  recommendations: string[];
};

const OUTCOME_LABEL: Record<SalesOutcome, string> = {
  delivered: "تم بنجاح",
  cancelled: "إلغاء",
  refused: "رفض استلام",
  return: "استرجاع",
  exchange: "استبدال",
  other: "أخرى / جاري",
};

const TOP_AREAS = 40;
const TOP_PRODUCTS = 40;
const SAMPLE_LIMIT = 40;
const CHUNK_ROW_CAP = 8000;
const MOTION_LIMIT = 40;
const STAGNANT_TURNOVER = 0.15;

function isYmd(value?: string): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

function parseOutcome(value?: string): SalesOutcomeFilter {
  const raw = String(value || "").trim().toLowerCase();
  if (
    raw === "delivered" ||
    raw === "cancelled" ||
    raw === "refused" ||
    raw === "return" ||
    raw === "exchange"
  ) {
    return raw;
  }
  return "all";
}

function parseValueBucket(value?: string): SalesValueBucket {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "lt5000" || raw === "5to10" || raw === "gt10000") return raw;
  return "all";
}

function parseCarrier(value?: string): SalesCarrierFilter {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "bosta" || raw === "temima" || raw === "couriers" || raw === "eid" || raw === "momen") return raw;
  return "all";
}

function parsePayment(value?: string): SalesPaymentFilter {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "cod" || raw === "fawry" || raw === "card" || raw === "prepaid" || raw === "deposit") return raw;
  return "all";
}

function pct(part: number, whole: number) {
  return whole ? Math.round((part / whole) * 1000) / 10 : 0;
}

function moneyRound(value: number) {
  return Math.round(value * 100) / 100;
}

function carrierOf(code: string | null | undefined) {
  const value = String(code || "").trim();
  if (value === "sayed_temima" || value === "temima") return { key: "temima", label: "سيد تميمة" };
  if (value === "eid") return { key: "eid", label: "عيد" };
  if (value === "momen") return { key: "momen", label: "مؤمن" };
  if (value === "bosta") return { key: "bosta", label: "بوسطة" };
  return { key: value || "other", label: value || "غير محدد" };
}

function matchesCarrier(code: string | null | undefined, filter: SalesCarrierFilter) {
  if (filter === "all") return true;
  const carrier = carrierOf(code);
  if (filter === "couriers") return carrier.key === "eid" || carrier.key === "momen";
  return carrier.key === filter;
}

function snapshotOf(snapshot: unknown): Record<string, unknown> | null {
  if (!snapshot) return null;
  if (typeof snapshot === "string") {
    try {
      return JSON.parse(snapshot) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  if (typeof snapshot === "object") return snapshot as Record<string, unknown>;
  return null;
}

function moneyOf(snapshot: Record<string, unknown> | null): number {
  for (const key of ["waybillTotal", "wooTotal", "total", "orderTotal"]) {
    const n = Number(snapshot?.[key]);
    if (Number.isFinite(n)) return Math.round(n * 100) / 100;
  }
  return 0;
}

function isoOrNull(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  if (!text || text.startsWith("0000")) return null;
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function placeKey(value: string) {
  return normalizeArabicCityKey(String(value || ""));
}

function namesMatch(left: string, right: string) {
  const a = placeKey(left);
  const b = placeKey(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  return shorter.length >= 3 && longer.includes(shorter);
}

function bostaStatusKey(value: string | null | undefined) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function isBostaDelivered(status: string | null | undefined) {
  const key = bostaStatusKey(status);
  return key === "delivered" || key === "45" || key.includes("delivered");
}

function isBostaRefused(status: string | null | undefined) {
  const key = bostaStatusKey(status);
  return (
    key === "46" ||
    key === "returned_to_business" ||
    key.includes("returned") ||
    key.includes("rto") ||
    key.includes("return_to_origin")
  );
}

type CarrierFunnel = {
  marked: number;
  confirmed: number;
  invoiced: number;
  handed: number;
  succeeded: number;
  shippingOther: number;
  statusBreakdown: Map<string, number>;
};

function emptyFunnel(): CarrierFunnel {
  return {
    marked: 0,
    confirmed: 0,
    invoiced: 0,
    handed: 0,
    succeeded: 0,
    shippingOther: 0,
    statusBreakdown: new Map(),
  };
}

function truthyFlag(value: boolean | number | string | null | undefined) {
  return value === true || Number(value) === 1;
}

function hasText(value: string | null | undefined) {
  return Boolean(String(value || "").trim());
}

function isOrderConfirmed(row: RawRow) {
  return String(row.status || "").trim() === "CONFIRMED" || Boolean(row.confirmedAt);
}

function isBostaReceived(status: string | null | undefined) {
  const key = normalizeBostaStatus(status);
  if (!key) return false;
  return /picked_up|received_at_warehouse|in_transit|out_for_delivery|delivered|returned|exception|cancel|terminated|failed|^24$|^30$|^41$|^45$|^46$|^47$|^48$|^49$/.test(
    key,
  );
}

function funnelHanded(row: RawRow, carrierKey: string, temimaSheetIds: Set<number>, laterBostaDelivered: boolean) {
  if (carrierKey === "bosta") {
    return truthyFlag(row.handedToCarrier) || isBostaReceived(row.bostaStatus) || laterBostaDelivered || isBostaDelivered(row.bostaStatus);
  }
  if (carrierKey === "temima") {
    return temimaSheetIds.has(Number(row.id)) || truthyFlag(row.handedToCarrier) || Boolean(row.courierAgentId);
  }
  if (carrierKey === "eid" || carrierKey === "momen") {
    return isOrderConfirmed(row) && hasText(row.invoiceNumber) && Boolean(row.monaCourierId || row.courierAgentId);
  }
  return truthyFlag(row.handedToCarrier);
}

function funnelSucceeded(row: RawRow, carrierKey: string, laterBostaDelivered: boolean) {
  if (carrierKey === "bosta") return laterBostaDelivered || isBostaDelivered(row.bostaStatus);
  if (carrierKey === "temima") {
    return String(row.temimaSupervisorResult || "").trim() === "collect" || String(row.courierOutcome || "").trim() === "delivered";
  }
  if (carrierKey === "eid" || carrierKey === "momen") {
    const mona = String(row.monaSupervisorResult || row.monaOutcome || "").trim();
    return mona === "delivered" || String(row.courierOutcome || "").trim() === "delivered";
  }
  return truthyFlag(row.deliveredToCustomer);
}

function funnelOtherStatus(row: RawRow, carrierKey: string, temimaSheetIds: Set<number>) {
  const kind = String(row.fulfillmentKind || "").trim();
  if (kind === "return") return "استرجاع";
  if (kind === "exchange") return "استبدال";

  if (carrierKey === "bosta") {
    const status = String(row.bostaStatus || "").trim();
    if (status && !isBostaDelivered(status)) return getBostaStatusLabelAr(status);
    if (String(row.status || "").trim() === "CANCELLED") return "إلغاء";
    return "";
  }

  if (carrierKey === "temima") {
    const temima = String(row.temimaSupervisorResult || "").trim();
    const courier = String(row.courierOutcome || "").trim();
    if (temima === "return" || courier === "refused") return "مرتجع شحن";
    if (String(row.status || "").trim() === "CANCELLED") return "إلغاء";
    if (temimaSheetIds.has(Number(row.id)) || Boolean(row.courierAgentId) || truthyFlag(row.handedToCarrier)) return "على الشيت";
    return "";
  }

  if (carrierKey === "eid" || carrierKey === "momen") {
    const mona = String(row.monaSupervisorResult || row.monaOutcome || "").trim();
    const courier = String(row.courierOutcome || "").trim();
    if (mona === "refused" || courier === "refused") return "رفض استلام";
    if (String(row.status || "").trim() === "CANCELLED") return "إلغاء";
    if (row.monaCourierId || row.courierAgentId) return "مع المندوب";
    return "";
  }

  if (String(row.status || "").trim() === "CANCELLED") return "إلغاء";
  return "";
}

function applyFunnel(
  funnel: CarrierFunnel,
  row: RawRow,
  carrierKey: string,
  temimaSheetIds: Set<number>,
  laterBostaDelivered: boolean,
) {
  funnel.marked += 1;
  if (isOrderConfirmed(row)) funnel.confirmed += 1;
  if (hasText(row.invoiceNumber)) funnel.invoiced += 1;
  const handed = funnelHanded(row, carrierKey, temimaSheetIds, laterBostaDelivered);
  if (!handed) return;
  funnel.handed += 1;
  if (funnelSucceeded(row, carrierKey, laterBostaDelivered)) {
    funnel.succeeded += 1;
    return;
  }
  const other = funnelOtherStatus(row, carrierKey, temimaSheetIds);
  if (!other) return;
  funnel.shippingOther += 1;
  funnel.statusBreakdown.set(other, (funnel.statusBreakdown.get(other) || 0) + 1);
}

async function loadTemimaSheetIds(
  prisma: NonNullable<ReturnType<typeof getPrismaClient>>,
  ids: number[],
) {
  const onSheet = new Set<number>();
  if (!ids.length) return onSheet;
  for (let index = 0; index < ids.length; index += 500) {
    const chunk = ids.slice(index, index + 500);
    const placeholders = chunk.map(() => "?").join(", ");
    const [frozen, edits] = await Promise.all([
      prisma.$queryRawUnsafe<Array<{ confirmationId: number }>>(
        `SELECT confirmationId FROM CsTemimaSheetFreeze WHERE confirmationId IN (${placeholders})`,
        ...chunk,
      ),
      prisma.$queryRawUnsafe<Array<{ confirmationId: number; kind: string }>>(
        `SELECT confirmationId, kind FROM CsTemimaSheetEdit WHERE confirmationId IN (${placeholders})`,
        ...chunk,
      ),
    ]);
    for (const row of frozen) onSheet.add(Number(row.confirmationId));
    for (const row of edits) {
      if (row.kind === "include") onSheet.add(Number(row.confirmationId));
    }
  }
  return onSheet;
}

function normalizeOrderRef(value: string | null | undefined) {
  return String(value || "")
    .trim()
    .replace(/^#+/, "")
    .toLowerCase();
}

function deriveOutcome(
  row: {
    status: string | null;
    fulfillmentKind: string | null;
    deliveredToCustomer: boolean | number | null;
    bostaStatus: string | null;
    courierOutcome: string | null;
    monaOutcome: string | null;
    monaSupervisorResult: string | null;
    temimaSupervisorResult: string | null;
  },
  bostaDeliveredInPeriod: boolean,
): SalesOutcome {
  const kind = String(row.fulfillmentKind || "").trim();
  if (kind === "return") return "return";
  if (kind === "exchange") return "exchange";
  if (String(row.status || "").trim() === "CANCELLED") return "cancelled";

  const mona = String(row.monaSupervisorResult || row.monaOutcome || "").trim();
  const courier = String(row.courierOutcome || "").trim();
  const temima = String(row.temimaSupervisorResult || "").trim();
  if (mona === "refused" || courier === "refused" || isBostaRefused(row.bostaStatus)) return "refused";
  if (
    bostaDeliveredInPeriod ||
    Boolean(row.deliveredToCustomer) ||
    mona === "delivered" ||
    courier === "delivered" ||
    temima === "collect" ||
    isBostaDelivered(row.bostaStatus)
  ) {
    return "delivered";
  }
  return "other";
}

function inValueBucket(amount: number, bucket: SalesValueBucket) {
  if (bucket === "all") return true;
  if (bucket === "lt5000") return amount < 5000;
  if (bucket === "5to10") return amount >= 5000 && amount <= 10000;
  return amount > 10000;
}

function listMonthStarts(fromYmd: string, toYmd: string) {
  const months: string[] = [];
  let cursor = `${fromYmd.slice(0, 7)}-01`;
  const endMonth = `${toYmd.slice(0, 7)}-01`;
  while (cursor <= endMonth) {
    months.push(cursor);
    const [y, m] = cursor.split("-").map(Number);
    const next = m === 12 ? new Date(Date.UTC(y + 1, 0, 1)) : new Date(Date.UTC(y, m, 1));
    const yy = next.getUTCFullYear();
    const mm = String(next.getUTCMonth() + 1).padStart(2, "0");
    cursor = `${yy}-${mm}-01`;
  }
  return months;
}

function monthRangeClip(monthStart: string, fromYmd: string, toYmd: string) {
  const [y, m] = monthStart.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monthEnd = `${monthStart.slice(0, 7)}-${String(lastDay).padStart(2, "0")}`;
  const start = fromYmd > monthStart ? fromYmd : monthStart;
  const end = toYmd < monthEnd ? toYmd : monthEnd;
  return { start, end };
}

type RawRow = {
  id: number;
  wooOrderNumber: string;
  trackingNumber: string | null;
  status: string | null;
  fulfillmentKind: string | null;
  deliveredToCustomer: boolean | number | null;
  bostaStatus: string | null;
  courierOutcome: string | null;
  monaOutcome: string | null;
  monaSupervisorResult: string | null;
  temimaSupervisorResult: string | null;
  customerSnapshot: unknown;
  createdAt: Date | string | null;
  shippingCompany: string | null;
  courierRefusalReason: string | null;
  monaRefusalReason: string | null;
  depositAmount: unknown;
  depositPaid: boolean | number | null;
  depositApprovalStatus: string | null;
  confirmedAt: Date | string | null;
  invoiceNumber: string | null;
  handedToCarrier: boolean | number | null;
  courierAgentId: number | null;
  monaCourierId: number | null;
};

const ANALYTICS_COLUMNS = `
            c.id,
            c.wooOrderNumber,
            c.trackingNumber,
            c.status,
            c.fulfillmentKind,
            c.deliveredToCustomer,
            c.bostaStatus,
            c.courierOutcome,
            c.monaOutcome,
            c.monaSupervisorResult,
            c.temimaSupervisorResult,
            c.customerSnapshot,
            c.createdAt,
            c.shippingCompany,
            c.courierRefusalReason,
            c.monaRefusalReason,
            c.depositAmount,
            c.depositPaid,
            c.depositApprovalStatus,
            c.confirmedAt,
            c.invoiceNumber,
            c.handedToCarrier,
            c.courierAgentId,
            c.monaCourierId`;

function paymentInfo(snap: Record<string, unknown> | null) {
  const method = String(snap?.paymentMethod || "");
  const methodId = snap?.paymentMethodId == null ? null : String(snap.paymentMethodId);
  const wooStatus = String(snap?.wooStatus || "");
  const datePaid = snap?.datePaid == null ? null : String(snap.datePaid);
  const state = resolvePaymentState({
    paymentMethod: method,
    paymentMethodId: methodId,
    wooStatus,
    datePaid,
  });
  const fawry = isFawryMethod(method, methodId);
  const online = isPaidOnlineHighlight(method, methodId);
  const hay = `${method} ${methodId || ""}`.toLowerCase();
  const card = !fawry && /visa|mastercard|card|paymob|credit/.test(hay);
  const completed = wooStatus.toLowerCase().trim() === "completed";
  const prepaidFull = (fawry || online) && completed;
  let key = "cod";
  let label = "دفع عند الاستلام";
  if (prepaidFull) {
    key = "prepaid";
    label = fawry ? "فوري مدفوع بالكامل" : "مدفوع بالكامل على الموقع";
  } else if (fawry && /cancelled|failed|refunded/.test(wooStatus.toLowerCase())) {
    key = "fawry_failed";
    label = "فوري ملغي/فشل";
  } else if (fawry) {
    key = "fawry_attempted";
    label = "فوري حاول الدفع";
  } else if (card) {
    key = "card";
    label = "فيزا / بطاقة";
  } else if (online) {
    key = state === "paid" ? "online_paid" : "online_attempted";
    label = state === "paid" ? "دفع إلكتروني" : "دفع إلكتروني غير مكتمل";
  }
  return { key, label, fawry, card, prepaidFull, state, online };
}

function depositInfo(row: RawRow) {
  const amountRaw = Number(row.depositAmount);
  const amount = Number.isFinite(amountRaw) && amountRaw > 0 ? Math.round(amountRaw * 100) / 100 : 0;
  const approval = String(row.depositApprovalStatus || "none").trim().toLowerCase() || "none";
  const paid = Boolean(row.depositPaid);
  const has = amount > 0 || paid || (approval !== "none" && approval !== "");
  return {
    has,
    amount,
    approval,
    paid,
    approved: paid || approval === "approved",
    rejected: approval === "rejected",
    pending: approval === "pending" || approval === "requested",
  };
}

function matchesPayment(
  payment: ReturnType<typeof paymentInfo>,
  deposit: ReturnType<typeof depositInfo>,
  filter: SalesPaymentFilter,
) {
  if (filter === "all") return true;
  if (filter === "deposit") return deposit.has;
  if (filter === "prepaid") return payment.prepaidFull;
  if (filter === "fawry") return payment.fawry;
  if (filter === "card") return payment.card;
  if (filter === "cod") return payment.key === "cod";
  return true;
}

function refusalReasonOf(row: RawRow, carrierKey: string) {
  if (carrierKey === "temima") return String(row.courierRefusalReason || "").trim() || "غير مسجّل";
  if (carrierKey === "eid" || carrierKey === "momen") return String(row.monaRefusalReason || "").trim() || "غير مسجّل";
  if (carrierKey === "bosta") return "مرتجع للمنشأة";
  return "غير مسجّل";
}

function isTemimaUnmarked(row: RawRow, derived: SalesOutcome) {
  if (derived !== "other") return false;
  const company = String(row.shippingCompany || "").trim();
  if (company !== "sayed_temima" && company !== "temima") return false;
  if (String(row.status || "").trim() === "CANCELLED") return false;
  const courier = String(row.courierOutcome || "").trim();
  const temima = String(row.temimaSupervisorResult || "").trim();
  return !courier && temima !== "collect" && temima !== "return";
}

type GeoMap = Map<number, { governorate: string; area: string; cityId: string; districtId: string }>;

async function loadGeoMap(prisma: NonNullable<ReturnType<typeof getPrismaClient>>, ids: number[]) {
  const map: GeoMap = new Map();
  if (!ids.length) return map;
  const chunkSize = 800;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const slice = ids.slice(i, i + chunkSize);
    const marks = slice.map(() => "?").join(",");
    const answers = await prisma.$queryRawUnsafe<
      Array<{ confirmationId: number; itemKey: string; value: string | null; note: string | null }>
    >(
      `SELECT confirmationId, itemKey, value, note
       FROM CsChecklistAnswer
       WHERE confirmationId IN (${marks})
         AND itemKey IN ('governorate_confirm', 'area_confirm')`,
      ...slice,
    );
    for (const answer of answers) {
      const id = Number(answer.confirmationId);
      const current = map.get(id) || { governorate: "", area: "", cityId: "", districtId: "" };
      if (answer.itemKey === "governorate_confirm") {
        current.governorate = String(answer.value || "").trim();
        current.cityId = parseBostaCityId(answer.note) || current.cityId;
      }
      if (answer.itemKey === "area_confirm") {
        current.area = String(answer.value || "").trim();
        current.districtId = parseBostaDistrictId(answer.note) || current.districtId;
      }
      map.set(id, current);
    }
  }
  return map;
}

function matchesGeo(
  geo: { governorate: string; area: string; cityId: string; districtId: string },
  snap: Record<string, unknown> | null,
  filters: { governorate: string; area: string; cityId: string; districtId: string },
) {
  const gov = geo.governorate || String(snap?.governorate || "").trim();
  const area = geo.area || String(snap?.area || "").trim();
  const cityId = geo.cityId || String(snap?.bostaCityId || "").trim();
  const districtId = geo.districtId || String(snap?.bostaDistrictId || "").trim();

  if (filters.cityId && cityId && cityId !== filters.cityId) return false;
  if (filters.cityId && !cityId && filters.governorate && !namesMatch(gov, filters.governorate)) return false;
  if (!filters.cityId && filters.governorate && !namesMatch(gov, filters.governorate)) return false;

  if (filters.districtId && districtId && districtId !== filters.districtId) return false;
  if (filters.districtId && !districtId && filters.area && !namesMatch(area, filters.area)) return false;
  if (!filters.districtId && filters.area && !namesMatch(area, filters.area)) return false;

  return true;
}

function rowMatchesBostaDelivered(
  row: RawRow,
  trackingSet: Set<string>,
  orderRefSet: Set<string>,
) {
  const tracking = String(row.trackingNumber || "").trim().toUpperCase();
  if (tracking && trackingSet.has(tracking)) return true;
  const orderRef = normalizeOrderRef(row.wooOrderNumber);
  if (orderRef && orderRefSet.has(orderRef)) return true;
  return false;
}

function limitRows<T>(rows: T[], limit: number, unlimited: boolean) {
  return unlimited ? rows : rows.slice(0, limit);
}

function accumulateProducts(
  snap: Record<string, unknown> | null,
  map: Map<string, { name: string; sku: string; quantity: number; value: number }>,
) {
  const items = Array.isArray(snap?.items) ? snap!.items : [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as { name?: unknown; sku?: unknown; quantity?: unknown; total?: unknown; price?: unknown };
    const name = String(item.name || "").trim() || "—";
    const sku = String(item.sku || "").trim();
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    let lineValue = Number(item.total);
    if (!Number.isFinite(lineValue)) {
      const price = Number(item.price);
      lineValue = Number.isFinite(price) ? price * qty : 0;
    }
    const productKey = `${placeKey(name)}::${sku.toLowerCase()}`;
    const productAgg = map.get(productKey) || { name, sku, quantity: 0, value: 0 };
    productAgg.quantity += qty;
    productAgg.value += Number.isFinite(lineValue) ? lineValue : 0;
    map.set(productKey, productAgg);
  }
}

async function buildMotionPanels(
  deliveredProducts: Map<string, { name: string; sku: string; quantity: number; value: number }>,
  unlimited: boolean,
): Promise<{
  motion: ProductMotionRow[];
  stagnant: ProductMotionRow[];
  leastSold: ProductMotionRow[];
  stockNote: string;
}> {
  let stockNote = "";
  let catalog: Awaited<ReturnType<typeof getReorderProducts>>["products"] = [];
  try {
    const loaded = await getReorderProducts();
    catalog = loaded.products;
  } catch (error) {
    stockNote = error instanceof Error ? error.message : "تعذر تحميل مخزون Woo.";
    const fallback = [...deliveredProducts.values()]
      .map((row) => ({
        name: row.name,
        sku: row.sku,
        stockQuantity: 0,
        soldInPeriod: row.quantity,
        value: Math.round(row.value * 100) / 100,
        turnover: row.quantity,
        isStagnant: false,
      }))
      .sort((a, b) => b.soldInPeriod - a.soldInPeriod || b.value - a.value);
    return {
      motion: limitRows(fallback, MOTION_LIMIT, unlimited),
      stagnant: [],
      leastSold: [],
      stockNote,
    };
  }

  const soldBySku = new Map<string, { quantity: number; value: number; name: string }>();
  const soldByName = new Map<string, { quantity: number; value: number; name: string; sku: string }>();
  for (const row of deliveredProducts.values()) {
    if (row.sku) {
      const key = row.sku.toLowerCase();
      const prev = soldBySku.get(key) || { quantity: 0, value: 0, name: row.name };
      prev.quantity += row.quantity;
      prev.value += row.value;
      soldBySku.set(key, prev);
    }
    const nameKey = placeKey(row.name);
    if (nameKey) {
      const prev = soldByName.get(nameKey) || { quantity: 0, value: 0, name: row.name, sku: row.sku };
      prev.quantity += row.quantity;
      prev.value += row.value;
      if (!prev.sku && row.sku) prev.sku = row.sku;
      soldByName.set(nameKey, prev);
    }
  }

  const motion: ProductMotionRow[] = [];
  for (const product of catalog) {
    const stock = Math.max(0, Number(product.stockQuantity) || 0);
    if (stock <= 0 && !soldBySku.has(product.sku.toLowerCase()) && !soldByName.has(placeKey(product.name))) {
      continue;
    }
    const bySku = product.sku ? soldBySku.get(product.sku.toLowerCase()) : undefined;
    const byName = soldByName.get(placeKey(product.name));
    const sold = bySku || byName;
    const soldQty = sold?.quantity || 0;
    const value = sold?.value || 0;
    const turnover = Math.round((soldQty / Math.max(stock, 1)) * 1000) / 1000;
    const isStagnant = stock > 0 && (soldQty === 0 || turnover < STAGNANT_TURNOVER);
    if (stock <= 0 && soldQty <= 0) continue;
    motion.push({
      name: product.name,
      sku: product.sku || "",
      stockQuantity: stock,
      soldInPeriod: soldQty,
      value: Math.round(value * 100) / 100,
      turnover,
      isStagnant,
    });
  }

  // Include delivered snapshot products that did not match Woo catalog.
  for (const row of deliveredProducts.values()) {
    const matched =
      (row.sku && motion.some((m) => m.sku && m.sku.toLowerCase() === row.sku.toLowerCase())) ||
      motion.some((m) => namesMatch(m.name, row.name));
    if (matched) continue;
    motion.push({
      name: row.name,
      sku: row.sku,
      stockQuantity: 0,
      soldInPeriod: row.quantity,
      value: Math.round(row.value * 100) / 100,
      turnover: row.quantity,
      isStagnant: false,
    });
  }

  const sortedMotion = [...motion].sort(
    (a, b) => b.soldInPeriod - a.soldInPeriod || b.value - a.value || a.name.localeCompare(b.name, "ar"),
  );
  const stagnant = limitRows(
    motion
      .filter((row) => row.isStagnant)
      .sort((a, b) => b.stockQuantity - a.stockQuantity || a.soldInPeriod - b.soldInPeriod),
    MOTION_LIMIT,
    unlimited,
  );
  const leastSold = limitRows(
    motion
      .filter((row) => row.stockQuantity > 0)
      .sort((a, b) => a.soldInPeriod - b.soldInPeriod || b.stockQuantity - a.stockQuantity),
    MOTION_LIMIT,
    unlimited,
  );

  return {
    motion: limitRows(sortedMotion, MOTION_LIMIT, unlimited),
    stagnant,
    leastSold,
    stockNote,
  };
}

export async function getCustomerSalesAnalytics(
  input: CustomerSalesAnalyticsInput = {},
): Promise<CustomerSalesAnalyticsResult | { ok: false; message: string }> {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();

  const dateFrom = isYmd(input.dateFrom) ? input.dateFrom : cairoTodayYmd();
  let dateTo = isYmd(input.dateTo) ? input.dateTo : dateFrom;
  if (dateTo < dateFrom) dateTo = dateFrom;
  const singleDay = dateFrom === dateTo;

  const outcome = parseOutcome(input.outcome);
  const valueBucket = parseValueBucket(input.valueBucket);
  const governorate = String(input.governorate || "").trim();
  const area = String(input.area || "").trim();
  const cityId = String(input.cityId || "").trim();
  const districtId = String(input.districtId || "").trim();
  const carrier = parseCarrier(input.carrier);
  const payment = parsePayment(input.payment);

  const daySpan =
    (Date.parse(`${dateTo}T12:00:00+02:00`) - Date.parse(`${dateFrom}T12:00:00+02:00`)) / (24 * 3600 * 1000) + 1;
  let warning =
    daySpan > 366
      ? "المدى أكبر من سنة — التجميع شغال بالشهر؛ لو النتائج ناقصة ضيّقي الفترة."
      : daySpan > 120
        ? "مدى طويل: التجميع بالشهر عشان الأداء."
        : "";

  const localOnly = String(input.part || "").trim().toLowerCase() === "local";
  const monthRowsPromise = (async () => {
    const chunks: RawRow[][] = [];
    for (const monthStart of listMonthStarts(dateFrom, dateTo)) {
      const { start, end } = monthRangeClip(monthStart, dateFrom, dateTo);
      const fromBounds = cairoYmdBounds(start);
      const toBounds = cairoYmdBounds(end);
      if (!fromBounds || !toBounds) continue;
      const rows = await prisma.$queryRawUnsafe<RawRow[]>(
        `SELECT
            ${ANALYTICS_COLUMNS}
          FROM CsOrderConfirmation c
          WHERE c.createdAt >= ?
            AND c.createdAt < ?
          ORDER BY c.createdAt DESC, c.id DESC
          LIMIT ${CHUNK_ROW_CAP}`,
        fromBounds.start,
        toBounds.endExclusive,
      );
      chunks.push(rows);
    }
    return chunks;
  })();
  void monthRowsPromise.catch(() => undefined);
  let bostaPlatform: BostaDashboardAnalytics | null = null;
  let bostaPlatformError = "";
  let bostaNote = "";
  let bostaMatchStatus: BostaMatchStatus = "pending";
  const bostaTrackingSet = new Set<string>();
  const bostaOrderRefSet = new Set<string>();
  const laterBostaTrackingSet = new Set<string>();
  const laterBostaOrderRefSet = new Set<string>();
  const addDeliveredRows = (
    rows: Array<{ trackingNumber?: string; businessReference?: string }>,
    trackingSet: Set<string>,
    orderRefSet: Set<string>,
  ) => {
    for (const row of rows) {
      const tracking = String(row.trackingNumber || "").trim().toUpperCase();
      if (tracking) trackingSet.add(tracking);
      const ref = normalizeOrderRef(row.businessReference);
      if (ref) orderRefSet.add(ref);
    }
  };
  if (localOnly) {
    bostaNote = "جاري مطابقة شحنات بوسطة. الأرقام الحالية من إشارات CS المحلية فقط، ولسه مش النتيجة النهائية.";
  } else {
    const laterTo = dateTo < cairoTodayYmd() ? cairoTodayYmd() : dateTo;
    const [bostaListed, bostaPlatformResult, laterListed] = await Promise.all([
      listBostaDeliveredDeliveries({ from: dateFrom, to: dateTo }),
      fetchBostaDashboardAnalytics({ from: dateFrom, to: dateTo }),
      laterTo !== dateTo ? listBostaDeliveredDeliveries({ from: dateFrom, to: laterTo }) : Promise.resolve(null),
    ]);
    bostaPlatform = bostaPlatformResult.ok ? bostaPlatformResult.data : null;
    bostaPlatformError = bostaPlatformResult.ok ? "" : bostaPlatformResult.message;
    if (!bostaListed.ok) {
      bostaMatchStatus = "failed";
      bostaNote = `بوسطة: ${bostaListed.message} — التحليل كمّل بالإشارات المحلية فقط.`;
      if (laterListed?.ok) addDeliveredRows(laterListed.rows, laterBostaTrackingSet, laterBostaOrderRefSet);
    } else {
      addDeliveredRows(bostaListed.rows, bostaTrackingSet, bostaOrderRefSet);
      addDeliveredRows(bostaListed.rows, laterBostaTrackingSet, laterBostaOrderRefSet);
      if (laterListed?.ok) addDeliveredRows(laterListed.rows, laterBostaTrackingSet, laterBostaOrderRefSet);
      if (bostaListed.incomplete) {
        bostaMatchStatus = "failed";
        bostaNote = `بوسطة: ${bostaListed.message || "تصفح الشحنات المسلَّمة لم يكتمل."} — المطابقة جزئية من ${bostaListed.rows.length} شحنة، ومش نتيجة نهائية. جداول CS تعتمد تاريخ إنشاء الأوردر داخل الفترة فقط.`;
      } else if (bostaListed.rows.length) {
        bostaMatchStatus = "complete";
        bostaNote = `مطابقة بوسطة حدّثت حالة التسليم لأوردرات الفترة فقط، من ${bostaListed.rows.length} شحنة مُسلَّمة خلال الفترة. أوردرات تاريخ إنشائها برة الفلتر مش داخلة جداول CS.`;
      } else {
        bostaMatchStatus = "complete";
        bostaNote = "مفيش شحنات بوسطة بحالة تسليم خلال الفترة من المنصة. جداول CS تعتمد تاريخ إنشاء الأوردر داخل الفترة.";
      }
    }
  }

  const byOutcomeMap = new Map<SalesOutcome, { count: number; value: number }>();
  const byAreaMap = new Map<
    string,
    { governorate: string; area: string; count: number; value: number; cancelled: number; refused: number }
  >();
  const byProductMap = new Map<string, { name: string; sku: string; quantity: number; value: number }>();
  const deliveredProductMap = new Map<string, { name: string; sku: string; quantity: number; value: number }>();
  const sample: CustomerSalesAnalyticsResult["sample"] = [];
  const seenIds = new Set<number>();

  let orderCount = 0;
  let totalValue = 0;
  let truncated = false;
  let bostaDeliveredMatched = 0;
  let deliveredPieces = 0;
  let deliveredRevenue = 0;

  const carrierMap = new Map<
    string,
    {
      key: string;
      label: string;
      shipped: number;
      delivered: number;
      refused: number;
      cancelled: number;
      returned: number;
      exchanged: number;
      value: number;
    }
  >();
  const funnelMap = new Map<string, CarrierFunnel & { key: string; label: string }>();
  const returnAreaMap = new Map<
    string,
    { governorate: string; area: string; count: number; refused: number; returned: number }
  >();
  const reasonMap = new Map<string, { carrier: string; reason: string; count: number }>();
  const returnProductMap = new Map<string, { name: string; sku: string; refused: number; returned: number; sold: number }>();
  const paymentMap = new Map<
    string,
    { key: string; label: string; count: number; value: number; refused: number; cancelled: number }
  >();
  const payGovMap = new Map<
    string,
    { governorate: string; count: number; cod: number; fawry: number; prepaid: number; deposit: number; card: number }
  >();
  const depositCompare = {
    withDeposit: { count: 0, refused: 0 },
    withoutDeposit: { count: 0, refused: 0 },
  };
  const paymentCompare = {
    cod: { count: 0, refused: 0 },
    prepaid: { count: 0, refused: 0 },
  };
  let temimaUnmarkedCount = 0;
  let prepaidFullCount = 0;
  let prepaidFullValue = 0;
  let fawryPaidCount = 0;
  let fawryAttemptedCount = 0;
  let fawryFailedCount = 0;
  let cardCount = 0;
  let cardValue = 0;
  let depositOrderCount = 0;
  let depositApprovedCount = 0;
  let depositRejectedCount = 0;
  let depositPendingCount = 0;
  let depositTotal = 0;
  let depositRemaining = 0;
  let fawryAttemptedBad = 0;

  const processRows = async (rows: RawRow[]) => {
    const geo = await loadGeoMap(
      prisma,
      rows.map((row) => Number(row.id)),
    );

    for (const row of rows) {
      const id = Number(row.id);
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const snap = snapshotOf(row.customerSnapshot);
      const matchedBosta = rowMatchesBostaDelivered(row, bostaTrackingSet, bostaOrderRefSet);
      const derived = deriveOutcome(row, matchedBosta);
      if (matchedBosta && derived === "delivered") bostaDeliveredMatched += 1;
      const amount = moneyOf(snap);
      if (!inValueBucket(amount, valueBucket)) continue;

      const place = geo.get(id) || { governorate: "", area: "", cityId: "", districtId: "" };
      if (!matchesGeo(place, snap, { governorate, area, cityId, districtId })) continue;
      if (!matchesCarrier(row.shippingCompany, carrier)) continue;
      const pay = paymentInfo(snap);
      const deposit = depositInfo(row);
      if (!matchesPayment(pay, deposit, payment)) continue;

      const govLabel = place.governorate || String(snap?.governorate || "").trim() || "—";
      const areaLabel = place.area || String(snap?.area || "").trim() || "—";
      const carrierInfo = carrierOf(row.shippingCompany);
      const laterBostaDelivered = rowMatchesBostaDelivered(row, laterBostaTrackingSet, laterBostaOrderRefSet);
      const funnelAgg = funnelMap.get(carrierInfo.key) || { key: carrierInfo.key, label: carrierInfo.label, ...emptyFunnel() };
      applyFunnel(funnelAgg, row, carrierInfo.key, temimaSheetIds, laterBostaDelivered);
      funnelMap.set(carrierInfo.key, funnelAgg);
      if (carrierInfo.key === "eid" || carrierInfo.key === "momen") {
        const couriersFunnel = funnelMap.get("couriers") || { key: "couriers", label: "المناديب", ...emptyFunnel() };
        applyFunnel(couriersFunnel, row, carrierInfo.key, temimaSheetIds, laterBostaDelivered);
        funnelMap.set("couriers", couriersFunnel);
      }

      if (outcome !== "all" && derived !== outcome) continue;

      orderCount += 1;
      totalValue += amount;

      const carrierAgg = carrierMap.get(carrierInfo.key) || {
        key: carrierInfo.key,
        label: carrierInfo.label,
        shipped: 0,
        delivered: 0,
        refused: 0,
        cancelled: 0,
        returned: 0,
        exchanged: 0,
        value: 0,
      };
      carrierAgg.shipped += 1;
      carrierAgg.value += amount;
      if (derived === "delivered") carrierAgg.delivered += 1;
      if (derived === "refused") carrierAgg.refused += 1;
      if (derived === "cancelled") carrierAgg.cancelled += 1;
      if (derived === "return") carrierAgg.returned += 1;
      if (derived === "exchange") carrierAgg.exchanged += 1;
      carrierMap.set(carrierInfo.key, carrierAgg);
      if (carrierInfo.key === "eid" || carrierInfo.key === "momen") {
        const couriers = carrierMap.get("couriers") || {
          key: "couriers",
          label: "المناديب",
          shipped: 0,
          delivered: 0,
          refused: 0,
          cancelled: 0,
          returned: 0,
          exchanged: 0,
          value: 0,
        };
        couriers.shipped += 1;
        couriers.value += amount;
        if (derived === "delivered") couriers.delivered += 1;
        if (derived === "refused") couriers.refused += 1;
        if (derived === "cancelled") couriers.cancelled += 1;
        if (derived === "return") couriers.returned += 1;
        if (derived === "exchange") couriers.exchanged += 1;
        carrierMap.set("couriers", couriers);
      }

      const returnAreaKey = `${placeKey(govLabel)}::${placeKey(areaLabel)}`;
      const returnArea = returnAreaMap.get(returnAreaKey) || {
        governorate: govLabel,
        area: areaLabel,
        count: 0,
        refused: 0,
        returned: 0,
      };
      returnArea.count += 1;
      if (derived === "refused") returnArea.refused += 1;
      if (derived === "return") returnArea.returned += 1;
      returnAreaMap.set(returnAreaKey, returnArea);

      if (derived === "refused") {
        const reason = refusalReasonOf(row, carrierInfo.key);
        const reasonKey = `${carrierInfo.key}::${reason}`;
        const reasonAgg = reasonMap.get(reasonKey) || { carrier: carrierInfo.label, reason, count: 0 };
        reasonAgg.count += 1;
        reasonMap.set(reasonKey, reasonAgg);
      }
      if (isTemimaUnmarked(row, derived)) temimaUnmarkedCount += 1;

      const items = Array.isArray(snap?.items) ? snap.items : [];
      for (const raw of items) {
        if (!raw || typeof raw !== "object") continue;
        const item = raw as { name?: unknown; sku?: unknown; quantity?: unknown };
        const name = String(item.name || "").trim() || "—";
        const sku = String(item.sku || "").trim();
        const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
        const productKey = `${placeKey(name)}::${sku.toLowerCase()}`;
        const productAgg = returnProductMap.get(productKey) || { name, sku, refused: 0, returned: 0, sold: 0 };
        productAgg.sold += qty;
        if (derived === "refused") productAgg.refused += qty;
        if (derived === "return") productAgg.returned += qty;
        returnProductMap.set(productKey, productAgg);
      }

      if (deposit.approved) {
        depositCompare.withDeposit.count += 1;
        if (derived === "refused") depositCompare.withDeposit.refused += 1;
      } else {
        depositCompare.withoutDeposit.count += 1;
        if (derived === "refused") depositCompare.withoutDeposit.refused += 1;
      }
      if (pay.key === "cod") {
        paymentCompare.cod.count += 1;
        if (derived === "refused") paymentCompare.cod.refused += 1;
      }
      if (pay.prepaidFull) {
        paymentCompare.prepaid.count += 1;
        if (derived === "refused") paymentCompare.prepaid.refused += 1;
        prepaidFullCount += 1;
        prepaidFullValue += amount;
      }
      if (pay.fawry && pay.prepaidFull) fawryPaidCount += 1;
      if (pay.key === "fawry_attempted") {
        fawryAttemptedCount += 1;
        if (derived === "cancelled" || derived === "refused") fawryAttemptedBad += 1;
      }
      if (pay.key === "fawry_failed") fawryFailedCount += 1;
      if (pay.card) {
        cardCount += 1;
        cardValue += amount;
      }
      if (deposit.has) {
        depositOrderCount += 1;
        depositTotal += deposit.amount;
        depositRemaining += Math.max(0, amount - deposit.amount);
        if (deposit.approved) depositApprovedCount += 1;
        else if (deposit.rejected) depositRejectedCount += 1;
        else if (deposit.pending) depositPendingCount += 1;
      }

      const payAgg = paymentMap.get(pay.key) || {
        key: pay.key,
        label: pay.label,
        count: 0,
        value: 0,
        refused: 0,
        cancelled: 0,
      };
      payAgg.count += 1;
      payAgg.value += amount;
      if (derived === "refused") payAgg.refused += 1;
      if (derived === "cancelled") payAgg.cancelled += 1;
      paymentMap.set(pay.key, payAgg);

      const govPay = payGovMap.get(placeKey(govLabel) || govLabel) || {
        governorate: govLabel,
        count: 0,
        cod: 0,
        fawry: 0,
        prepaid: 0,
        deposit: 0,
        card: 0,
      };
      govPay.count += 1;
      if (pay.key === "cod") govPay.cod += 1;
      if (pay.fawry) govPay.fawry += 1;
      if (pay.prepaidFull) govPay.prepaid += 1;
      if (deposit.has) govPay.deposit += 1;
      if (pay.card) govPay.card += 1;
      payGovMap.set(placeKey(govLabel) || govLabel, govPay);

      const outcomeAgg = byOutcomeMap.get(derived) || { count: 0, value: 0 };
      outcomeAgg.count += 1;
      outcomeAgg.value += amount;
      byOutcomeMap.set(derived, outcomeAgg);

      const areaKey = `${placeKey(govLabel)}::${placeKey(areaLabel)}`;
      const areaAgg = byAreaMap.get(areaKey) || {
        governorate: govLabel,
        area: areaLabel,
        count: 0,
        value: 0,
        cancelled: 0,
        refused: 0,
      };
      areaAgg.count += 1;
      areaAgg.value += amount;
      if (derived === "cancelled") areaAgg.cancelled += 1;
      if (derived === "refused") areaAgg.refused += 1;
      byAreaMap.set(areaKey, areaAgg);

      accumulateProducts(snap, byProductMap);
      if (derived === "delivered") {
        deliveredRevenue += amount;
        accumulateProducts(snap, deliveredProductMap);
      }

      if (singleDay || sample.length < SAMPLE_LIMIT) {
        const createdAt = isoOrNull(snap?.dateCreated) || isoOrNull(row.createdAt) || null;
        sample.push({
          confirmationId: id,
          wooOrderNumber: String(row.wooOrderNumber || ""),
          customerName: String(snap?.customerName || "").trim() || "—",
          phone: String(snap?.phone || "").trim() === "null" ? "" : String(snap?.phone || "").trim(),
          governorate: govLabel,
          area: areaLabel,
          outcome: derived,
          outcomeLabel: OUTCOME_LABEL[derived],
          amount,
          createdAt,
        });
      }
    }
  };

  const monthChunks = await monthRowsPromise;
  const temimaSheetIds = await loadTemimaSheetIds(
    prisma,
    monthChunks.flatMap((rows) => rows.map((row) => Number(row.id)).filter((id) => id > 0)),
  );
  for (const rows of monthChunks) {
    if (rows.length >= CHUNK_ROW_CAP) truncated = true;
    await processRows(rows);
  }

  for (const row of deliveredProductMap.values()) {
    deliveredPieces += row.quantity;
  }

  const adSpend = await sumAdSpendOverlapping(dateFrom, dateTo);
  const costPerPiece =
    deliveredPieces > 0 ? Math.round((adSpend.total / deliveredPieces) * 100) / 100 : null;
  const spendToSalesPct =
    deliveredRevenue > 0 ? Math.round((adSpend.total / deliveredRevenue) * 1000) / 10 : null;

  const motionPanels = await buildMotionPanels(deliveredProductMap, singleDay);
  if (motionPanels.stockNote) {
    warning = [warning, motionPanels.stockNote].filter(Boolean).join(" ");
  }

  const byOutcome = (Object.keys(OUTCOME_LABEL) as SalesOutcome[])
    .map((key) => {
      const agg = byOutcomeMap.get(key) || { count: 0, value: 0 };
      return {
        outcome: key,
        label: OUTCOME_LABEL[key],
        count: agg.count,
        value: Math.round(agg.value * 100) / 100,
      };
    })
    .filter((row) => row.count > 0);

  const byArea = [...byAreaMap.values()]
    .map((row) => ({
      ...row,
      value: Math.round(row.value * 100) / 100,
      cancelRate: row.count ? Math.round((row.cancelled / row.count) * 1000) / 10 : 0,
      refuseRate: row.count ? Math.round((row.refused / row.count) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count || b.value - a.value);
  const byAreaLimited = limitRows(byArea, TOP_AREAS, singleDay);

  const byProduct = limitRows(
    [...byProductMap.values()]
      .map((row) => ({ ...row, value: Math.round(row.value * 100) / 100 }))
      .sort((a, b) => b.quantity - a.quantity || b.value - a.value),
    TOP_PRODUCTS,
    singleDay,
  );

  return {
    ok: true,
    dateFrom,
    dateTo,
    outcome,
    valueBucket,
    governorate,
    area,
    cityId,
    districtId,
    carrier,
    payment,
    truncated,
    warning,
    bostaNote,
    bostaDeliveredMatched,
    bostaMatchStatus,
    bostaPlatform,
    bostaPlatformError,
    kpis: {
      orderCount,
      totalValue: Math.round(totalValue * 100) / 100,
      averageValue: orderCount ? Math.round((totalValue / orderCount) * 100) / 100 : 0,
    },
    adSpend: {
      total: adSpend.total,
      soldPieces: deliveredPieces,
      deliveredRevenue: Math.round(deliveredRevenue * 100) / 100,
      costPerPiece,
      spendToSalesPct,
      entries: adSpend.entries,
    },
    byOutcome,
    byArea: byAreaLimited,
    byProduct,
    leastSold: motionPanels.leastSold,
    stagnant: motionPanels.stagnant,
    motion: motionPanels.motion,
    sample,
    returns: buildReturnsBlock({
      orderCount,
      totalValue,
      byOutcomeMap,
      carrierMap,
      funnelMap,
      returnAreaMap,
      reasonMap,
      returnProductMap,
      depositCompare,
      paymentCompare,
      temimaUnmarkedCount,
      bostaPlatform,
      unlimited: singleDay,
    }),
    payments: {
      prepaidFullCount,
      prepaidFullValue: moneyRound(prepaidFullValue),
      fawryPaidCount,
      fawryAttemptedCount,
      fawryFailedCount,
      cardCount,
      cardValue: moneyRound(cardValue),
      cardNote:
        cardCount > 0
          ? ""
          : "الموقع الحالي بينشئ دفع عند الاستلام أو فوري. مفيش أوردرات فيزا/بطاقة في الفترة دي.",
      depositOrderCount,
      depositApprovedCount,
      depositRejectedCount,
      depositPendingCount,
      depositTotal: moneyRound(depositTotal),
      depositRemaining: moneyRound(depositRemaining),
      byMethod: [...paymentMap.values()]
        .map((row) => ({
          ...row,
          value: moneyRound(row.value),
          average: row.count ? moneyRound(row.value / row.count) : 0,
          countRate: pct(row.count, orderCount),
          valueRate: pct(row.value, totalValue),
          refuseRate: pct(row.refused, row.count),
        }))
        .sort((a, b) => b.count - a.count),
      byGovernorate: limitRows(
        [...payGovMap.values()].sort((a, b) => b.count - a.count),
        TOP_AREAS,
        singleDay,
      ),
    },
    recommendations: buildRecommendations({
      orderCount,
      returnAreaMap,
      reasonMap,
      returnProductMap,
      carrierMap,
      depositCompare,
      paymentCompare,
      fawryAttemptedCount,
      fawryAttemptedBad,
      bostaPlatform,
    }),
  };
}

function outcomeCount(map: Map<SalesOutcome, { count: number; value: number }>, key: SalesOutcome) {
  return map.get(key) || { count: 0, value: 0 };
}

function buildReturnsBlock(input: {
  orderCount: number;
  totalValue: number;
  byOutcomeMap: Map<SalesOutcome, { count: number; value: number }>;
  carrierMap: Map<
    string,
    {
      key: string;
      label: string;
      shipped: number;
      delivered: number;
      refused: number;
      cancelled: number;
      returned: number;
      exchanged: number;
      value: number;
    }
  >;
  funnelMap: Map<string, CarrierFunnel & { key: string; label: string }>;
  returnAreaMap: Map<string, { governorate: string; area: string; count: number; refused: number; returned: number }>;
  reasonMap: Map<string, { carrier: string; reason: string; count: number }>;
  returnProductMap: Map<string, { name: string; sku: string; refused: number; returned: number; sold: number }>;
  depositCompare: { withDeposit: { count: number; refused: number }; withoutDeposit: { count: number; refused: number } };
  paymentCompare: { cod: { count: number; refused: number }; prepaid: { count: number; refused: number } };
  temimaUnmarkedCount: number;
  bostaPlatform: BostaDashboardAnalytics | null;
  unlimited: boolean;
}): CustomerSalesAnalyticsResult["returns"] {
  const delivered = outcomeCount(input.byOutcomeMap, "delivered");
  const refused = outcomeCount(input.byOutcomeMap, "refused");
  const cancelled = outcomeCount(input.byOutcomeMap, "cancelled");
  const returned = outcomeCount(input.byOutcomeMap, "return");
  const exchanged = outcomeCount(input.byOutcomeMap, "exchange");
  const reasonTotalByCarrier = new Map<string, number>();
  for (const row of input.reasonMap.values()) {
    reasonTotalByCarrier.set(row.carrier, (reasonTotalByCarrier.get(row.carrier) || 0) + row.count);
  }
  const bostaReasons = (input.bostaPlatform?.reasons || []).map((row) => ({
    carrier: "بوسطة",
    reason: row.label,
    count: row.count,
    pct: row.pct,
  }));
  const localReasons = [...input.reasonMap.values()]
    .filter((row) => row.carrier !== "بوسطة")
    .map((row) => ({
      ...row,
      pct: pct(row.count, reasonTotalByCarrier.get(row.carrier) || 0),
    }));
  return {
    deliveredCount: delivered.count,
    deliveredRate: pct(delivered.count, input.orderCount),
    refusedCount: refused.count,
    refusedValue: moneyRound(refused.value),
    refusedCountRate: pct(refused.count, input.orderCount),
    refusedValueRate: pct(refused.value, input.totalValue),
    cancelledCount: cancelled.count,
    cancelledValue: moneyRound(cancelled.value),
    cancelledCountRate: pct(cancelled.count, input.orderCount),
    returnCount: returned.count,
    returnValue: moneyRound(returned.value),
    returnCountRate: pct(returned.count, input.orderCount),
    exchangeCount: exchanged.count,
    exchangeValue: moneyRound(exchanged.value),
    exchangeCountRate: pct(exchanged.count, input.orderCount),
    temimaUnmarkedCount: input.temimaUnmarkedCount,
    byCarrier: [...new Set([...input.carrierMap.keys(), ...input.funnelMap.keys()])]
      .map((key) => {
        const row = input.carrierMap.get(key) || {
          key,
          label: input.funnelMap.get(key)?.label || key,
          shipped: 0,
          delivered: 0,
          refused: 0,
          cancelled: 0,
          returned: 0,
          exchanged: 0,
          value: 0,
        };
        const funnel = input.funnelMap.get(key) || emptyFunnel();
        return {
          ...row,
          value: moneyRound(row.value),
          refuseRate: pct(row.refused, row.shipped),
          marked: funnel.marked,
          confirmed: funnel.confirmed,
          invoiced: funnel.invoiced,
          handed: funnel.handed,
          notLeft: funnel.marked - funnel.handed,
          succeeded: funnel.succeeded,
          shippingOther: funnel.shippingOther,
          shippingGap: funnel.handed - funnel.succeeded - funnel.shippingOther,
          statusBreakdown: [...funnel.statusBreakdown.entries()]
            .map(([label, count]) => ({ label, count }))
            .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ar")),
        };
      })
      .sort((a, b) => b.marked - a.marked || b.shipped - a.shipped),
    byArea: limitRows(
      [...input.returnAreaMap.values()]
        .map((row) => ({
          ...row,
          refuseRate: pct(row.refused, row.count),
          returnRate: pct(row.returned, row.count),
        }))
        .sort((a, b) => b.refuseRate - a.refuseRate || b.refused - a.refused),
      TOP_AREAS,
      input.unlimited,
    ),
    byReason: [...bostaReasons, ...localReasons].sort((a, b) => b.count - a.count),
    byProduct: limitRows(
      [...input.returnProductMap.values()]
        .filter((row) => row.refused > 0 || row.returned > 0)
        .map((row) => ({
          ...row,
          refuseRate: pct(row.refused, row.sold),
        }))
        .sort((a, b) => b.refused + b.returned - (a.refused + a.returned) || b.refuseRate - a.refuseRate),
      TOP_PRODUCTS,
      input.unlimited,
    ),
    depositCompare: {
      withDeposit: {
        ...input.depositCompare.withDeposit,
        refuseRate: pct(input.depositCompare.withDeposit.refused, input.depositCompare.withDeposit.count),
      },
      withoutDeposit: {
        ...input.depositCompare.withoutDeposit,
        refuseRate: pct(input.depositCompare.withoutDeposit.refused, input.depositCompare.withoutDeposit.count),
      },
    },
    paymentCompare: {
      cod: {
        ...input.paymentCompare.cod,
        refuseRate: pct(input.paymentCompare.cod.refused, input.paymentCompare.cod.count),
      },
      prepaid: {
        ...input.paymentCompare.prepaid,
        refuseRate: pct(input.paymentCompare.prepaid.refused, input.paymentCompare.prepaid.count),
      },
    },
  };
}

function buildRecommendations(input: {
  orderCount: number;
  returnAreaMap: Map<string, { governorate: string; area: string; count: number; refused: number; returned: number }>;
  reasonMap: Map<string, { carrier: string; reason: string; count: number }>;
  returnProductMap: Map<string, { name: string; sku: string; refused: number; returned: number; sold: number }>;
  carrierMap: Map<string, { key: string; label: string; shipped: number; refused: number }>;
  depositCompare: { withDeposit: { count: number; refused: number }; withoutDeposit: { count: number; refused: number } };
  paymentCompare: { cod: { count: number; refused: number }; prepaid: { count: number; refused: number } };
  fawryAttemptedCount: number;
  fawryAttemptedBad: number;
  bostaPlatform: BostaDashboardAnalytics | null;
}) {
  const notes: string[] = [];
  const areas = [...input.returnAreaMap.values()]
    .filter((row) => row.count >= 3 && row.refused > 0)
    .sort((a, b) => pct(b.refused, b.count) - pct(a.refused, a.count) || b.refused - a.refused)
    .slice(0, 5);
  for (const row of areas) {
    notes.push(
      `منطقة ${row.governorate} / ${row.area}: رفض ${row.refused} من ${row.count} أوردر (${pct(row.refused, row.count)}%). راجعي التأكيد والعنوان قبل الشحن.`,
    );
  }
  const reasons = [
    ...(input.bostaPlatform?.reasons || []).map((row) => ({ label: `بوسطة · ${row.label}`, count: row.count })),
    ...[...input.reasonMap.values()]
      .filter((row) => row.carrier !== "بوسطة")
      .map((row) => ({ label: `${row.carrier} · ${row.reason}`, count: row.count })),
  ]
    .sort((a, b) => b.count - a.count)
    .slice(0, 2);
  for (const row of reasons) {
    notes.push(`سبب الارتجاع «${row.label}» اتسجل ${row.count} مرة. عالجي السبب ده أولًا.`);
  }
  const refusedTotal = [...input.returnProductMap.values()].reduce((sum, row) => sum + row.refused, 0);
  const soldTotal = [...input.returnProductMap.values()].reduce((sum, row) => sum + row.sold, 0);
  const avgRefuse = pct(refusedTotal, soldTotal);
  const hotProducts = [...input.returnProductMap.values()]
    .filter((row) => row.sold >= 3 && pct(row.refused, row.sold) > avgRefuse && row.refused > 0)
    .sort((a, b) => pct(b.refused, b.sold) - pct(a.refused, a.sold))
    .slice(0, 3);
  for (const row of hotProducts) {
    notes.push(
      `منتج ${row.name}: رفض ${row.refused} من ${row.sold} قطعة (${pct(row.refused, row.sold)}%) أعلى من متوسط الفترة ${avgRefuse}%.`,
    );
  }
  const depositRate = pct(input.depositCompare.withDeposit.refused, input.depositCompare.withDeposit.count);
  const noDepositRate = pct(input.depositCompare.withoutDeposit.refused, input.depositCompare.withoutDeposit.count);
  if (input.depositCompare.withDeposit.count && input.depositCompare.withoutDeposit.count) {
    notes.push(
      `رفض أوردرات الديبوزت المعتمد ${depositRate}% مقابل ${noDepositRate}% من غير ديبوزت. ${
        depositRate < noDepositRate ? "الديبوزت بيقلل الرفض في الفترة دي." : "الديبوزت لوحده مش كفاية لتقليل الرفض."
      }`,
    );
  }
  const codRate = pct(input.paymentCompare.cod.refused, input.paymentCompare.cod.count);
  const prepaidRate = pct(input.paymentCompare.prepaid.refused, input.paymentCompare.prepaid.count);
  if (input.paymentCompare.cod.count || input.paymentCompare.prepaid.count) {
    notes.push(
      `رفض الدفع عند الاستلام ${codRate}% والمدفوع بالكامل على الموقع ${prepaidRate}%. ${
        prepaidRate < codRate ? "الدفع المسبق أقل رفضًا من التحصيل عند الباب." : "الدفع المسبق مش أقل رفضًا في الفترة دي."
      }`,
    );
  }
  const carriers = [...input.carrierMap.values()].filter((row) => row.key !== "couriers" && row.shipped > 0);
  const avgCarrier = pct(
    carriers.reduce((sum, row) => sum + row.refused, 0),
    carriers.reduce((sum, row) => sum + row.shipped, 0),
  );
  for (const row of carriers.filter((item) => pct(item.refused, item.shipped) > avgCarrier && item.refused > 0)) {
    notes.push(
      `شركة ${row.label}: نسبة الرفض ${pct(row.refused, row.shipped)}% أعلى من متوسط الشركات ${avgCarrier}%.`,
    );
  }
  if (input.fawryAttemptedCount) {
    notes.push(
      `فوري حاول الدفع: ${input.fawryAttemptedCount} أوردر، منهم ${input.fawryAttemptedBad} اتحولوا لإلغاء أو رفض. تابعي الدفع قبل الشحن.`,
    );
  }
  return notes;
}
