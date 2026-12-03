import "server-only";

import { ensureCsTables } from "@/lib/cs/agents";
import { parseBostaCityId, parseBostaDistrictId } from "@/lib/cs/bosta-place-ids";
import { cairoTodayYmd, cairoYmdBounds } from "@/lib/cs/order-window";
import { getPrismaClient } from "@/lib/db";
import { normalizeArabicCityKey } from "@/lib/shipping/bosta-zones";

export type SalesOutcomeFilter = "all" | "delivered" | "cancelled" | "refused" | "return" | "exchange";
export type SalesValueBucket = "all" | "lt5000" | "5to10" | "gt10000";

export type CustomerSalesAnalyticsInput = {
  dateFrom?: string;
  dateTo?: string;
  outcome?: string;
  valueBucket?: string;
  governorate?: string;
  area?: string;
  cityId?: string;
  districtId?: string;
};

export type SalesOutcome = "delivered" | "cancelled" | "refused" | "return" | "exchange" | "other";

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
  truncated: boolean;
  warning: string;
  kpis: {
    orderCount: number;
    totalValue: number;
    averageValue: number;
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

function deriveOutcome(row: {
  status: string | null;
  fulfillmentKind: string | null;
  deliveredToCustomer: boolean | number | null;
  bostaStatus: string | null;
  courierOutcome: string | null;
  monaOutcome: string | null;
  monaSupervisorResult: string | null;
  temimaSupervisorResult: string | null;
}): SalesOutcome {
  const kind = String(row.fulfillmentKind || "").trim();
  if (kind === "return") return "return";
  if (kind === "exchange") return "exchange";
  if (String(row.status || "").trim() === "CANCELLED") return "cancelled";

  const mona = String(row.monaSupervisorResult || row.monaOutcome || "").trim();
  const courier = String(row.courierOutcome || "").trim();
  const temima = String(row.temimaSupervisorResult || "").trim();
  if (mona === "refused" || courier === "refused" || isBostaRefused(row.bostaStatus)) return "refused";
  if (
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
};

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

export async function getCustomerSalesAnalytics(
  input: CustomerSalesAnalyticsInput = {},
): Promise<CustomerSalesAnalyticsResult | { ok: false; message: string }> {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();

  const dateFrom = isYmd(input.dateFrom) ? input.dateFrom : cairoTodayYmd();
  let dateTo = isYmd(input.dateTo) ? input.dateTo : dateFrom;
  if (dateTo < dateFrom) dateTo = dateFrom;

  const outcome = parseOutcome(input.outcome);
  const valueBucket = parseValueBucket(input.valueBucket);
  const governorate = String(input.governorate || "").trim();
  const area = String(input.area || "").trim();
  const cityId = String(input.cityId || "").trim();
  const districtId = String(input.districtId || "").trim();

  const daySpan =
    (Date.parse(`${dateTo}T12:00:00+02:00`) - Date.parse(`${dateFrom}T12:00:00+02:00`)) / (24 * 3600 * 1000) + 1;
  const warning =
    daySpan > 366
      ? "المدى أكبر من سنة — التجميع شغال بالشهر؛ لو النتائج ناقصة ضيّقي الفترة."
      : daySpan > 120
        ? "مدى طويل: التجميع بالشهر عشان الأداء."
        : "";

  const byOutcomeMap = new Map<SalesOutcome, { count: number; value: number }>();
  const byAreaMap = new Map<
    string,
    { governorate: string; area: string; count: number; value: number; cancelled: number; refused: number }
  >();
  const byProductMap = new Map<string, { name: string; sku: string; quantity: number; value: number }>();
  const sample: CustomerSalesAnalyticsResult["sample"] = [];

  let orderCount = 0;
  let totalValue = 0;
  let truncated = false;

  const months = listMonthStarts(dateFrom, dateTo);
  for (const monthStart of months) {
    const { start, end } = monthRangeClip(monthStart, dateFrom, dateTo);
    const fromBounds = cairoYmdBounds(start);
    const toBounds = cairoYmdBounds(end);
    if (!fromBounds || !toBounds) continue;

    const rows = await prisma.$queryRawUnsafe<RawRow[]>(
      `SELECT
          c.id,
          c.wooOrderNumber,
          c.status,
          c.fulfillmentKind,
          c.deliveredToCustomer,
          c.bostaStatus,
          c.courierOutcome,
          c.monaOutcome,
          c.monaSupervisorResult,
          c.temimaSupervisorResult,
          c.customerSnapshot,
          c.createdAt
        FROM CsOrderConfirmation c
        WHERE c.createdAt >= ?
          AND c.createdAt < ?
        ORDER BY c.createdAt DESC, c.id DESC
        LIMIT ${CHUNK_ROW_CAP}`,
      fromBounds.start,
      toBounds.endExclusive,
    );
    if (rows.length >= CHUNK_ROW_CAP) truncated = true;

    const geo = await loadGeoMap(
      prisma,
      rows.map((row) => Number(row.id)),
    );

    for (const row of rows) {
      const snap = snapshotOf(row.customerSnapshot);
      const derived = deriveOutcome(row);
      if (outcome !== "all" && derived !== outcome) continue;

      const amount = moneyOf(snap);
      if (!inValueBucket(amount, valueBucket)) continue;

      const place = geo.get(Number(row.id)) || { governorate: "", area: "", cityId: "", districtId: "" };
      if (!matchesGeo(place, snap, { governorate, area, cityId, districtId })) continue;

      const govLabel = place.governorate || String(snap?.governorate || "").trim() || "—";
      const areaLabel = place.area || String(snap?.area || "").trim() || "—";

      orderCount += 1;
      totalValue += amount;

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
        const productAgg = byProductMap.get(productKey) || { name, sku, quantity: 0, value: 0 };
        productAgg.quantity += qty;
        productAgg.value += Number.isFinite(lineValue) ? lineValue : 0;
        byProductMap.set(productKey, productAgg);
      }

      if (sample.length < SAMPLE_LIMIT) {
        const createdAt =
          isoOrNull(snap?.dateCreated) || isoOrNull(row.createdAt) || null;
        sample.push({
          confirmationId: Number(row.id),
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
    .sort((a, b) => b.count - a.count || b.value - a.value)
    .slice(0, TOP_AREAS);

  const byProduct = [...byProductMap.values()]
    .map((row) => ({ ...row, value: Math.round(row.value * 100) / 100 }))
    .sort((a, b) => b.quantity - a.quantity || b.value - a.value)
    .slice(0, TOP_PRODUCTS);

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
    truncated,
    warning,
    kpis: {
      orderCount,
      totalValue: Math.round(totalValue * 100) / 100,
      averageValue: orderCount ? Math.round((totalValue / orderCount) * 100) / 100 : 0,
    },
    byOutcome,
    byArea,
    byProduct,
    sample,
  };
}
