import "server-only";

import { PDFDocument } from "pdf-lib";

import type { AdminOrder } from "@/lib/orders";

import { deskFulfillmentDeliveryFields, orderItemsDescription } from "@/lib/cs/fulfillment-waybill";
import { addressDistrictQueries, areaIsGovernorateName } from "@/lib/cs/place-conflict";
import {
  findBostaCity,
  getBostaStatusLabelAr,
  normalizeArabicCityKey,
  normalizeBostaStatus,
  type BostaTrackEvent,
} from "./bosta-zones";

const bostaApiKey = process.env.BOSTA_API_KEY;

function resolveBostaBaseUrl() {
  const raw = (process.env.BOSTA_BASE_URL || "https://app.bosta.co").replace(/\/$/, "");

  if (raw.includes("business.bosta.co")) {
    return "https://app.bosta.co";
  }

  return raw;
}

const bostaBaseUrl = resolveBostaBaseUrl();

export type BostaDeliveryResult = {
  ok: boolean;
  message: string;
  deliveryId?: string;
  trackingNumber?: string;
  raw?: unknown;
  /** Catalog place actually sent to Bosta (may differ from card Woo names). */
  resolvedCityId?: string;
  resolvedDistrictId?: string;
  resolvedCityName?: string;
  resolvedDistrictName?: string;
};

export type BostaTrackResult = {
  ok: boolean;
  message: string;
  status?: string;
  statusLabelAr?: string;
  history?: unknown[];
  raw?: unknown;
};

function hasBostaCredentials() {
  return Boolean(bostaApiKey);
}

async function bostaFetch<T>(path: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  if (!hasBostaCredentials()) {
    return {
      ok: false,
      message: "مفتاح Bosta API غير موجود. أضف BOSTA_API_KEY في متغيرات البيئة.",
    };
  }

  const url = `${bostaBaseUrl}/api/v2${path}`;

  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        Authorization: bostaApiKey!,
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
      cache: "no-store",
    });

    const bodyText = await response.text().catch(() => "");
    let parsed: unknown = null;

    try {
      parsed = bodyText ? JSON.parse(bodyText) : null;
    } catch {
      parsed = bodyText;
    }

    if (!response.ok) {
      const rawDetail =
        typeof parsed === "object" && parsed && "message" in parsed
          ? String((parsed as { message?: string }).message)
          : bodyText.slice(0, 250);
      const detail = rawDetail.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const readable = detail && !/doctype|cannot get|cannot post/i.test(detail) && detail.length <= 180;

      return {
        ok: false,
        message: readable ? `Bosta API ${response.status}: ${detail}` : "تعذر البحث في بوسطة.",
      };
    }

    return { ok: true, data: parsed as T };
  } catch {
    return { ok: false, message: "تعذر الاتصال بـ Bosta API." };
  }
}

function splitCustomerName(fullName: string) {
  const parts = fullName.trim().split(/\s+/);
  const firstName = parts[0] || "Customer";
  const lastName = parts.slice(1).join(" ") || ".";
  return { firstName, lastName };
}

export function bostaPhoneKey(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("20") && digits.length >= 12) return digits.slice(2).replace(/^0/, "");
  return digits.replace(/^0/, "");
}

function normalizePhone(phone: string) {
  return bostaPhoneKey(phone);
}

function rowsFrom(list: unknown): Record<string, unknown>[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap((item) => (asRecord(item) ? [asRecord(item)!] : []));
}

function deliveryRecords(raw: unknown): Record<string, unknown>[] {
  const collected: Record<string, unknown>[] = [];
  const visit = (node: unknown, depth: number) => {
    if (depth > 4) return;
    if (Array.isArray(node)) {
      const rows = rowsFrom(node);
      if (rows.length) collected.push(...rows);
      return;
    }
    const record = asRecord(node);
    if (!record) return;
    for (const key of ["deliveries", "list", "results", "docs", "data"]) {
      const child = record[key];
      if (Array.isArray(child)) {
        const rows = rowsFrom(child);
        if (rows.length) collected.push(...rows);
      } else if (child && typeof child === "object") {
        visit(child, depth + 1);
      }
    }
  };
  visit(raw, 0);
  if (collected.length) return collected;
  const one = bostaPayload(raw);
  return one && rowTracking(one) ? [one] : [];
}

function rowTracking(row: Record<string, unknown>): string | null {
  const nested = asRecord(row.delivery) || asRecord(row.shipment);
  const candidates = [
    row.trackingNumber,
    row.tracking_number,
    row.trackingNo,
    nested?.trackingNumber,
    nested?.tracking_number,
  ];
  for (const value of candidates) {
    const text = String(value || "").trim();
    if (text) return text;
  }
  return null;
}

function collectText(value: unknown, out: string[], depth = 0) {
  if (depth > 6 || out.length > 120) return;
  if (typeof value === "string" || typeof value === "number") {
    out.push(String(value));
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectText(item, out, depth + 1);
    return;
  }
  const record = asRecord(value);
  if (!record) return;
  for (const item of Object.values(record)) collectText(item, out, depth + 1);
}

function rowHasPhone(row: Record<string, unknown>, phoneKey: string) {
  const tail = phoneKey.slice(-10);
  const texts: string[] = [];
  collectText(row, texts);
  return texts.some((value) => {
    const digits = value.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 15) return false;
    return bostaPhoneKey(value) === phoneKey || digits.endsWith(tail);
  });
}

function rowName(row: Record<string, unknown>) {
  const receiver = asRecord(row.receiver) || {};
  return [receiver.firstName, receiver.lastName, row.receiverName, row.customerName].filter(Boolean).join(" ");
}

function nameOverlap(left: string, right: string) {
  const words = left
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 1);
  const other = new Set(right.toLowerCase().split(/\s+/));
  return words.filter((word) => other.has(word)).length;
}

export type BostaCustomerLookup = {
  details: BostaLiveDetails | null;
  error: string | null;
};

export async function findBostaDeliveryByCustomer(input: {
  phone: string;
  name?: string | null;
  cod?: number | null;
}): Promise<BostaCustomerLookup> {
  const phoneKey = bostaPhoneKey(input.phone);
  if (phoneKey.length < 10) {
    return { details: null, error: "رقم الموبايل غير مكتمل للبحث في بوسطة." };
  }
  const variants = [`0${phoneKey}`, phoneKey, `20${phoneKey}`, `+20${phoneKey}`];
  const found: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  const errors: string[] = [];
  const remember = (rows: Record<string, unknown>[]) => {
    let added = 0;
    for (const row of rows) {
      const key = rowTracking(row) || JSON.stringify(row).slice(0, 120);
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(row);
      added += 1;
    }
    return added;
  };

  const searched = await bostaFetch("/deliveries/search", {
    method: "POST",
    body: JSON.stringify({
      mobilePhones: variants,
      pageNumber: 0,
      pageLimit: 50,
      limit: 50,
    }),
  });
  if (searched.ok) remember(deliveryRecords(searched.data));
  else errors.push(searched.message);

  const matched = found.filter((row) => rowHasPhone(row, phoneKey));
  if (!matched.length) {
    return {
      details: null,
      error: errors[0] || "مفيش بوليصة على بوسطة بنفس موبايل العميل.",
    };
  }

  const finished = (row: Record<string, unknown>) =>
    /delivered|returned|cancel|terminated|^45$|^46$|^48$|^49$/.test(
      String(readBostaStatus(row) || "")
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, "_"),
    );
  const active = matched.filter((row) => !finished(row));
  const pool = active.length ? active : matched;
  const expectedCod = input.cod != null && Number.isFinite(input.cod) ? input.cod : null;
  const ranked = pool
    .map((row) => {
      const details = readBostaLiveDetails(row);
      const trackingNumber = details.trackingNumber || rowTracking(row);
      const codScore = expectedCod != null && details.cod != null && Math.abs(details.cod - expectedCod) < 1 ? 100 : 0;
      const sameName = input.name ? nameOverlap(input.name, rowName(row)) * 20 : 0;
      const created = Date.parse(String(row.createdAt || row.updatedAt || "")) || 0;
      return { details: { ...details, trackingNumber }, score: codScore + sameName, created };
    })
    .sort((a, b) => b.score - a.score || b.created - a.created);

  const picked = ranked[0];
  const tracking = picked?.details.trackingNumber;
  if (!tracking) {
    return { details: null, error: "بوسطة رجّعت شحنة من غير رقم تتبع." };
  }
  const live = await fetchCsBostaDelivery(tracking);
  const full = live.ok ? readBostaLiveDetails(live.data) : picked.details;
  return {
    details: {
      trackingNumber: full.trackingNumber || tracking,
      deliveryId: full.deliveryId || picked.details.deliveryId,
      status: full.status || picked.details.status,
      shippingFee: full.shippingFee ?? picked.details.shippingFee,
      cod: full.cod ?? picked.details.cod,
      lastEvent: full.lastEvent || picked.details.lastEvent,
      placeLabel: full.placeLabel || picked.details.placeLabel,
      events: full.events.length ? full.events : picked.details.events,
    },
    error: null,
  };
}

export type BostaPhoneShipment = {
  trackingNumber: string;
  status: string;
  statusLabel: string;
  typeLabel: string;
  createdAt: string;
  lastEvent: string;
  placeLabel: string;
  cod: number | null;
  businessReference: string;
  customerName: string;
  phone: string;
  address: string;
};

function rowTypeLabel(row: Record<string, unknown>) {
  const type = asRecord(row.type);
  const code = String(type?.code ?? type?.value ?? row.typeCode ?? row.type ?? "").trim();
  if (code === "25" || /return|crp|استرجاع/i.test(code)) return "استرجاع";
  if (code === "30" || /exchange|استبدال/i.test(code)) return "استبدال";
  if (code === "20" || /rto/i.test(code)) return "مرتجع للراسل";
  return "توصيل";
}

function rowCreatedAt(row: Record<string, unknown>) {
  const direct = String(row.createdAt || row.orderedAt || "").trim();
  if (direct) return direct;
  const events = readBostaTransitEvents(row);
  const first = events.find((event) => event.at);
  const last = [...events].reverse().find((event) => event.at);
  return String(first?.at || last?.at || row.updatedAt || "").trim();
}

function rowAddress(row: Record<string, unknown>) {
  const drop = asRecord(row.dropOffAddress) || asRecord(row.dropoffAddress) || asRecord(asRecord(row.receiver)?.dropOffAddress);
  const first = String(drop?.firstLine || drop?.secondLine || drop?.address || "").trim();
  const place = readBostaPlaceLabel(row) || "";
  return [first, place].filter(Boolean).join(" — ");
}

function mapBostaPhoneShipment(row: Record<string, unknown>): BostaPhoneShipment | null {
  const details = readBostaLiveDetails(row);
  const trackingNumber = details.trackingNumber || rowTracking(row) || "";
  if (!trackingNumber) return null;
  return {
    trackingNumber,
    status: details.status || "",
    statusLabel: getBostaStatusLabelAr(details.status || ""),
    typeLabel: rowTypeLabel(row),
    createdAt: rowCreatedAt(row),
    lastEvent: details.lastEvent || "",
    placeLabel: details.placeLabel || "",
    cod: details.cod,
    businessReference: rowBusinessReference(row),
    customerName: rowName(row).trim(),
    phone: rowPhone(row),
    address: rowAddress(row),
  };
}

export async function listBostaDeliveriesByPhone(phone: string) {
  const phoneKey = bostaPhoneKey(phone);
  if (phoneKey.length < 10) return { shipments: [] as BostaPhoneShipment[], error: "رقم الموبايل غير مكتمل." };
  const local = `0${phoneKey}`;
  const intl = `+20${phoneKey}`;
  const variants = [local, phoneKey, `20${phoneKey}`, intl];
  const found: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  const phoneMatch = (row: Record<string, unknown>) => rowHasPhone(row, phoneKey) || bostaPhoneKey(rowPhone(row)) === phoneKey;
  const remember = (raw: unknown) => {
    const batch = deliveryRecords(raw);
    const hits = batch.filter(phoneMatch);
    const keep = hits.length ? hits : batch.length > 0 && batch.length <= 20 ? batch : [];
    for (const row of keep) {
      const key = rowTracking(row) || JSON.stringify(row).slice(0, 120);
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(row);
    }
  };
  let lastError = "";
  const searchBody = (body: Record<string, unknown>) =>
    bostaFetch("/deliveries/search", {
      method: "POST",
      body: JSON.stringify({ pageNumber: 0, pageLimit: 50, limit: 50, ...body }),
    });
  const attempts: Array<() => Promise<{ ok: true; data: unknown } | { ok: false; message: string }>> = [
    () => searchBody({ mobilePhones: variants }),
    () => searchBody({ mobilePhones: local }),
    () => searchBody({ mobilePhones: variants.join(",") }),
    () => searchBody({ search: local }),
    () => searchBody({ phone: local, receiverPhone: local }),
  ];
  for (const attempt of attempts) {
    const result = await attempt();
    if (!result.ok) {
      lastError = result.message;
      continue;
    }
    remember(result.data);
    if (found.length) break;
  }
  const shipments = found
    .map(mapBostaPhoneShipment)
    .filter((row): row is BostaPhoneShipment => Boolean(row))
    .sort((a, b) => Date.parse(b.createdAt || "0") - Date.parse(a.createdAt || "0"))
    .slice(0, 30);
  return {
    shipments,
    error: shipments.length ? undefined : lastError || "مفيش شحنات بوسطة على الرقم ده.",
  };
}

function rowBusinessReference(row: Record<string, unknown>) {
  const nested = asRecord(row.delivery) || asRecord(row.shipment) || {};
  return String(
    row.businessReference ||
      row.uniqueBusinessReference ||
      row.business_reference ||
      nested.businessReference ||
      nested.uniqueBusinessReference ||
      "",
  ).trim();
}

function sameOrderReference(left: string, right: string) {
  const a = left.trim();
  const b = right.trim();
  if (!a || !b) return false;
  if (a === b) return true;
  const da = a.replace(/\D/g, "");
  const db = b.replace(/\D/g, "");
  return da.length >= 3 && da === db;
}

function wooCommerceReferences(orderNumber: string, wooOrderId: number) {
  const numbers = [...new Set([orderNumber.trim(), String(wooOrderId)].filter((value) => value && value !== "0"))];
  return numbers.map((number) => `Woocommerce_${number}`);
}

export async function findBostaDeliveryByOrderReference(input: {
  wooOrderId: number;
  wooOrderNumber: string;
}): Promise<BostaCustomerLookup> {
  const refs = wooCommerceReferences(String(input.wooOrderNumber || ""), input.wooOrderId);
  if (!refs.length) return { details: null, error: "رقم الأوردر غير موجود للبحث في بوسطة." };
  const primary = refs[0];

  const searched = await bostaFetch("/deliveries/search", {
    method: "POST",
    body: JSON.stringify({
      businessReference: primary,
      uniqueBusinessReference: primary,
      businessReferences: refs,
    }),
  });
  const found = searched.ok ? deliveryRecords(searched.data) : [];
  const matched = found.filter((row) => refs.some((ref) => sameOrderReference(rowBusinessReference(row), ref)));
  if (!matched.length) return { details: null, error: null };

  const finished = (row: Record<string, unknown>) =>
    /delivered|returned|cancel|terminated|^45$|^46$|^48$|^49$/.test(
      String(readBostaStatus(row) || "")
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, "_"),
    );
  const active = matched.filter((row) => !finished(row));
  const pool = active.length ? active : matched;
  const ranked = pool
    .map((row) => {
      const details = readBostaLiveDetails(row);
      const trackingNumber = details.trackingNumber || rowTracking(row);
      const created = Date.parse(String(row.createdAt || row.updatedAt || "")) || 0;
      return { details: { ...details, trackingNumber }, created };
    })
    .filter((row) => row.details.trackingNumber)
    .sort((a, b) => b.created - a.created);

  const picked = ranked[0];
  if (!picked?.details.trackingNumber) return { details: null, error: null };
  if (picked.details.status && picked.details.shippingFee != null) {
    return { details: picked.details, error: null };
  }
  const live = await fetchCsBostaDelivery(picked.details.trackingNumber);
  if (live.ok) {
    const payload = bostaPayload(live.data);
    const liveRef = payload ? rowBusinessReference(payload) : "";
    if (liveRef && !refs.some((ref) => sameOrderReference(liveRef, ref))) {
      return { details: null, error: null };
    }
    const full = readBostaLiveDetails(live.data);
    return {
      details: {
        trackingNumber: full.trackingNumber || picked.details.trackingNumber,
        deliveryId: full.deliveryId || picked.details.deliveryId,
        status: full.status || picked.details.status,
        shippingFee: full.shippingFee ?? picked.details.shippingFee,
        cod: full.cod ?? picked.details.cod,
        lastEvent: full.lastEvent || picked.details.lastEvent,
        placeLabel: full.placeLabel || picked.details.placeLabel,
        events: full.events.length ? full.events : picked.details.events,
      },
      error: null,
    };
  }
  return { details: picked.details, error: null };
}

/** Lookup one Bosta delivery by exact businessReference, e.g. Woocommerce_123-P1. */
export async function findBostaDeliveryByBusinessReference(
  businessReference: string,
): Promise<BostaCustomerLookup> {
  const ref = String(businessReference || "").trim();
  if (!ref) return { details: null, error: "مرجع الشحنة غير موجود." };

  const searched = await bostaFetch("/deliveries/search", {
    method: "POST",
    body: JSON.stringify({
      businessReference: ref,
      uniqueBusinessReference: ref,
      businessReferences: [ref],
    }),
  });
  const found = searched.ok ? deliveryRecords(searched.data) : [];
  const matched = found.filter((row) => rowBusinessReference(row) === ref);
  if (!matched.length) {
    if (!searched.ok) return { details: null, error: searched.message };
    return { details: null, error: null };
  }

  const ranked = matched
    .map((row) => {
      const details = readBostaLiveDetails(row);
      const trackingNumber = details.trackingNumber || rowTracking(row);
      const created = Date.parse(String(row.createdAt || row.updatedAt || "")) || 0;
      return { details: { ...details, trackingNumber }, created };
    })
    .filter((row) => row.details.trackingNumber)
    .sort((a, b) => b.created - a.created);

  const picked = ranked[0];
  if (!picked?.details.trackingNumber) return { details: null, error: null };
  const live = await fetchCsBostaDelivery(picked.details.trackingNumber);
  if (live.ok) {
    const full = readBostaLiveDetails(live.data);
    return {
      details: {
        trackingNumber: full.trackingNumber || picked.details.trackingNumber,
        deliveryId: full.deliveryId || picked.details.deliveryId,
        status: full.status || picked.details.status,
        shippingFee: full.shippingFee ?? picked.details.shippingFee,
        cod: full.cod ?? picked.details.cod,
        lastEvent: full.lastEvent || picked.details.lastEvent,
        placeLabel: full.placeLabel || picked.details.placeLabel,
        events: full.events.length ? full.events : picked.details.events,
      },
      error: null,
    };
  }
  return { details: picked.details, error: null };
}

/** @deprecated Do not use as a live secret — production must set BOSTA_WEBHOOK_SECRET. */
export const DEFAULT_BOSTA_WEBHOOK_SECRET = "";

export function getBostaWebhookSecret() {
  const fromEnv = String(process.env.BOSTA_WEBHOOK_SECRET || "").trim();
  if (fromEnv) return fromEnv;
  if (process.env.VERCEL_ENV === "production") {
    return "";
  }
  return "sokany-bosta-webhook-dev-only";
}

export function buildBostaWebhookUrl() {
  const base = (process.env.NEXTAUTH_URL || "https://sokany-storefront.vercel.app").replace(/\/$/, "");
  return `${base}/api/webhooks/bosta/${getBostaWebhookSecret()}`;
}

export async function createBostaDelivery(
  order: AdminOrder,
  codAmount?: number,
  options?: { notes?: string },
): Promise<BostaDeliveryResult> {
  return createCsBostaDelivery({
    name: order.customerName,
    phone: order.phone,
    governorate: order.governorate,
    area: order.area,
    address: order.address,
    cod: codAmount ?? (Number.parseFloat(order.total) || 0),
    reference: String(order.number || "").replace(/^#/, "").trim()
      ? `Woocommerce_${String(order.number || "").replace(/^#/, "").trim()}`
      : `Woocommerce_${order.id}`,
    notes: String(options?.notes || "").trim() || `WooCommerce order #${order.number}`,
    description: orderItemsDescription({ items: order.items }).text,
    itemsCount: orderItemsDescription({ items: order.items }).count,
  });
}

export async function trackBostaDelivery(trackingNumber: string): Promise<BostaTrackResult> {
  const result = await bostaFetch<{ state?: { value?: string }; TransitEvents?: unknown[] }>(
    `/deliveries/track/${encodeURIComponent(trackingNumber)}`,
  );

  if (!result.ok) {
    return { ok: false, message: result.message };
  }

  const status = result.data.state?.value || "unknown";

  return {
    ok: true,
    message: "تم جلب حالة الشحنة.",
    status,
    history: result.data.TransitEvents as unknown[] | undefined,
    raw: result.data,
  };
}

export async function getBostaDeliveryByTracking(trackingNumber: string) {
  return bostaFetch(`/deliveries/track/${encodeURIComponent(trackingNumber)}`);
}

/** Terminate an open Bosta delivery. Prefer trackingNumber (business path); deliveryId is fallback only. */
export async function cancelBostaDelivery(input: {
  trackingNumber?: string | null;
  deliveryId?: string | null;
}) {
  const trackingNumber = String(input.trackingNumber || "").trim();
  const deliveryId = String(input.deliveryId || "").trim();
  if (trackingNumber) {
    const byTracking = await bostaFetch(`/deliveries/business/${encodeURIComponent(trackingNumber)}/terminate`, {
      method: "DELETE",
    });
    if (byTracking.ok || !deliveryId) return byTracking;
  }
  if (deliveryId) {
    return bostaFetch(`/deliveries/${encodeURIComponent(deliveryId)}/terminate`, {
      method: "DELETE",
    });
  }
  return { ok: false as const, message: "رقم التتبع أو معرّف بوسطة ناقص للإلغاء." };
}

function isBostaTerminalStatus(status: string | null | undefined) {
  return /delivered|returned|cancel|terminated|^45$|^46$|^48$|^49$/i.test(
    String(status || "")
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_"),
  );
}

/**
 * If an open Bosta delivery exists for this Woo order reference, terminate it.
 * Soft helper for Temima success — callers should not fail the parent action on rejection.
 */
export async function terminateBostaIfOpenForWooOrder(input: {
  wooOrderId: number;
  wooOrderNumber: string;
}): Promise<{
  ok: boolean;
  skipped: boolean;
  trackingNumber: string | null;
  message: string;
}> {
  const lookup = await findBostaDeliveryByOrderReference({
    wooOrderId: input.wooOrderId,
    wooOrderNumber: input.wooOrderNumber,
  });
  const trackingNumber = String(lookup.details?.trackingNumber || "").trim() || null;
  if (!trackingNumber) {
    return {
      ok: true,
      skipped: true,
      trackingNumber: null,
      message: lookup.error || "مفيش بوليصة بوسطة مرتبطة بالأوردر.",
    };
  }
  if (isBostaTerminalStatus(lookup.details?.status)) {
    return {
      ok: true,
      skipped: true,
      trackingNumber,
      message: `بوليصة بوسطة ${trackingNumber} منتهية بالفعل (${lookup.details?.status || ""}).`,
    };
  }
  const result = await cancelBostaDelivery({
    trackingNumber,
    deliveryId: lookup.details?.deliveryId,
  });
  if (!result.ok) {
    return {
      ok: false,
      skipped: false,
      trackingNumber,
      message: result.message || `تعذر إلغاء بوليصة بوسطة ${trackingNumber}.`,
    };
  }
  return {
    ok: true,
    skipped: false,
    trackingNumber,
    message: `تم إلغاء بوليصة بوسطة ${trackingNumber}.`,
  };
}

export async function listBostaCities() {
  return bostaFetch<unknown>("/cities");
}

export type BostaCityOption = {
  id: string;
  nameAr: string;
  nameEn: string;
};

export type BostaDistrictOption = {
  id: string;
  nameAr: string;
  nameEn: string;
  cityId: string;
  zoneId?: string;
  zoneName?: string;
  dropOffAvailability?: boolean;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function pickString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return "";
}

function unwrapList(payload: unknown): unknown[] {
  if (Array.isArray(payload)) {
    return payload;
  }

  const record = asRecord(payload);
  if (!record) {
    return [];
  }

  for (const key of ["data", "cities", "list", "districts", "zones"]) {
    const nested = record[key];
    if (Array.isArray(nested)) {
      return nested;
    }

    const nestedRecord = asRecord(nested);
    if (nestedRecord) {
      for (const innerKey of ["data", "cities", "list", "districts", "zones"]) {
        if (Array.isArray(nestedRecord[innerKey])) {
          return nestedRecord[innerKey] as unknown[];
        }
      }
    }
  }

  return [];
}

function mapCity(item: unknown): BostaCityOption | null {
  const record = asRecord(item);
  if (!record) {
    return null;
  }

  const id = pickString(record._id, record.id, record.cityId, record.code);
  const nameAr = pickString(record.nameAr, record.name_ar, record.arabicName, record.nameOther, record.name);
  const nameEn = pickString(record.name, record.nameEn, record.name_en, record.englishName, nameAr);

  if (!id || !nameAr) {
    return null;
  }

  return { id, nameAr, nameEn: nameEn || nameAr };
}

function mapDistrict(item: unknown, fallbackCityId = ""): BostaDistrictOption | null {
  const record = asRecord(item);
  if (!record) {
    return null;
  }

  // Live Bosta /districts rows: districtId + districtOtherName + zoneId/zoneOtherName.
  const districtId = pickString(record.districtId);
  if (districtId) {
    const nameAr = pickString(
      record.districtOtherName,
      record.districtNameAr,
      record.districtName,
      record.nameAr,
      record.nameOther,
      record.name,
    );
    const nameEn = pickString(record.districtName, record.districtNameEn, record.nameEn, record.name, nameAr);
    const zoneId = pickString(record.zoneId);
    const zoneName = pickString(record.zoneOtherName, record.zoneNameAr, record.zoneName);
    const city = asRecord(record.city);
    const cityId = pickString(city?._id, city?.id, record.cityId, fallbackCityId);
    if (!nameAr) return null;
    return {
      id: districtId,
      nameAr,
      nameEn: nameEn || nameAr,
      cityId,
      ...(zoneId ? { zoneId } : {}),
      ...(zoneName ? { zoneName } : {}),
      dropOffAvailability:
        record.dropOffAvailability === undefined ? true : Boolean(record.dropOffAvailability),
    };
  }

  // Legacy nested district object (never treat bare /zones rows as create-ready districts).
  const nested = asRecord(record.district);
  if (nested) {
    const id = pickString(nested._id, nested.id, nested.districtId);
    const nameAr = pickString(
      nested.nameAr,
      nested.name_ar,
      nested.arabicName,
      nested.nameOther,
      nested.name,
      nested.districtOtherName,
      nested.districtName,
    );
    const nameEn = pickString(nested.name, nested.nameEn, nested.name_en, nameAr);
    const city = asRecord(record.city) || asRecord(nested.city);
    const cityId = pickString(city?._id, city?.id, record.cityId, nested.cityId, fallbackCityId);
    const zoneId = pickString(record.zoneId, asRecord(record.zone)?._id);
    const zoneName = pickString(
      record.zoneOtherName,
      record.zoneName,
      asRecord(record.zone)?.nameAr,
      asRecord(record.zone)?.name,
    );
    if (!id || !nameAr) return null;
    return {
      id,
      nameAr,
      nameEn: nameEn || nameAr,
      cityId,
      ...(zoneId ? { zoneId } : {}),
      ...(zoneName ? { zoneName } : {}),
      dropOffAvailability: true,
    };
  }

  return null;
}

export async function getBostaCityOptions(): Promise<{ ok: true; cities: BostaCityOption[] } | { ok: false; message: string }> {
  const result = await listBostaCities();

  if (!result.ok) {
    return result;
  }

  const cities = unwrapList(result.data)
    .map(mapCity)
    .filter((city): city is BostaCityOption => Boolean(city));

  return { ok: true, cities };
}

function unwrapDistrictRows(payload: unknown): unknown[] {
  const direct = unwrapList(payload);
  if (direct.length) return direct;
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  if (!data) return [];
  // Some Bosta responses nest an array-like object under data.
  const values = Object.values(data);
  if (values.length && values.every((row) => row && typeof row === "object" && !Array.isArray(row))) {
    return values;
  }
  return [];
}

export async function getBostaDistrictOptions(
  cityId: string,
): Promise<{ ok: true; districts: BostaDistrictOption[] } | { ok: false; message: string }> {
  const trimmedCityId = cityId.trim();

  if (!trimmedCityId) {
    return { ok: false, message: "معرّف المدينة مطلوب." };
  }

  // Real districts only — never treat /zones as create-ready district ids.
  const attempts = [
    `/cities/${encodeURIComponent(trimmedCityId)}/districts`,
    `/cities/getDistricts/${encodeURIComponent(trimmedCityId)}`,
  ];

  for (const path of attempts) {
    const result = await bostaFetch<unknown>(path);

    if (!result.ok) {
      continue;
    }

    const districts = unwrapDistrictRows(result.data)
      .map((item) => mapDistrict(item, trimmedCityId))
      .filter((district): district is BostaDistrictOption => Boolean(district))
      .filter((district) => !district.cityId || district.cityId === trimmedCityId);

    if (districts.length) {
      return { ok: true, districts };
    }
  }

  const allDistricts = await bostaFetch<unknown>(
    `/cities/getAllDistricts?countryId=60e4482c7cb7d4bc4849c4d5`,
  );

  if (allDistricts.ok) {
    const districts = unwrapDistrictRows(allDistricts.data)
      .map((item) => mapDistrict(item, trimmedCityId))
      .filter((district): district is BostaDistrictOption => Boolean(district))
      .filter((district) => district.cityId === trimmedCityId);

    if (districts.length) {
      return { ok: true, districts };
    }
  }

  return { ok: false, message: "تعذر جلب مناطق المدينة من بوسطة." };
}

export type CsBostaParty = {
  name: string;
  phone: string;
  secondPhone?: string;
  governorate: string;
  area: string;
  address: string;
  landmarks?: string;
  /** Live Bosta catalog ids from CS dropdown (skip name match when set). */
  cityId?: string;
  districtId?: string;
  cod: number;
  reference: string;
  notes?: string;
  /** Set only for Temima / Eid / Momen return and exchange stickers. */
  deliveryKind?: "return" | "exchange";
  description?: string;
  itemsCount?: number;
};

export function bostaPayload(raw: unknown): Record<string, unknown> | null {
  const root = asRecord(raw);
  if (!root) return null;
  const nested = asRecord(root.data);
  if (nested && (nested.trackingNumber || nested.state || nested._id || nested.pricing || nested.shipmentFees)) {
    return nested;
  }
  return root;
}

function readAmount(value: unknown): number | null {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const amount = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

export function readBostaShippingFee(raw: unknown): number | null {
  const root = bostaPayload(raw);
  if (!root) return null;
  const pricing = asRecord(root.pricing) || asRecord(root.shipmentPricing) || asRecord(root.price);
  const candidates = [
    pricing?.shippingFee,
    pricing?.priceAfterVat,
    pricing?.priceBeforeVat,
    root.shipmentFees,
    root.shippingFee,
    root.priceAfterVat,
  ];
  for (const candidate of candidates) {
    const amount = readAmount(candidate);
    if (amount !== null) return amount;
  }
  return null;
}

export function readBostaStatus(raw: unknown): string | null {
  const root = bostaPayload(raw);
  if (!root) return null;
  const state = root.state;
  if (typeof state === "string" || typeof state === "number") return String(state);
  const stateRecord = asRecord(state);
  const value = stateRecord?.value ?? stateRecord?.code ?? root.status ?? root.currentStatus;
  if (value === undefined || value === null || value === "") return null;
  return String(value);
}

export type BostaLiveDetails = {
  trackingNumber: string | null;
  deliveryId: string | null;
  status: string | null;
  shippingFee: number | null;
  cod: number | null;
  lastEvent: string | null;
  placeLabel: string | null;
  events: BostaTrackEvent[];
};

function eventLine(raw: unknown): string | null {
  const event = asRecord(raw);
  if (!event) return null;
  const state = asRecord(event.state);
  const label = String(state?.value || event.state || event.msg || event.message || "").trim();
  const place = String(event.hub || event.exceptionReason || "").trim();
  const when = String(event.timestamp || event.date || event.time || "").trim();
  const text = [label, place].filter(Boolean).join(" — ");
  if (!text) return null;
  return when ? `${text} · ${when}` : text;
}

function eventStatus(event: Record<string, unknown>) {
  const state = asRecord(event.state);
  const code = state?.code ?? event.code;
  if (typeof code === "number" || (typeof code === "string" && /^\d+$/.test(code.trim()))) {
    return String(code).trim();
  }
  const value = state?.value ?? (typeof event.state === "string" || typeof event.state === "number" ? event.state : "");
  return String(value || event.msg || event.message || "").trim();
}

function eventPlace(event: Record<string, unknown>) {
  const hub = namedPlace(event.hub) || namedPlace(event.warehouse);
  const reasonRaw = event.exceptionReason ?? event.reason;
  const reason = typeof reasonRaw === "string" ? reasonRaw.trim() : namedPlace(reasonRaw);
  if (hub && reason && hub !== reason) return `${hub} — ${reason}`;
  return hub || reason || "";
}

function eventTime(event: Record<string, unknown>) {
  return String(event.timestamp || event.date || event.time || event.createdAt || "").trim();
}

export function readBostaTransitEvents(raw: unknown): BostaTrackEvent[] {
  const root = bostaPayload(raw);
  const events = root?.TransitEvents || root?.timeline || root?.history || root?.trackingEvents;
  const list = Array.isArray(events) ? events : [];
  const parsed = list.flatMap((item) => {
    const event = asRecord(item);
    if (!event) return [];
    const status = eventStatus(event);
    const place = eventPlace(event);
    const at = eventTime(event);
    if (!status && !place) return [];
    return [{ status, label: status ? getBostaStatusLabelAr(status) : place, place, at }];
  });
  const dated = parsed.length > 0 && parsed.every((item) => item.at && !Number.isNaN(Date.parse(item.at)));
  if (!dated) return parsed;
  return [...parsed].sort((left, right) => Date.parse(left.at) - Date.parse(right.at));
}

function namedPlace(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") {
    const text = String(value).trim();
    if (!text || /^eg-\d+$/i.test(text) || /^[a-f0-9]{16,}$/i.test(text)) {
      return findBostaCity(text)?.nameAr || "";
    }
    return text;
  }
  const record = asRecord(value);
  if (!record) return "";
  const nameAr = String(record.nameAr || record.arabicName || "").trim();
  if (nameAr) return nameAr;
  const name = String(record.name || record.nameEn || "").trim();
  if (!name) return "";
  return findBostaCity(name)?.nameAr || name;
}

export function readBostaPlaceLabel(raw: unknown): string | null {
  const root = bostaPayload(raw);
  if (!root) return null;
  const drop = asRecord(root.dropOffAddress) || asRecord(root.dropoffAddress);
  if (!drop) return null;
  const city = namedPlace(drop.city);
  const area = namedPlace(drop.district) || namedPlace(drop.zone);
  if (city && area && compactPlace(city) !== compactPlace(area)) return `${city} - ${area}`;
  return city || area || null;
}

export function readBostaPackageDescription(raw: unknown) {
  const root = bostaPayload(raw);
  const specs = asRecord(root?.specs);
  const details = asRecord(specs?.packageDetails) || asRecord(root?.packageDetails);
  return String(details?.description || "").replace(/\s+/g, " ").trim();
}

export function readBostaLiveDetails(raw: unknown): BostaLiveDetails {
  const root = bostaPayload(raw);
  const events = root?.TransitEvents || root?.timeline || root?.history || root?.trackingEvents;
  const list = Array.isArray(events) ? events : [];
  const last = list.length ? eventLine(list[list.length - 1]) : null;
  return {
    trackingNumber: root?.trackingNumber
      ? String(root.trackingNumber)
      : root?.tracking_number
        ? String(root.tracking_number)
        : root?.trackingNo
          ? String(root.trackingNo)
          : null,
    deliveryId: root?._id ? String(root._id) : null,
    status: readBostaStatus(raw),
    shippingFee: readBostaShippingFee(raw),
    cod: readAmount(root?.cod),
    lastEvent: last,
    placeLabel: readBostaPlaceLabel(raw),
    events: readBostaTransitEvents(raw),
  };
}

type ResolvedBostaCity = {
  id: string;
  code: string;
  nameAr: string;
  districtId?: string;
  districtName?: string;
  zoneId?: string;
  zoneName?: string;
};

function placesMatch(left: string, right: string) {
  const a = normalizeArabicCityKey(left);
  const b = normalizeArabicCityKey(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  return shorter.length >= 4 && longer.includes(shorter);
}

function pickCanonicalDistrictInZone(candidates: BostaDistrictOption[]): BostaDistrictOption | null {
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];
  const preferred =
    candidates.find((row) => {
      const key = normalizeArabicCityKey(`${row.nameAr} ${row.nameEn}`);
      return key.includes("مدينهالعبورالجديده") || key.includes("newobourcity");
    }) ||
    candidates.find((row) => row.dropOffAvailability !== false) ||
    candidates[0];
  return preferred;
}

function exactPlaceMatch(left: string, right: string) {
  const a = normalizeArabicCityKey(left);
  const b = normalizeArabicCityKey(right);
  return Boolean(a && b && a === b);
}

/** Match card area to a live Bosta district (exact name, zone name, then fuzzy). */
function districtQueriesForParty(party: CsBostaParty) {
  const area = party.area.trim();
  const queries: string[] = [];
  if (area && !areaIsGovernorateName(area, party.governorate)) queries.push(area);
  for (const hint of addressDistrictQueries(party.address)) {
    if (!queries.includes(hint)) queries.push(hint);
  }
  return queries;
}

function matchDistrictQueries(districts: BostaDistrictOption[], queries: string[]) {
  for (const query of queries) {
    const hit = matchBostaDistrictOption(districts, query);
    if (hit) return hit;
  }
  return null;
}

function matchBostaDistrictOption(
  districts: BostaDistrictOption[],
  area: string,
): BostaDistrictOption | null {
  const wanted = area.trim();
  if (!wanted || !districts.length) return null;

  const exactName = districts.find(
    (district) => exactPlaceMatch(district.nameAr, wanted) || exactPlaceMatch(district.nameEn, wanted),
  );
  if (exactName) return exactName;

  // Card often has the zone name (e.g. العبور) — pick a real district under that zone
  // before fuzzy district names like «عمارات العبور (مصر الجديدة)».
  const inZone = districts.filter(
    (district) =>
      exactPlaceMatch(String(district.zoneName || ""), wanted) ||
      placesMatch(String(district.zoneName || ""), wanted),
  );
  const fromZone = pickCanonicalDistrictInZone(inZone);
  if (fromZone) return fromZone;

  const looseName = districts.find(
    (district) => placesMatch(district.nameAr, wanted) || placesMatch(district.nameEn, wanted),
  );
  if (looseName) return looseName;

  // Wider: short tokens (3+) contained in Bosta district names (e.g. فيصل ↔ فيصل الجيزة).
  const key = normalizeArabicCityKey(wanted);
  if (key.length < 3) return null;
  return (
    districts.find((district) => {
      const ar = normalizeArabicCityKey(district.nameAr);
      const en = normalizeArabicCityKey(district.nameEn);
      return (
        (ar.length >= 3 && (ar.includes(key) || key.includes(ar))) ||
        (en.length >= 3 && (en.includes(key) || key.includes(en)))
      );
    }) || null
  );
}

function unmatchedDistrictMessage(area: string, governorate: string) {
  const areaLabel = area.trim() || "—";
  const govLabel = governorate.trim() || "المحافظة";
  return `المنطقة على الكارت «${areaLabel}» مش متطابقة عند بوسطة لـ${govLabel} — اختاري منطقة من القائمة.`;
}

function ambiguousDistrictMessage(area: string, cityNames: string[]) {
  const areaLabel = area.trim() || "—";
  const cities = cityNames.filter(Boolean).join("، ") || "مدن متعددة";
  return `المنطقة «${areaLabel}» موجودة في أكتر من مدينة عند بوسطة (${cities}) — اختاري المحافظة الصحيحة من القائمة.`;
}

/** Prefer Greater Cairo cities when rematching an unmatched area under the selected city. */
const CROSS_CITY_DISTRICT_PRIORITY = [
  "القاهرة",
  "cairo",
  "القاهره",
  "الجيزة",
  "giza",
  "القاهرة الجديدة",
  "new cairo",
  "القليوبية",
  "qalyubia",
];

function cityPriorityRank(city: BostaCityOption): number {
  const ar = normalizeArabicCityKey(city.nameAr);
  const en = normalizeArabicCityKey(city.nameEn);
  const idx = CROSS_CITY_DISTRICT_PRIORITY.findIndex(
    (token) => ar.includes(normalizeArabicCityKey(token)) || en.includes(normalizeArabicCityKey(token)),
  );
  return idx >= 0 ? idx : CROSS_CITY_DISTRICT_PRIORITY.length + 1;
}

function isGreaterCairoCity(city: BostaCityOption | null | undefined): boolean {
  return Boolean(city && cityPriorityRank(city) < CROSS_CITY_DISTRICT_PRIORITY.length);
}

/** True when the live city id still agrees with the card governorate text. */
function cityMatchesGovernorateText(city: BostaCityOption, governorate: string): boolean {
  const gov = governorate.trim();
  if (!gov) return true;
  if (placesMatch(city.nameAr, gov) || placesMatch(city.nameEn, gov)) return true;
  const known = findBostaCity(gov);
  const live = findBostaCity(city.nameAr) || findBostaCity(city.nameEn);
  if (known && live && known.code === live.code) return true;
  if (
    known?.nameAr &&
    (placesMatch(city.nameAr, known.nameAr) || placesMatch(city.nameEn, known.nameAr))
  ) {
    return true;
  }
  return false;
}

/**
 * Drop stale bostaCityId/districtId notes when they disagree with governorate text
 * (e.g. card says بني سويف but note still holds Cairo). Keep ids when they match.
 */
function reconcilePartyPlaceIds(party: CsBostaParty, cities: BostaCityOption[]): CsBostaParty {
  const cityId = String(party.cityId || "").trim();
  if (!cityId) return party;
  if (!cities.length) {
    return { ...party, cityId: undefined, districtId: undefined };
  }
  const idCity = cities.find((city) => city.id === cityId);
  if (!idCity) {
    return { ...party, cityId: undefined, districtId: undefined };
  }
  const gov = String(party.governorate || "").trim();
  if (!gov || cityMatchesGovernorateText(idCity, gov)) return party;
  return { ...party, cityId: undefined, districtId: undefined };
}

function orderCitiesForDistrictSearch(cities: BostaCityOption[], preferredCityId?: string) {
  const preferred = preferredCityId?.trim() || "";
  return [...cities].sort((a, b) => {
    if (preferred) {
      if (a.id === preferred && b.id !== preferred) return -1;
      if (b.id === preferred && a.id !== preferred) return 1;
    }
    return cityPriorityRank(a) - cityPriorityRank(b);
  });
}

type ResolvedDistrictHit = {
  city: BostaCityOption;
  districtId: string;
  districtName: string;
  zoneId?: string;
  zoneName?: string;
};

function hitFromDistrict(city: BostaCityOption, district: BostaDistrictOption): ResolvedDistrictHit {
  return {
    city,
    districtId: district.id,
    districtName: district.nameAr,
    ...(district.zoneId ? { zoneId: district.zoneId } : {}),
    ...(district.zoneName ? { zoneName: district.zoneName } : {}),
  };
}

async function resolveDistrictForCreate(
  party: CsBostaParty,
  cities: BostaCityOption[],
  preferredCity: BostaCityOption | null,
): Promise<{ ok: true } & ResolvedDistrictHit | { ok: false; message: string }> {
  const area = areaIsGovernorateName(party.area, party.governorate) ? "" : party.area.trim();
  const districtQueries = districtQueriesForParty(area ? { ...party, area } : { ...party, area: "" });
  const explicitCityId = String(party.cityId || "").trim();
  let explicitDistrictId = String(party.districtId || "").trim();

  const startCity =
    (explicitCityId ? cities.find((row) => row.id === explicitCityId) : null) || preferredCity;

  if (explicitCityId && explicitDistrictId) {
    const districtsResult = await getBostaDistrictOptions(explicitCityId);
    const city: BostaCityOption =
      cities.find((row) => row.id === explicitCityId) ||
      preferredCity || {
        id: explicitCityId,
        nameAr: party.governorate || "",
        nameEn: "",
      };
    if (districtsResult.ok) {
      const exact = districtsResult.districts.find((row) => row.id === explicitDistrictId);
      if (exact) {
        return { ok: true, ...hitFromDistrict(city, exact) };
      }
      // Stale note often stores a zone id — recover a real district under that zone first.
      const fromZone = pickCanonicalDistrictInZone(
        districtsResult.districts.filter((row) => row.zoneId === explicitDistrictId),
      );
      if (fromZone) {
        return { ok: true, ...hitFromDistrict(city, fromZone) };
      }
      // Unknown id — ignore and rematch by area name.
      explicitDistrictId = "";
    } else {
      return { ok: false, message: districtsResult.message };
    }
  }

  if (!area && !districtQueries.length) {
    if (!preferredCity?.id && !explicitCityId) {
      return {
        ok: false,
        message: `المحافظة على الكارت: ${party.governorate || "—"} — مش متطابقة عند بوسطة.`,
      };
    }
    return {
      ok: false,
      message: "اختاري المنطقة من قائمة بوسطة قبل إنشاء أو طباعة البوليصة.",
    };
  }

  if (startCity?.id) {
    const districtsResult = await getBostaDistrictOptions(startCity.id);
    if (!districtsResult.ok) {
      return { ok: false, message: districtsResult.message };
    }
    const hit = matchDistrictQueries(districtsResult.districts, districtQueries);
    if (hit) {
      return { ok: true, ...hitFromDistrict(startCity, hit) };
    }
  }

  // Cross-city rematch is only for Greater Cairo (e.g. العبور). Never pull بني سويف into القاهرة.
  if (!isGreaterCairoCity(startCity) && !isGreaterCairoCity(preferredCity)) {
    return {
      ok: false,
      message: unmatchedDistrictMessage(area, startCity?.nameAr || party.governorate),
    };
  }

  async function collectHits(pool: BostaCityOption[]) {
    const hits: Array<{ city: BostaCityOption; district: BostaDistrictOption }> = [];
    for (const city of pool) {
      const districtsResult = await getBostaDistrictOptions(city.id);
      if (!districtsResult.ok) continue;
      const hit = matchDistrictQueries(districtsResult.districts, districtQueries);
      if (hit) hits.push({ city, district: hit });
    }
    return hits;
  }

  const ordered = orderCitiesForDistrictSearch(cities, startCity?.id).filter(
    (city) => !startCity?.id || city.id !== startCity.id,
  );
  // Within GCA only — do not scan remaining governorates into Cairo hits.
  const priorityCities = ordered.filter(
    (city) => cityPriorityRank(city) < CROSS_CITY_DISTRICT_PRIORITY.length,
  );

  const hits = await collectHits(priorityCities);

  if (hits.length === 1) {
    return { ok: true, ...hitFromDistrict(hits[0].city, hits[0].district) };
  }
  if (hits.length > 1) {
    const uniqueCities = [...new Map(hits.map((row) => [row.city.id, row.city.nameAr])).values()];
    return { ok: false, message: ambiguousDistrictMessage(area, uniqueCities) };
  }

  return {
    ok: false,
    message: unmatchedDistrictMessage(area || districtQueries[0] || party.area, startCity?.nameAr || party.governorate),
  };
}

function customerAddress(party: CsBostaParty, city: ResolvedBostaCity) {
  // With a resolved districtId, keep the payload minimal — zone/zoneId can conflict
  // and trigger Bosta "District Not Found" even when the district id is valid.
  if (city.districtId) {
    return {
      city: city.id,
      districtId: city.districtId,
      firstLine: party.address,
      secondLine: party.landmarks || "",
    };
  }
  return {
    city: city.id,
    ...(city.zoneId ? { zoneId: city.zoneId } : {}),
    zone: city.zoneName || city.districtName || party.area || city.nameAr,
    firstLine: party.address,
    secondLine: party.landmarks || party.area || "",
  };
}

function parcelSpecs(description: string | undefined, itemsCount: number | undefined) {
  const text = String(description || "").trim().slice(0, 500) || "شحنة سوكانى";
  return {
    packageType: "Parcel" as const,
    size: "SMALL" as const,
    packageDetails: {
      description: text,
      itemsCount: Math.max(1, Math.round(Number(itemsCount) || 1)),
    },
  };
}

export function buildCsBostaDeliveryPayload(party: CsBostaParty, city: ResolvedBostaCity) {
  const { firstName, lastName } = splitCustomerName(party.name);
  const receiver = {
    firstName,
    lastName,
    phone: normalizePhone(party.phone),
    ...(party.secondPhone ? { secondPhone: normalizePhone(party.secondPhone) } : {}),
  };
  const notes = party.notes || party.landmarks || "";
  const tail = {
    receiver,
    businessReference: party.reference,
    notes,
    webhookUrl: buildBostaWebhookUrl(),
  };
  if (party.deliveryKind === "return" || party.deliveryKind === "exchange") {
    return {
      ...deskFulfillmentDeliveryFields({
        kind: party.deliveryKind,
        cod: party.cod,
        description: party.description || "",
        itemsCount: party.itemsCount || 1,
        address: customerAddress(party, city),
      }),
      ...tail,
    };
  }
  return {
    type: 10,
    cod: party.cod,
    specs: parcelSpecs(party.description, party.itemsCount),
    dropOffAddress: customerAddress(party, city),
    ...tail,
  };
}

export async function createCsBostaDelivery(partyInput: CsBostaParty): Promise<BostaDeliveryResult> {
  const citiesResult = await getBostaCityOptions();
  if (!citiesResult.ok || !citiesResult.cities.length) {
    return {
      ok: false,
      message: citiesResult.ok
        ? `المحافظة على الكارت: ${partyInput.governorate || "—"} — مش متطابقة عند بوسطة.`
        : "تعذر جلب مدن بوسطة. جرّبي تاني.",
    };
  }
  const party = reconcilePartyPlaceIds(partyInput, citiesResult.cities);
  const partyCityId = String(party.cityId || "").trim();
  const partyDistrictId = String(party.districtId || "").trim();
  const liveCity =
    (partyCityId ? citiesResult.cities.find((city) => city.id === partyCityId) : null) ||
    matchBostaCityOption(citiesResult.cities, party.governorate);
  if (!liveCity?.id && !(partyCityId && partyDistrictId)) {
    return {
      ok: false,
      message: `المحافظة على الكارت: ${party.governorate || "—"} — مش متطابقة عند بوسطة.`,
    };
  }
  const resolved = await resolveDistrictForCreate(party, citiesResult.cities, liveCity);
  if (!resolved.ok) {
    return { ok: false, message: resolved.message };
  }
  if (!resolved.districtId) {
    return {
      ok: false,
      message: unmatchedDistrictMessage(party.area, resolved.city.nameAr || party.governorate),
    };
  }
  const mapped = findBostaCity(resolved.city.nameAr || party.governorate);
  const cityNameAr = resolved.city.nameAr || mapped?.nameAr || party.governorate;
  const city: ResolvedBostaCity = {
    id: resolved.city.id,
    code: mapped?.code || resolved.city.id,
    nameAr: cityNameAr,
    ...(resolved.districtId
      ? { districtId: resolved.districtId, districtName: resolved.districtName }
      : {}),
    ...(resolved.zoneId ? { zoneId: resolved.zoneId } : {}),
    ...(resolved.zoneName ? { zoneName: resolved.zoneName } : {}),
  };
  const result = await bostaFetch<{ _id?: string; trackingNumber?: string }>("/deliveries", {
    method: "POST",
    body: JSON.stringify(buildCsBostaDeliveryPayload(party, city)),
  });
  if (!result.ok) {
    if (/district\s*not\s*found/i.test(result.message)) {
      return {
        ok: false,
        message:
          "بوسطة رفضت المنطقة المختارة (District Not Found) — أعيدي اختيار المنطقة من القائمة ثم أنشئي.",
      };
    }
    return { ok: false, message: result.message };
  }
  const details = readBostaLiveDetails(result.data);
  const trackingNumber = details.trackingNumber || "";
  const live = trackingNumber ? await fetchCsBostaDelivery(trackingNumber) : null;
  const liveRaw = live?.ok ? live.data : result.data;
  const place = readWaybillEditFields(liveRaw);
  const verifiedCity = citiesResult.cities.find((row) => row.id === place.cityId) || null;
  const cityOk =
    (verifiedCity && cityMatchesGovernorateText(verifiedCity, party.governorate)) ||
    placesMatch(place.cityName, party.governorate) ||
    Boolean(
      findBostaCity(place.cityName) &&
        findBostaCity(party.governorate) &&
        findBostaCity(place.cityName)?.code === findBostaCity(party.governorate)?.code,
    );
  if (place.cityId || place.cityName) {
    if (!cityOk) {
      return {
        ok: false,
        message: `مدينة بوسطة «${place.cityName || place.cityId}» مش مطابقة لمحافظة الكارت «${party.governorate}».`,
        trackingNumber: trackingNumber || undefined,
        deliveryId: details.deliveryId || undefined,
        raw: liveRaw,
      };
    }
    if (!place.districtId) {
      return {
        ok: false,
        message: "بوسطة أنشأت البوليصة من غير منطقة حقيقية. اختاري المنطقة من قائمة بوسطة.",
        trackingNumber: trackingNumber || undefined,
        deliveryId: details.deliveryId || undefined,
        raw: liveRaw,
      };
    }
  }
  return {
    ok: true,
    message: "تم إنشاء بوليصة بوسطة.",
    deliveryId: details.deliveryId || undefined,
    trackingNumber: trackingNumber || undefined,
    raw: liveRaw,
    resolvedCityId: city.id,
    resolvedDistrictId: resolved.districtId || undefined,
    resolvedCityName: cityNameAr,
    resolvedDistrictName: resolved.districtName || undefined,
  };
}

export function readBostaDropOffPlace(raw: unknown) {
  const fields = readWaybillEditFields(raw);
  return {
    cityId: fields.cityId,
    cityName: fields.cityName,
    districtId: fields.districtId,
    districtName: fields.districtName,
    zoneName: fields.zoneName,
  };
}

export function bostaPlaceMatchesGovernorate(cityName: string, governorate: string) {
  if (placesMatch(cityName, governorate)) return true;
  const live = findBostaCity(cityName);
  const wanted = findBostaCity(governorate);
  return Boolean(live && wanted && live.code === wanted.code);
}

function bostaDialPhone(phone: string) {
  const key = bostaPhoneKey(phone);
  if (!key) return "";
  if (key.length === 10) return `0${key}`;
  if (key.length === 11 && key.startsWith("0")) return key;
  return key;
}

function compactPlace(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, "");
}

function readWaybillEditFields(raw: unknown) {
  const root = bostaPayload(raw);
  const drop =
    asRecord(root?.dropOffAddress) ||
    asRecord(root?.dropoffAddress) ||
    asRecord(root?.pickupAddress) ||
    asRecord(root?.pickup_address) ||
    {};
  const cityValue = drop.city;
  const cityRecord = asRecord(cityValue);
  const zoneValue = drop.zone;
  const zoneRecord = asRecord(zoneValue);
  const districtValue = drop.district;
  const districtRecord = asRecord(districtValue);
  const receiver = asRecord(root?.receiver) || {};
  return {
    cityId: cityRecord
      ? String(cityRecord._id || cityRecord.id || cityRecord.code || "").trim()
      : String(cityValue || "").trim(),
    cityName: cityRecord
      ? String(cityRecord.nameAr || cityRecord.name || cityRecord.nameEn || "").trim()
      : "",
    zoneId: String(drop.zoneId || zoneRecord?._id || zoneRecord?.id || "").trim(),
    districtId: String(drop.districtId || districtRecord?._id || districtRecord?.id || "").trim(),
    districtName: districtRecord
      ? String(districtRecord.nameAr || districtRecord.name || districtRecord.nameEn || "").trim()
      : "",
    zoneName:
      typeof zoneValue === "string"
        ? zoneValue.trim()
        : String(zoneRecord?.nameAr || zoneRecord?.name || zoneRecord?.nameEn || "").trim(),
    firstLine: String(drop.firstLine || "").trim(),
    secondLine: String(drop.secondLine || "").trim(),
    phone: String(receiver.phone || "").trim(),
    secondPhone: String(receiver.secondPhone || "").trim(),
  };
}

function matchBostaCityOption(cities: BostaCityOption[], governorate: string) {
  const known = findBostaCity(governorate);
  const wantedKeys = new Set(
    [governorate, known?.nameAr || ""]
      .map(normalizeArabicCityKey)
      .filter(Boolean),
  );
  const exact =
    cities.find((city) => {
      const live = findBostaCity(city.nameAr) || findBostaCity(city.nameEn);
      if (known && live?.code === known.code) return true;
      return (
        wantedKeys.has(normalizeArabicCityKey(city.nameAr)) ||
        wantedKeys.has(normalizeArabicCityKey(city.nameEn))
      );
    }) || null;
  if (exact) return exact;

  // Fuzzy: spelling drift between card Arabic and live Bosta city names.
  return (
    cities.find((city) => {
      if (placesMatch(city.nameAr, governorate) || placesMatch(city.nameEn, governorate)) return true;
      if (
        known?.nameAr &&
        (placesMatch(city.nameAr, known.nameAr) || placesMatch(city.nameEn, known.nameAr))
      ) {
        return true;
      }
      return false;
    }) || null
  );
}

function bostaBodyFailure(data: unknown) {
  const root = asRecord(data);
  if (!root) return "";
  const nested = asRecord(root.data);
  const failed = root.success === false || root.failed === true || nested?.success === false;
  if (!failed) return "";
  return String(root.message || nested?.message || root.error || "بوسطة رفضت تعديل البوليصة.").trim();
}

function editFieldStuck(before: string, wanted: string, after: string, phone = false) {
  const norm = phone
    ? (value: string) => bostaPhoneKey(value)
    : (value: string) => value.trim().replace(/\s+/g, " ");
  const previous = norm(before);
  const next = norm(wanted);
  const seen = norm(after);
  if (!next || previous === next) return false;
  return seen === previous && seen !== next;
}

export async function updateBostaDeliveryCod(
  trackingNumber: string,
  cod: number,
  itemsCount?: number,
  description?: string | null,
) {
  const current = await fetchCsBostaDelivery(trackingNumber);
  if (!current.ok) return { ok: false as const, message: current.message };
  const deliveryId = readBostaLiveDetails(current.data).deliveryId;
  const count = Math.round(Number(itemsCount) || 0);
  const text = String(description || readBostaPackageDescription(current.data) || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
  const packageDetails: { itemsCount?: number; description?: string } = {};
  if (count > 0) packageDetails.itemsCount = count;
  if (text) packageDetails.description = text;
  const body = JSON.stringify({
    cod,
    ...(Object.keys(packageDetails).length
      ? { specs: { packageType: "Parcel", size: "SMALL", packageDetails } }
      : {}),
  });
  const put = (path: string) => bostaFetch(path, { method: "PUT", body });
  let result = deliveryId
    ? await put(`/deliveries/${encodeURIComponent(deliveryId)}`)
    : await put(`/deliveries/business/${encodeURIComponent(trackingNumber)}`);
  if (!result.ok && deliveryId && /cannot put|404/i.test(result.message)) {
    result = await put(`/deliveries/business/${encodeURIComponent(trackingNumber)}`);
  }
  if (!result.ok) return { ok: false as const, message: result.message };
  return { ok: true as const };
}

const AWB_FILE_KEYS = ["data", "url", "link", "shortLink", "shortenUrl", "awb", "pdf", "file"];

function pdfMagic(bytes: Uint8Array) {
  return bytes.byteLength >= 4 && Buffer.from(bytes.subarray(0, 4)).toString("utf8") === "%PDF";
}

function decodePdfBase64(value: string) {
  const trimmed = value.trim().replace(/^data:application\/pdf;base64,/i, "").replace(/\s+/g, "");
  if (trimmed.length < 80) return null;
  try {
    const bytes = new Uint8Array(Buffer.from(trimmed, "base64"));
    return pdfMagic(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

async function pdfFromAwbValue(value: unknown, depth = 0): Promise<Uint8Array | null> {
  if (depth > 6 || value == null) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("%PDF")) return new Uint8Array(Buffer.from(trimmed, "latin1"));
    if (/^https?:\/\//i.test(trimmed)) {
      const file = await fetch(trimmed, { cache: "no-store" });
      if (!file.ok) return null;
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (pdfMagic(bytes)) return bytes;
      const nested = Buffer.from(bytes).toString("utf8").trim();
      if (nested.startsWith("{") || nested.startsWith("[")) {
        try {
          return await pdfFromAwbValue(JSON.parse(nested), depth + 1);
        } catch {
          return null;
        }
      }
      return decodePdfBase64(nested);
    }
    return decodePdfBase64(trimmed);
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = await pdfFromAwbValue(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of AWB_FILE_KEYS) {
      if (!(key in record)) continue;
      const found = await pdfFromAwbValue(record[key], depth + 1);
      if (found) return found;
    }
    for (const nested of Object.values(record)) {
      const found = await pdfFromAwbValue(nested, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

async function readAwbPdf(response: Response) {
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (pdfMagic(bytes)) return bytes;
  const text = Buffer.from(bytes).toString("utf8").trim();
  if (text.startsWith("%PDF")) return new Uint8Array(Buffer.from(text, "latin1"));
  if (!text.startsWith("{") && !text.startsWith("[")) return decodePdfBase64(text);
  try {
    return await pdfFromAwbValue(JSON.parse(text));
  } catch {
    return null;
  }
}

const LABEL_WIDTH = (100 * 72) / 25.4;
const LABEL_HEIGHT = (150 * 72) / 25.4;

async function fitAwbToLabel(bytes: Uint8Array) {
  const source = await PDFDocument.load(bytes);
  const pages = source.getPages();
  if (pages.length === 1) {
    const { width, height } = pages[0].getSize();
    const nearWidth = Math.abs(width - LABEL_WIDTH) < 4;
    const nearHeight = Math.abs(height - LABEL_HEIGHT) < 4;
    if (nearWidth && nearHeight) return bytes;
  }
  const output = await PDFDocument.create();
  const pageIndexes = source.getPageIndices();
  const embedded = await output.embedPdf(source, pageIndexes);
  embedded.forEach((page) => {
    const target = output.addPage([LABEL_WIDTH, LABEL_HEIGHT]);
    const scale = Math.min(LABEL_WIDTH / page.width, LABEL_HEIGHT / page.height);
    const width = page.width * scale;
    const height = page.height * scale;
    target.drawPage(page, {
      x: (LABEL_WIDTH - width) / 2,
      y: (LABEL_HEIGHT - height) / 2,
      width,
      height,
    });
  });
  return new Uint8Array(await output.save());
}

async function requestBostaAwb(tracking: string, method: "POST" | "GET") {
  const url =
    method === "GET"
      ? `${bostaBaseUrl}/api/v2/deliveries/mass-awb?trackingNumbers=${encodeURIComponent(tracking)}&requestedAwbType=A6&lang=ar`
      : `${bostaBaseUrl}/api/v2/deliveries/mass-awb`;
  return fetch(url, {
    method,
    headers: {
      Authorization: bostaApiKey!,
      ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
    },
    body: method === "POST" ? JSON.stringify({ trackingNumbers: tracking, requestedAwbType: "A6", lang: "ar" }) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
}

const awbPdfCache = new Map<string, { at: number; bytes: Uint8Array }>();
const AWB_PDF_CACHE_MS = 45_000;

export async function fetchBostaAwbPdf(trackingNumber: string) {
  const tracking = trackingNumber.trim();
  if (!tracking) return { ok: false as const, message: "مفيش بوليصة بوسطة للطباعة." };
  if (!hasBostaCredentials()) {
    return { ok: false as const, message: "مفتاح Bosta API غير موجود. أضف BOSTA_API_KEY في متغيرات البيئة." };
  }
  const cached = awbPdfCache.get(tracking);
  if (cached && Date.now() - cached.at < AWB_PDF_CACHE_MS) {
    return { ok: true as const, bytes: cached.bytes };
  }
  try {
    // Prefer GET (idempotent mass-awb); fall back to POST only if needed.
    const fetched = await readAwbPdf(await requestBostaAwb(tracking, "GET"));
    if (fetched) {
      const bytes = await fitAwbToLabel(fetched);
      awbPdfCache.set(tracking, { at: Date.now(), bytes });
      return { ok: true as const, bytes };
    }
    const posted = await readAwbPdf(await requestBostaAwb(tracking, "POST"));
    if (posted) {
      const bytes = await fitAwbToLabel(posted);
      awbPdfCache.set(tracking, { at: Date.now(), bytes });
      return { ok: true as const, bytes };
    }
    return { ok: false as const, message: "بوسطة أنشأت البوليصة من غير ملف للطباعة." };
  } catch {
    return { ok: false as const, message: "تعذر الاتصال ببوسطة لطباعة البوليصة." };
  }
}

/** Fetch and merge multiple Bosta A6 labels into one PDF. */
export async function fetchBostaAwbPdfMany(trackingNumbers: string[]) {
  const trackings = [...new Set(trackingNumbers.map((t) => String(t || "").trim()).filter(Boolean))].slice(0, 80);
  if (!trackings.length) return { ok: false as const, message: "مفيش بوليصة بوسطة للطباعة." };
  if (trackings.length === 1) return fetchBostaAwbPdf(trackings[0]);

  const parts: Uint8Array[] = [];
  const failed: string[] = [];
  for (const tracking of trackings) {
    const printed = await fetchBostaAwbPdf(tracking);
    if (printed.ok) parts.push(printed.bytes);
    else failed.push(tracking);
  }
  if (!parts.length) {
    return { ok: false as const, message: "تعذر جلب بوالص بوسطة للطباعة." };
  }
  try {
    const output = await PDFDocument.create();
    for (const bytes of parts) {
      const src = await PDFDocument.load(bytes);
      const pages = await output.copyPages(src, src.getPageIndices());
      pages.forEach((page) => output.addPage(page));
    }
    const merged = new Uint8Array(await output.save());
    return {
      ok: true as const,
      bytes: merged,
      printedCount: parts.length,
      failedTrackings: failed,
    };
  } catch {
    return { ok: false as const, message: "تعذر دمج ملفات بوسطة للطباعة." };
  }
}

export async function updateCsBostaDelivery(trackingNumber: string, partyInput: CsBostaParty) {
  const current = await fetchCsBostaDelivery(trackingNumber);
  if (!current.ok) {
    return { ok: false as const, locked: false, message: current.message };
  }
  const before = readWaybillEditFields(current.data);
  const deliveryId = readBostaLiveDetails(current.data).deliveryId;
  const citiesResult = await getBostaCityOptions();
  const cities = citiesResult.ok ? citiesResult.cities : [];
  const party = reconcilePartyPlaceIds(partyInput, cities);
  const explicitCityId = String(party.cityId || "").trim();
  const explicitDistrictId = String(party.districtId || "").trim();
  const nameCity = matchBostaCityOption(cities, party.governorate);
  const requestedCity =
    (explicitCityId ? cities.find((city) => city.id === explicitCityId) : null) || nameCity;
  let cityToSend = "";
  if (nameCity?.id) {
    // Prefer governorate text over any leftover note id (already reconciled above).
    cityToSend = nameCity.id;
  } else if (requestedCity?.id) {
    cityToSend = requestedCity.id;
  } else if (explicitCityId) {
    cityToSend = explicitCityId;
  } else {
    const mapped = findBostaCity(party.governorate);
    if (mapped) {
      const byMappedName = matchBostaCityOption(cities, mapped.nameAr);
      cityToSend = byMappedName?.id || mapped.code;
    } else {
      const cardGov = String(party.governorate || "").trim();
      const storedName = String(before.cityName || "").trim();
      if (cardGov && storedName && !placesMatch(cardGov, storedName)) {
        return {
          ok: false as const,
          locked: false,
          message: `المحافظة على الكارت: ${cardGov} — مش متطابقة عند بوسطة.`,
        };
      }
      if (!before.cityId) {
        return {
          ok: false as const,
          locked: false,
          message: `المحافظة «${party.governorate || "—"}» غير معروفة عند بوسطة.`,
        };
      }
      cityToSend = before.cityId;
    }
  }

  const cityChanged = Boolean(before.cityId) && Boolean(cityToSend) && before.cityId !== cityToSend;
  const areaChanged =
    Boolean(party.area) &&
    ((before.zoneName && !placesMatch(party.area, before.zoneName)) ||
      (!before.zoneName && !placesMatch(party.area, before.secondLine)));
  let zoneId = before.zoneId;
  let districtId = before.districtId;
  let zoneName = before.zoneName;
  let matchedArea = false;
  let cityLabel = nameCity?.nameAr || requestedCity?.nameAr || party.governorate || before.cityName || "المحافظة";

  // Never keep a Cairo (or other) districtId after the city was corrected.
  if (cityChanged) {
    zoneId = "";
    districtId = "";
    zoneName = "";
  }

  if (explicitCityId && explicitDistrictId) {
    cityToSend = explicitCityId;
    districtId = explicitDistrictId;
    matchedArea = true;
    zoneId = "";
    zoneName = "";
    cityLabel =
      cities.find((city) => city.id === explicitCityId)?.nameAr || cityLabel;
  } else {
    const shouldRematchArea = areaChanged || cityChanged || !districtId || Boolean(addressDistrictQueries(party.address).length);
    if (shouldRematchArea) {
      const preferred =
        cities.find((city) => city.id === cityToSend) || nameCity || requestedCity || null;
      const resolved = await resolveDistrictForCreate(party, cities, preferred);
      if (!resolved.ok) {
        return { ok: false as const, locked: false, message: resolved.message };
      }
      if (!resolved.districtId) {
        return {
          ok: false as const,
          locked: false,
          message: unmatchedDistrictMessage(party.area, cityLabel),
        };
      }
      cityToSend = resolved.city.id;
      districtId = resolved.districtId;
      matchedArea = true;
      zoneName = "";
      zoneId = "";
      cityLabel = resolved.city.nameAr || cityLabel;
    }
  }

  const secondLine =
    [party.landmarks || "", (areaChanged || cityChanged) && !matchedArea ? party.area : ""]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(" — ") || before.secondLine;
  const { firstName, lastName } = splitCustomerName(party.name);
  const phone = bostaDialPhone(party.phone);
  const secondPhone = party.secondPhone ? bostaDialPhone(party.secondPhone) : "";
  const dropOffAddress: Record<string, unknown> = {
    city: cityToSend,
    firstLine: party.address,
    secondLine,
  };
  if (zoneId) dropOffAddress.zoneId = zoneId;
  if (districtId) dropOffAddress.districtId = districtId;
  if (!zoneId && !districtId && zoneName) dropOffAddress.zone = zoneName;

  const receiver = {
    firstName,
    lastName,
    phone,
    ...(secondPhone ? { secondPhone } : {}),
  };
  const notes = party.notes || party.landmarks || "";
  const fulfillment =
    party.deliveryKind === "return" || party.deliveryKind === "exchange"
      ? deskFulfillmentDeliveryFields({
          kind: party.deliveryKind,
          cod: party.cod,
          description: party.description || "",
          itemsCount: party.itemsCount || 1,
          address: dropOffAddress,
        })
      : null;
  const body = fulfillment
    ? { receiver, notes, ...fulfillment }
    : {
        receiver,
        dropOffAddress,
        notes,
        cod: party.cod,
        specs: parcelSpecs(party.description, party.itemsCount),
      };
  const putDelivery = (path: string) =>
    bostaFetch(path, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  let result = deliveryId
    ? await putDelivery(`/deliveries/${encodeURIComponent(deliveryId)}`)
    : await putDelivery(`/deliveries/business/${encodeURIComponent(trackingNumber)}`);
  if (!result.ok && deliveryId && /cannot put|404/i.test(result.message)) {
    result = await putDelivery(`/deliveries/business/${encodeURIComponent(trackingNumber)}`);
  }
  if (!result.ok) {
    if (/district\s*not\s*found/i.test(result.message)) {
      return {
        ok: false as const,
        locked: false,
        message: unmatchedDistrictMessage(party.area, cityLabel),
      };
    }
    const routeError = /cannot put|cannot get|404/i.test(result.message);
    const locked = !routeError && /picked|not allowed|already|terminated|received/i.test(result.message);
    return {
      ok: false as const,
      locked,
      message: locked ? "بوسطة قفلت تعديل البوليصة بعد استلام المندوب." : result.message,
    };
  }
  const rejected = bostaBodyFailure(result.data);
  if (rejected) {
    return { ok: false as const, locked: false, message: rejected };
  }

  const live = await fetchCsBostaDelivery(trackingNumber);
  const after = readWaybillEditFields(live.ok ? live.data : result.data);
  const unchanged =
    editFieldStuck(before.phone, party.phone, after.phone, true) ||
    editFieldStuck(before.firstLine, party.address, after.firstLine) ||
    (secondPhone ? editFieldStuck(before.secondPhone, party.secondPhone || "", after.secondPhone, true) : false);
  if (unchanged) {
    return {
      ok: false as const,
      locked: false,
      message: "بوسطة قبلت الطلب لكن العنوان أو التليفون ما تغيّروش على البوليصة.",
    };
  }
  const liveCity = cities.find((city) => city.id === after.cityId) || null;
  const cityOk =
    (liveCity && cityMatchesGovernorateText(liveCity, party.governorate)) ||
    placesMatch(after.cityName, party.governorate) ||
    Boolean(findBostaCity(after.cityName) && findBostaCity(party.governorate) && findBostaCity(after.cityName)?.code === findBostaCity(party.governorate)?.code);
  if (!cityOk) {
    return {
      ok: false as const,
      locked: false,
      message: `مدينة بوسطة «${after.cityName || after.cityId || "—"}» مش مطابقة لمحافظة الكارت «${party.governorate || "—"}». الطباعة اتوقفت.`,
      raw: live.ok ? live.data : result.data,
    };
  }
  if (!after.districtId) {
    return {
      ok: false as const,
      locked: false,
      message: "بوسطة لسه من غير منطقة حقيقية. اختاري المنطقة من قائمة بوسطة ثم أعيدي المحاولة.",
      raw: live.ok ? live.data : result.data,
    };
  }

  const expectedCod = Math.max(0, Math.round(Number(party.cod) * 100) / 100);
  if (Number.isFinite(expectedCod)) {
    const codPush = await updateBostaDeliveryCod(
      trackingNumber,
      expectedCod,
      party.itemsCount,
      party.description,
    );
    if (!codPush.ok) {
      const locked = /picked|not allowed|already|terminated|received|قفل/i.test(codPush.message);
      return {
        ok: false as const,
        locked,
        message: locked
          ? "بوسطة قفلت تعديل قيمة التحصيل بعد استلام المندوب."
          : codPush.message || "تعذر تحديث قيمة التحصيل عند بوسطة.",
      };
    }
    const afterCod = await fetchCsBostaDelivery(trackingNumber);
    const liveCod = afterCod.ok ? readBostaLiveDetails(afterCod.data).cod : null;
    if (liveCod == null || Math.abs(liveCod - expectedCod) >= 1) {
      return {
        ok: false as const,
        locked: false,
        message: `قيمة التحصيل على بوسطة (${liveCod == null ? "—" : liveCod}) مش مطابقة للمطلوب (${expectedCod}).`,
        raw: afterCod.ok ? afterCod.data : live.ok ? live.data : result.data,
      };
    }
    return {
      ok: true as const,
      locked: false,
      message: "تم تحديث بوليصة بوسطة.",
      raw: afterCod.ok ? afterCod.data : live.ok ? live.data : result.data,
    };
  }

  return {
    ok: true as const,
    locked: false,
    message: "تم تحديث بوليصة بوسطة.",
    raw: live.ok ? live.data : result.data,
  };
}

export type BostaReceivedReturn = {
  trackingNumber: string;
  status: string;
  statusLabel: string;
  customerName: string;
  phone: string;
  businessReference: string;
  receivedAt: string;
};

function returnedToBusiness(status: string) {
  const key = normalizeBostaStatus(status);
  return key === "46" || key === "returned_to_business";
}

function rowPhone(row: Record<string, unknown>) {
  const receiver = asRecord(row.receiver) || {};
  return String(receiver.phone || row.phone || row.receiverPhone || "").trim();
}

function returnReceivedAt(row: Record<string, unknown>) {
  const events = readBostaTransitEvents(row);
  const hit = [...events].reverse().find((event) => returnedToBusiness(event.status) || /رجعت للراسل|returned to business/i.test(event.label));
  if (hit?.at) return hit.at;
  const state = asRecord(row.state);
  for (const value of [row.returnedAt, row.returnedToBusinessAt, row.changedToRTODate, state?.receivedAt, row.updatedAt]) {
    const text = String(value || "").trim();
    if (text) return text;
  }
  return "";
}

/** Deliveries Bosta marks as returned to the sender. The caller keeps receipts inside the Cairo range. */
export async function listBostaReturnedToBusiness(range?: { from: string; to: string }): Promise<
  { ok: true; rows: BostaReceivedReturn[] } | { ok: false; message: string }
> {
  const from = range?.from || "";
  const to = range?.to || "";
  const errors: string[] = [];
  const collected: Record<string, unknown>[] = [];
  const seenKeys = new Set<string>();
  const remember = (raw: unknown) => {
    let added = 0;
    for (const row of deliveryRecords(raw)) {
      const key = rowTracking(row) || JSON.stringify(row).slice(0, 80);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      collected.push(row);
      added += 1;
    }
    return added;
  };
  const dateBody = from && to
    ? { dateFrom: from, dateTo: to, fromDate: from, toDate: to, startDate: from, endDate: to, updatedAtStart: from, updatedAtEnd: to }
    : {};
  for (let page = 0; page < 3; page += 1) {
    const params = new URLSearchParams({ pageNumber: String(page), pageLimit: "200", state: "46" });
    if (from) params.set("dateFrom", from);
    if (to) params.set("dateTo", to);
    const listed = await bostaFetch(`/deliveries?${params.toString()}`);
    if (!listed.ok) {
      if (page === 0) errors.push(listed.message);
      break;
    }
    const added = remember(listed.data);
    if (added < 200) break;
  }
  for (let page = 0; page < 3; page += 1) {
    const searched = await bostaFetch("/deliveries/search", {
      method: "POST",
      body: JSON.stringify({
        state: 46,
        stateCodes: ["46"],
        states: [46, "46", "returned_to_business"],
        pageNumber: page,
        page: page + 1,
        pageLimit: 200,
        limit: 200,
        ...dateBody,
      }),
    });
    if (!searched.ok) {
      if (page === 0 && !collected.length) errors.push(searched.message);
      break;
    }
    const added = remember(searched.data);
    if (added < 200) break;
  }
  if (!collected.length && errors.length) return { ok: false, message: errors[0] };

  const seen = new Set<string>();
  const rows: BostaReceivedReturn[] = [];
  for (const row of collected) {
    const status = readBostaStatus(row) || "";
    if (!returnedToBusiness(status)) continue;
    const trackingNumber = rowTracking(row) || "";
    if (!trackingNumber || seen.has(trackingNumber)) continue;
    seen.add(trackingNumber);
    rows.push({
      trackingNumber,
      status,
      statusLabel: getBostaStatusLabelAr(status),
      customerName: rowName(row).trim(),
      phone: rowPhone(row),
      businessReference: rowBusinessReference(row),
      receivedAt: returnReceivedAt(row),
    });
  }
  return { ok: true, rows };
}

export type BostaHeadingKind = "refused" | "return" | "exchange";

export type BostaHeadingReturn = {
  trackingNumber: string;
  kind: BostaHeadingKind;
  reasonText: string;
  customerName: string;
  phone: string;
  businessReference: string;
  statusLabel: string;
  updatedAt: string;
  sourceState: string;
};

const HEADING_TO_YOU_CODE = "41:R,C,E,S,PC";

function headingKind(row: Record<string, unknown>): BostaHeadingKind | "" {
  const type = asRecord(row.type);
  const code = String(type?.code ?? type?.value ?? row.type ?? "").trim();
  if (code === "30" || /exchange/i.test(code)) return "exchange";
  if (code === "25" || /customer return pickup|crp/i.test(code)) return "return";
  if (code === "20" || code.toLowerCase() === "rto") return "refused";
  return "";
}

function headingReason(row: Record<string, unknown>) {
  const state = asRecord(row.state);
  const type = asRecord(row.type);
  const text = String(state?.exceptionReason || row.exceptionReason || type?.value || state?.value || "").trim();
  return text.slice(0, 180);
}

/**
 * «تم استلام الأوردر» من بوسطة = حصل pickup من المحل.
 * State 21 (Picked up) قصير العمر؛ الشحنات تتحوّل بسرعة لـ 24/30/41/45.
 * نجيب الحالات اللي بعد الاستلام ونفلتر بـ state.pickedUpTime على فترة القاهرة.
 */
export const BOSTA_POST_PICKUP_STATE_CODES = ["21", "24", "30", "41", "45", "46", "47", "48", "49"] as const;

export type BostaPickedUpDelivery = {
  trackingNumber: string;
  status: string;
  statusLabel: string;
  customerName: string;
  phone: string;
  businessReference: string;
  pickedUpAt: string;
  updatedAt: string;
};

function rowPickedUpAt(row: Record<string, unknown>) {
  const state = asRecord(row.state) || {};
  const received = asRecord(state.receivedAtWarehouse) || {};
  for (const value of [
    state.pickedUpTime,
    row.pickedUpTime,
    row.pickedUpAt,
    received.time,
    state.receivedAt,
  ]) {
    const text = String(value || "").trim();
    if (text) return text;
  }
  return "";
}

export type BostaDeliveredDelivery = {
  trackingNumber: string;
  status: string;
  statusLabel: string;
  customerName: string;
  phone: string;
  businessReference: string;
  deliveredAt: string;
  updatedAt: string;
};

function rowDeliveredAt(row: Record<string, unknown>) {
  const state = asRecord(row.state) || {};
  const delivered = asRecord(state.deliveredAt) || asRecord(row.deliveredAt) || {};
  const delivering = asRecord(state.delivering) || {};
  for (const value of [
    state.deliveryTime,
    delivering.time,
    row.confirmedDeliveryAt,
    state.deliveredAt,
    delivered.time,
    delivered.date,
    row.deliveredAt,
    row.deliveryDate,
    row.changedToDeliveredDate,
    state.timestamp,
    row.updatedAt,
  ]) {
    if (value && typeof value === "object") {
      const nested = asRecord(value);
      const nestedTime = String(nested?.time || nested?.date || "").trim();
      if (nestedTime) return nestedTime;
      continue;
    }
    const text = String(value || "").trim();
    if (text) return text;
  }
  return "";
}

function isDeliveredStateCode(status: string) {
  const key = String(status || "")
    .trim()
    .toLowerCase();
  return key === "45" || key === "delivered" || key.includes("delivered");
}

const BOSTA_DELIVERED_PAGE_LIMIT = 50;
const BOSTA_DELIVERED_MAX_PAGES = 100;
const BOSTA_DELIVERED_OLDER_PAGE_STOP = 20;
const BOSTA_DELIVERED_PAGE_CONCURRENCY = 3;
const BOSTA_DELIVERED_LIST_BUDGET_MS = 100_000;
const BOSTA_DELIVERED_CACHE_TTL_MS = 5 * 60 * 1000;

type BostaDeliveredListResult =
  | { ok: true; rows: BostaDeliveredDelivery[]; incomplete?: boolean; message?: string }
  | { ok: false; message: string };

const bostaDeliveredListCache = new Map<string, { at: number; value: BostaDeliveredListResult }>();

function rowDeliveredDateOnly(row: Record<string, unknown>) {
  const state = asRecord(row.state) || {};
  const delivered = asRecord(state.deliveredAt) || asRecord(row.deliveredAt) || {};
  const delivering = asRecord(state.delivering) || {};
  for (const value of [
    state.deliveryTime,
    delivering.time,
    row.confirmedDeliveryAt,
    state.deliveredAt,
    delivered.time,
    delivered.date,
    row.deliveredAt,
    row.deliveryDate,
    row.changedToDeliveredDate,
  ]) {
    if (value && typeof value === "object") {
      const nested = asRecord(value);
      const nestedTime = String(nested?.time || nested?.date || "").trim();
      if (nestedTime) return nestedTime;
      continue;
    }
    const text = String(value || "").trim();
    if (text) return text;
  }
  return "";
}

/** Deliveries Bosta marks as delivered to customer (state 45) inside the Cairo YMD range. */
export async function listBostaDeliveredDeliveries(range: { from: string; to: string }): Promise<BostaDeliveredListResult> {
  const from = String(range.from || "").trim();
  const to = String(range.to || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return { ok: false, message: "فترة التاريخ غير صحيحة." };
  }

  const cacheKey = `${from}|${to}`;
  const cached = bostaDeliveredListCache.get(cacheKey);
  if (cached && Date.now() - cached.at < BOSTA_DELIVERED_CACHE_TTL_MS && cached.value.ok && !cached.value.incomplete) {
    return cached.value;
  }

  const { addCairoYmdDays, cairoTodayYmd, cairoYmdFromIso, isWithinCairoDateRange } = await import("@/lib/cs/order-window");
  const updatedAtStart = addCairoYmdDays(from, -1) || from;
  const today = cairoTodayYmd();
  const updatedAtEnd = to > today ? to : today;
  const collected: Record<string, unknown>[] = [];
  const seenKeys = new Set<string>();
  const remember = (raw: unknown) => {
    let added = 0;
    for (const row of deliveryRecords(raw)) {
      const key = rowTracking(row) || JSON.stringify(row).slice(0, 80);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      collected.push(row);
      added += 1;
    }
    return added;
  };

  const searchDeliveredPage = async (page: number) => {
    let searched: { ok: true; data: unknown } | { ok: false; message: string } = {
      ok: false,
      message: "تعذر البحث في بوسطة.",
    };
    for (let attempt = 0; attempt < 5; attempt += 1) {
      searched = await bostaFetch("/deliveries/search", {
        method: "POST",
        body: JSON.stringify({
          stateCodes: ["45"],
          page,
          limit: BOSTA_DELIVERED_PAGE_LIMIT,
          updatedAtStart,
          updatedAtEnd,
        }),
        signal: AbortSignal.timeout(50000),
      });
      if (searched.ok) return searched;
      const rateLimited = /429|too many requests/i.test(searched.message);
      const timedOut = /تعذر الاتصال|timeout|aborted/i.test(searched.message);
      if ((!rateLimited && !timedOut) || (timedOut && attempt >= 1) || attempt === 4) return searched;
      await new Promise((resolve) => setTimeout(resolve, rateLimited ? 900 * (attempt + 1) : 400));
    }
    return searched;
  };

  const startedAt = Date.now();
  let incomplete = false;
  let incompleteMessage = "";
  let olderStreak = 0;
  let stopPaging = false;
  for (let page = 1; page <= BOSTA_DELIVERED_MAX_PAGES && !stopPaging; page += BOSTA_DELIVERED_PAGE_CONCURRENCY) {
    if (Date.now() - startedAt > BOSTA_DELIVERED_LIST_BUDGET_MS) {
      incomplete = true;
      incompleteMessage = "تصفح شحنات بوسطة المسلَّمة استغرق وقتاً أطول من المتاح.";
      break;
    }
    const wave = Array.from(
      { length: Math.min(BOSTA_DELIVERED_PAGE_CONCURRENCY, BOSTA_DELIVERED_MAX_PAGES - page + 1) },
      (_, index) => page + index,
    );
    const fetched = await Promise.all(wave.map((pageNumber) => searchDeliveredPage(pageNumber)));
    for (let index = 0; index < wave.length; index += 1) {
      const pageNumber = wave[index];
      const searched = fetched[index];
      if (!searched.ok) {
        if (!collected.length) return { ok: false, message: searched.message };
        incomplete = true;
        incompleteMessage = searched.message;
        stopPaging = true;
        break;
      }
      const batch = deliveryRecords(searched.data);
      const added = remember(searched.data);
      let pageMaxYmd = "";
      for (const row of batch) {
        const ymd = cairoYmdFromIso(rowDeliveredDateOnly(row));
        if (ymd && ymd > pageMaxYmd) pageMaxYmd = ymd;
      }
      olderStreak = pageMaxYmd && pageMaxYmd < from ? olderStreak + 1 : 0;
      if (batch.length < BOSTA_DELIVERED_PAGE_LIMIT || added === 0) {
        stopPaging = true;
        break;
      }
      if (olderStreak >= BOSTA_DELIVERED_OLDER_PAGE_STOP) {
        stopPaging = true;
        break;
      }
      if (pageNumber === BOSTA_DELIVERED_MAX_PAGES) {
        incomplete = olderStreak < BOSTA_DELIVERED_OLDER_PAGE_STOP;
        if (incomplete) {
          incompleteMessage = "بوسطة لا تسمح بأكثر من 100 صفحة، والقائمة لسه فيها تواريخ داخل الفترة.";
        }
        stopPaging = true;
        break;
      }
    }
  }

  const seen = new Set<string>();
  const rows: BostaDeliveredDelivery[] = [];
  for (const row of collected) {
    const status = readBostaStatus(row) || "";
    if (!isDeliveredStateCode(status) && status) continue;
    const trackingNumber = rowTracking(row) || "";
    if (!trackingNumber || seen.has(trackingNumber)) continue;
    const deliveredAt = rowDeliveredAt(row) || String(row.updatedAt || "").trim();
    if (!deliveredAt || !isWithinCairoDateRange(deliveredAt, from, to)) continue;
    seen.add(trackingNumber);
    rows.push({
      trackingNumber,
      status: status || "45",
      statusLabel: getBostaStatusLabelAr(status || "45"),
      customerName: rowName(row).trim(),
      phone: rowPhone(row),
      businessReference: rowBusinessReference(row),
      deliveredAt,
      updatedAt: String(row.updatedAt || "").trim(),
    });
  }

  rows.sort((a, b) => Date.parse(b.deliveredAt || "0") - Date.parse(a.deliveredAt || "0"));
  const result: BostaDeliveredListResult = incomplete
    ? { ok: true, rows, incomplete: true, message: incompleteMessage }
    : { ok: true, rows };
  if (result.ok && !result.incomplete) {
    bostaDeliveredListCache.set(cacheKey, { at: Date.now(), value: result });
  }
  return result;
}

/** Shipments Bosta actually picked up (pickedUpTime) inside the given Cairo YMD range. */
export async function listBostaPickedUpDeliveries(range: { from: string; to: string }): Promise<
  { ok: true; rows: BostaPickedUpDelivery[] } | { ok: false; message: string }
> {
  const from = String(range.from || "").trim();
  const to = String(range.to || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return { ok: false, message: "فترة التاريخ غير صحيحة." };
  }

  const { isWithinCairoDateRange } = await import("@/lib/cs/order-window");
  const seen = new Set<string>();
  const rows: BostaPickedUpDelivery[] = [];
  let failure = "";

  for (let page = 0; page < 20; page += 1) {
    const searched = await bostaFetch("/deliveries/search", {
      method: "POST",
      body: JSON.stringify({
        stateCodes: [...BOSTA_POST_PICKUP_STATE_CODES],
        pageNumber: page,
        pageLimit: 50,
      }),
    });
    if (!searched.ok) {
      failure = searched.message;
      break;
    }
    const batch = deliveryRecords(searched.data);
    for (const row of batch) {
      const trackingNumber = rowTracking(row) || "";
      if (!trackingNumber || seen.has(trackingNumber)) continue;
      const status = readBostaStatus(row) || "";
      const pickedUpAt = rowPickedUpAt(row);
      if (!pickedUpAt || !isWithinCairoDateRange(pickedUpAt, from, to)) continue;
      seen.add(trackingNumber);
      rows.push({
        trackingNumber,
        status,
        statusLabel: getBostaStatusLabelAr(status),
        customerName: rowName(row).trim(),
        phone: rowPhone(row),
        businessReference: rowBusinessReference(row),
        pickedUpAt,
        updatedAt: String(row.updatedAt || "").trim(),
      });
    }
    if (batch.length < 50) break;
  }

  if (!rows.length && failure) return { ok: false, message: failure };
  rows.sort((a, b) => Date.parse(b.pickedUpAt || "0") - Date.parse(a.pickedUpAt || "0"));
  return { ok: true, rows };
}

/** Bosta dashboard card «متجه إليك»: out for return to the business, not the wider returns-on-way list. */
export async function listBostaHeadingReturns(): Promise<
  { ok: true; rows: BostaHeadingReturn[] } | { ok: false; message: string }
> {
  const seen = new Set<string>();
  const rows: BostaHeadingReturn[] = [];
  let failure = "";
  for (let page = 0; page < 6; page += 1) {
    const searched = await bostaFetch("/deliveries/search", {
      method: "POST",
      body: JSON.stringify({ stateCodes: [HEADING_TO_YOU_CODE], pageNumber: page, pageLimit: 50 }),
    });
    if (!searched.ok) {
      failure = searched.message;
      break;
    }
    const batch = deliveryRecords(searched.data);
    for (const row of batch) {
      const kind = headingKind(row);
      const trackingNumber = rowTracking(row) || "";
      if (!kind || !trackingNumber || seen.has(trackingNumber)) continue;
      seen.add(trackingNumber);
      const status = readBostaStatus(row) || "";
      rows.push({
        trackingNumber,
        kind,
        reasonText: headingReason(row),
        customerName: rowName(row).trim(),
        phone: rowPhone(row),
        businessReference: rowBusinessReference(row),
        statusLabel: getBostaStatusLabelAr(status),
        updatedAt: String(row.updatedAt || "").trim(),
        sourceState: status || HEADING_TO_YOU_CODE,
      });
    }
    if (batch.length < 50) break;
  }
  if (!rows.length && failure) return { ok: false, message: failure };
  return { ok: true, rows };
}

export type BostaReturnExchangeDelivery = {
  trackingNumber: string;
  kind: "return" | "exchange";
  customerName: string;
  phone: string;
  businessReference: string;
  statusLabel: string;
  eventAt: string;
  updatedAt: string;
};

function returnExchangeEventAt(row: Record<string, unknown>) {
  return returnReceivedAt(row) || String(row.updatedAt || "").trim() || rowCreatedAt(row);
}

/**
 * CRP (25) / Exchange (30) deliveries from Bosta within a Cairo YMD range.
 * Searches by type + return-related states, then filters kind/date client-side.
 */
export async function listBostaReturnExchangeDeliveries(input: {
  from: string;
  to: string;
  kind?: "return" | "exchange" | "all";
}): Promise<{ ok: true; rows: BostaReturnExchangeDelivery[] } | { ok: false; message: string }> {
  const from = String(input.from || "").trim();
  const to = String(input.to || "").trim();
  const kindFilter = input.kind === "return" || input.kind === "exchange" ? input.kind : "all";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return { ok: false, message: "فترة التاريخ غير صحيحة." };
  }

  const { isWithinCairoDateRange } = await import("@/lib/cs/order-window");
  const dateBody = {
    dateFrom: from,
    dateTo: to,
    fromDate: from,
    toDate: to,
    startDate: from,
    endDate: to,
    updatedAtStart: from,
    updatedAtEnd: to,
  };
  const typeCodes =
    kindFilter === "exchange" ? ["30"] : kindFilter === "return" ? ["25"] : ["25", "30"];
  const searchBodies: Array<Record<string, unknown>> = [
    { typeCodes, types: typeCodes.map(Number), pageLimit: 50, ...dateBody },
    { stateCodes: [HEADING_TO_YOU_CODE], pageLimit: 50, ...dateBody },
    { state: 46, stateCodes: ["46"], states: [46, "46", "returned_to_business"], pageLimit: 50, ...dateBody },
  ];

  const seen = new Set<string>();
  const collected: Record<string, unknown>[] = [];
  let failure = "";

  for (const body of searchBodies) {
    for (let page = 0; page < 12; page += 1) {
      const searched = await bostaFetch("/deliveries/search", {
        method: "POST",
        body: JSON.stringify({ ...body, pageNumber: page, page: page + 1, limit: body.pageLimit }),
      });
      if (!searched.ok) {
        if (!collected.length) failure = searched.message;
        break;
      }
      const batch = deliveryRecords(searched.data);
      for (const row of batch) {
        const trackingNumber = rowTracking(row) || "";
        if (!trackingNumber || seen.has(trackingNumber)) continue;
        seen.add(trackingNumber);
        collected.push(row);
      }
      if (batch.length < Number(body.pageLimit || 50)) break;
    }
  }

  const rows: BostaReturnExchangeDelivery[] = [];
  for (const row of collected) {
    const kind = headingKind(row);
    if (kind !== "return" && kind !== "exchange") continue;
    if (kindFilter !== "all" && kind !== kindFilter) continue;
    const trackingNumber = rowTracking(row) || "";
    if (!trackingNumber) continue;
    const eventAt = returnExchangeEventAt(row);
    if (!eventAt || !isWithinCairoDateRange(eventAt, from, to)) continue;
    const status = readBostaStatus(row) || "";
    rows.push({
      trackingNumber,
      kind,
      customerName: rowName(row).trim(),
      phone: rowPhone(row),
      businessReference: rowBusinessReference(row),
      statusLabel: getBostaStatusLabelAr(status),
      eventAt,
      updatedAt: String(row.updatedAt || "").trim(),
    });
  }

  if (!rows.length && failure) return { ok: false, message: failure };
  rows.sort((a, b) => Date.parse(b.eventAt || "0") - Date.parse(a.eventAt || "0"));
  return { ok: true, rows };
}

export async function fetchCsBostaDelivery(trackingNumber: string) {
  const business = await bostaFetch(`/deliveries/business/${encodeURIComponent(trackingNumber)}`);
  if (business.ok) return business;
  return bostaFetch(`/deliveries/track/${encodeURIComponent(trackingNumber)}`);
}

const BOSTA_UNSUCCESS_REASON_AR: Record<string, string> = {
  "1": "العميل غير متواجد في العنوان",
  "2": "رقم هاتف العميل غير صحيح",
  "3": "طلب العميل تأجيل التوصيل ليوم آخر",
  "4": "العميل يريد فتح الشحنة قبل الاستلام",
  "8": "العميل رفض استلام الطلب",
  "13": "عنوان العميل غير واضح",
  "14": "قام العميل بتغيير العنوان",
  "17": "العميل طلب إلغاء الطلب",
  "24": "المنطقة خارج نطاق التغطية",
  "104": "طلب الراسل إرجاع الشحنة",
  lost: "شحنة مفقودة",
  damaged: "شحنة تالفة",
};

export type BostaDashboardAnalytics = {
  dateFrom: string;
  dateTo: string;
  totalOrders: number;
  successfulOrders: number;
  unsuccessfulOrders: number;
  successRate: number;
  returns: number;
  lostAndDamaged: number;
  inProgress: number;
  cashCollected: number;
  bostaFees: number;
  reasons: Array<{ code: string; label: string; count: number; pct: number }>;
  cities: Array<{
    name: string;
    totalOrders: number;
    successfulOrders: number;
    unsuccessfulOrders: number;
    successRate: number;
  }>;
  attempts: Array<{ attempt: string; count: number }>;
};

function asRecordSafe(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Same KPIs as business.bosta.co analytics for a Cairo date range (picked-up window). */
export async function fetchBostaDashboardAnalytics(range: {
  from: string;
  to: string;
}): Promise<{ ok: true; data: BostaDashboardAnalytics } | { ok: false; message: string }> {
  const from = String(range.from || "").trim();
  const to = String(range.to || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return { ok: false, message: "فترة التاريخ غير صحيحة." };
  }

  const qs = `pickedUpAtStart=${encodeURIComponent(from)}&pickedUpAtEnd=${encodeURIComponent(to)}`;
  const [successRes, reasonsRes, citiesRes, attemptsRes, cashRes] = await Promise.all([
    bostaFetch<unknown>(`/analytics/delivery-success-rate?${qs}`),
    bostaFetch<unknown>(`/analytics/unsuccessful-delivery-reasons?${qs}`),
    bostaFetch<unknown>(`/analytics/geographical-analysis?filterBy=cities&${qs}`),
    bostaFetch<unknown>(`/analytics/delivery-attempt-analysis?${qs}`),
    bostaFetch<unknown>(
      `/analytics/cash-cycles?start_date=${encodeURIComponent(from)}&end_date=${encodeURIComponent(to)}`,
    ),
  ]);

  if (!successRes.ok) return { ok: false, message: successRes.message };

  const successRoot = asRecordSafe(successRes.data);
  const successData = asRecordSafe(successRoot?.data) || successRoot;
  const report = asRecordSafe(successData?.deliveriesTotalReport) || {};
  const successfulOrders = num(report.totalSuccessfulOrders);
  const unsuccessfulOrders = num(report.unsuccessfulOrders);
  const closed = successfulOrders + unsuccessfulOrders;
  const inProgress =
    num(report.pickupRequested) +
    num(report.inTransit) +
    num(report.outForDelivery) +
    num(report.receivedAtWarehouse) +
    num(report.outForReturn) +
    num(report.returningToOrigin) +
    num(report.awaitingYourAction) +
    num(report.onHold);

  const reasonsRoot = reasonsRes.ok ? asRecordSafe(reasonsRes.data) : null;
  const reasonsData = asRecordSafe(reasonsRoot?.data) || reasonsRoot;
  const reasonMap = asRecordSafe(reasonsData?.deliveriesCountPerExceptionCode) || {};
  const reasonRows = Object.entries(reasonMap)
    .map(([code, count]) => ({
      code,
      label: BOSTA_UNSUCCESS_REASON_AR[code] || `سبب ${code}`,
      count: num(count),
    }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  const reasonTotal = reasonRows.reduce((sum, row) => sum + row.count, 0);

  const citiesRoot = citiesRes.ok ? asRecordSafe(citiesRes.data) : null;
  const citiesData = asRecordSafe(citiesRoot?.data) || citiesRoot;
  const cityList = Array.isArray(citiesData?.cities) ? citiesData!.cities : [];
  const cities = cityList
    .map((raw) => {
      const row = asRecordSafe(raw) || {};
      const totalOrders = num(row.totalOrders);
      const okCount = num(row.successfulOrders);
      const failCount = num(row.unsuccessfulOrders);
      return {
        name: String(row.nameAr || row.name || "—").trim() || "—",
        totalOrders,
        successfulOrders: okCount,
        unsuccessfulOrders: failCount,
        successRate: totalOrders ? Math.round((okCount / totalOrders) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.totalOrders - a.totalOrders || b.successfulOrders - a.successfulOrders);

  const attemptsRoot = attemptsRes.ok ? asRecordSafe(attemptsRes.data) : null;
  const attemptsData = asRecordSafe(attemptsRoot?.data) || attemptsRoot;
  const attemptMap = asRecordSafe(attemptsData?.deliveriesCountPerAttempt) || {};
  const attempts = Object.entries(attemptMap)
    .map(([attempt, count]) => ({ attempt, count: num(count) }))
    .filter((row) => row.count > 0)
    .sort((a, b) => Number(a.attempt) - Number(b.attempt));

  const cashRoot = cashRes.ok ? asRecordSafe(cashRes.data) : null;
  const cashData = asRecordSafe(cashRoot?.data) || cashRoot;
  const cycles = Array.isArray(cashData?.cashCycles) ? cashData!.cashCycles : [];
  let cashCollected = 0;
  let bostaFees = 0;
  for (const raw of cycles) {
    const row = asRecordSafe(raw) || {};
    cashCollected += num(row.cashCollected);
    bostaFees += num(row.bostaFees);
  }

  return {
    ok: true,
    data: {
      dateFrom: from,
      dateTo: to,
      totalOrders: closed,
      successfulOrders,
      unsuccessfulOrders,
      successRate: closed ? Math.round((successfulOrders / closed) * 1000) / 10 : 0,
      returns: num(report.returns),
      lostAndDamaged: num(report.lostAndDamaged),
      inProgress,
      cashCollected: Math.round(cashCollected * 100) / 100,
      bostaFees: Math.round(bostaFees * 100) / 100,
      reasons: reasonRows.map((row) => ({
        ...row,
        pct: reasonTotal ? Math.round((row.count / reasonTotal) * 1000) / 10 : 0,
      })),
      cities: cities.slice(0, 20),
      attempts,
    },
  };
}
