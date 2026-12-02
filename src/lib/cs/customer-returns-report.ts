import "server-only";

import { ensureCsTables } from "@/lib/cs/agents";
import { cairoTodayYmd, cairoYmdBounds, cairoYmdFromIso } from "@/lib/cs/order-window";
import { getReturnTrackLine, RETURN_STAGE_LABEL } from "@/lib/cs/return-track";
import { cashRefundStatusLabel } from "@/lib/cs/sc-cash-payout-labels";
import { getPrismaClient } from "@/lib/db";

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

function isYmd(value?: string): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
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

export async function getCustomerReturnsReport(dateFromInput?: string, dateToInput?: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();

  const dateFrom = isYmd(dateFromInput) ? dateFromInput : cairoTodayYmd();
  let dateTo = isYmd(dateToInput) ? dateToInput : dateFrom;
  if (dateTo < dateFrom) dateTo = dateFrom;
  const fromBounds = cairoYmdBounds(dateFrom);
  const toBounds = cairoYmdBounds(dateTo);
  if (!fromBounds || !toBounds) return { ok: false as const, message: "تاريخ غير صالح." };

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
      WHERE c.fulfillmentKind IN ('return', 'exchange')
        AND c.createdAt >= ?
        AND c.createdAt < ?
      ORDER BY c.createdAt DESC, c.id DESC
      LIMIT 2000`,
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
    const kind: "return" | "exchange" =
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
    return {
      confirmationId: Number(row.id),
      wooOrderNumber: String(row.wooOrderNumber || ""),
      parentWooOrderNumber: String(row.parentWooOrderNumber || parentFromSnap || "").replace(/^#/, ""),
      parentConfirmationId: row.parentConfirmationId == null ? null : Number(row.parentConfirmationId),
      customerName: String(snap.customerName || "").trim() || "—",
      phone: String(snap.phone || "").trim() === "null" ? "" : String(snap.phone || "").trim(),
      kind,
      kindLabel: kind === "exchange" ? "استبدال" : "استرجاع",
      shippingLabel: shippingLabelOf(row.shippingCompany),
      trackingNumber: String(row.trackingNumber || (track && "trackingNumber" in track ? track.trackingNumber : "") || "").trim(),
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
  });

  return {
    ok: true as const,
    dateFrom,
    dateTo,
    count: mapped.length,
    rows: mapped,
  };
}
