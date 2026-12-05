import "server-only";

import { sumAdSpendOverlapping, type AdSpendEntry } from "@/lib/cs/ad-spend";
import { ensureCsTables } from "@/lib/cs/agents";
import { parseBostaCityId, parseBostaDistrictId } from "@/lib/cs/bosta-place-ids";
import { cairoTodayYmd, cairoYmdBounds } from "@/lib/cs/order-window";
import { getPrismaClient } from "@/lib/db";
import { getReorderProducts } from "@/lib/reorder-report";
import { fetchBostaDashboardAnalytics, listBostaDeliveredDeliveries, type BostaDashboardAnalytics } from "@/lib/shipping/bosta-client";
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
  truncated: boolean;
  warning: string;
  bostaNote: string;
  bostaDeliveredMatched: number;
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

async function loadRowsByKeys(
  prisma: NonNullable<ReturnType<typeof getPrismaClient>>,
  trackings: string[],
  orderRefs: string[],
  excludeIds: Set<number>,
) {
  const out: RawRow[] = [];
  const pushRows = async (clause: string, values: string[]) => {
    if (!values.length) return;
    const chunkSize = 200;
    for (let i = 0; i < values.length; i += chunkSize) {
      const slice = values.slice(i, i + chunkSize);
      const marks = slice.map(() => "?").join(",");
      const rows = await prisma.$queryRawUnsafe<RawRow[]>(
        `SELECT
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
            c.createdAt
          FROM CsOrderConfirmation c
          WHERE ${clause.replace("__IN__", marks)}
          LIMIT 2000`,
        ...slice,
      );
      for (const row of rows) {
        const id = Number(row.id);
        if (excludeIds.has(id)) continue;
        excludeIds.add(id);
        out.push(row);
      }
    }
  };

  await pushRows("c.trackingNumber IN (__IN__)", trackings);
  await pushRows("c.wooOrderNumber IN (__IN__)", orderRefs);
  return out;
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
      .sort((a, b) => b.soldInPeriod - a.soldInPeriod || b.value - a.value)
      .slice(0, MOTION_LIMIT);
    return { motion: fallback, stagnant: [], leastSold: [], stockNote };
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
  const stagnant = motion
    .filter((row) => row.isStagnant)
    .sort((a, b) => b.stockQuantity - a.stockQuantity || a.soldInPeriod - b.soldInPeriod)
    .slice(0, MOTION_LIMIT);
  const leastSold = motion
    .filter((row) => row.stockQuantity > 0)
    .sort((a, b) => a.soldInPeriod - b.soldInPeriod || b.stockQuantity - a.stockQuantity)
    .slice(0, MOTION_LIMIT);

  return {
    motion: sortedMotion.slice(0, MOTION_LIMIT),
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

  const outcome = parseOutcome(input.outcome);
  const valueBucket = parseValueBucket(input.valueBucket);
  const governorate = String(input.governorate || "").trim();
  const area = String(input.area || "").trim();
  const cityId = String(input.cityId || "").trim();
  const districtId = String(input.districtId || "").trim();

  const daySpan =
    (Date.parse(`${dateTo}T12:00:00+02:00`) - Date.parse(`${dateFrom}T12:00:00+02:00`)) / (24 * 3600 * 1000) + 1;
  let warning =
    daySpan > 366
      ? "المدى أكبر من سنة — التجميع شغال بالشهر؛ لو النتائج ناقصة ضيّقي الفترة."
      : daySpan > 120
        ? "مدى طويل: التجميع بالشهر عشان الأداء."
        : "";

  const [bostaListed, bostaPlatformResult] = await Promise.all([
    listBostaDeliveredDeliveries({ from: dateFrom, to: dateTo }),
    fetchBostaDashboardAnalytics({ from: dateFrom, to: dateTo }),
  ]);
  const bostaPlatform = bostaPlatformResult.ok ? bostaPlatformResult.data : null;
  const bostaPlatformError = bostaPlatformResult.ok ? "" : bostaPlatformResult.message;
  let bostaNote = "";
  const bostaTrackingSet = new Set<string>();
  const bostaOrderRefSet = new Set<string>();
  if (!bostaListed.ok) {
    bostaNote = `بوسطة: ${bostaListed.message} — التحليل كمّل بالإشارات المحلية فقط.`;
  } else {
    for (const row of bostaListed.rows) {
      const tracking = String(row.trackingNumber || "").trim().toUpperCase();
      if (tracking) bostaTrackingSet.add(tracking);
      const ref = normalizeOrderRef(row.businessReference);
      if (ref) bostaOrderRefSet.add(ref);
    }
    if (bostaListed.rows.length) {
      bostaNote = `تم بنجاح يشمل ${bostaListed.rows.length} شحنة بوسطة مُسلَّمة خلال الفترة (مطابقة على التتبع/رقم الأوردر).`;
    } else {
      bostaNote = "مفيش شحنات بوسطة بحالة تسليم خلال الفترة من المنصة.";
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
      if (outcome !== "all" && derived !== outcome) continue;

      const amount = moneyOf(snap);
      if (!inValueBucket(amount, valueBucket)) continue;

      const place = geo.get(id) || { governorate: "", area: "", cityId: "", districtId: "" };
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

      accumulateProducts(snap, byProductMap);
      if (derived === "delivered") {
        deliveredRevenue += amount;
        accumulateProducts(snap, deliveredProductMap);
      }

      if (sample.length < SAMPLE_LIMIT) {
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
    await processRows(rows);
  }

  // Include CS confirmations delivered by Bosta in-period even if createdAt is outside the window.
  if (bostaTrackingSet.size || bostaOrderRefSet.size) {
    const extra = await loadRowsByKeys(
      prisma,
      [...bostaTrackingSet],
      [...bostaOrderRefSet],
      seenIds,
    );
    if (extra.length) await processRows(extra);
  }

  for (const row of deliveredProductMap.values()) {
    deliveredPieces += row.quantity;
  }

  const adSpend = await sumAdSpendOverlapping(dateFrom, dateTo);
  const costPerPiece =
    deliveredPieces > 0 ? Math.round((adSpend.total / deliveredPieces) * 100) / 100 : null;
  const spendToSalesPct =
    deliveredRevenue > 0 ? Math.round((adSpend.total / deliveredRevenue) * 1000) / 10 : null;

  const motionPanels = await buildMotionPanels(deliveredProductMap);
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
    bostaNote,
    bostaDeliveredMatched,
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
    byArea,
    byProduct,
    leastSold: motionPanels.leastSold,
    stagnant: motionPanels.stagnant,
    motion: motionPanels.motion,
    sample,
  };
}
