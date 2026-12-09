import "server-only";

import { extractLocationFromWooBilling } from "@/lib/cs/resolve-location";
import { getPrismaClient } from "@/lib/db";
import { resolveFulfillmentMode } from "@/lib/shipping/bosta-zones";
import {
  getShipmentByOrderId,
  getShipmentsByOrderIds,
  shipmentToOrderShipping,
  type OrderShippingInfo,
} from "@/lib/shipping/shipments";

const siteUrl = process.env.WOOCOMMERCE_STORE_URL || "https://sokany-eg.com";
const consumerKey = process.env.WOOCOMMERCE_CONSUMER_KEY;
const consumerSecret = process.env.WOOCOMMERCE_CONSUMER_SECRET;

export type WooOrder = {
  id: number;
  number: string;
  status: string;
  currency: string;
  total: string;
  payment_method?: string;
  payment_method_title: string;
  date_created: string;
  date_paid?: string | null;
  billing: {
    first_name?: string;
    last_name?: string;
    phone?: string;
    address_1?: string;
    address_2?: string;
    city?: string;
    state?: string;
  };
  shipping?: {
    phone?: string;
    address_1?: string;
    address_2?: string;
    city?: string;
    state?: string;
  };
  meta_data?: Array<{ id?: number; key: string; value?: unknown }>;
  line_items: Array<{
    id: number;
    name: string;
    quantity: number;
    total: string;
    price: number;
    sku?: string;
    product_id?: number;
  }>;
};

export type AdminOrder = {
  id: number;
  number: string;
  customerName: string;
  phone: string;
  /** Optional checkout secondary phone (Woo meta / shipping). Empty string when none. */
  phone2: string;
  address: string;
  governorate: string;
  area: string;
  status: string;
  paymentMethod: string;
  paymentMethodId?: string;
  datePaid?: string | null;
  total: string;
  currency: string;
  dateCreated: string;
  fulfillmentMode: "internal" | "bosta";
  bostaTrackingNumber?: string | null;
  shipping?: OrderShippingInfo;
  items: Array<{
    id: number;
    name: string;
    sku: string;
    quantity: number;
    total: string;
    price: number;
  }>;
};

export type OrdersQuery = {
  page?: string;
  perPage?: string;
  status?: string;
  search?: string;
  after?: string;
  before?: string;
};

export type AdminOrdersResult = {
  orders: AdminOrder[];
  error?: string;
  source?: "woocommerce" | "cs-db";
};

type AdminWooOrdersResult = {
  orders: AdminOrder[];
  error?: string;
};

type WooFetchSuccess<T> = {
  ok: true;
  data: T;
};

type WooFetchFailure = {
  ok: false;
  status?: number;
  message: string;
};

type WooFetchResult<T> = WooFetchSuccess<T> | WooFetchFailure;

function hasWooCredentials() {
  return Boolean(siteUrl && consumerKey && consumerSecret);
}

function getWooStatusMessage(status: number, body: string) {
  const suffix = body ? ` تفاصيل WooCommerce: ${body.slice(0, 220)}` : "";

  if (status === 401) {
    return `WooCommerce رفض المفاتيح 401. تأكد من Consumer Key و Consumer Secret وأن الصلاحية Read أو Read/Write.${suffix}`;
  }

  if (status === 403) {
    return `WooCommerce أو إضافة حماية في WordPress منعت الوصول 403. راجع صلاحيات REST API أو Cloudflare/Hostinger security.${suffix}`;
  }

  if (status === 404) {
    return `رابط WooCommerce REST API غير صحيح 404. تأكد من WOOCOMMERCE_STORE_URL وأن WooCommerce مفعل على الموقع.${suffix}`;
  }

  if (status >= 500) {
    return `WordPress/WooCommerce أعاد خطأ سيرفر ${status}. غالباً مشكلة مؤقتة في الاستضافة أو إضافة داخل WordPress.${suffix}`;
  }

  return `تعذر جلب الطلبات من WooCommerce. كود الاستجابة: ${status}.${suffix}`;
}

async function wooOrdersFetch<T>(path: string): Promise<WooFetchResult<T>> {
  if (!hasWooCredentials()) {
    return {
      ok: false,
      message:
        "مفاتيح WooCommerce REST API غير موجودة. أضف WOOCOMMERCE_STORE_URL و WOOCOMMERCE_CONSUMER_KEY و WOOCOMMERCE_CONSUMER_SECRET في Vercel Environment Variables ثم اعمل Redeploy.",
    };
  }

  const url = new URL(`/wp-json/wc/v3/${path}`, siteUrl);
  const authToken = Buffer.from(`${consumerKey}:${consumerSecret}`).toString("base64");

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    const response = await fetch(url, {
      cache: "no-store",
      signal: controller.signal,
      headers: {
        Authorization: `Basic ${authToken}`,
      },
    });
    clearTimeout(timeout);

    if (!response.ok) {
      const body = await response.text().catch(() => "");

      return {
        ok: false,
        status: response.status,
        message: getWooStatusMessage(response.status, body),
      };
    }

    return { ok: true, data: (await response.json()) as T };
  } catch (error) {
    const message = error instanceof Error && error.name === "AbortError"
      ? "انتهت مهلة الاتصال مع WooCommerce بعد 20 ثانية. غالباً الاستضافة تأخرت في الرد."
      : "تعذر الاتصال بـ WooCommerce حالياً. قد تكون مشكلة شبكة، DNS، SSL، أو حظر مؤقت من الاستضافة.";

    return { ok: false, message };
  }
}

function bostaTrackingFromMetaValue(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") {
    const text = String(value).trim();
    if (/^B\d{6,}$/i.test(text)) return text.toUpperCase();
    if (text.startsWith("{") || text.startsWith("[")) {
      try {
        return bostaTrackingFromMetaValue(JSON.parse(text));
      } catch {
        return "";
      }
    }
    return "";
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = bostaTrackingFromMetaValue(item);
      if (found) return found;
    }
    return "";
  }
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  for (const key of ["tracking_number", "trackingNumber", "tracking", "awb"]) {
    const found = bostaTrackingFromMetaValue(record[key]);
    if (found) return found;
  }
  return "";
}

export function bostaTrackingFromWooOrder(order: WooOrder) {
  for (const entry of order.meta_data || []) {
    const key = String(entry.key || "").toLowerCase();
    if (!key.includes("bosta") && !key.includes("tracking") && !key.includes("awb")) continue;
    const found = bostaTrackingFromMetaValue(entry.value);
    if (found) return found;
  }
  return "";
}

function phoneDigitsOnly(value: unknown) {
  return String(value || "").replace(/\D/g, "");
}

function normalizePhoneCandidate(value: unknown) {
  const text = String(value || "").trim();
  if (!text || text === "غير محدد") return "";
  const digits = phoneDigitsOnly(text);
  if (digits.length < 7) return "";
  return text;
}

const ADDITIONAL_PHONE_META_KEYS = new Set([
  "billing_phone_2",
  "_billing_phone_2",
  "billing_phone2",
  "_billing_phone2",
  "additional_phone",
  "_additional_phone",
  "additional_phone_number",
  "_additional_phone_number",
  "phone_2",
  "_phone_2",
  "phone2",
  "_phone2",
  "extra_phone",
  "_extra_phone",
  "alt_phone",
  "_alt_phone",
  "secondary_phone",
  "_secondary_phone",
  "billing_additional_phone",
  "_billing_additional_phone",
]);

function metaKeyBlockedForPhoneScan(keyRaw: string) {
  const key = keyRaw.toLowerCase();
  if (
    key.includes("tracking") ||
    key.includes("awb") ||
    key.includes("bosta") ||
    key.includes("invoice") ||
    key.includes("order_id") ||
    key.includes("transaction") ||
    key.includes("payment") ||
    key.includes("ip_address") ||
    key.includes("user_agent") ||
    key.includes("session") ||
    key.includes("cart_hash")
  ) {
    return true;
  }
  return false;
}

function metaLooksLikeAdditionalPhone(keyRaw: string) {
  const key = keyRaw.toLowerCase().replace(/^_/, "");
  if (ADDITIONAL_PHONE_META_KEYS.has(key) || ADDITIONAL_PHONE_META_KEYS.has(`_${key}`)) return true;
  if (key === "billing_phone" || key === "phone" || key === "shipping_phone") return false;
  const hay = key.replace(/[_-]+/g, " ");
  if (hay.includes("additional phone") || hay.includes("extra phone") || hay.includes("alt phone")) return true;
  if (hay.includes("phone 2") || hay.includes("phone2") || hay.includes("second phone")) return true;
  if (hay.includes("other phone") || hay.includes("second mobile")) return true;
  if (key.includes("phone") && (key.includes("2") || key.includes("extra") || key.includes("alt") || key.includes("add"))) {
    return true;
  }
  if (keyRaw.includes("تليفون اخر") || keyRaw.includes("رقم تليفون اخر") || keyRaw.includes("هاتف إضافي")) return true;
  if (keyRaw.includes("تليفون") && (keyRaw.includes("اخر") || keyRaw.includes("إضافي") || keyRaw.includes("اضافي"))) {
    return true;
  }
  return false;
}

function looksLikeEgyptianMobile(digits: string) {
  const tail = digits.slice(-11);
  if (tail.length === 11 && tail.startsWith("01")) return true;
  const ten = digits.slice(-10);
  return ten.length === 10 && ten.startsWith("1");
}

/** Secondary checkout phone from Woo meta / shipping when different from billing.phone. */
export function extractAdditionalPhoneFromWooOrder(order: WooOrder, primaryPhone?: string) {
  const primaryDigits = phoneDigitsOnly(primaryPhone || order.billing.phone).slice(-10);
  const accept = (raw: unknown) => {
    const text = normalizePhoneCandidate(raw);
    if (!text) return "";
    const digits = phoneDigitsOnly(text);
    const tail = digits.slice(-10);
    if (primaryDigits && tail && tail === primaryDigits) return "";
    if (!looksLikeEgyptianMobile(digits)) return "";
    return text;
  };

  // Prefer explicitly labeled additional-phone keys first.
  for (const entry of order.meta_data || []) {
    const key = String(entry.key || "");
    if (!metaLooksLikeAdditionalPhone(key)) continue;
    const found = accept(entry.value);
    if (found) return found;
  }

  // Fallback: any other meta value that looks like a second Egyptian mobile.
  for (const entry of order.meta_data || []) {
    const key = String(entry.key || "");
    if (metaKeyBlockedForPhoneScan(key)) continue;
    if (key.toLowerCase().replace(/^_/, "") === "billing_phone") continue;
    const found = accept(entry.value);
    if (found) return found;
  }

  const shippingPhone = accept((order.shipping as { phone?: string } | undefined)?.phone);
  if (shippingPhone) return shippingPhone;

  return "";
}

export async function getAdminOrderByWooId(wooOrderId: number) {
  if (!Number.isInteger(wooOrderId) || wooOrderId <= 0) return null;
  const result = await wooOrdersFetch<WooOrder>(`orders/${wooOrderId}`);
  if (!result.ok) return null;
  return mapOrder(result.data);
}

export function mapOrder(order: WooOrder, shipping?: OrderShippingInfo): AdminOrder {
  const customerName = `${order.billing.first_name || ""} ${order.billing.last_name || ""}`.trim();
  const loc = extractLocationFromWooBilling(order);
  const phone = order.billing.phone || "غير محدد";
  const phone2 = extractAdditionalPhoneFromWooOrder(order, phone);

  return {
    id: order.id,
    number: order.number,
    customerName: customerName || "غير محدد",
    phone,
    phone2,
    address: loc.address,
    governorate: loc.governorate,
    area: loc.area,
    status: order.status,
    paymentMethod: order.payment_method_title || "غير محدد",
    paymentMethodId: order.payment_method || undefined,
    datePaid: order.date_paid || null,
    total: order.total,
    currency: order.currency,
    dateCreated: order.date_created,
    fulfillmentMode: resolveFulfillmentMode(loc.governorate),
    bostaTrackingNumber: bostaTrackingFromWooOrder(order) || null,
    shipping,
    items: order.line_items.map((item) => ({
      id: item.id,
      name: item.name,
      sku: item.sku || "",
      quantity: item.quantity,
      total: item.total,
      price: item.price,
    })),
  };
}

function formatOrderDateBoundary(value: string | undefined, boundary: "start" | "end") {
  if (!value) {
    return "";
  }

  const dateValue = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T${boundary === "start" ? "00:00:00.000" : "23:59:59.999"}`)
    : new Date(value);

  if (Number.isNaN(dateValue.getTime())) {
    return "";
  }

  return dateValue.toISOString();
}

type CsOrderRow = {
  wooOrderId: number;
  wooOrderNumber: string;
  status: string;
  trackingNumber: string | null;
  customerSnapshot: unknown;
  createdAt: Date;
};

function parseCsSnapshot(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      return (JSON.parse(raw) as Record<string, unknown>) || {};
    } catch {
      return {};
    }
  }
  if (typeof raw === "object") return raw as Record<string, unknown>;
  return {};
}

function mapAdminOrderFromCsRow(row: CsOrderRow, shipping?: OrderShippingInfo): AdminOrder {
  const snap = parseCsSnapshot(row.customerSnapshot);
  const governorate = String(snap.governorate || "").trim();
  const area = String(snap.area || "").trim();
  const itemsRaw = Array.isArray(snap.items) ? snap.items : [];
  const items = itemsRaw.map((item, index) => {
    const rowItem = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const quantity = Number(rowItem.quantity) || 1;
    const total = String(rowItem.total ?? "");
    const price = Number(rowItem.price);
    return {
      id: Number(rowItem.id) || index + 1,
      name: String(rowItem.name || "صنف"),
      sku: String(rowItem.sku || ""),
      quantity,
      total: total || String(quantity * (Number.isFinite(price) ? price : 0)),
      price: Number.isFinite(price) ? price : 0,
    };
  });

  const wooStatus = String(snap.wooStatus || snap.status || row.status || "").trim() || "unknown";
  const dateCreated =
    String(snap.dateCreated || "").trim() ||
    (row.createdAt instanceof Date ? row.createdAt.toISOString() : new Date(row.createdAt).toISOString());

  return {
    id: Number(row.wooOrderId),
    number: String(row.wooOrderNumber || snap.number || row.wooOrderId),
    customerName: String(snap.customerName || "").trim() || "غير محدد",
    phone: String(snap.phone || "").trim() || "غير محدد",
    phone2: String(snap.phone2 || "").trim(),
    address: String(snap.addressFull || snap.address || "").trim() || "غير محدد",
    governorate: governorate || "غير محدد",
    area: area || "غير محدد",
    status: wooStatus,
    paymentMethod: String(snap.paymentMethod || "").trim() || "غير محدد",
    paymentMethodId: snap.paymentMethodId ? String(snap.paymentMethodId) : undefined,
    datePaid: snap.datePaid ? String(snap.datePaid) : null,
    total: String(snap.waybillTotal || snap.wooTotal || snap.total || "0"),
    currency: String(snap.currency || "EGP"),
    dateCreated,
    fulfillmentMode: resolveFulfillmentMode(governorate),
    bostaTrackingNumber:
      String(row.trackingNumber || snap.trackingNumber || "").trim() || null,
    shipping,
    items,
  };
}

export async function getAdminOrders(query: OrdersQuery = {}): Promise<AdminOrdersResult> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { orders: [], error: "قاعدة البيانات غير متصلة.", source: "cs-db" };
  }

  const perPage = Math.min(Math.max(Number(query.perPage) || 50, 1), 100);
  const page = Math.max(Number(query.page) || 1, 1);
  const offset = (page - 1) * perPage;
  const status = String(query.status || "all").trim().toLowerCase();
  const search = String(query.search || "").trim();
  const after = formatOrderDateBoundary(query.after, "start");
  const before = formatOrderDateBoundary(query.before, "end");

  const where: string[] = ["1=1"];
  const params: Array<string | number> = [];

  if (status && status !== "all") {
    where.push(
      `(LOWER(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(\`customerSnapshot\`, '$.wooStatus')), '')) = ? OR LOWER(\`status\`) = ?)`,
    );
    params.push(status, status);
  }

  if (search) {
    const like = `%${search}%`;
    where.push(
      `(\`wooOrderNumber\` LIKE ? OR CAST(\`wooOrderId\` AS CHAR) LIKE ? OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(\`customerSnapshot\`, '$.phone')), '') LIKE ? OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(\`customerSnapshot\`, '$.phone2')), '') LIKE ? OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(\`customerSnapshot\`, '$.customerName')), '') LIKE ?)`,
    );
    params.push(like, like, like, like, like);
  }

  if (after) {
    where.push("`createdAt` >= ?");
    params.push(after.slice(0, 19).replace("T", " "));
  }
  if (before) {
    where.push("`createdAt` <= ?");
    params.push(before.slice(0, 19).replace("T", " "));
  }

  params.push(perPage, offset);

  try {
    const rows = await prisma.$queryRawUnsafe<CsOrderRow[]>(
      `SELECT \`wooOrderId\`, \`wooOrderNumber\`, \`status\`, \`trackingNumber\`, \`customerSnapshot\`, \`createdAt\`
       FROM \`CsOrderConfirmation\`
       WHERE ${where.join(" AND ")}
       ORDER BY \`createdAt\` DESC, \`wooOrderId\` DESC
       LIMIT ? OFFSET ?`,
      ...params,
    );

    const shipmentMap = await getShipmentsByOrderIds(rows.map((row) => Number(row.wooOrderId)));
    return {
      orders: rows.map((row) => {
        const shipment = shipmentMap.get(Number(row.wooOrderId));
        return mapAdminOrderFromCsRow(row, shipment ? shipmentToOrderShipping(shipment) : undefined);
      }),
      source: "cs-db",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[admin] getAdminOrders cs-db:", message.slice(0, 240));
    return { orders: [], error: "تعذر قراءة الطلبات من السجل المحلي.", source: "cs-db" };
  }
}

export async function getWooAdminOrders(query: OrdersQuery = {}): Promise<AdminWooOrdersResult> {
  const params = new URLSearchParams({
    per_page: query.perPage || "50",
    page: query.page || "1",
    orderby: "date",
    order: "desc",
  });

  if (query.status && query.status !== "all") {
    params.set("status", query.status);
  }

  if (query.search) {
    params.set("search", query.search);
  }

  const after = formatOrderDateBoundary(query.after, "start");
  const before = formatOrderDateBoundary(query.before, "end");

  if (after) {
    params.set("after", after);
  }

  if (before) {
    params.set("before", before);
  }

  const result = await wooOrdersFetch<WooOrder[]>(`orders?${params.toString()}`);

  if (!result.ok) {
    return { orders: [], error: result.message };
  }

  const shipmentMap = await getShipmentsByOrderIds(result.data.map((order) => order.id));

  return {
    orders: result.data.map((order) => {
      const shipment = shipmentMap.get(order.id);
      return mapOrder(order, shipment ? shipmentToOrderShipping(shipment) : undefined);
    }),
  };
}

export async function listWooOrdersByPhone(phone: string) {
  const digits = String(phone || "").replace(/\D/g, "");
  const tail = digits.slice(-10);
  if (tail.length < 10) return { orders: [] as AdminOrder[] };
  const local = digits.length === 11 && digits.startsWith("01") ? digits : `0${tail}`;
  const merged = new Map<number, AdminOrder>();
  const remember = (orders: AdminOrder[], requirePhone: boolean) => {
    for (const order of orders) {
      const primaryTail = String(order.phone || "").replace(/\D/g, "").slice(-10);
      const altTail = String(order.phone2 || "").replace(/\D/g, "").slice(-10);
      const matches = primaryTail === tail || altTail === tail;
      if (requirePhone && !matches) continue;
      if (!matches && (primaryTail || altTail)) continue;
      merged.set(order.id, order);
    }
  };
  const searched = await getWooAdminOrders({ search: local, perPage: "30" });
  remember(searched.orders, true);
  const customers = await wooOrdersFetch<Array<{ id: number }>>(`customers?search=${encodeURIComponent(local)}&per_page=20`);
  if (customers.ok) {
    for (const customer of customers.data.slice(0, 5)) {
      const more = await wooOrdersFetch<WooOrder[]>(`orders?customer=${customer.id}&per_page=50&orderby=date&order=desc`);
      if (!more.ok) continue;
      remember(
        more.data.map((row) => mapOrder(row)),
        false,
      );
    }
  }
  return {
    orders: [...merged.values()].sort((a, b) => Date.parse(b.dateCreated) - Date.parse(a.dateCreated)).slice(0, 40),
    error: searched.error,
  };
}

export async function getAdminOrder(id: string) {
  const prisma = getPrismaClient();
  if (!prisma) return null;

  const wooOrderId = Number(id);
  if (!Number.isFinite(wooOrderId) || wooOrderId <= 0) return null;

  try {
    const rows = await prisma.$queryRawUnsafe<CsOrderRow[]>(
      `SELECT \`wooOrderId\`, \`wooOrderNumber\`, \`status\`, \`trackingNumber\`, \`customerSnapshot\`, \`createdAt\`
       FROM \`CsOrderConfirmation\`
       WHERE \`wooOrderId\` = ?
       LIMIT 1`,
      wooOrderId,
    );
    const row = rows[0];
    if (!row) return null;
    const shipment = await getShipmentByOrderId(wooOrderId);
    return mapAdminOrderFromCsRow(row, shipment ? shipmentToOrderShipping(shipment) : undefined);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[admin] getAdminOrder cs-db:", message.slice(0, 240));
    return null;
  }
}
