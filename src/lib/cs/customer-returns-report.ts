import "server-only";

import { ensureCsTables } from "@/lib/cs/agents";
import { cairoTodayYmd, cairoYmdBounds, cairoYmdFromIso } from "@/lib/cs/order-window";
import { getReturnTrackLine, RETURN_STAGE_LABEL } from "@/lib/cs/return-track";
import { cashRefundStatusLabel } from "@/lib/cs/sc-cash-payout-labels";
import { getPrismaClient } from "@/lib/db";
import { listBostaReturnExchangeDeliveries } from "@/lib/shipping/bosta-client";

export type CustomerReturnsReportKind = "all" | "return" | "exchange";
export type CustomerReturnsReportSource = "desk" | "bosta";

export type CustomerReturnsReportRow = {
  confirmationId: number;
  wooOrderNumber: string;
  parentWooOrderNumber: string;
  parentConfirmationId: number | null;
  customerName: string;
  phone: string;
  kind: "return" | "exchange";
  kindLabel: string;
  shippingLabel: string;
  sourceLabel: string;
  productNames: string;
  productSkus: string;
  trackingNumber: string;
  trackStage: string;
  trackStageLabel: string;
  createdAt: string | null;
  createdDay: string;
  amount: number | null;
  cashRefundStatus: string;
  cashRefundStatusLabel: string;
  cashRefundNet: number | null;
  ticketId: number | null;
};

export type CustomerReturnsReportInput = {
  dateFrom?: string;
  dateTo?: string;
  kind?: string;
  source?: string;
  q?: string;
};

function isYmd(value?: string): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

function parseKind(value?: string): CustomerReturnsReportKind {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "return" || raw === "exchange") return raw;
  return "all";
}

function parseSource(value?: string): CustomerReturnsReportSource {
  return String(value || "").trim().toLowerCase() === "bosta" ? "bosta" : "desk";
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

function shippingLabelOf(code: string | null | undefined) {
  const value = String(code || "").trim();
  if (value === "bosta") return "بوسطة";
  if (value === "sayed_temima" || value === "temima") return "سيد تميمة";
  if (value === "eid") return "عيد";
  if (value === "momen") return "مؤمن";
  return value || "—";
}

function moneyOrNull(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function isoOrNull(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  if (!text || text.startsWith("0000")) return null;
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

async function mapPool<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await fn(items[index]);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () => worker());
  await Promise.all(workers);
  return results;
}

function normalizeOrderRef(value: string | null | undefined) {
  return String(value || "")
    .trim()
    .replace(/^#/, "");
}

function productFieldsOf(snapshot: Record<string, unknown> | null) {
  const items = Array.isArray(snapshot?.items) ? snapshot!.items : [];
  const names: string[] = [];
  const skus: string[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as { name?: unknown; sku?: unknown; quantity?: unknown };
    const name = String(item.name || "").trim();
    const sku = String(item.sku || "").trim();
    const qty = Number(item.quantity);
    if (name) names.push(Number.isFinite(qty) && qty > 1 ? `${name} × ${qty}` : name);
    if (sku) skus.push(sku);
  }
  return {
    productNames: names.length ? names.join(" · ") : "—",
    productSkus: skus.length ? [...new Set(skus)].join(" · ") : "",
  };
}

function matchesReportQuery(row: CustomerReturnsReportRow, q: string) {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const hay = [
    row.productNames,
    row.productSkus,
    row.wooOrderNumber,
    row.parentWooOrderNumber,
    row.customerName,
    row.phone,
    row.trackingNumber,
    row.kindLabel,
    row.shippingLabel,
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(needle);
}

async function getDeskCustomerReturnsReport(
  dateFrom: string,
  dateTo: string,
  kind: CustomerReturnsReportKind,
  q: string,
) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };

  const fromBounds = cairoYmdBounds(dateFrom);
  const toBounds = cairoYmdBounds(dateTo);
  if (!fromBounds || !toBounds) return { ok: false as const, message: "تاريخ غير صالح." };

  const kindSql =
    kind === "return" || kind === "exchange"
      ? "AND c.fulfillmentKind = ?"
      : "AND c.fulfillmentKind IN ('return', 'exchange')";
  const kindParams = kind === "return" || kind === "exchange" ? [kind] : [];

  const rows = await prisma.$queryRawUnsafe<
    Array<{
      id: number;
      wooOrderNumber: string;
      parentConfirmationId: number | null;
      fulfillmentKind: string | null;
      shippingCompany: string | null;
      trackingNumber: string | null;
      customerSnapshot: unknown;
      createdAt: Date | string | null;
      parentWooOrderNumber: string | null;
      ticketId: number | null;
      cashRefundStatus: string | null;
      cashRefundNet: unknown;
    }>
  >(
    `SELECT
        c.id,
        c.wooOrderNumber,
        c.parentConfirmationId,
        c.fulfillmentKind,
        c.shippingCompany,
        c.trackingNumber,
        c.customerSnapshot,
        c.createdAt,
        p.wooOrderNumber AS parentWooOrderNumber,
        t.id AS ticketId,
        t.cashRefundStatus,
        t.cashRefundNet
      FROM CsOrderConfirmation c
      LEFT JOIN CsOrderConfirmation p ON p.id = c.parentConfirmationId
      LEFT JOIN ScTicket t ON t.confirmationId = c.id
      WHERE 1=1
        ${kindSql}
        AND c.createdAt >= ?
        AND c.createdAt < ?
      ORDER BY c.createdAt DESC, c.id DESC
      LIMIT 2000`,
    ...kindParams,
    fromBounds.start,
    toBounds.endExclusive,
  );

  const tracks = await mapPool(rows, 8, async (row) => {
    const tracking = String(row.trackingNumber || "").trim();
    try {
      return await getReturnTrackLine({
        confirmationId: Number(row.id),
        trackingNumber: tracking || undefined,
      });
    } catch {
      return null;
    }
  });

  const mapped: CustomerReturnsReportRow[] = rows.map((row, index) => {
    const snap = snapshotOf(row.customerSnapshot) || {};
    const rowKind: "return" | "exchange" =
      String(row.fulfillmentKind || "").trim() === "exchange" ? "exchange" : "return";
    const createdAt = isoOrNull(row.createdAt);
    const parentFromSnap = String(snap.parentWooOrderNumber || "").trim();
    const track = tracks[index];
    const trackStage =
      track && "points" in track
        ? String(track.points.find((p) => p.state === "current")?.stage || "")
        : "";
    const trackStageLabel =
      (track && "currentLabel" in track && track.currentLabel) ||
      (trackStage && RETURN_STAGE_LABEL[trackStage as keyof typeof RETURN_STAGE_LABEL]) ||
      "—";
    const amount =
      moneyOrNull(snap.waybillTotal) ??
      moneyOrNull(snap.total) ??
      moneyOrNull(snap.wooTotal) ??
      moneyOrNull(snap.fulfillmentAccountAmount);
    const cashStatus = String(row.cashRefundStatus || "").trim();
    const products = productFieldsOf(snap);
    return {
      confirmationId: Number(row.id),
      wooOrderNumber: String(row.wooOrderNumber || ""),
      parentWooOrderNumber: String(row.parentWooOrderNumber || parentFromSnap || "").replace(/^#/, ""),
      parentConfirmationId: row.parentConfirmationId == null ? null : Number(row.parentConfirmationId),
      customerName: String(snap.customerName || "").trim() || "—",
      phone: String(snap.phone || "").trim() === "null" ? "" : String(snap.phone || "").trim(),
      kind: rowKind,
      kindLabel: rowKind === "exchange" ? "استبدال" : "استرجاع",
      shippingLabel: shippingLabelOf(row.shippingCompany),
      sourceLabel: "أوردرات الاستقبال",
      productNames: products.productNames,
      productSkus: products.productSkus,
      trackingNumber: String(
        row.trackingNumber || (track && "trackingNumber" in track ? track.trackingNumber : "") || "",
      ).trim(),
      trackStage,
      trackStageLabel: String(trackStageLabel || "—"),
      createdAt,
      createdDay: createdAt ? cairoYmdFromIso(createdAt) || "" : "",
      amount,
      cashRefundStatus: cashStatus,
      cashRefundStatusLabel: cashRefundStatusLabel(cashStatus) || "",
      cashRefundNet: moneyOrNull(row.cashRefundNet),
      ticketId: row.ticketId == null ? null : Number(row.ticketId),
    };
  }).filter((row) => matchesReportQuery(row, q));

  return {
    ok: true as const,
    dateFrom,
    dateTo,
    kind,
    source: "desk" as const,
    q,
    count: mapped.length,
    rows: mapped,
  };
}

async function getBostaCustomerReturnsReport(
  dateFrom: string,
  dateTo: string,
  kind: CustomerReturnsReportKind,
  q: string,
) {
  const listed = await listBostaReturnExchangeDeliveries({
    from: dateFrom,
    to: dateTo,
    kind,
  });
  if (!listed.ok) return { ok: false as const, message: listed.message };

  const prisma = getPrismaClient();
  type LinkedConfirmation = {
    id: number;
    wooOrderNumber: string;
    parentConfirmationId: number | null;
    parentWooOrderNumber: string | null;
    ticketId: number | null;
    cashRefundStatus: string | null;
    cashRefundNet: unknown;
    customerSnapshot: unknown;
  };
  const trackings = listed.rows.map((row) => row.trackingNumber).filter(Boolean);
  const refs = listed.rows.map((row) => normalizeOrderRef(row.businessReference)).filter(Boolean);
  const matchByTracking = new Map<string, LinkedConfirmation>();
  const matchByOrder = new Map<string, LinkedConfirmation>();

  if (prisma && (trackings.length || refs.length)) {
    await ensureCsTables();
    const trackingMarks = trackings.map(() => "?").join(", ");
    const refMarks = refs.map(() => "?").join(", ");
    const clauses: string[] = [];
    const params: string[] = [];
    if (trackings.length) {
      clauses.push(`c.trackingNumber IN (${trackingMarks})`);
      params.push(...trackings);
    }
    if (refs.length) {
      clauses.push(`c.wooOrderNumber IN (${refMarks})`);
      params.push(...refs);
    }
    if (clauses.length) {
      const linked = await prisma.$queryRawUnsafe<
        Array<{
          id: number;
          wooOrderNumber: string;
          trackingNumber: string | null;
          parentConfirmationId: number | null;
          parentWooOrderNumber: string | null;
          ticketId: number | null;
          cashRefundStatus: string | null;
          cashRefundNet: unknown;
          customerSnapshot: unknown;
        }>
      >(
        `SELECT
            c.id,
            c.wooOrderNumber,
            c.trackingNumber,
            c.parentConfirmationId,
            c.customerSnapshot,
            p.wooOrderNumber AS parentWooOrderNumber,
            t.id AS ticketId,
            t.cashRefundStatus,
            t.cashRefundNet
          FROM CsOrderConfirmation c
          LEFT JOIN CsOrderConfirmation p ON p.id = c.parentConfirmationId
          LEFT JOIN ScTicket t ON t.confirmationId = c.id
          WHERE ${clauses.join(" OR ")}
          LIMIT 4000`,
        ...params,
      );
      for (const row of linked) {
        const payload = {
          id: Number(row.id),
          wooOrderNumber: String(row.wooOrderNumber || ""),
          parentConfirmationId: row.parentConfirmationId == null ? null : Number(row.parentConfirmationId),
          parentWooOrderNumber: row.parentWooOrderNumber == null ? null : String(row.parentWooOrderNumber),
          ticketId: row.ticketId == null ? null : Number(row.ticketId),
          cashRefundStatus: row.cashRefundStatus,
          cashRefundNet: row.cashRefundNet,
          customerSnapshot: row.customerSnapshot,
        };
        const tracking = String(row.trackingNumber || "").trim();
        if (tracking) matchByTracking.set(tracking, payload);
        const orderNo = normalizeOrderRef(row.wooOrderNumber);
        if (orderNo) matchByOrder.set(orderNo, payload);
      }
    }
  }

  const mapped: CustomerReturnsReportRow[] = listed.rows
    .map((row) => {
      const linked =
        matchByTracking.get(row.trackingNumber) ||
        matchByOrder.get(normalizeOrderRef(row.businessReference)) ||
        null;
      const createdAt = isoOrNull(row.eventAt) || isoOrNull(row.updatedAt);
      const cashStatus = String(linked?.cashRefundStatus || "").trim();
      const products = productFieldsOf(snapshotOf(linked?.customerSnapshot || null));
      return {
        confirmationId: linked?.id || 0,
        wooOrderNumber:
          linked?.wooOrderNumber || normalizeOrderRef(row.businessReference) || row.trackingNumber,
        parentWooOrderNumber: String(linked?.parentWooOrderNumber || "").replace(/^#/, ""),
        parentConfirmationId: linked?.parentConfirmationId ?? null,
        customerName: row.customerName || "—",
        phone: row.phone || "",
        kind: row.kind,
        kindLabel: row.kind === "exchange" ? "استبدال" : "استرجاع",
        shippingLabel: "بوسطة",
        sourceLabel: "منصة بوسطة مباشرة",
        productNames: products.productNames,
        productSkus: products.productSkus,
        trackingNumber: row.trackingNumber,
        trackStage: "",
        trackStageLabel: row.statusLabel || "—",
        createdAt,
        createdDay: createdAt ? cairoYmdFromIso(createdAt) || "" : "",
        amount: null,
        cashRefundStatus: cashStatus,
        cashRefundStatusLabel: cashRefundStatusLabel(cashStatus) || "",
        cashRefundNet: moneyOrNull(linked?.cashRefundNet),
        ticketId: linked?.ticketId ?? null,
      };
    })
    .filter((row) => matchesReportQuery(row, q));

  return {
    ok: true as const,
    dateFrom,
    dateTo,
    kind,
    source: "bosta" as const,
    q,
    count: mapped.length,
    rows: mapped,
  };
}

export async function getCustomerReturnsReport(input?: CustomerReturnsReportInput | string, dateToInput?: string) {
  let dateFromInput: string | undefined;
  let kindRaw: string | undefined;
  let sourceRaw: string | undefined;
  let q = "";
  if (typeof input === "string" || input == null) {
    dateFromInput = input;
  } else {
    dateFromInput = input.dateFrom;
    dateToInput = input.dateTo ?? dateToInput;
    kindRaw = input.kind;
    sourceRaw = input.source;
    q = String(input.q || "").trim();
  }

  const dateFrom = isYmd(dateFromInput) ? dateFromInput : cairoTodayYmd();
  let dateTo = isYmd(dateToInput) ? dateToInput : dateFrom;
  if (dateTo < dateFrom) dateTo = dateFrom;
  const kind = parseKind(kindRaw);
  const source = parseSource(sourceRaw);

  if (source === "bosta") {
    return getBostaCustomerReturnsReport(dateFrom, dateTo, kind, q);
  }
  return getDeskCustomerReturnsReport(dateFrom, dateTo, kind, q);
}
