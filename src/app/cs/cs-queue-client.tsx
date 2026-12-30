"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { SHIPPING_COMPANY_LABEL } from "@/lib/cs/checklist";
import { getBostaStatusLabelAr } from "@/lib/shipping/bosta-zones";
import {
  cairoClock,
  cairoTodayYmd,
  cairoYmdBounds,
  cairoYesterdayYmd,
  formatCairoOrderDate,
  formatCairoOrderDateTime,
  isWithinCairoDateRange,
  effectivePaymentState,
  paymentStateBadge,
  sheetCollectedSplit,
  type CsPaymentState,
} from "@/lib/cs/order-window";
import { OrderSalahiaChip } from "@/components/cs/order-salahia";
import { PartialDeliveryModal } from "@/components/cs/partial-delivery-modal";
import { parseWooOrderNumber } from "@/lib/cs/assignments-client";
import {
  formatCutoffClock12,
  formatSayedSheetHeading,
  onUnifiedSayedSheet,
  type TemimaCutoff,
  type TemimaSheetEdit,
  type TemimaSheetLocker,
} from "@/lib/cs/temima-sheet";
import { temimaDisplayMoneyOf } from "@/lib/cs/temima-money-display";
import { temimaShippingCalculation } from "@/lib/cs/temima-shipping-fee";
import { TemimaOrderShipping, type TemimaOrderShippingValue } from "./temima-order-shipping";

export type CsQueueItem = {
  temimaShippingCount?: number;
  temimaShippingLarge?: boolean;
  temimaShippingEditable?: boolean;
  temimaShippingMonthClosed?: boolean;
  id: number;
  wooOrderId: number;
  wooOrderNumber: string;
  status: string;
  shippingCompany?: string | null;
  monaCourierId?: number | null;
  monaCourierName?: string | null;
  trackingNumber?: string | null;
  waybillPrinted?: boolean;
  warehouseSheetPrinted?: boolean;
  fulfillmentKind?: "return" | "exchange" | null;
  parentConfirmationId?: number | null;
  parentWooOrderNumber?: string | null;
  partialDelivery?: {
    successTotal: number | null;
    refuseTotal: number | null;
    refusedChildId: number | null;
    refusedWooOrderNumber: string | null;
  } | null;
  depositAmount?: number | null;
  depositPaid?: boolean;
  depositApprovalStatus?: string | null;
  orderTotalDelta?: number | null;
  discountApprovalStatus?: string | null;
  invoiceNumber?: string | null;
  invoiceNumberAt?: string | null;
  bostaStatus?: string | null;
  bostaShippingFee?: number | null;
  handedToCarrier?: boolean;
  handedToCarrierAt?: string | null;
  deliveredToCustomer?: boolean;
  customerFollowUp?: boolean;
  assignedAgent?: { id?: number; name: string } | null;
  confirmedByAgent?: { id?: number; name: string } | null;
  customerSnapshot?: {
    customerName?: string;
    phone?: string;
    phone2?: string;
    address?: string;
    area?: string;
    governorate?: string;
    addressFull?: string;
    total?: string;
    dateCreated?: string;
    paymentMethod?: string;
    paymentMethodId?: string | null;
    paidOnlineHighlight?: boolean;
    paymentState?: CsPaymentState;
    datePaid?: string | null;
    wooStatus?: string;
    trackingNumber?: string | null;
    parentWooOrderNumber?: string;
    legacyRef?: string;
    items?: Array<{ name: string; quantity?: number; sku?: string }>;
  } | null;
  startedAt?: string | null;
  confirmedAt?: string | null;
  confirmationEditedAt?: string | null;
  updatedAt?: string | null;
  distributedAt?: string | null;
  createdAt: string;
  shippingAssignedAt?: string | null;
  courierAgentId?: number | null;
  courierOutcome?: string | null;
  courierRefusalReason?: string | null;
  settlementDisposition?: "" | "collect" | "return" | "postpone";
  temimaWeekClosed?: boolean;
  temimaShippingFee?: number | null;
  sheetSerial?: number | null;
};

type TemimaLateRow = {
  confirmationId: number;
  wooOrderNumber: string;
  customerName: string;
  phone: string;
  freezeDay: string;
  freezeAt: string;
  daysSinceFreeze: number;
  sinceLabel: string;
  statusLabel: "لم يسجل" | "مؤجل";
};

function formatLateFreezeDay(ymd: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const [year, month, day] = ymd.split("-");
  return `${Number(day)}-${Number(month)}-${year}`;
}

function lateSinceFreezeLabel(days: number) {
  const n = Math.max(1, Math.floor(days));
  if (n === 1) return "منذ يوم";
  if (n === 2) return "منذ يومين";
  if (n >= 3 && n <= 10) return `منذ ${n} أيام`;
  return `منذ ${n} يوم`;
}

function lateDaysSinceFreezeDay(freezeDay: string) {
  const from = cairoYmdBounds(freezeDay);
  const to = cairoYmdBounds(cairoTodayYmd());
  if (!from || !to) return 1;
  return Math.max(1, Math.round((to.start.getTime() - from.start.getTime()) / 86400000));
}

function lineQuantity(quantity: unknown) {
  const qty = Number(quantity);
  return Number.isFinite(qty) && qty > 0 ? qty : 0;
}

function formatOrderNames(item: CsQueueItem) {
  const lines = item.customerSnapshot?.items || [];
  if (!lines.length) return "—";
  return lines
    .map((line) => {
      const name = String(line.name || "").trim();
      if (!name) return "";
      const qty = lineQuantity(line.quantity);
      return qty > 0 ? `${name} × ${qty}` : name;
    })
    .filter(Boolean)
    .join("\n");
}

function sheetPieceCount(item: CsQueueItem) {
  return (item.customerSnapshot?.items || []).reduce((sum, line) => sum + lineQuantity(line.quantity), 0);
}

function sheetLineCount(item: CsQueueItem) {
  return (item.customerSnapshot?.items || []).filter((line) => String(line.name || "").trim()).length;
}

function orderItemsBadgeLabel(item: CsQueueItem) {
  const lines = sheetLineCount(item);
  const pieces = sheetPieceCount(item);
  if (!lines && !pieces) return "";
  return `${lines} أصناف · ${pieces} قطعة`;
}

function sheetDepositNet(item: CsQueueItem) {
  // Queue API already maps waybillTotal → customerSnapshot.total after discount sync,
  // so do not re-apply orderTotalDelta here (would double-discount).
  return sheetCollectedSplit({
    total: parseOrderTotal(item.customerSnapshot?.total, item.fulfillmentKind),
    wooStatus: item.customerSnapshot?.wooStatus,
    paymentState: itemPaymentState(item),
    depositAmount: item.depositAmount,
    depositPaid: item.depositPaid,
    depositApprovalStatus: item.depositApprovalStatus,
  });
}

function temimaSheetMoney(item: CsQueueItem) {
  return temimaDisplayMoneyOf({
    customerSnapshot: item.customerSnapshot,
    depositAmount: item.depositAmount,
    depositPaid: item.depositPaid,
    depositApprovalStatus: item.depositApprovalStatus,
    orderTotalDelta: item.orderTotalDelta,
    discountApprovalStatus: item.discountApprovalStatus,
  });
}

function temimaMoney(item: CsQueueItem) {
  const money = temimaSheetMoney(item);
  return { paid: money.prepaidTotal, remainder: money.net };
}

function parseOrderTotal(value: string | null | undefined, kind?: string | null) {
  const raw = String(value || "").trim();
  const n = Number(raw.replace(/[^\d.]/g, ""));
  const abs = Number.isFinite(n) ? n : 0;
  if (kind === "return") return abs === 0 ? 0 : -abs;
  if (raw.startsWith("-")) return -abs;
  return abs;
}

const dateMaxYmd = () => cairoTodayYmd();

function itemPaymentState(item: CsQueueItem): CsPaymentState {
  const snap = item.customerSnapshot;
  return effectivePaymentState({
    paymentMethod: snap?.paymentMethod,
    paymentMethodId: snap?.paymentMethodId,
    wooStatus: snap?.wooStatus,
    datePaid: snap?.datePaid,
    paymentState: snap?.paymentState,
  });
}

function clampDateFilters(f: DraftFilters): { filters: DraftFilters; warning: string } {
  const max = dateMaxYmd();
  let dateFrom = f.dateFrom || cairoYesterdayYmd();
  let dateTo = f.dateTo || max;
  let warning = "";

  if (dateTo > max) {
    dateTo = max;
    warning = "تاريخ النهاية لا يتجاوز اليوم.";
  }
  if (dateFrom > dateTo) {
    dateFrom = dateTo;
    warning = "تم ضبط تاريخ البداية ليطابق النهاية.";
  }

  return { filters: { ...f, dateFrom, dateTo }, warning };
}

const statusMeta: Record<string, { label: string; className: string }> = {
  PENDING: { label: "جديد", className: "bg-[#E5E5E5] text-[#14213D]" },
  IN_PROGRESS: { label: "جاري", className: "bg-[#14213D] text-white" },
  CONFIRMED: { label: "تم الحفظ", className: "bg-[#FCA311] text-black" },
  FAILED_CONTACT: { label: "لم يرد", className: "bg-black text-white" },
  CANCELLED: { label: "لاغى", className: "bg-red-700 text-white" },
};

const DUP_COLOR_CLASSES = [
  "bg-rose-100",
  "bg-sky-100",
  "bg-violet-100",
  "bg-amber-100",
  "bg-emerald-100",
  "bg-orange-100",
] as const;

type WarehouseSheetPrintBatch = {
  dayYmd: string;
  shippingCompany: string;
  batchNo: number;
  orderCount: number;
  kind?: "new" | "reprint";
  createdAt: string;
};

type WarehouseSheetDaySummary = {
  invoiced: number;
  printed: number;
  unprinted: number;
  batches: WarehouseSheetPrintBatch[];
};

const BATCH_SEND_LABELS = ["أول مرة", "ثاني مرة", "ثالث مرة", "رابع مرة", "خامس مرة", "سادس مرة", "سابع مرة", "ثامن مرة", "تاسع مرة", "عاشر مرة"];
const BATCH_PRINT_ORDINALS = ["الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة", "السابعة", "الثامنة", "التاسعة", "العاشرة"];

function warehouseBatchSendLabel(batch: WarehouseSheetPrintBatch) {
  const base = BATCH_SEND_LABELS[batch.batchNo - 1] || `مرة ${batch.batchNo}`;
  return batch.kind === "reprint" ? `إعادة ${base}` : base;
}

function warehouseBatchPrintOrdinal(batchNo: number) {
  return BATCH_PRINT_ORDINALS[batchNo - 1] || `رقم ${batchNo}`;
}

function sortWarehouseSheetRows(rows: CsQueueItem[]) {
  return [...rows].sort(
    (a, b) => parseWooOrderNumber(a.wooOrderNumber) - parseWooOrderNumber(b.wooOrderNumber),
  );
}

/** Sayed Temima print: serial ascending 1→N (missing serial last). */
function sortSayedSheetPrintRows(rows: CsQueueItem[]) {
  return [...rows].sort((a, b) => {
    const sa = a.sheetSerial && a.sheetSerial > 0 ? a.sheetSerial : Number.POSITIVE_INFINITY;
    const sb = b.sheetSerial && b.sheetSerial > 0 ? b.sheetSerial : Number.POSITIVE_INFINITY;
    if (sa !== sb) return sa - sb;
    return parseWooOrderNumber(a.wooOrderNumber) - parseWooOrderNumber(b.wooOrderNumber);
  });
}

type DraftFilters = {
  query: string;
  status: string;
  followUp: string;
  payment: string;
  shipping: string;
  agentId: string;
  dateFrom: string;
  dateTo: string;
  dateBasis: "created" | "saved" | "legacy";
  duplicates: "all" | "only";
  trackingFilter: "all" | "missing";
  waybillFilter: "all" | "not_printed" | "report_not_printed";
  warehouseFilter: "all" | "down";
};

type DupMeta = { key: string; count: number; colorClass: string };

const FILTER_CONTROL =
  "h-9 w-full rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311]";

function openDateField(event: React.MouseEvent<HTMLDivElement>) {
  const input = event.currentTarget.querySelector("input[type='date']");
  if (!(input instanceof HTMLInputElement)) return;
  input.focus();
  try {
    input.showPicker();
  } catch {
    // Picker already open, or this browser only opens it from the calendar control.
  }
}

function defaultDraft(): DraftFilters {
  return {
    query: "",
    status: "all",
    followUp: "all",
    payment: "all",
    shipping: "all",
    agentId: "all",
    dateFrom: cairoYesterdayYmd(),
    dateTo: cairoTodayYmd(),
    dateBasis: "created",
    duplicates: "all",
    trackingFilter: "all",
    waybillFilter: "all",
    warehouseFilter: "all",
  };
}

function temimaSheetDraft(): DraftFilters {
  const today = cairoTodayYmd();
  return {
    ...defaultDraft(),
    status: "CONFIRMED",
    shipping: "sayed_temima",
    dateFrom: today,
    dateTo: today,
    dateBasis: "saved",
  };
}

function temimaDateMode(f: DraftFilters) {
  return f.shipping === "sayed_temima" && normalizeFilterStatus(f.status) === "CONFIRMED";
}

function applyCourierSupervisorSheet(
  items: CsQueueItem[],
  f: DraftFilters,
  afterLast: boolean,
  cutoffs: TemimaCutoff[],
  edits: TemimaSheetEdit[],
) {
  const closedDay =
    Boolean(f.dateFrom) && f.dateFrom === f.dateTo && cutoffs.some((row) => row.dayYmd === f.dateFrom);
  let rows = closedDay ? items.slice() : items.filter((item) => onUnifiedSayedSheet(item, f.dateFrom, f.dateTo, cutoffs, edits));
  const query = f.query.trim();
  if (query) rows = rows.filter((item) => matchesSearchQuery(item, query));
  if (f.payment === "paid" || f.payment === "paid_online" || f.payment === "paid_full") {
    rows = rows.filter((item) => itemPaymentState(item) === "paid");
  } else if (f.payment === "partial") {
    rows = rows.filter((item) => Number(item.depositAmount) > 0 && itemPaymentState(item) !== "paid");
  } else if (f.payment === "awaiting_payment") {
    rows = rows.filter((item) => itemPaymentState(item) === "awaiting_payment");
  } else if (f.payment === "cod") {
    rows = rows.filter((item) => itemPaymentState(item) === "cod" && !(Number(item.depositAmount) > 0));
  }
  if (f.status === "CONFIRMED" && f.followUp !== "all") {
    rows = rows.filter((item) => {
      if (f.followUp === "handed" && !item.handedToCarrier) return false;
      if (f.followUp === "delivered" && !item.deliveredToCustomer) return false;
      if (f.followUp === "followup" && !item.customerFollowUp) return false;
      if (f.followUp === "handed_pending" && item.handedToCarrier) return false;
      if (f.followUp === "delivered_pending" && item.deliveredToCustomer) return false;
      if (f.followUp === "followup_pending" && item.customerFollowUp) return false;
      return true;
    });
  }
  if (f.status === "COURIER_DELIVERED") rows = rows.filter((item) => item.courierOutcome === "delivered");
  else if (f.status === "COURIER_REFUSED") rows = rows.filter((item) => item.courierOutcome === "refused");
  else if (f.status === "COURIER_POSTPONED") rows = rows.filter((item) => item.courierOutcome === "postponed");
  else if (f.status === "UNDISTRIBUTED") rows = rows.filter((item) => !item.courierAgentId);
  if (afterLast) {
    const last = items.reduce((max, item) => {
      if (item.shippingCompany !== "sayed_temima" || item.status !== "CONFIRMED" || !item.courierAgentId) return max;
      return Math.max(max, parseWooOrderNumber(item.wooOrderNumber));
    }, 0);
    rows = rows.filter((item) => !item.courierAgentId && parseWooOrderNumber(item.wooOrderNumber) > last);
  }
  const frozenDay = Boolean(f.dateFrom) && f.dateFrom === f.dateTo && rows.some((row) => row.sheetSerial && row.sheetSerial > 0);
  if (frozenDay) {
    return rows.sort((a, b) => (a.sheetSerial || 0) - (b.sheetSerial || 0));
  }
  return rows.sort((a, b) => parseWooOrderNumber(b.wooOrderNumber) - parseWooOrderNumber(a.wooOrderNumber));
}

function itemTrackingNumber(item: CsQueueItem) {
  return String(item.trackingNumber || item.customerSnapshot?.trackingNumber || "").trim();
}

function norm(value: string | null | undefined) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function phoneDigits(value: string | null | undefined) {
  return String(value || "").replace(/\D/g, "");
}

/** Digits-only mobiles for Temima sheet print — never dates or other text. */
function temimaPrintPhones(phone?: string | null, phone2?: string | null) {
  const out: string[] = [];
  for (const raw of [phone, phone2]) {
    const text = String(raw || "").trim();
    if (!text) continue;
    const matches = text.match(/(?:\+?20)?0?1[0125]\d{8}/g);
    const candidates = matches?.length
      ? matches
      : (() => {
          const digits = phoneDigits(text);
          // Reject short digit runs (e.g. YYYYMMDD dates) that are not mobiles.
          if (digits.length < 10 || digits.length > 13) return [] as string[];
          return [digits];
        })();
    for (const candidate of candidates) {
      let digits = phoneDigits(candidate);
      if (digits.startsWith("20") && digits.length >= 12) digits = digits.slice(2);
      if (digits.length === 10 && digits.startsWith("1")) digits = `0${digits}`;
      if (digits.length < 10 || digits.length > 12) continue;
      if (!out.includes(digits)) out.push(digits);
    }
  }
  return out;
}

function phoneKey(item: CsQueueItem) {
  const digits = phoneDigits(item.customerSnapshot?.phone);
  if (digits.length >= 10) return `p:${digits.slice(-10)}`;
  if (digits.length >= 7) return `p:${digits}`;
  return "";
}

function nameKey(item: CsQueueItem) {
  const name = norm(item.customerSnapshot?.customerName);
  return name.length >= 2 ? `n:${name}` : "";
}

function colorForDupKey(key: string) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return DUP_COLOR_CLASSES[h % DUP_COLOR_CLASSES.length];
}

/** Duplicate groups by phone, or by matching name+phone (within the given list). */
function buildDuplicateMeta(items: CsQueueItem[]): Map<number, DupMeta> {
  const byPhone = new Map<string, number[]>();
  const byNamePhone = new Map<string, number[]>();
  const byNameOnly = new Map<string, number[]>();

  for (const item of items) {
    const pk = phoneKey(item);
    const nk = nameKey(item);
    if (pk) {
      const list = byPhone.get(pk) || [];
      list.push(item.id);
      byPhone.set(pk, list);
    }
    if (nk && pk) {
      const key = `${nk}|${pk}`;
      const list = byNamePhone.get(key) || [];
      list.push(item.id);
      byNamePhone.set(key, list);
    }
    if (nk && !pk) {
      const list = byNameOnly.get(nk) || [];
      list.push(item.id);
      byNameOnly.set(nk, list);
    }
  }

  const meta = new Map<number, DupMeta>();
  for (const item of items) {
    const pk = phoneKey(item);
    const nk = nameKey(item);
    let key = "";
    let count = 0;
    if (pk && (byPhone.get(pk)?.length || 0) >= 2) {
      key = pk;
      count = byPhone.get(pk)!.length;
    } else if (nk && pk) {
      const np = `${nk}|${pk}`;
      if ((byNamePhone.get(np)?.length || 0) >= 2) {
        key = np;
        count = byNamePhone.get(np)!.length;
      }
    } else if (nk && (byNameOnly.get(nk)?.length || 0) >= 2) {
      key = nk;
      count = byNameOnly.get(nk)!.length;
    }
    if (key && count >= 2) {
      meta.set(item.id, { key, count, colorClass: colorForDupKey(key) });
    }
  }
  return meta;
}

function searchableText(item: CsQueueItem) {
  const snap = item.customerSnapshot;
  const products = (snap?.items || []).map((i) => i.name).join(" ");
  const phone = snap?.phone || "";
  const phone2 = snap?.phone2 || "";
  const digits = phoneDigits(phone);
  const digits2 = phoneDigits(phone2);
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const last10b = digits2.length >= 10 ? digits2.slice(-10) : digits2;
  return [
    item.wooOrderNumber,
    String(item.wooOrderId),
    item.status,
    item.shippingCompany,
    item.assignedAgent?.name,
    item.trackingNumber,
    item.fulfillmentKind === "exchange" ? "استبدال" : item.fulfillmentKind === "return" ? "استرجاع" : "",
    item.parentWooOrderNumber,
    snap?.parentWooOrderNumber,
    snap?.customerName,
    phone,
    phone2,
    digits,
    digits2,
    last10,
    last10b,
    snap?.address,
    snap?.addressFull,
    snap?.area,
    snap?.governorate,
    snap?.total,
    snap?.paymentMethod,
    snap?.trackingNumber,
    snap?.legacyRef,
    products,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function matchesOneSearchToken(item: CsQueueItem, rawToken: string) {
  const q = rawToken.trim().toLowerCase();
  if (!q) return true;
  const hay = searchableText(item);
  if (hay.includes(q)) return true;
  const qDigits = phoneDigits(q);
  if (qDigits.length >= 4) {
    const phone = phoneDigits(item.customerSnapshot?.phone);
    const phone2 = phoneDigits(item.customerSnapshot?.phone2);
    if (phone.includes(qDigits) || phone.slice(-10).includes(qDigits.slice(-10))) return true;
    if (phone2.includes(qDigits) || phone2.slice(-10).includes(qDigits.slice(-10))) return true;
    if (String(item.wooOrderNumber).includes(qDigits) || String(item.wooOrderId).includes(qDigits)) return true;
  }
  return false;
}

function matchesSearchQuery(item: CsQueueItem, rawQuery: string) {
  const tokens = rawQuery
    .trim()
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (!tokens.length) return true;
  return tokens.some((token) => matchesOneSearchToken(item, token));
}

function normalizeFilterStatus(status: string) {
  if (status === "cancelled_or_no_answer") return "all";
  return status;
}

function itemWorkDateIsos(item: CsQueueItem): string[] {
  return [item.confirmedAt, item.startedAt, item.updatedAt, item.createdAt].filter(
    (v): v is string => Boolean(v && String(v).trim()),
  );
}

function itemMatchesDateFilter(item: CsQueueItem, f: DraftFilters, forAgentWorkDate: boolean) {
  if (!f.dateFrom || !f.dateTo) return true;
  if (f.warehouseFilter === "down") {
    return isWithinCairoDateRange(item.invoiceNumberAt, f.dateFrom, f.dateTo);
  }
  if (temimaDateMode(f) && f.dateBasis !== "legacy") {
    const iso = f.dateBasis === "saved" ? item.confirmedAt : item.customerSnapshot?.dateCreated;
    return isWithinCairoDateRange(iso, f.dateFrom, f.dateTo);
  }
  if (forAgentWorkDate) {
    return itemWorkDateIsos(item).some((iso) => isWithinCairoDateRange(iso, f.dateFrom, f.dateTo));
  }
  return isWithinCairoDateRange(item.customerSnapshot?.dateCreated, f.dateFrom, f.dateTo);
}

function applyFilters(items: CsQueueItem[], f: DraftFilters, opts?: { isSupervisor?: boolean; orderDate?: boolean }) {
  const status = normalizeFilterStatus(f.status);
  const distributedOnly = status === "DISTRIBUTED";
  const forAgentWorkDate = !opts?.isSupervisor && !opts?.orderDate;
  return items
    .filter((item) => {
      if (distributedOnly) {
        if (!item.assignedAgent?.id || !item.distributedAt) return false;
        if (
          f.dateFrom &&
          f.dateTo &&
          !isWithinCairoDateRange(item.distributedAt, f.dateFrom, f.dateTo)
        ) {
          return false;
        }
      } else if (status !== "all" && item.status !== status) {
        return false;
      }
      if (status === "CONFIRMED" && f.followUp !== "all") {
        if (f.followUp === "handed" && !item.handedToCarrier) return false;
        if (f.followUp === "delivered" && !item.deliveredToCustomer) return false;
        if (f.followUp === "followup" && !item.customerFollowUp) return false;
        if (f.followUp === "handed_pending" && item.handedToCarrier) return false;
        if (f.followUp === "delivered_pending" && item.deliveredToCustomer) return false;
        if (f.followUp === "followup_pending" && item.customerFollowUp) return false;
      }
      if (f.payment === "paid" || f.payment === "paid_online") {
        if (itemPaymentState(item) !== "paid") return false;
      }
      if (f.payment === "awaiting_payment") {
        if (itemPaymentState(item) !== "awaiting_payment") return false;
      }
      if (f.payment === "cod") {
        if (itemPaymentState(item) !== "cod") return false;
      }
      if (f.shipping !== "all" && (item.shippingCompany || "") !== f.shipping) return false;
      if (f.agentId !== "all" && String(item.assignedAgent?.id || "") !== f.agentId) return false;
      if (!distributedOnly && !itemMatchesDateFilter(item, f, forAgentWorkDate)) return false;
      if (f.trackingFilter === "missing" && itemTrackingNumber(item)) return false;
      if (f.waybillFilter === "not_printed" && f.warehouseFilter !== "down" && item.waybillPrinted) {
        return false;
      }
      if (f.waybillFilter === "report_not_printed" && item.warehouseSheetPrinted) return false;
      if (f.warehouseFilter === "down") {
        if (item.status === "CANCELLED") return false;
        if (!String(item.invoiceNumber || "").trim()) return false;
      }
      return true;
    })
    .sort((a, b) => parseWooOrderNumber(b.wooOrderNumber) - parseWooOrderNumber(a.wooOrderNumber));
}

function InvoiceBox({
  confirmationId,
  value,
  disabled = false,
  onSaved,
}: {
  confirmationId: number;
  value: string;
  disabled?: boolean;
  onSaved: (next: string, invoiceNumberAt?: string | null) => void;
}) {
  const [text, setText] = useState(value);
  const [hint, setHint] = useState("");
  const timer = useRef<number | null>(null);
  const saved = useRef(value);

  useEffect(() => {
    setText(value);
    saved.current = value;
  }, [value]);

  async function persist(next: string) {
    if (disabled) return;
    const trimmed = next.trim();
    if (trimmed === saved.current.trim()) return;
    setHint("جاري التحميل");
    const res = await fetch(`/api/cs/confirmations/${confirmationId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invoiceNumber: trimmed }),
    });
    const data = (await res.json()) as {
      message?: string;
      invoiceNumber?: string | null;
      invoiceNumberAt?: string | null;
    };
    if (!res.ok) {
      setHint(data.message || "تعذر الحفظ");
      return;
    }
    const stored = data.invoiceNumber || "";
    saved.current = stored;
    onSaved(stored, data.invoiceNumberAt ?? null);
    setHint("تم");
  }

  return (
    <label className="flex w-full min-w-[8rem] flex-col gap-0.5">
      <span className="text-[10px] font-bold text-[#14213D]/55">رقم الفاتورة</span>
      <input
        value={text}
        dir="ltr"
        placeholder="رقم الفاتورة"
        inputMode="numeric"
        disabled={disabled}
        maxLength={10}
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, "").slice(0, 10);
          setText(next);
          setHint("");
          if (timer.current) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => void persist(next), 700);
        }}
        onBlur={() => {
          if (timer.current) window.clearTimeout(timer.current);
          void persist(text);
        }}
        className="h-9 w-full rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2 text-xs font-bold text-[#14213D]"
      />
      {hint ? <span className="text-[10px] font-bold text-[#14213D]/60">{hint}</span> : null}
    </label>
  );
}

function minutesToTimeValue(totalMinutes: number) {
  const hour = Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function timeValueToMinutes(value: string) {
  const [hour, minute] = value.split(":").map((part) => Number(part));
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

function TemimaCutoffBox({
  cutoffs,
  busy,
  closed,
  canEditClosed,
  lockedByUsername,
  onLockNow,
  onLockMinutes,
  onReopen,
}: {
  cutoffs: TemimaCutoff[];
  busy: boolean;
  closed: boolean;
  canEditClosed: boolean;
  lockedByUsername?: string;
  onLockNow: () => Promise<void>;
  onLockMinutes: (minutes: number) => Promise<void>;
  onReopen: () => Promise<void>;
}) {
  const today = cutoffs.find((row) => row.dayYmd === cairoTodayYmd());
  const shown = today?.minutes ?? cairoClock(new Date().toISOString())?.minutes ?? 0;
  const picker = useRef<HTMLInputElement>(null);
  const locked = closed && !canEditClosed;

  function openPicker() {
    const input = picker.current;
    if (!input || busy) return;
    const showPicker = input.showPicker?.bind(input);
    if (showPicker) {
      try {
        showPicker();
        return;
      } catch {
        input.click();
        return;
      }
    }
    input.click();
  }

  return (
    <div
      className={`no-print rounded-2xl p-3 shadow ring-1 ${
        closed ? "bg-gray-100 ring-gray-400" : "bg-white ring-[#14213D]/10"
      }`}
    >
      <p className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#14213D]">
        {closed ? (
          `شيت سيد مقفول ومجمّد النهاردة عند ${formatCutoffClock12(shown)}.`
        ) : today ? (
          `شيت سيد مقفول النهاردة عند ${formatCutoffClock12(today.minutes)}.`
        ) : (
          "قفل شيت سيد تميمة"
        )}
      </p>
      {canEditClosed && closed && lockedByUsername ? (
        <p className="mt-1 text-xs font-extrabold text-[#14213D]">قفل اليوزر: {lockedByUsername}</p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || locked}
          onClick={openPicker}
          className="h-9 rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-3 text-sm font-extrabold text-[#14213D] disabled:opacity-60"
        >
          {formatCutoffClock12(shown)}
        </button>
        <input
          ref={picker}
          type="time"
          tabIndex={-1}
          disabled={busy || locked}
          value={minutesToTimeValue(shown)}
          onChange={(event) => {
            const total = timeValueToMinutes(event.target.value);
            if (total == null || busy) return;
            void onLockMinutes(total);
          }}
          className="sr-only"
        />
        <button
          type="button"
          disabled={busy || locked}
          onClick={() => void onLockNow()}
          className={`h-9 rounded-lg px-3 text-xs font-extrabold ${
            closed
              ? "bg-gray-400 text-white disabled:cursor-not-allowed disabled:opacity-100"
              : "bg-[#FCA311] text-black disabled:opacity-60"
          }`}
        >
          {busy ? "جاري التحميل" : "الآن"}
        </button>
        {closed && canEditClosed ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onReopen()}
            className="h-9 rounded-lg bg-[#14213D] px-3 text-xs font-extrabold text-white disabled:opacity-60"
          >
            {busy ? "جاري التحميل" : "فتح الشيت"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

type Props = {
  initialItems: CsQueueItem[];
  canEditTemimaShipping?: boolean;
  canViewTemimaShipping?: boolean;
  isSupervisor?: boolean;
  isHomeConfirmOnly?: boolean;
  isAccounting?: boolean;
  isCourierSupervisor?: boolean;
  showOfficialMarks?: boolean;
  canPressOfficial?: boolean;
  canEditClosedWeek?: boolean;
  canOpenOrders?: boolean;
  canSetTemimaCutoff?: boolean;
  canEditTemimaSheet?: boolean;
  canEditInvoice?: boolean;
  canPrintQueue?: boolean;
  canReprintWarehouseSheet?: boolean;
  canHandToCarrier?: boolean;
  canReopenTemimaSheet?: boolean;
  frozenTemimaDays?: string[];
  temimaCutoffs?: TemimaCutoff[];
  temimaSheetLockers?: TemimaSheetLocker[];
  temimaSheetEdits?: TemimaSheetEdit[];
  agents?: Array<{ id: number; name: string }>;
  couriers?: Array<{ id: number; name: string }>;
  initialHasMore?: boolean;
  initialTotal?: number;
  initialSheetTab?: "sheet" | "late" | "unmarked";
};

type TemimaAddMatch = {
  id: number;
  wooOrderNumber: string;
  customerName: string;
  phone: string;
  status: string;
};

type PrintMode = "none" | "sheet" | "bosta_sheet" | "queue" | "late";

function officialActions(disposition: "" | "collect" | "return" | "postpone" | undefined, editing: boolean) {
  const all = ["delivered", "returned"] as const;
  if (editing || !disposition || disposition === "postpone") return all;
  if (disposition === "collect") return ["delivered"] as const;
  if (disposition === "return") return ["returned"] as const;
  return all;
}

function currentStatusAction(disposition: "" | "collect" | "return" | "postpone" | undefined) {
  if (disposition === "collect") return "delivered" as const;
  if (disposition === "return") return "returned" as const;
  if (disposition === "postpone") return "postponed" as const;
  return "" as const;
}

export function CsQueueClient({
  initialItems,
  canEditTemimaShipping = false,
  canViewTemimaShipping = false,
  isSupervisor,
  isHomeConfirmOnly = false,
  isAccounting,
  isCourierSupervisor,
  showOfficialMarks = false,
  canPressOfficial = false,
  canEditClosedWeek = false,
  canOpenOrders = true,
  canSetTemimaCutoff = false,
  canEditTemimaSheet = false,
  canEditInvoice = false,
  canPrintQueue = false,
  canReprintWarehouseSheet = false,
  canHandToCarrier = false,
  canReopenTemimaSheet = false,
  frozenTemimaDays = [],
  temimaCutoffs = [],
  temimaSheetLockers = [],
  temimaSheetEdits = [],
  agents = [],
  couriers = [],
  initialHasMore = false,
  initialTotal = 0,
  initialSheetTab = "sheet",
}: Props) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printCopies, setPrintCopies] = useState("1");
  const [printCopyCount, setPrintCopyCount] = useState(1);
  const [frozenDays, setFrozenDays] = useState<string[]>(frozenTemimaDays);
  const [draft, setDraft] = useState<DraftFilters>(isCourierSupervisor ? temimaSheetDraft : defaultDraft);
  const [applied, setApplied] = useState<DraftFilters>(isCourierSupervisor ? temimaSheetDraft : defaultDraft);
  const [afterLastDistribution, setAfterLastDistribution] = useState(false);
  const [printMode, setPrintMode] = useState<PrintMode>("none");
  const [printingCourierId, setPrintingCourierId] = useState<number | null>(null);
  const [cutoffs, setCutoffs] = useState<TemimaCutoff[]>(temimaCutoffs);
  const [sheetLockers, setSheetLockers] = useState<TemimaSheetLocker[]>(temimaSheetLockers);
  const [sheetEdits, setSheetEdits] = useState<TemimaSheetEdit[]>(temimaSheetEdits);
  const [addOpen, setAddOpen] = useState(false);
  const [addOrders, setAddOrders] = useState("");
  const [addMatches, setAddMatches] = useState<TemimaAddMatch[]>([]);
  const [selectedAddIds, setSelectedAddIds] = useState<number[]>([]);
  const [selectedWaybillIds, setSelectedWaybillIds] = useState<number[]>([]);
  const [bulkWaybillBusy, setBulkWaybillBusy] = useState(false);
  const [bulkWaybillLinks, setBulkWaybillLinks] = useState<Array<{ label: string; url: string }>>([]);
  const [addSearchState, setAddSearchState] = useState<"idle" | "loading" | "done">("idle");
  const addSearchSeq = useRef(0);
  const [sheetEditBusy, setSheetEditBusy] = useState(false);
  const [cutoffBusy, setCutoffBusy] = useState(false);
  const [savingShipId, setSavingShipId] = useState<number | null>(null);
  const [extraCarriers, setExtraCarriers] = useState<Array<{ code: string; nameAr: string }>>([]);
  const [savingHandId, setSavingHandId] = useState<number | null>(null);
  const [markingId, setMarkingId] = useState<number | null>(null);
  const [partialTarget, setPartialTarget] = useState<{ id: number; wooOrderNumber: string } | null>(null);
  const [editingStatusId, setEditingStatusId] = useState<number | null>(null);
  const reopenArmed = useRef<{ id: number; at: number } | null>(null);

  async function lockCutoff(body: { now: true } | { minutes: number }) {
    setCutoffBusy(true);
    setMessage("");
    const hadToday = cutoffs.some((row) => row.dayYmd === cairoTodayYmd());
    const res = await fetch("/api/cs/temima-cutoff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as {
      message?: string;
      dayYmd?: string;
      minutes?: number;
      frozen?: boolean;
      lockedByUsername?: string;
    };
    setCutoffBusy(false);
    if (!res.ok || !data.dayYmd || data.minutes == null) {
      setMessage(data.message || "تعذر حفظ الوقت.");
      return;
    }
    const dayYmd = data.dayYmd as string;
    if (data.frozen && !canReopenTemimaSheet) {
      setCutoffs((prev) => {
        if (prev.some((row) => row.dayYmd === dayYmd)) return prev;
        return [...prev, { dayYmd, minutes: data.minutes as number }];
      });
      setFrozenDays((prev) => (prev.includes(dayYmd) ? prev : [...prev, dayYmd]));
      setMessage("الشيت متقفل.");
      return;
    }
    setCutoffs((prev) => {
      const next = prev.filter((row) => row.dayYmd !== dayYmd);
      next.push({ dayYmd, minutes: data.minutes as number });
      return next;
    });
    if (isCourierSupervisor) await loadSayedSheet(applied);
    // Keep red lock state even if the sheet reload omits the freeze day briefly.
    setFrozenDays((prev) => (prev.includes(dayYmd) ? prev : [...prev, dayYmd]));
    if (data.lockedByUsername) {
      setSheetLockers((prev) => [
        ...prev.filter((row) => row.dayYmd !== dayYmd),
        { dayYmd, username: data.lockedByUsername as string, name: "" },
      ]);
    }
    const clock = formatCutoffClock12(data.minutes);
    setMessage(
      hadToday ? `اتقفل وتجمد الشيت عند ${clock}.` : `شيت سيد اتقفل وتجمد النهاردة عند ${clock}.`,
    );
  }

  const syncingRef = useRef(false);
  const searchWasActive = useRef(false);
  const appliedRef = useRef(applied);
  appliedRef.current = applied;
  const draftQueryRef = useRef(draft.query);
  draftQueryRef.current = draft.query;
  const pageRef = useRef(1);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [queuePage, setQueuePage] = useState(1);
  const [queueTotal, setQueueTotal] = useState(initialTotal);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sheetPrintRows, setSheetPrintRows] = useState<CsQueueItem[] | null>(null);
  const [bostaPrintBatches, setBostaPrintBatches] = useState<WarehouseSheetPrintBatch[]>([]);
  const [bostaCurrentBatchNo, setBostaCurrentBatchNo] = useState(0);
  const [bostaIsReprint, setBostaIsReprint] = useState(false);
  const [warehouseDaySummary, setWarehouseDaySummary] = useState<WarehouseSheetDaySummary | null>(null);
  const [sheetTab, setSheetTab] = useState<"sheet" | "late" | "unmarked">(
    initialSheetTab === "late" || initialSheetTab === "unmarked" ? initialSheetTab : "sheet",
  );
  const [lateRows, setLateRows] = useState<TemimaLateRow[]>([]);
  const [lateLoading, setLateLoading] = useState(false);
  const [lateDateFilter, setLateDateFilter] = useState("");

  const seededFromServer = useRef(false);
  useEffect(() => {
    // Apply SSR seed once. Later router.refresh() must not wipe client page 2+.
    if (seededFromServer.current) return;
    seededFromServer.current = true;
    setItems(initialItems);
    setHasMore(initialHasMore);
    setQueuePage(1);
    setQueueTotal(initialTotal);
    pageRef.current = 1;
  }, [initialItems, initialHasMore, initialTotal]);

  useEffect(() => {
    if (!isCourierSupervisor) return;
    void loadTemimaLate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCourierSupervisor]);

  async function loadQueue(filters: DraftFilters, page: number) {
    const params = new URLSearchParams();
    const query = filters.query.trim();
    const pageNo = Math.max(1, page);
    if (query) params.set("q", query);
    if (filters.dateFrom) params.set("from", filters.dateFrom);
    if (filters.dateTo) params.set("to", filters.dateTo);
    if (filters.dateBasis === "saved") params.set("basis", "saved");
    const status = normalizeFilterStatus(filters.status);
    if (status && status !== "all") params.set("status", status);
    if (filters.shipping && filters.shipping !== "all") params.set("shipping", filters.shipping);
    if (filters.agentId && filters.agentId !== "all") params.set("agent", filters.agentId);
    if (filters.payment && filters.payment !== "all") params.set("payment", filters.payment);
    if (filters.followUp && filters.followUp !== "all") params.set("follow", filters.followUp);
    if (filters.trackingFilter === "missing") params.set("tracking", "missing");
    if (filters.waybillFilter === "report_not_printed") params.set("waybill", "report_not_printed");
    else if (filters.waybillFilter === "not_printed" && filters.warehouseFilter !== "down") {
      params.set("waybill", "not_printed");
    }
    if (filters.warehouseFilter === "down") params.set("warehouse", "down");
    params.set("page", String(pageNo));
    const res = await fetch(`/api/cs/orders?${params.toString()}`);
    const data = (await res.json()) as {
      message?: string;
      items?: CsQueueItem[];
      hasMore?: boolean;
      total?: number;
    };
    if (!res.ok) {
      setMessage(data.message || "تعذر تحميل الأوردرات.");
      return;
    }
    setItems(data.items || []);
    setHasMore(Boolean(data.hasMore));
    setQueueTotal(Number(data.total ?? 0));
    setQueuePage(pageNo);
    pageRef.current = pageNo;
  }

  async function syncOrders(opts?: { quiet?: boolean }) {
    if (syncingRef.current) return;
    syncingRef.current = true;
    if (!opts?.quiet) {
      setLoading(true);
      setMessage("");
    }
    try {
      const res = await fetch("/api/cs/sync", { method: "POST" });
      const data = (await res.json()) as { message?: string; imported?: number };
      if (!res.ok) {
        if (!opts?.quiet) setMessage(data.message || "تعذر المزامنة.");
        return;
      }
      if (!opts?.quiet) setMessage(`تمت المزامنة. طلبات جديدة: ${data.imported ?? 0}`);
      if (isCourierSupervisor) {
        if (!opts?.quiet || (data.imported ?? 0) > 0) await loadSayedSheet(appliedRef.current);
        return;
      }
      const query = draftQueryRef.current.trim();
      if (!query && pageRef.current === 1) {
        await loadQueue({ ...appliedRef.current, query: "" }, 1);
      }
      if (opts?.quiet && (data.imported ?? 0) > 0) {
        setMessage(`مزامنة تلقائية: طلبات جديدة ${data.imported}`);
      }
    } finally {
      syncingRef.current = false;
      if (!opts?.quiet) setLoading(false);
    }
  }

  // Auto-sync every 3 minutes so open desks stay under the database connection cap.
  useEffect(() => {
    if (isCourierSupervisor) return;
    const id = window.setInterval(() => {
      void syncOrders({ quiet: true });
    }, 180000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCourierSupervisor]);

  useEffect(() => {
    if (isCourierSupervisor) return;
    const handle = window.setTimeout(() => {
      const query = draft.query.trim();
      if (!query) {
        if (!searchWasActive.current) return;
        searchWasActive.current = false;
        void loadQueue({ ...appliedRef.current, query: "" }, 1);
        return;
      }
      searchWasActive.current = true;
      void loadQueue({ ...appliedRef.current, query }, 1);
    }, 400);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.query, isCourierSupervisor]);

  // Search is live and independent of other filters: when query is set, match all loaded items.
  const baseFiltered = useMemo(() => {
    if (isCourierSupervisor) {
      return applyCourierSupervisorSheet(items, { ...applied, query: draft.query }, afterLastDistribution, cutoffs, sheetEdits);
    }
    return [...items].sort((a, b) => parseWooOrderNumber(b.wooOrderNumber) - parseWooOrderNumber(a.wooOrderNumber));
  }, [items, draft.query, applied, isSupervisor, isAccounting, isCourierSupervisor, afterLastDistribution, cutoffs, sheetEdits]);

  const dupMeta = useMemo(() => buildDuplicateMeta(baseFiltered), [baseFiltered]);
  const lateById = useMemo(
    () => new Map(lateRows.map((row) => [row.confirmationId, row])),
    [lateRows],
  );
  const lateDayOptions = useMemo(() => {
    const map = new Map<string, { freezeDay: string; sinceLabel: string; count: number }>();
    for (const row of lateRows) {
      const prev = map.get(row.freezeDay);
      if (prev) {
        prev.count += 1;
        continue;
      }
      const sinceLabel = lateSinceFreezeLabel(lateDaysSinceFreezeDay(row.freezeDay));
      map.set(row.freezeDay, { freezeDay: row.freezeDay, sinceLabel, count: 1 });
    }
    return [...map.values()].sort((a, b) => b.freezeDay.localeCompare(a.freezeDay));
  }, [lateRows]);
  const visibleLateRows = useMemo(() => {
    if (!lateDateFilter) return lateRows;
    return lateRows.filter((row) => row.freezeDay === lateDateFilter);
  }, [lateRows, lateDateFilter]);

  const unmarkedCount = useMemo(
    () => baseFiltered.filter((item) => !item.settlementDisposition).length,
    [baseFiltered],
  );

  const filtered = useMemo(() => {
    const wantDupOnly = Boolean(isSupervisor) && draft.duplicates === "only";
    let list = baseFiltered;
    if (wantDupOnly) {
      list = baseFiltered.filter((item) => dupMeta.has(item.id));
      list = [...list].sort((a, b) => {
        const ka = dupMeta.get(a.id)?.key || "";
        const kb = dupMeta.get(b.id)?.key || "";
        if (ka !== kb) return ka.localeCompare(kb);
        return parseWooOrderNumber(b.wooOrderNumber) - parseWooOrderNumber(a.wooOrderNumber);
      });
    }
    if (isCourierSupervisor && sheetTab === "unmarked") {
      list = list.filter((item) => !item.settlementDisposition);
    }
    return list;
  }, [baseFiltered, dupMeta, draft.duplicates, isSupervisor, isCourierSupervisor, sheetTab]);

  const visibleWaybillIds = useMemo(() => filtered.map((item) => item.id), [filtered]);
  const allVisibleWaybillsSelected =
    visibleWaybillIds.length > 0 && visibleWaybillIds.every((id) => selectedWaybillIds.includes(id));

  function toggleWaybillSelect(id: number) {
    setSelectedWaybillIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectAllVisibleWaybills() {
    setSelectedWaybillIds((prev) => {
      if (visibleWaybillIds.length && visibleWaybillIds.every((id) => prev.includes(id))) {
        return prev.filter((id) => !visibleWaybillIds.includes(id));
      }
      return [...new Set([...prev, ...visibleWaybillIds])];
    });
  }

  async function printSelectedWaybills() {
    if (bulkWaybillBusy || !selectedWaybillIds.length) return;
    setBulkWaybillBusy(true);
    setMessage("");
    setBulkWaybillLinks([]);
    // Browsers allow one popup per click, and only before the first await.
    // `noopener` is left out because it makes window.open return null.
    let preview = window.open("", "_blank", "width=720,height=900");
    if (preview) {
      preview.document.title = "جاري تجهيز البوالص…";
      preview.document.body.dir = "rtl";
      preview.document.body.style.fontFamily = "Tahoma, Arial, sans-serif";
      preview.document.body.style.padding = "24px";
      preview.document.body.textContent = "جاري تجهيز البوالص…";
    }
    const pendingLinks: Array<{ label: string; url: string }> = [];
    const showInPreview = (url: string, label: string) => {
      const target = preview && !preview.closed ? preview : window.open(url, "_blank", "width=720,height=900");
      if (!target) {
        pendingLinks.push({ label, url });
        return null;
      }
      if (target === preview) {
        target.location.replace(url);
        preview = null;
      }
      return target;
    };
    try {
      const res = await fetch("/api/cs/waybills/bulk-print", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmationIds: selectedWaybillIds }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        sokany?: Array<{ confirmationId: number; packageIndex: number | null }>;
        bosta?: Array<{ confirmationId: number; tracking: string }>;
        skipped?: Array<{ confirmationId: number; wooOrderNumber: string; reason: string }>;
      };
      if (!res.ok) {
        setMessage(data.message || "تعذر تجهيز طباعة البوالص.");
        return;
      }
      const sokany = Array.isArray(data.sokany) ? data.sokany : [];
      const bosta = Array.isArray(data.bosta) ? data.bosta : [];
      const skipped = Array.isArray(data.skipped) ? data.skipped : [];
      let opened = 0;
      let bostaError = "";

      if (sokany.length) {
        const items = sokany
          .map((row) =>
            row.packageIndex ? `${row.confirmationId}:${row.packageIndex}` : String(row.confirmationId),
          )
          .join(",");
        showInPreview(`/cs/print/sokany-awb/batch?items=${encodeURIComponent(items)}`, "فتح بوالص سوكاني");
        opened += sokany.length;
      }

      if (bosta.length) {
        const pdfRes = await fetch("/api/cs/waybills/bulk-bosta-awb", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            trackings: bosta.map((row) => row.tracking),
            confirmationIds: [...new Set(bosta.map((row) => row.confirmationId))],
          }),
        });
        if (!pdfRes.ok) {
          const err = (await pdfRes.json().catch(() => ({}))) as { message?: string };
          bostaError = err.message || "تعذر طباعة بوالص بوسطة.";
        } else {
          const blob = await pdfRes.blob();
          const url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
          const popup = showInPreview(url, "فتح بوالص بوسطة");
          opened += bosta.length;
          if (popup) {
            window.setTimeout(() => {
              try {
                popup.focus();
                popup.print();
              } catch {
                /* ignore */
              }
            }, 1500);
          }
        }
      }

      const skipText = skipped.length
        ? ` · تخطي ${skipped.length}${skipped[0] ? ` (مثل #${skipped[0].wooOrderNumber})` : ""}`
        : "";
      const errorText = bostaError ? ` · ${bostaError}` : "";
      const linkText = pendingLinks.length ? " · اضغط زر الفتح جنب «طباعة بوالص»" : "";
      setBulkWaybillLinks(pendingLinks);
      if (opened || skipped.length) {
        setMessage(`طباعة بوالص: جاهز ${opened}${skipText}${errorText}${linkText}`);
      } else if (bostaError) {
        setMessage(bostaError);
      } else if (!sokany.length && !bosta.length) {
        setMessage(skipped[0]?.reason || "مفيش بوالص جاهزة للطباعة في المحدد.");
      }
    } catch {
      setBulkWaybillLinks(pendingLinks);
      setMessage("تعذر تجهيز طباعة البوالص.");
    } finally {
      if (preview && !preview.closed) preview.close();
      setBulkWaybillBusy(false);
    }
  }


  const printRows = useMemo(() => {
    const source = sheetPrintRows
      ? sheetPrintRows
      : printingCourierId
        ? filtered.filter((item) => item.courierAgentId === printingCourierId)
        : filtered;
    const isSayedPrint =
      printMode === "sheet" ||
      (printMode !== "bosta_sheet" && applied.shipping === "sayed_temima");
    return isSayedPrint ? sortSayedSheetPrintRows(source) : sortWarehouseSheetRows(source);
  }, [filtered, printingCourierId, sheetPrintRows, printMode, applied.shipping]);

  const printTemimaTotals = useMemo(() => {
    let issued = 0;
    let cashDeposit = 0;
    let approvedDiscount = 0;
    let net = 0;
    for (const row of printRows) {
      const money = temimaSheetMoney(row);
      issued += money.issued;
      cashDeposit += money.cashDeposit;
      approvedDiscount += money.approvedDiscount;
      net += money.net;
    }
    return { issued, cashDeposit, approvedDiscount, net };
  }, [printRows]);

  const latePrintRows = useMemo(
    () =>
      [...visibleLateRows].sort(
        (a, b) => parseWooOrderNumber(a.wooOrderNumber) - parseWooOrderNumber(b.wooOrderNumber),
      ),
    [visibleLateRows],
  );

  useEffect(() => {
    if (printMode === "none") return;
    const timer = window.setTimeout(() => {
      window.print();
      setPrinting(false);
      setPrintMode("none");
      setPrintingCourierId(null);
      setSheetPrintRows(null);
      setBostaPrintBatches([]);
      setBostaCurrentBatchNo(0);
      setBostaIsReprint(false);
    }, 50);
    return () => window.clearTimeout(timer);
  }, [printMode]);

  function openOrder(id: number) {
    router.push(`/cs/orders/${id}`);
  }

  async function markSupervisorResult(id: number, result: "delivered" | "returned" | "postponed") {
    if (markingId) return;
    setMarkingId(id);
    setMessage("");
    const res = await fetch("/api/cs/courier-dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "result", confirmationId: id, outcome: result }),
    });
    const data = (await res.json()) as { message?: string; shipping?: TemimaOrderShippingValue };
    setMarkingId(null);
    if (!res.ok) {
      setMessage(data.message || "تعذر تسجيل حالة الأوردر.");
      return;
    }
    setEditingStatusId(null);
    const settlementDisposition = result === "delivered" ? "collect" : result === "returned" ? "return" : "postpone";
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              settlementDisposition,
              ...(data.shipping || {}),
              ...(!data.shipping && result === "delivered" ? { temimaShippingEditable: false } : {}),
            }
          : item,
      ),
    );
    if (!data.shipping && result === "delivered") {
      setMessage("تم تسجيل التسليم. حدّث الصفحة لعرض قيمة الشحن.");
    }
    if (isCourierSupervisor) void loadTemimaLate();
  }

  async function clearSupervisorResult(id: number) {
    if (markingId) return;
    setMarkingId(id);
    setMessage("");
    const res = await fetch("/api/cs/courier-dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clear", confirmationId: id }),
    });
    const data = (await res.json()) as { message?: string };
    setMarkingId(null);
    reopenArmed.current = null;
    if (!res.ok) {
      setMessage(data.message || "تعذر مسح اختيار الأوردر.");
      return;
    }
    setEditingStatusId(null);
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, settlementDisposition: "" } : item)));
    setMessage("اتشال الاختيار. اختَر تم بنجاح أو الغاء.");
    if (isCourierSupervisor) void loadTemimaLate();
  }

  function askStatusEdit(id: number) {
    void clearSupervisorResult(id);
  }

  function pressStatus(
    id: number,
    action: "delivered" | "returned" | "postponed",
    disposition: CsQueueItem["settlementDisposition"],
    _weekClosed: boolean,
  ) {
    const selectedAction = currentStatusAction(disposition);
    // Two taps on the current mark clear it so both choices stay available after refresh.
    if (selectedAction && selectedAction === action) {
      const armed = reopenArmed.current;
      const now = Date.now();
      if (armed?.id === id && now - armed.at < 900) {
        void clearSupervisorResult(id);
        return;
      }
      reopenArmed.current = { id, at: now };
      setMessage("دوس تاني على نفس الزر عشان تمسح الاختيار.");
      return;
    }
    reopenArmed.current = null;
    void markSupervisorResult(id, action);
  }

  useEffect(() => {
    void fetch("/api/cs/carriers")
      .then((res) => res.json())
      .then((data: { carriers?: Array<{ code: string; nameAr: string; waybillProvider?: string }> }) => {
        const extras = (data.carriers || []).filter(
          (row) => row.waybillProvider === "sokany" && !["bosta", "sayed_temima", "eid", "momen"].includes(row.code),
        );
        setExtraCarriers(extras.map((row) => ({ code: row.code, nameAr: row.nameAr })));
      })
      .catch(() => undefined);
  }, []);

  async function setShipping(id: number, shippingCompany: string) {
    if (savingShipId) return;
    const previous = items.find((item) => item.id === id);
    const prevShipping = previous?.shippingCompany ?? null;
    const prevMonaId = previous?.monaCourierId ?? null;
    const prevMonaName = previous?.monaCourierName ?? null;
    setSavingShipId(id);
    setMessage("");
    // Optimistic UI — keep current queue page (no router.refresh).
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              shippingCompany,
              ...(shippingCompany === "bosta" || shippingCompany === "sayed_temima"
                ? { monaCourierId: null, monaCourierName: null }
                : {}),
            }
          : item,
      ),
    );
    const res = await fetch(`/api/cs/confirmations/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shippingCompany }),
    });
    const data = (await res.json()) as { message?: string; shippingCompany?: string | null };
    setSavingShipId(null);
    if (!res.ok) {
      setMessage(data.message || "تعذر حفظ شركة الشحن.");
      setItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                shippingCompany: prevShipping,
                monaCourierId: prevMonaId,
                monaCourierName: prevMonaName,
              }
            : item,
        ),
      );
      return;
    }
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, shippingCompany: data.shippingCompany || shippingCompany } : item,
      ),
    );
  }

  async function setHanded(id: number, handedToCarrier: boolean) {
    if (savingHandId) return;
    const previous = items.find((item) => item.id === id);
    const prevHanded = Boolean(previous?.handedToCarrier);
    const prevHandedAt = previous?.handedToCarrierAt ?? null;
    setSavingHandId(id);
    setMessage("");
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, handedToCarrier } : item)));
    const res = await fetch(`/api/cs/confirmations/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ handedToCarrier }),
    });
    const data = (await res.json()) as {
      message?: string;
      handedToCarrier?: boolean;
      handedToCarrierAt?: string | null;
    };
    setSavingHandId(null);
    if (!res.ok) {
      setMessage(data.message || "تعذر تسجيل التسليم لشركة الشحن.");
      setItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, handedToCarrier: prevHanded, handedToCarrierAt: prevHandedAt }
            : item,
        ),
      );
      return;
    }
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              handedToCarrier: Boolean(data.handedToCarrier),
              handedToCarrierAt: data.handedToCarrierAt ?? item.handedToCarrierAt,
            }
          : item,
      ),
    );
  }

  function patchDraft(patch: Partial<DraftFilters>) {
    setDraft((prev) => ({ ...prev, ...patch }));
  }

  async function loadWarehouseDaySummary(filters: DraftFilters) {
    if (!canReprintWarehouseSheet) {
      setWarehouseDaySummary(null);
      return;
    }
    const singleDay = filters.dateFrom && filters.dateFrom === filters.dateTo ? filters.dateFrom : "";
    if (filters.shipping !== "bosta" || filters.warehouseFilter !== "down" || !singleDay) {
      setWarehouseDaySummary(null);
      return;
    }
    const params = new URLSearchParams({ day: singleDay, shipping: "bosta" });
    const res = await fetch(`/api/cs/warehouse-sheet-print?${params.toString()}`);
    const data = (await res.json().catch(() => null)) as WarehouseSheetDaySummary | null;
    if (!res.ok || !data) {
      setWarehouseDaySummary(null);
      return;
    }
    setWarehouseDaySummary({
      invoiced: Number(data.invoiced || 0),
      printed: Number(data.printed || 0),
      unprinted: Number(data.unprinted || 0),
      batches: Array.isArray(data.batches) ? data.batches : [],
    });
  }

  function runFilter(nextDraft?: DraftFilters) {
    const source = nextDraft ?? draft;
    const { filters, warning } = clampDateFilters({
      ...source,
      status: normalizeFilterStatus(source.status),
    });
    setDraft(filters);
    setApplied(filters);
    if (warning) setMessage(warning);
    setFiltering(true);
    const work = isCourierSupervisor
      ? loadSayedSheet(filters)
      : Promise.all([loadQueue(filters, 1), loadWarehouseDaySummary(filters)]);
    void Promise.resolve(work).finally(() => setFiltering(false));
  }

  function patchWarehouseRelatedFilters(patch: Partial<DraftFilters>) {
    const next: DraftFilters = { ...draft, ...patch };
    if (next.warehouseFilter === "down" && next.waybillFilter === "not_printed") {
      next.waybillFilter = "all";
    }
    setDraft(next);
    if (next.warehouseFilter === "down" || draft.warehouseFilter === "down") {
      runFilter(next);
    }
  }

  async function loadSayedSheet(filters: DraftFilters) {
    const params = new URLSearchParams({
      sheet: "temima",
      from: filters.dateFrom,
      to: filters.dateTo,
    });
    const res = await fetch(`/api/cs/orders?${params.toString()}`);
    const data = (await res.json()) as { message?: string; items?: CsQueueItem[]; frozenDays?: string[] };
    if (!res.ok) {
      setMessage(data.message || "تعذر تحميل شيت سيد.");
      return;
    }
    setItems(data.items || []);
    rememberFrozenDays(filters.dateFrom, filters.dateTo, data.frozenDays || []);
  }

  async function loadTemimaLate() {
    if (!isCourierSupervisor) return;
    setLateLoading(true);
    try {
      const res = await fetch("/api/cs/temima-late");
      const data = (await res.json()) as { items?: TemimaLateRow[]; message?: string };
      if (!res.ok) {
        setMessage(data.message || "تعذر تحميل الأوردرات المتأخرة.");
        return;
      }
      setLateRows(data.items || []);
    } finally {
      setLateLoading(false);
    }
  }

  useEffect(() => {
    if (initialSheetTab !== "late" || !isCourierSupervisor) return;
    void loadTemimaLate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open late once from deep link
  }, [initialSheetTab, isCourierSupervisor]);

  function rememberFrozenDays(from: string, to: string, days: string[]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return;
    setFrozenDays((prev) => [...prev.filter((day) => day < from || day > to), ...days]);
  }

  function sheetCopyCount() {
    const copies = Math.floor(Number(printCopies));
    if (!Number.isInteger(copies) || copies < 1) return 1;
    return Math.min(copies, 20);
  }

  async function recordSheetPrint(dayYmd: string, copies: number) {
    const res = await fetch("/api/cs/temima-sheet-edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "record-print", dayYmd, copies }),
    });
    const data = (await res.json()) as {
      message?: string;
      minutes?: number;
      frozen?: boolean;
      count?: number;
    };
    if (!res.ok) {
      setMessage(data.message || "تعذر تسجيل الطباعة.");
      return { ok: false as const, frozen: false };
    }
    if (data.frozen) {
      setFrozenDays((prev) => (prev.includes(dayYmd) ? prev : [...prev, dayYmd]));
      if (isCourierSupervisor) void loadTemimaLate();
      void refreshSheetLockers();
    }
    if (typeof data.minutes === "number") {
      setCutoffs((prev) => {
        const next = prev.filter((row) => row.dayYmd !== dayYmd);
        next.push({ dayYmd, minutes: data.minutes as number });
        return next;
      });
    }
    return { ok: true as const, frozen: Boolean(data.frozen), message: data.message || "" };
  }

  async function refreshSheetLockers() {
    if (!canReopenTemimaSheet) return;
    const res = await fetch("/api/cs/temima-cutoff");
    const data = (await res.json().catch(() => null)) as { lockers?: TemimaSheetLocker[] } | null;
    if (Array.isArray(data?.lockers)) setSheetLockers(data.lockers);
  }

  async function reopenSheetDay(dayYmd: string) {
    if (!dayYmd || sheetEditBusy || !canReopenTemimaSheet) return;
    setSheetEditBusy(true);
    setMessage("");
    const res = await fetch("/api/cs/temima-sheet-edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "open", dayYmd }),
    });
    const data = (await res.json()) as { message?: string };
    setSheetEditBusy(false);
    if (!res.ok) {
      setMessage(data.message || "تعذر فتح الشيت.");
      return;
    }
    setFrozenDays((prev) => prev.filter((day) => day !== dayYmd));
    setCutoffs((prev) => prev.filter((row) => row.dayYmd !== dayYmd));
    setSheetLockers((prev) => prev.filter((row) => row.dayYmd !== dayYmd));
    if (isCourierSupervisor) await loadSayedSheet(applied);
    setMessage(data.message || "اتفتح الشيت.");
  }

  function printLateSheet() {
    if (printing || lateLoading) return;
    if (!visibleLateRows.length) {
      setMessage("مفيش أوردرات متأخرة للطباعة.");
      return;
    }
    setPrinting(true);
    setPrintingCourierId(null);
    setSheetPrintRows(null);
    setPrintMode("late");
  }

  async function printApplied(opts?: { reprint?: boolean }) {
    if (printing) return;
    setPrinting(true);
    const reprint = Boolean(opts?.reprint);
    const filters = { ...applied, query: draft.query };
    const copies = sheetCopyCount();
    const singleDay = filters.dateFrom && filters.dateFrom === filters.dateTo ? filters.dateFrom : "";
    if (isCourierSupervisor || temimaDateMode(filters)) {
      let printFrozen = false;
      if (singleDay) {
        const recorded = await recordSheetPrint(singleDay, copies);
        if (!recorded.ok) {
          setPrinting(false);
          return;
        }
        printFrozen = recorded.frozen;
        if (recorded.message) setMessage(recorded.message);
      }
      const params = new URLSearchParams({ sheet: "temima", from: filters.dateFrom, to: filters.dateTo });
      const res = await fetch(`/api/cs/orders?${params.toString()}`);
      const data = (await res.json()) as { message?: string; items?: CsQueueItem[]; frozenDays?: string[] };
      if (!res.ok) {
        setPrinting(false);
        setMessage(data.message || "تعذر تجهيز الطباعة.");
        return;
      }
      rememberFrozenDays(filters.dateFrom, filters.dateTo, data.frozenDays || []);
      if (printFrozen && singleDay) {
        setFrozenDays((prev) => (prev.includes(singleDay) ? prev : [...prev, singleDay]));
      }
      const printed = sortWarehouseSheetRows(data.items || []);
      setSheetPrintRows(printed);
      if (isCourierSupervisor) setItems(printed);
      setPrintCopyCount(copies);
      setPrintMode("sheet");
      return;
    }
    setPrintCopyCount(1);
    const bostaSheet = filters.shipping === "bosta" && filters.warehouseFilter === "down";
    if (reprint && (!canReprintWarehouseSheet || !bostaSheet)) {
      setPrinting(false);
      setMessage("غير مصرح بإعادة طباعة التقرير.");
      return;
    }
    const params = new URLSearchParams();
    const query = filters.query.trim();
    if (query) params.set("q", query);
    if (filters.dateFrom) params.set("from", filters.dateFrom);
    if (filters.dateTo) params.set("to", filters.dateTo);
    if (filters.dateBasis === "saved") params.set("basis", "saved");
    const status = normalizeFilterStatus(filters.status);
    if (status && status !== "all") params.set("status", status);
    if (filters.shipping && filters.shipping !== "all") params.set("shipping", filters.shipping);
    if (filters.agentId && filters.agentId !== "all") params.set("agent", filters.agentId);
    if (filters.payment && filters.payment !== "all") params.set("payment", filters.payment);
    if (filters.followUp && filters.followUp !== "all") params.set("follow", filters.followUp);
    if (filters.trackingFilter === "missing") params.set("tracking", "missing");
    // Normal Bosta warehouse print: unprinted only. Admin/supervisor reprint: all invoiced for the day.
    if (bostaSheet && !reprint) {
      params.set("waybill", "report_not_printed");
    } else if (!bostaSheet && filters.waybillFilter === "report_not_printed") {
      params.set("waybill", "report_not_printed");
    } else if (filters.waybillFilter === "not_printed" && filters.warehouseFilter !== "down") {
      params.set("waybill", "not_printed");
    }
    if (filters.warehouseFilter === "down") params.set("warehouse", "down");
    params.set("all", "1");
    const res = await fetch(`/api/cs/orders?${params.toString()}`);
    const data = (await res.json()) as { message?: string; items?: CsQueueItem[] };
    if (!res.ok) {
      setPrinting(false);
      setMessage(data.message || "تعذر تجهيز الطباعة.");
      return;
    }
    let rows = data.items || [];
    if (draft.duplicates === "only") {
      const meta = buildDuplicateMeta(rows);
      rows = rows.filter((item) => meta.has(item.id));
    }
    if (bostaSheet && reprint) {
      rows = rows.filter((row) => Boolean(row.warehouseSheetPrinted));
    }
    rows = sortWarehouseSheetRows(rows);
    if (bostaSheet) {
      if (!rows.length) {
        setPrinting(false);
        setBostaPrintBatches([]);
        setBostaCurrentBatchNo(0);
        setBostaIsReprint(false);
        setMessage(reprint ? "مفيش تقرير مطبوع لإعادة طباعته." : "مفيش أوردرات لم تُطبع للتقرير.");
        return;
      }
      const dayYmd =
        filters.dateFrom && filters.dateFrom === filters.dateTo
          ? filters.dateFrom
          : cairoTodayYmd();
      const ids = rows.map((row) => row.id);
      const markRes = await fetch("/api/cs/warehouse-sheet-print", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, dayYmd, shippingCompany: "bosta", reprint }),
      });
      const markData = (await markRes.json().catch(() => null)) as {
        message?: string;
        batchNo?: number;
        orderCount?: number;
        batches?: WarehouseSheetPrintBatch[];
      } | null;
      if (!markRes.ok) {
        setPrinting(false);
        setMessage(markData?.message || "تعذر تسجيل دفعة طباعة التقرير.");
        return;
      }
      const batches = markData?.batches || [];
      const batchNo = Number(markData?.batchNo || 0);
      setBostaPrintBatches(batches);
      setBostaCurrentBatchNo(batchNo);
      setBostaIsReprint(reprint);
      if (batchNo <= 0 || !Number(markData?.orderCount || 0)) {
        setPrinting(false);
        setMessage(
          markData?.message ||
            (reprint ? "مفيش تقرير مطبوع لإعادة طباعته." : "مفيش أوردرات لم تُطبع للتقرير."),
        );
        return;
      }
      if (!reprint) {
        const marked = new Set(ids);
        rows = rows.map((row) => (marked.has(row.id) ? { ...row, warehouseSheetPrinted: true } : row));
        setItems((prev) =>
          prev.map((row) => (marked.has(row.id) ? { ...row, warehouseSheetPrinted: true } : row)),
        );
      }
      void loadWarehouseDaySummary(filters);
    } else {
      setBostaPrintBatches([]);
      setBostaCurrentBatchNo(0);
      setBostaIsReprint(false);
    }
    setSheetPrintRows(rows);
    setPrintMode(bostaSheet ? "bosta_sheet" : "queue");
  }

  const sheetDay = applied.dateFrom && applied.dateFrom === applied.dateTo ? applied.dateFrom : "";
  const todayYmd = cairoTodayYmd();
  const dayIsFrozen = (dayYmd: string) =>
    Boolean(dayYmd) && (frozenDays.includes(dayYmd) || cutoffs.some((row) => row.dayYmd === dayYmd));
  const sheetFrozen = dayIsFrozen(sheetDay);
  const todayFrozen = dayIsFrozen(todayYmd);
  const sheetEditsLocked = sheetFrozen && !canEditTemimaSheet && !canReopenTemimaSheet;
  const liveSheetSerial = useMemo(() => {
    const ordered = [...items].sort((a, b) => parseWooOrderNumber(b.wooOrderNumber) - parseWooOrderNumber(a.wooOrderNumber));
    const map = new Map<number, number>();
    ordered.forEach((item, index) => {
      if (!(item.sheetSerial && item.sheetSerial > 0)) map.set(item.id, index + 1);
    });
    return map;
  }, [items]);
  const sheetDayTotal = isCourierSupervisor
    ? filtered.reduce((sum, item) => sum + temimaSheetMoney(item).net, 0)
    : 0;

  function rememberEdits(next: TemimaSheetEdit[]) {
    setSheetEdits((prev) => {
      const kept = prev.filter(
        (row) => !next.some((item) => item.dayYmd === row.dayYmd && item.confirmationId === row.confirmationId),
      );
      return [...kept, ...next];
    });
  }

  useEffect(() => {
    if (!canEditTemimaSheet || !addOpen) return;
    const query = addOrders.trim();
    if (query.length < 2) {
      setAddMatches([]);
      setSelectedAddIds([]);
      setAddSearchState("idle");
      return;
    }
    setAddSearchState("loading");
    const seq = addSearchSeq.current + 1;
    addSearchSeq.current = seq;
    const handle = window.setTimeout(() => {
      void (async () => {
        const res = await fetch("/api/cs/temima-sheet-edit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "search", query }),
        });
        const data = (await res.json()) as { message?: string; matches?: TemimaAddMatch[] };
        if (seq !== addSearchSeq.current) return;
        if (!res.ok) {
          setAddMatches([]);
          setAddSearchState("done");
          setMessage(data.message || "تعذر البحث في الأوردرات.");
          return;
        }
        const matches = data.matches || [];
        setAddMatches(matches);
        setSelectedAddIds((prev) => prev.filter((id) => matches.some((item) => item.id === id)));
        setAddSearchState("done");
      })();
    }, 350);
    return () => window.clearTimeout(handle);
  }, [addOrders, addOpen, canEditTemimaSheet]);

  async function addSheetOrders() {
    if (!sheetDay || sheetEditBusy || !selectedAddIds.length) return;
    setSheetEditBusy(true);
    setMessage("");
    const res = await fetch("/api/cs/temima-sheet-edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "include", dayYmd: sheetDay, confirmationIds: selectedAddIds }),
    });
    const data = (await res.json()) as {
      message?: string;
      edits?: TemimaSheetEdit[];
      items?: CsQueueItem[];
    };
    setSheetEditBusy(false);
    if (!res.ok || !data.edits) {
      setMessage(data.message || "تعذر إضافة الأوردر.");
      return;
    }
    rememberEdits(data.edits);
    if (data.items?.length) {
      setItems((prev) => {
        const next = [...prev];
        for (const item of data.items || []) {
          const index = next.findIndex((row) => row.id === item.id);
          if (index >= 0) next[index] = item;
          else next.push(item);
        }
        return next;
      });
    }
    setAddOrders("");
    setAddMatches([]);
    setSelectedAddIds([]);
    setAddSearchState("idle");
    setAddOpen(false);
    setMessage(data.message || "اتضاف الأوردر.");
  }

  async function removeSheetOrder(confirmationId: number) {
    if (!sheetDay || sheetEditBusy) return;
    setSheetEditBusy(true);
    setMessage("");
    const res = await fetch("/api/cs/temima-sheet-edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "exclude", dayYmd: sheetDay, confirmationId }),
    });
    const data = (await res.json()) as { message?: string; edit?: TemimaSheetEdit };
    setSheetEditBusy(false);
    if (!res.ok || !data.edit) {
      setMessage(data.message || "تعذر حذف الأوردر.");
      return;
    }
    rememberEdits([data.edit]);
    setItems((prev) => prev.filter((item) => item.id !== confirmationId));
  }

  async function saveSheetSerial(confirmationId: number, serial: number) {
    if (!sheetDay || sheetEditBusy || !canEditTemimaSheet) return;
    setSheetEditBusy(true);
    setMessage("");
    const res = await fetch("/api/cs/temima-sheet-edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "serial", dayYmd: sheetDay, confirmationId, serial }),
    });
    const data = (await res.json()) as { message?: string };
    setSheetEditBusy(false);
    if (!res.ok) {
      setMessage(data.message || "تعذر حفظ المسلسل.");
      return;
    }
    setItems((prev) => prev.map((item) => (item.id === confirmationId ? { ...item, sheetSerial: serial } : item)));
    setMessage("اتحفظ المسلسل.");
  }

  async function freezeSheetDay() {
    if (!sheetDay || sheetEditBusy || !canEditTemimaSheet || sheetFrozen) return;
    setSheetEditBusy(true);
    setMessage("");
    const res = await fetch("/api/cs/temima-sheet-edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "freeze", dayYmd: sheetDay }),
    });
    const data = (await res.json()) as { message?: string; frozen?: boolean };
    setSheetEditBusy(false);
    if (!res.ok) {
      setMessage(data.message || "تعذر تجميد اليوم.");
      return;
    }
    setFrozenDays((prev) => (prev.includes(sheetDay) ? prev : [...prev, sheetDay]));
    await loadSayedSheet(applied);
    setFrozenDays((prev) => (prev.includes(sheetDay) ? prev : [...prev, sheetDay]));
    await loadTemimaLate();
    await refreshSheetLockers();
    setMessage(data.message || "اتقفل وتجمد.");
  }

  function resetFilters() {
    const next = isCourierSupervisor ? temimaSheetDraft() : defaultDraft();
    setDraft(next);
    setApplied(next);
    setAfterLastDistribution(false);
    setMessage("");
    setFiltering(true);
    const work = isCourierSupervisor ? loadSayedSheet(next) : loadQueue(next, 1);
    void Promise.resolve(work).finally(() => setFiltering(false));
  }

  return (
    <div className="space-y-4" dir="rtl">
      <div className="no-print flex flex-col gap-3 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/15 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:p-4">
        <div className="min-w-0 sm:flex-1">
          <h1 className="text-xl font-extrabold text-[#14213D] sm:text-2xl">
            {isCourierSupervisor
              ? sheetDay
                ? formatSayedSheetHeading(sheetDay)
                : "شيت سيد تميمة"
              : "قائمة تأكيد الطلبات"}
          </h1>
          <div className="mt-1 flex items-center justify-between gap-3 text-sm font-bold text-[#14213D]/70">
            <p>
              عدد النتائج: <span className="rounded bg-[#14213D] px-2 py-0.5 text-[#FCA311]">{isCourierSupervisor ? filtered.length : items.length}</span>
              {!isCourierSupervisor ? <> من أصل {queueTotal}</> : null}
            </p>
            {isCourierSupervisor ? (
              <p className="shrink-0 text-[#14213D]">
                {sheetDay ? "قيمة اليوم (صافي)" : "إجمالي الصافي"}:{" "}
                <span className="rounded bg-[#14213D] px-2 py-0.5 text-[#FCA311]">
                  {sheetDayTotal.toLocaleString("ar-EG")} ج.م
                </span>
              </p>
            ) : null}
          </div>
          {warehouseDaySummary &&
          applied.shipping === "bosta" &&
          applied.warehouseFilter === "down" &&
          applied.dateFrom &&
          applied.dateFrom === applied.dateTo ? (
            <p className="mt-2 text-xs font-extrabold text-[#14213D]">
              تقرير المخزن {applied.dateFrom}: نزل المخزن{" "}
              <span className="rounded bg-[#14213D] px-1.5 py-0.5 text-[#FCA311]">{warehouseDaySummary.invoiced}</span>
              {" · "}
              طُبع التقرير{" "}
              <span className="rounded bg-[#14213D] px-1.5 py-0.5 text-[#FCA311]">{warehouseDaySummary.printed}</span>
              {" · "}
              لم يطبع{" "}
              <span className="rounded bg-[#14213D] px-1.5 py-0.5 text-[#FCA311]">{warehouseDaySummary.unprinted}</span>
            </p>
          ) : null}
          {isCourierSupervisor && canViewTemimaShipping ? (
            <Link
              href="/cs/settlement/temima-shipping"
              className="mt-3 inline-flex w-fit items-center rounded-xl bg-[#FCA311] px-3 py-2 text-xs font-extrabold text-[#14213D] sm:text-sm"
            >
              قيمة شحن أوردرات
            </Link>
          ) : null}
          {isCourierSupervisor ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setSheetTab("sheet");
                  setFiltering(true);
                  void Promise.resolve(loadSayedSheet(applied)).finally(() => setFiltering(false));
                }}
                className={`rounded-xl px-3 py-2 text-xs font-extrabold sm:text-sm ${
                  sheetTab === "sheet" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
                }`}
              >
                شيت اليوم
              </button>
              <button
                type="button"
                onClick={() => setSheetTab("unmarked")}
                className={`rounded-xl px-3 py-2 text-xs font-extrabold sm:text-sm ${
                  sheetTab === "unmarked" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
                }`}
              >
                لم يسجل ({unmarkedCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setSheetTab("late");
                  void loadTemimaLate();
                }}
                className={`rounded-xl px-3 py-2 text-xs font-extrabold sm:text-sm ${
                  sheetTab === "late" ? "bg-red-700 text-white" : "bg-red-100 text-red-800"
                }`}
              >
                أوردرات متأخرة في التسليم ({lateRows.length})
              </button>
            </div>
          ) : null}
        </div>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible">
          {isSupervisor && !isCourierSupervisor ? (
            <Link
              href="/cs/assign"
              className="shrink-0 rounded-xl bg-[#14213D] px-3 py-2 text-xs font-extrabold text-white sm:px-4 sm:py-2.5 sm:text-sm"
            >
              توزيع
            </Link>
          ) : null}
          {isCourierSupervisor && sheetTab === "late" ? (
            <button
              type="button"
              disabled={printing || lateLoading || visibleLateRows.length === 0}
              onClick={() => void printLateSheet()}
              className="shrink-0 rounded-xl bg-black px-3 py-2 text-xs font-extrabold text-white disabled:opacity-60 sm:py-2.5 sm:text-sm"
            >
              {printing ? "جاري التحميل" : "طباعة المتأخرة"}
            </button>
          ) : canPrintQueue ? (
          <div className="flex shrink-0 items-center gap-2">
            {isCourierSupervisor || temimaDateMode(applied) ? (
              <label className="flex flex-col gap-0.5 text-[11px] font-extrabold text-[#14213D]">
                <span className="flex items-center gap-1">
                  عدد النسخ
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={printCopies}
                    onChange={(event) => setPrintCopies(event.target.value)}
                    className="h-9 w-14 rounded-xl border border-[#E5E5E5] bg-white px-2 text-center text-xs font-extrabold"
                  />
                </span>
                <span className="text-[10px] font-bold text-[#14213D]/70">
                  خانة عدد النسخ هنا (≥4) أو 4 ضغطات طباعة = قفل. نسخ حوار الطابعة مش بتتحسب.
                </span>
              </label>
            ) : null}
          <button
            type="button"
            disabled={printing}
            onClick={() => {
              setPrintingCourierId(null);
              void printApplied();
            }}
            className="shrink-0 rounded-xl bg-black px-3 py-2 text-xs font-extrabold text-white disabled:opacity-60 sm:py-2.5 sm:text-sm"
          >
            {printing ? "جاري التحميل" : "طباعة"}
          </button>
          {canReprintWarehouseSheet &&
          applied.shipping === "bosta" &&
          applied.warehouseFilter === "down" ? (
            <button
              type="button"
              disabled={printing}
              onClick={() => {
                setPrintingCourierId(null);
                void printApplied({ reprint: true });
              }}
              className="shrink-0 rounded-xl border border-[#14213D] bg-white px-3 py-2 text-xs font-extrabold text-[#14213D] disabled:opacity-60 sm:py-2.5 sm:text-sm"
            >
              {printing ? "جاري التحميل" : "إعادة طباعة التقرير"}
            </button>
          ) : null}
          </div>
          ) : null}
          {isCourierSupervisor ? null : (
            <button
              type="button"
              disabled={loading}
              onClick={() => void syncOrders()}
              className="shrink-0 rounded-xl bg-[#FCA311] px-3 py-2 text-xs font-extrabold text-black disabled:opacity-60 sm:px-4 sm:py-2.5 sm:text-sm"
            >
              {loading ? "جاري التحميل" : "مزامنة"}
            </button>
          )}
        </div>
      </div>

      {canSetTemimaCutoff ? (
        <TemimaCutoffBox
          cutoffs={cutoffs}
          busy={cutoffBusy || sheetEditBusy}
          closed={todayFrozen}
          canEditClosed={canReopenTemimaSheet}
          lockedByUsername={sheetLockers.find((row) => row.dayYmd === todayYmd)?.username || ""}
          onLockNow={() => lockCutoff({ now: true })}
          onLockMinutes={(minutes) => lockCutoff({ minutes })}
          onReopen={() => reopenSheetDay(cairoTodayYmd())}
        />
      ) : null}

      <div className="no-print space-y-2 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6 xl:grid-cols-8">
          <input
            value={draft.query}
            onChange={(e) => patchDraft({ query: e.target.value })}
            placeholder="بحث: موبايل / تراك / أوردر — مسافة بين الأرقام…"
            className={`${FILTER_CONTROL} col-span-2 sm:col-span-3 lg:col-span-2 xl:col-span-2`}
          />
          <select
            value={normalizeFilterStatus(draft.status)}
            onChange={(e) =>
              patchDraft({
                status: e.target.value,
                followUp: "all",
                dateBasis:
                  e.target.value === "CONFIRMED" && draft.shipping === "sayed_temima" ? "saved" : draft.dateBasis,
              })
            }
            className={FILTER_CONTROL}
          >
            <option value="all">حالة الأوردر</option>
            {isCourierSupervisor ? (
              <>
                <option value="CONFIRMED">المؤكد</option>
                <option value="COURIER_DELIVERED">تم التسليم</option>
                <option value="COURIER_REFUSED">تم الرفض</option>
                <option value="COURIER_POSTPONED">تأجيل</option>
                <option value="UNDISTRIBUTED">لم يوزع</option>
              </>
            ) : isHomeConfirmOnly ? (
              <>
                <option value="PENDING">جديد</option>
                <option value="IN_PROGRESS">جاري</option>
                <option value="FAILED_CONTACT">لم يرد</option>
              </>
            ) : (
              <>
                <option value="PENDING">جديد</option>
                <option value="IN_PROGRESS">جاري</option>
                <option value="CONFIRMED">تم الحفظ</option>
                <option value="FAILED_CONTACT">لم يرد</option>
                <option value="CANCELLED">لاغى</option>
                <option value="DISTRIBUTED">موزع</option>
              </>
            )}
          </select>
          {isCourierSupervisor ? (
            <select
              value={draft.payment}
              onChange={(e) => patchDraft({ payment: e.target.value })}
              className={FILTER_CONTROL}
            >
              <option value="all">كل الدفع</option>
              <option value="paid_full">مدفوع بالكامل</option>
              <option value="partial">دفع جزئي</option>
              <option value="cod">عند الاستلام</option>
            </select>
          ) : draft.status === "CONFIRMED" ? (
            <select
              value={draft.followUp}
              onChange={(e) => patchDraft({ followUp: e.target.value })}
              className={FILTER_CONTROL}
            >
              <option value="all">كل المتابعة</option>
              <option value="handed">تم التسليم لشركة الشحن</option>
              <option value="delivered">تم التسليم للعميل</option>
              <option value="followup">متابعة العميل</option>
              <option value="handed_pending">بانتظار تسليم الشحن</option>
              <option value="delivered_pending">بانتظار تأكيد التسليم</option>
              <option value="followup_pending">بانتظار المتابعة</option>
            </select>
          ) : (
            <select
              value={draft.payment}
              onChange={(e) => patchDraft({ payment: e.target.value })}
              className={FILTER_CONTROL}
            >
              <option value="all">كل الدفع</option>
              <option value="paid">مدفوع</option>
              <option value="awaiting_payment">حاول الدفع</option>
              <option value="cod">عند الاستلام</option>
            </select>
          )}
          {!isCourierSupervisor && draft.status === "CONFIRMED" ? (
            <select
              value={draft.payment}
              onChange={(e) => patchDraft({ payment: e.target.value })}
              className={FILTER_CONTROL}
            >
              <option value="all">كل الدفع</option>
              <option value="paid">مدفوع</option>
              <option value="awaiting_payment">حاول الدفع</option>
              <option value="cod">عند الاستلام</option>
            </select>
          ) : null}
          {isCourierSupervisor ? null : (
          <select
            value={draft.shipping}
            onChange={(e) =>
              patchDraft({
                shipping: e.target.value,
                dateBasis:
                  e.target.value === "sayed_temima" && normalizeFilterStatus(draft.status) === "CONFIRMED"
                    ? "saved"
                    : draft.dateBasis,
              })
            }
            className={FILTER_CONTROL}
          >
            <option value="all">كل شركات الشحن</option>
            <option value="bosta">بوسطة</option>
            <option value="sayed_temima">سيد تميمة</option>
            <option value="eid">عيد</option>
            <option value="momen">مؤمن</option>
            {extraCarriers.map((carrier) => (
              <option key={carrier.code} value={carrier.code}>
                {carrier.nameAr}
              </option>
            ))}
          </select>
          )}
          {isCourierSupervisor || !temimaDateMode(draft) ? null : (
            <p className={`${FILTER_CONTROL} flex items-center text-[11px] font-extrabold`}>تاريخ الحفظ</p>
          )}
          <div className={`${FILTER_CONTROL} cs-date-field flex cursor-pointer items-center gap-1.5`} onClick={openDateField}>
            <span className="pointer-events-none shrink-0 text-[#14213D]/60">من</span>
            <input
              type="date"
              max={dateMaxYmd()}
              value={draft.dateFrom}
              onChange={(e) => patchDraft({ dateFrom: e.target.value })}
              className="h-full min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-[#14213D] outline-none"
            />
          </div>
          <div className={`${FILTER_CONTROL} cs-date-field flex cursor-pointer items-center gap-1.5`} onClick={openDateField}>
            <span className="pointer-events-none shrink-0 text-[#14213D]/60">إلى</span>
            <input
              type="date"
              max={dateMaxYmd()}
              value={draft.dateTo}
              onChange={(e) => patchDraft({ dateTo: e.target.value })}
              className="h-full min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-[#14213D] outline-none"
            />
          </div>
          {isCourierSupervisor ? null : (
          <select
            value={draft.trackingFilter}
            onChange={(e) =>
              patchDraft({ trackingFilter: e.target.value === "missing" ? "missing" : "all" })
            }
            className={FILTER_CONTROL}
          >
            <option value="all">كل أرقام التراك</option>
            <option value="missing">بدون رقم تراك</option>
          </select>
          )}
          {isCourierSupervisor ? null : (
          <select
            value={
              draft.warehouseFilter === "down" && draft.waybillFilter === "not_printed"
                ? "all"
                : draft.waybillFilter
            }
            onChange={(e) => {
              const value = e.target.value;
              const waybillFilter: DraftFilters["waybillFilter"] =
                value === "report_not_printed"
                  ? "report_not_printed"
                  : value === "not_printed" && draft.warehouseFilter !== "down"
                    ? "not_printed"
                    : "all";
              if (draft.warehouseFilter === "down") {
                patchWarehouseRelatedFilters({ waybillFilter });
              } else {
                patchDraft({ waybillFilter });
              }
            }}
            className={FILTER_CONTROL}
          >
            <option value="all">كل البوالص</option>
            {draft.warehouseFilter === "down" ? null : (
              <option value="not_printed">لم تُطبع البوليصة</option>
            )}
            <option value="report_not_printed">لم يطبع التقرير</option>
          </select>
          )}
          {isCourierSupervisor ? null : (
          <select
            value={draft.warehouseFilter}
            onChange={(e) => {
              const warehouseFilter = e.target.value === "down" ? "down" : "all";
              patchWarehouseRelatedFilters({ warehouseFilter });
            }}
            className={FILTER_CONTROL}
          >
            <option value="all">كل المخزن</option>
            <option value="down">نزل إلى المخزن</option>
          </select>
          )}
          {isSupervisor ? (
            <select
              value={draft.agentId}
              onChange={(e) => patchDraft({ agentId: e.target.value })}
              className={FILTER_CONTROL}
            >
              <option value="all">أسماء مسئولى خدمة العملاء</option>
              {agents.map((a) => (
                <option key={a.id} value={String(a.id)}>
                  {a.name}
                </option>
              ))}
            </select>
          ) : null}
          {isSupervisor ? (
            <select
              value={draft.duplicates}
              onChange={(e) => patchDraft({ duplicates: e.target.value === "only" ? "only" : "all" })}
              className={FILTER_CONTROL}
            >
              <option value="all">كل الأوردرات</option>
              <option value="only">المكررة فقط</option>
            </select>
          ) : null}
          <div className="col-span-2 flex flex-wrap items-stretch gap-2 sm:col-span-1">
            <button
              type="button"
              disabled={filtering}
              onClick={() => runFilter()}
              className="h-9 flex-1 rounded-lg bg-[#FCA311] px-3 text-xs font-extrabold text-black disabled:opacity-60"
            >
              {filtering ? "جاري التحميل" : "فلتر"}
            </button>
            <button
              type="button"
              disabled={filtering}
              onClick={resetFilters}
              className="h-9 rounded-lg bg-[#E5E5E5] px-3 text-xs font-bold text-[#14213D] disabled:opacity-60"
            >
              {filtering ? "جاري التحميل" : "إعادة"}
            </button>
          </div>
          {isCourierSupervisor ? (
            <label className="col-span-2 flex items-center gap-2 text-xs font-bold text-[#14213D] sm:col-span-3">
              <input
                type="checkbox"
                className="size-4 accent-[#FCA311]"
                checked={afterLastDistribution}
                onChange={(event) => setAfterLastDistribution(event.target.checked)}
              />
              إظهار الأوردرات المطلوب توزيعها بعد آخر توزيع
            </label>
          ) : null}
        </div>
      </div>

      {message ? (
        <p className="no-print rounded-xl bg-[#14213D] px-3 py-2 text-sm font-bold text-white">{message}</p>
      ) : null}

      <div className="no-print flex flex-wrap items-center gap-2 rounded-2xl bg-white px-3 py-2 shadow ring-1 ring-[#14213D]/10">
        <label className="flex items-center gap-2 text-xs font-extrabold text-[#14213D]">
          <input
            type="checkbox"
            className="size-4 accent-[#FCA311]"
            checked={allVisibleWaybillsSelected}
            onChange={() => toggleSelectAllVisibleWaybills()}
          />
          تعليم الكل ({visibleWaybillIds.length})
        </label>
        <span className="text-xs font-bold text-[#14213D]/70">محدد: {selectedWaybillIds.length}</span>
        <button
          type="button"
          disabled={bulkWaybillBusy || !selectedWaybillIds.length}
          onClick={() => void printSelectedWaybills()}
          className="h-9 rounded-lg bg-[#059669] px-3 text-xs font-extrabold text-white disabled:opacity-60"
        >
          {bulkWaybillBusy ? "جاري التجهيز…" : "طباعة بوالص"}
        </button>
        {bulkWaybillLinks.map((link) => (
          <a
            key={link.url}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              window.setTimeout(
                () => setBulkWaybillLinks((prev) => prev.filter((item) => item.url !== link.url)),
                300,
              )
            }
            className="inline-flex h-9 items-center rounded-lg bg-[#FCA311] px-3 text-xs font-extrabold text-black"
          >
            {link.label}
          </a>
        ))}
      </div>

      {sheetTab === "sheet" && sheetDay && (canEditTemimaSheet || canReopenTemimaSheet || isCourierSupervisor || sheetFrozen) ? (
        <form
          className={`no-print grid gap-2 rounded-2xl p-3 shadow ring-1 ${
            sheetFrozen ? "bg-gray-100 ring-gray-400" : "bg-white ring-[#14213D]/10"
          }`}
          onSubmit={(event) => {
            event.preventDefault();
            if (!canEditTemimaSheet) return;
            void addSheetOrders();
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            {canEditTemimaSheet ? (
              <button
                type="button"
                onClick={() => setAddOpen((open) => !open)}
                className="h-9 w-9 rounded-xl bg-[#14213D] text-lg font-extrabold text-white"
              >
                +
              </button>
            ) : null}
            <button
              type="button"
              disabled={sheetEditBusy || (sheetFrozen ? !canReopenTemimaSheet : !canEditTemimaSheet)}
              onClick={() => void (sheetFrozen ? reopenSheetDay(sheetDay) : freezeSheetDay())}
              className={
                sheetFrozen
                  ? "h-9 rounded-xl bg-gray-400 px-3 text-xs font-extrabold text-white disabled:cursor-not-allowed disabled:opacity-100"
                  : "h-9 rounded-xl bg-[#FCA311] px-3 text-xs font-extrabold text-black disabled:opacity-60"
              }
            >
              {sheetEditBusy ? "جاري التحميل" : "قفل وتجميد"}
            </button>
          </div>
          {canReopenTemimaSheet && sheetFrozen ? (
            <p className="text-xs font-extrabold text-[#14213D]">
              قفل اليوزر: {sheetLockers.find((row) => row.dayYmd === sheetDay)?.username || "غير مسجّل"}
            </p>
          ) : null}
          {canEditTemimaSheet && addOpen ? (
            <div className="grid gap-2">
              <div className="flex flex-wrap items-end gap-2">
                <input
                  value={addOrders}
                  onChange={(event) => setAddOrders(event.target.value)}
                  placeholder="رقم الأوردر أو الموبايل أو اسم العميل"
                  className="h-10 min-w-[12rem] flex-1 rounded-xl border border-[#E5E5E5] bg-[#F5F5F0] px-3 text-sm font-bold"
                />
                <button
                  type="submit"
                  disabled={sheetEditBusy || !selectedAddIds.length}
                  className="h-10 rounded-xl bg-[#FCA311] px-3 text-sm font-extrabold text-black disabled:opacity-60"
                >
                  {sheetEditBusy ? "جاري التحميل" : "إضافة"}
                </button>
              </div>
              {addSearchState === "loading" ? (
                <p className="text-xs font-bold text-[#14213D]/60">جار البحث في الأوردرات...</p>
              ) : null}
              {addSearchState === "done" && !addMatches.length ? (
                <p className="text-xs font-bold text-red-700">مش موجود في الأوردرات.</p>
              ) : null}
              {addMatches.length ? (
                <div className="grid max-h-56 gap-1 overflow-auto">
                  {addMatches.map((match) => {
                    const selected = selectedAddIds.includes(match.id);
                    const label = statusMeta[match.status]?.label || match.status;
                    return (
                      <button
                        key={match.id}
                        type="button"
                        onClick={() =>
                          setSelectedAddIds((prev) =>
                            prev.includes(match.id) ? prev.filter((id) => id !== match.id) : [...prev, match.id],
                          )
                        }
                        className={`rounded-xl px-3 py-2 text-right text-sm font-bold ${
                          selected ? "bg-[#FCA311] text-black" : "bg-[#F5F5F0] text-[#14213D]"
                        }`}
                      >
                        #{match.wooOrderNumber} · {match.customerName || "بدون اسم"} · {match.phone || "بدون موبايل"} · {label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </form>
      ) : null}

      {!isCourierSupervisor ? (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white px-3 py-2 shadow ring-1 ring-[#14213D]/10">
          <p className="text-sm font-extrabold text-[#14213D]">
            الصفحة {queuePage} · {items.length} من أصل {queueTotal}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={loadingMore || queuePage <= 1}
              onClick={() => {
                setLoadingMore(true);
                void loadQueue({ ...applied, query: draft.query }, queuePage - 1).finally(() => setLoadingMore(false));
              }}
              className="h-10 rounded-xl bg-[#E5E5E5] px-4 text-sm font-extrabold text-[#14213D] disabled:opacity-50"
            >
              {loadingMore ? "جاري التحميل" : "السابق"}
            </button>
            <button
              type="button"
              disabled={loadingMore || !hasMore}
              onClick={() => {
                setLoadingMore(true);
                void loadQueue({ ...applied, query: draft.query }, queuePage + 1).finally(() => setLoadingMore(false));
              }}
              className="h-10 rounded-xl bg-[#14213D] px-4 text-sm font-extrabold text-white disabled:opacity-50"
            >
              {loadingMore ? "جاري التحميل" : "التالي"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="no-print space-y-2">
        {isCourierSupervisor && sheetTab === "late" ? (
          lateLoading ? (
            <div className="rounded-2xl bg-white px-4 py-10 text-center text-[#14213D]/70">
              <p className="font-bold">جاري تحميل الأوردرات المتأخرة.</p>
            </div>
          ) : lateRows.length === 0 ? (
            <div className="rounded-2xl bg-white px-4 py-10 text-center text-[#14213D]/70">
              <p className="font-bold">مفيش أوردرات متأخرة في التسليم.</p>
            </div>
          ) : (
            <>
              <div className="rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-extrabold text-[#14213D]">اختاري يوم القفل</p>
                  <p className="rounded-xl bg-[#14213D] px-3 py-1.5 text-sm font-extrabold text-white">
                    {lateDateFilter ? (
                      <>
                        متأخرة يوم <span dir="ltr">{formatLateFreezeDay(lateDateFilter)}</span>
                        {" · "}
                        {visibleLateRows.length} أوردر
                      </>
                    ) : (
                      <>كل المتأخرة: {lateRows.length}</>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setLateDateFilter("")}
                    className={`rounded-xl px-3 py-2 text-right text-xs font-extrabold ${
                      lateDateFilter === "" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
                    }`}
                  >
                    الكل
                    <span className="mt-0.5 block text-[11px] font-bold opacity-80">{lateRows.length} أوردر</span>
                  </button>
                  {lateDayOptions.map((option) => {
                    const selected = lateDateFilter === option.freezeDay;
                    return (
                      <button
                        key={option.freezeDay}
                        type="button"
                        onClick={() => setLateDateFilter(option.freezeDay)}
                        className={`min-w-[8.5rem] rounded-xl px-3 py-2 text-right text-xs font-extrabold ${
                          selected ? "bg-red-700 text-white" : "bg-red-50 text-red-900 ring-1 ring-red-200"
                        }`}
                      >
                        <span className="block">{formatLateFreezeDay(option.freezeDay)}</span>
                        <span className={`block text-[11px] font-bold ${selected ? "text-white/85" : "text-red-800/80"}`}>
                          {option.sinceLabel} · {option.count} أوردر
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              {visibleLateRows.length === 0 ? (
                <div className="rounded-2xl bg-white px-4 py-10 text-center text-[#14213D]/70">
                  <p className="font-bold">مفيش أوردرات متأخرة في التاريخ ده.</p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
                  <table className="min-w-full text-right text-sm font-bold text-[#14213D]">
                    <thead className="bg-[#14213D] text-white">
                      <tr>
                        <th className="px-3 py-2">الأوردر</th>
                        <th className="px-3 py-2">العميل</th>
                        <th className="px-3 py-2">الموبايل</th>
                        <th className="px-3 py-2">تاريخ القفل</th>
                        <th className="px-3 py-2">العمر</th>
                        <th className="px-3 py-2">الحالة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleLateRows.map((row) => (
                        <tr key={row.confirmationId} className="border-t border-[#E5E5E5]">
                          <td className="px-3 py-2">
                            {canOpenOrders ? (
                              <Link href={`/cs/orders/${row.confirmationId}`} className="text-[#14213D] underline">
                                #{row.wooOrderNumber}
                              </Link>
                            ) : (
                              <>#{row.wooOrderNumber}</>
                            )}
                          </td>
                          <td className="px-3 py-2">{row.customerName || "—"}</td>
                          <td className="px-3 py-2" dir="ltr">
                            {row.phone || "—"}
                          </td>
                          <td className="px-3 py-2" dir="ltr">
                            {formatLateFreezeDay(row.freezeDay)}
                          </td>
                          <td className="px-3 py-2">
                            <span className="rounded bg-red-700 px-1.5 py-0.5 text-[11px] font-extrabold text-white">
                              متأخر · {lateSinceFreezeLabel(lateDaysSinceFreezeDay(row.freezeDay))}
                            </span>
                          </td>
                          <td className="px-3 py-2">{row.statusLabel}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl bg-white px-4 py-10 text-center text-[#14213D]/70">
            {isCourierSupervisor && sheetTab === "unmarked" ? (
              <p className="font-bold">مفيش أوردرات لم تسجل في الفترة دي.</p>
            ) : items.length === 0 ? (
              isCourierSupervisor ? (
                <p className="font-bold">مفيش أوردرات مؤكدة لسيد تميمة في اليوم ده.</p>
              ) : isSupervisor || isAccounting ? (
                <p className="font-bold">لا توجد طلبات — راجعي المزامنة أو وسّعي تاريخ الفلتر.</p>
              ) : (
                <p className="font-bold">لم يُوزَّع عليكِ أوردرات بعد — اطلبي من المشرفة التوزيع.</p>
              )
            ) : (
              <p className="font-bold">لا توجد نتائج مطابقة للبحث أو الفلتر — جرّبي مسح البحث أو «إعادة».</p>
            )}
          </div>
        ) : (
          filtered.map((item) => {
            const isConfirmed = item.status === "CONFIRMED";
            const paymentState = itemPaymentState(item);
            const payBadge = paymentStateBadge(paymentState);
            const isPaid = paymentState === "paid";
            const isAwaiting = paymentState === "awaiting_payment";
            const meta = statusMeta[item.status] || { label: item.status, className: "bg-[#E5E5E5]" };
            const day = formatCairoOrderDate(item.customerSnapshot?.dateCreated);
            const ship = item.shippingCompany || "bosta";
            const dup = dupMeta.get(item.id);
            const saverName = item.confirmedByAgent?.name || "";
            const returnedPostponed =
              isCourierSupervisor && !item.courierAgentId && item.courierOutcome === "postponed";

            return (
              <div
                key={item.id}
                className={`rounded-xl px-3 py-2.5 shadow-sm ring-1 ${
                  sheetFrozen
                    ? "bg-gray-100 ring-gray-400"
                    : returnedPostponed
                      ? "bg-orange-100 ring-orange-500"
                      : dup
                        ? dup.colorClass
                        : "bg-white"
                } ${
                  sheetFrozen || returnedPostponed
                    ? ""
                    : isConfirmed
                      ? "ring-[#FCA311]"
                      : isPaid
                        ? "ring-[#14213D]/35"
                        : isAwaiting
                          ? "ring-red-500/70"
                          : "ring-[#E5E5E5]"
                }`}
              >
                <div
                  className={`grid gap-x-2 gap-y-2 text-sm font-bold text-[#14213D] ${
                    isSupervisor && isAccounting
                      ? canHandToCarrier
                        ? "grid-cols-2 sm:grid-cols-8"
                        : "grid-cols-2 sm:grid-cols-7"
                      : isSupervisor || isAccounting
                        ? canHandToCarrier
                          ? "grid-cols-2 sm:grid-cols-7"
                          : "grid-cols-2 sm:grid-cols-6"
                        : canEditInvoice
                          ? "grid-cols-2 sm:grid-cols-5"
                          : "grid-cols-2 sm:grid-cols-4"
                  }`}
                >
                  <div className="flex flex-col gap-0.5">
                    <label className="mb-0.5 flex w-fit items-center gap-1 text-[10px] font-extrabold text-[#14213D]/70">
                      <input
                        type="checkbox"
                        className="size-4 accent-[#FCA311]"
                        checked={selectedWaybillIds.includes(item.id)}
                        onChange={() => toggleWaybillSelect(item.id)}
                        aria-label="اختيار للطباعة"
                      />
                      طباعة
                    </label>
                    <span className={`w-fit rounded-full px-2 py-0.5 text-[11px] ${meta.className}`}>{meta.label}</span>
                    {returnedPostponed ? (
                      <span className="text-xs font-extrabold text-orange-800">مؤجل</span>
                    ) : null}
                    <span className="flex flex-wrap items-center gap-2 text-base font-extrabold">
                      #{item.wooOrderNumber}
                      {orderItemsBadgeLabel(item) ? (
                        <span className="rounded-full bg-[#14213D]/10 px-2 py-0.5 text-[10px] font-extrabold text-[#14213D]">
                          {orderItemsBadgeLabel(item)}
                        </span>
                      ) : null}
                      <OrderSalahiaChip confirmationId={item.id} />
                      {item.fulfillmentKind ? (
                        <span className="rounded-full bg-[#FCA311]/25 px-2 py-0.5 text-[10px] font-extrabold text-[#14213D]">
                          {item.fulfillmentKind === "exchange" ? "استبدال" : "استرجاع"}
                          {item.parentWooOrderNumber ? ` · #${item.parentWooOrderNumber}` : ""}
                        </span>
                      ) : null}
                      {isCourierSupervisor && lateById.get(item.id) ? (
                        <span className="rounded bg-red-700 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                          متأخر · {lateById.get(item.id)?.sinceLabel}
                        </span>
                      ) : null}
                      {isCourierSupervisor ? (
                        canEditTemimaSheet && sheetDay && item.sheetSerial ? (
                          <input
                            key={`${item.id}-${item.sheetSerial}`}
                            type="number"
                            min={1}
                            defaultValue={item.sheetSerial}
                            aria-label="مسلسل الشيت"
                            onBlur={(event) => {
                              const next = Number(event.target.value);
                              if (!Number.isInteger(next) || next <= 0 || next === item.sheetSerial) return;
                              void saveSheetSerial(item.id, next);
                            }}
                            disabled={sheetEditBusy}
                            className="h-7 w-14 rounded border border-[#E5E5E5] bg-[#F5F5F0] px-1 text-center text-xs font-extrabold"
                          />
                        ) : (
                          <span className="rounded bg-[#14213D] px-1.5 py-0.5 text-[11px] font-extrabold text-white">
                            مسلسل {item.sheetSerial && item.sheetSerial > 0 ? item.sheetSerial : liveSheetSerial.get(item.id) || ""}
                          </span>
                        )
                      ) : null}
                      {canEditTemimaSheet && sheetDay ? (
                        <button
                          type="button"
                          disabled={sheetEditBusy}
                          onClick={() => void removeSheetOrder(item.id)}
                          className="rounded bg-red-700 px-1.5 py-0.5 text-[11px] font-extrabold text-white disabled:opacity-60"
                        >
                          {sheetEditBusy ? "جاري التحميل" : "x"}
                        </button>
                      ) : null}
                    </span>
                    <span className="text-xs text-[#14213D]/55">{day}</span>
                    {showOfficialMarks && item.shippingCompany === "sayed_temima" && item.status === "CONFIRMED" ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {officialActions(item.settlementDisposition, editingStatusId === item.id).map((action) => {
                          const weekClosed = Boolean(item.temimaWeekClosed);
                          const editing = editingStatusId === item.id;
                          const label = action === "delivered" ? "تم بنجاح" : "الغاء";
                          const selected =
                            !editing &&
                            ((action === "delivered" && item.settlementDisposition === "collect") ||
                              (action === "returned" && item.settlementDisposition === "return"));
                          const tone =
                            action === "delivered"
                              ? selected
                                ? "bg-emerald-800 text-white ring-2 ring-emerald-300"
                                : "bg-emerald-700 text-white"
                              : selected
                                ? "bg-red-800 text-white ring-2 ring-red-300"
                                : "bg-red-700 text-white";
                          return (
                            <button
                              key={action}
                              type="button"
                              disabled={!canPressOfficial || markingId === item.id}
                              onClick={() => pressStatus(item.id, action, item.settlementDisposition, weekClosed)}
                              onDoubleClick={() => {
                                if (!item.settlementDisposition || item.settlementDisposition === "postpone") return;
                                askStatusEdit(item.id);
                              }}
                              className={`rounded-lg px-2 py-1 text-[11px] font-extrabold disabled:opacity-60 ${tone}`}
                            >
                              {label}
                            </button>
                          );
                        })}
                        {!item.parentConfirmationId && !item.partialDelivery ? (
                          <button
                            type="button"
                            disabled={!canPressOfficial || markingId === item.id}
                            onClick={() =>
                              setPartialTarget({ id: item.id, wooOrderNumber: item.wooOrderNumber })
                            }
                            className="rounded-lg bg-[#14213D] px-2 py-1 text-[11px] font-extrabold text-white disabled:opacity-60"
                          >
                            تسليم جزئي
                          </button>
                        ) : null}
                        {item.partialDelivery ? (
                          <span className="rounded-lg bg-[#FCA311]/30 px-2 py-1 text-[11px] font-extrabold text-[#14213D]">
                            جزئي
                            {item.partialDelivery.successTotal != null
                              ? ` · نجاح ${item.partialDelivery.successTotal}`
                              : ""}
                            {item.partialDelivery.refusedWooOrderNumber
                              ? ` · رفض #${item.partialDelivery.refusedWooOrderNumber}`
                              : ""}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    {item.status === "CONFIRMED" && item.confirmedAt ? (
                      <span className="text-[11px] font-bold text-[#14213D]/70">
                        حُفظ {formatCairoOrderDateTime(item.confirmedAt).absolute}
                        {saverName ? ` · حفظه ${saverName}` : ""}
                        {item.confirmationEditedAt
                          ? ` · عُدّل ${formatCairoOrderDateTime(item.confirmationEditedAt).absolute}`
                          : ""}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span>{item.customerSnapshot?.customerName || "—"}</span>
                    <span className="flex flex-wrap items-center gap-1 text-xs" dir="ltr">
                      {[item.customerSnapshot?.phone, item.customerSnapshot?.phone2]
                        .map((p) => String(p || "").trim())
                        .filter(Boolean)
                        .join(" · ")}
                      {dup ? (
                        <span className="rounded bg-[#14213D] px-1.5 py-0.5 text-[10px] font-extrabold text-[#FCA311]" dir="rtl">
                          ×{dup.count} مكرر
                        </span>
                      ) : null}
                    </span>
                    {payBadge ? (
                      <span className={`w-fit rounded px-1.5 py-0.5 text-[10px] font-extrabold ${payBadge.className}`}>
                        {payBadge.label}
                      </span>
                    ) : null}
                    {itemTrackingNumber(item) ? (
                      <span className="w-fit rounded bg-[#14213D] px-1.5 py-0.5 text-[10px] text-white" dir="ltr">
                        تراك: {itemTrackingNumber(item)}
                      </span>
                    ) : null}
                    {item.waybillPrinted ? (
                      <span className="w-fit rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-900">بوليصة طُبعت</span>
                    ) : null}
                    {item.courierOutcome === "delivered" ? (
                      <span className="w-fit rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-900">تم التسليم</span>
                    ) : null}
                    {item.courierOutcome === "refused" ? (
                      <span className="w-fit rounded bg-red-100 px-1.5 py-0.5 text-[10px] text-red-800">
                        تم الرفض{item.courierRefusalReason ? `: ${item.courierRefusalReason}` : ""}
                      </span>
                    ) : null}
                    {item.courierOutcome === "postponed" ? (
                      <span className="w-fit rounded bg-orange-100 px-1.5 py-0.5 text-[10px] text-orange-900">تأجيل</span>
                    ) : null}
                    {isCourierSupervisor && !item.courierAgentId ? (
                      <span className="w-fit rounded bg-[#E5E5E5] px-1.5 py-0.5 text-[10px] text-[#14213D]">لم يوزع</span>
                    ) : null}
                    {item.depositApprovalStatus === "pending" ? (
                      <span className="w-fit rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900">
                        بانتظار ديبوزت
                      </span>
                    ) : null}
                    {item.depositPaid && item.depositAmount != null && item.depositAmount > 0 ? (
                      <span className="w-fit rounded bg-[#14213D]/10 px-1.5 py-0.5 text-[10px] font-extrabold text-[#14213D]">
                        ديبوزت {Number(item.depositAmount).toLocaleString("ar-EG")} · الباقي على شركة الشحن{" "}
                        {Math.max(0, parseOrderTotal(item.customerSnapshot?.total) - Number(item.depositAmount)).toLocaleString("ar-EG")}
                      </span>
                    ) : item.depositAmount != null && item.depositAmount > 0 ? (
                      <span className="w-fit rounded bg-[#14213D]/10 px-1.5 py-0.5 text-[10px] text-[#14213D]" dir="ltr">
                        مقدم: {item.depositAmount}
                      </span>
                    ) : null}
                    {isCourierSupervisor ? (
                      (() => {
                        const m = temimaSheetMoney(item);
                        return (
                          <span className="w-fit rounded bg-[#FCA311]/30 px-1.5 py-0.5 text-[10px] font-extrabold text-[#14213D]">
                            صادر {m.issued.toLocaleString("ar-EG")} · ديبوزت {m.cashDeposit.toLocaleString("ar-EG")} · خصم{" "}
                            {m.approvedDiscount.toLocaleString("ar-EG")} · صافي {m.net.toLocaleString("ar-EG")}
                          </span>
                        );
                      })()
                    ) : null}
                    {item.settlementDisposition === "collect" &&
                    (item.shippingCompany === "sayed_temima" || (isCourierSupervisor && !item.shippingCompany)) &&
                    (isCourierSupervisor || showOfficialMarks || (isSupervisor && !isHomeConfirmOnly)) ? (
                      <TemimaOrderShipping
                        id={item.id}
                        orderNumber={item.wooOrderNumber}
                        value={item}
                        canEdit={canEditTemimaShipping && Boolean(isCourierSupervisor)}
                        onSaved={(shipping) =>
                          setItems((prev) =>
                            prev.map((row) => (row.id === item.id ? { ...row, ...shipping } : row)),
                          )
                        }
                      />
                    ) : isCourierSupervisor ? (
                      <span className="w-fit rounded bg-[#14213D] px-1.5 py-0.5 text-[10px] font-extrabold text-[#FCA311]">
                        قيمة الشحن {item.temimaShippingFee ?? 75}
                      </span>
                    ) : null}
                    {item.depositPaid || item.depositApprovalStatus === "approved" ? (
                      <span className="w-fit rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-900">
                        {Number(item.depositAmount) > 0 &&
                        Number(item.depositAmount) + 0.001 >= parseOrderTotal(item.customerSnapshot?.total)
                          ? "مدفوع بالكامل"
                          : "مدفوع جزئي"}
                      </span>
                    ) : null}
                    {item.depositApprovalStatus === "rejected" ? (
                      <span className="w-fit rounded bg-red-100 px-1.5 py-0.5 text-[10px] text-red-800">ديبوزت مرفوض</span>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-0.5 sm:col-span-1">
                    <span className="text-xs leading-snug text-[#14213D]/80">
                      {item.customerSnapshot?.addressFull ||
                        item.customerSnapshot?.address ||
                        "—"}
                    </span>
                    {item.customerSnapshot?.governorate && item.customerSnapshot?.area ? (
                      <span className="text-[11px] text-[#14213D]/55">
                        {item.customerSnapshot.governorate} · {item.customerSnapshot.area}
                      </span>
                    ) : null}
                    {!isSupervisor && !isHomeConfirmOnly ? (
                      <span className="text-xs text-[#14213D]/70">
                        شحن: {SHIPPING_COMPANY_LABEL[ship] || ship}
                      </span>
                    ) : null}
                  </div>
                  {isSupervisor ? (
                    <div className="flex flex-col items-center justify-center gap-1 self-center">
                      <div className="flex items-center justify-center gap-2">
                        <label className="flex items-center gap-1 text-[10px] font-bold text-[#14213D]">
                          <input
                            type="checkbox"
                            className="size-3.5 accent-[#FCA311]"
                            checked={ship === "bosta"}
                            disabled={savingShipId === item.id}
                            onChange={() => void setShipping(item.id, "bosta")}
                          />
                          بوسطة
                        </label>
                        <label className="flex items-center gap-1 text-[10px] font-bold text-[#14213D]">
                          <input
                            type="checkbox"
                            className="size-3.5 accent-[#FCA311]"
                            checked={ship === "sayed_temima"}
                            disabled={savingShipId === item.id}
                            onChange={() => void setShipping(item.id, "sayed_temima")}
                          />
                          تميمة
                        </label>
                      </div>
                      <div className="flex items-center justify-center gap-2">
                        <label className="flex items-center gap-1 text-[10px] font-bold text-[#14213D]">
                          <input
                            type="checkbox"
                            className="size-3.5 accent-[#FCA311]"
                            checked={ship === "eid"}
                            disabled={savingShipId === item.id}
                            onChange={() => void setShipping(item.id, "eid")}
                          />
                          عيد
                        </label>
                        <label className="flex items-center gap-1 text-[10px] font-bold text-[#14213D]">
                          <input
                            type="checkbox"
                            className="size-3.5 accent-[#FCA311]"
                            checked={ship === "momen"}
                            disabled={savingShipId === item.id}
                            onChange={() => void setShipping(item.id, "momen")}
                          />
                          مؤمن
                        </label>
                      </div>
                      {extraCarriers.length ? (
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          {extraCarriers.map((carrier) => (
                            <label key={carrier.code} className="flex items-center gap-1 text-[10px] font-bold text-[#14213D]">
                              <input
                                type="checkbox"
                                className="size-3.5 accent-[#FCA311]"
                                checked={ship === carrier.code}
                                disabled={savingShipId === item.id}
                                onChange={() => void setShipping(item.id, carrier.code)}
                              />
                              {carrier.nameAr}
                            </label>
                          ))}
                        </div>
                      ) : null}
                      {savingShipId === item.id ? (
                        <span className="text-[10px] font-extrabold text-[#14213D]">جاري التحميل</span>
                      ) : null}
                    </div>
                  ) : null}
                  {isSupervisor || isAccounting ? (
                    <div className="flex w-1/2 min-w-0 flex-col items-center justify-center gap-0.5 self-center justify-self-center rounded-lg bg-[#F5F5F0] px-2 py-1 text-center">
                      <span className="truncate text-sm font-extrabold leading-tight text-[#14213D]">
                        {item.assignedAgent?.name || "—"}
                      </span>
                      {item.status === "CONFIRMED" && saverName ? (
                        <span className="truncate text-[10px] font-bold leading-tight text-[#14213D]/65">
                          حفظه: {saverName}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  {canHandToCarrier ? (
                    <label className="flex items-center justify-center gap-1 self-center text-[10px] font-bold text-[#14213D]">
                      <input
                        type="checkbox"
                        className="size-3.5 accent-[#FCA311]"
                        checked={Boolean(item.handedToCarrier)}
                        disabled={item.status !== "CONFIRMED" || savingHandId === item.id}
                        onChange={() => void setHanded(item.id, !item.handedToCarrier)}
                      />
                      تسليم للشحن
                    </label>
                  ) : null}
                  {isAccounting || canEditInvoice ? (
                    <div className="flex items-center self-center">
                      <InvoiceBox
                        confirmationId={item.id}
                        value={item.invoiceNumber || ""}
                        disabled={sheetEditsLocked || item.status === "CANCELLED"}
                        onSaved={(next, invoiceNumberAt) =>
                          setItems((prev) =>
                            prev.map((row) =>
                              row.id === item.id
                                ? {
                                    ...row,
                                    invoiceNumber: next || null,
                                    invoiceNumberAt: next ? invoiceNumberAt ?? row.invoiceNumberAt ?? null : null,
                                  }
                                : row,
                            ),
                          )
                        }
                      />
                    </div>
                  ) : null}
                  <div className="flex flex-col items-start gap-1.5 sm:items-end">
                    <span className="rounded-lg bg-[#14213D] px-2.5 py-1 text-base font-extrabold text-[#FCA311]">
                      {item.customerSnapshot?.total || "—"} ج.م
                    </span>
                    {item.trackingNumber || (item.shippingCompany === "bosta" && item.bostaShippingFee != null) ? (
                      <span className="text-[11px] font-extrabold text-[#14213D]">
                        {item.trackingNumber ? <span dir="ltr">{item.trackingNumber}</span> : null}
                        {item.shippingCompany === "bosta" && item.trackingNumber && item.bostaShippingFee != null
                          ? " · "
                          : ""}
                        {item.shippingCompany === "bosta" && item.bostaShippingFee != null
                          ? `شحن ${Number(item.bostaShippingFee).toLocaleString("ar-EG")} ج.م`
                          : ""}
                        {item.shippingCompany === "bosta" && item.bostaStatus
                          ? ` · ${getBostaStatusLabelAr(item.bostaStatus)}`
                          : ""}
                      </span>
                    ) : null}
                    {isConfirmed ? (
                      canOpenOrders ? (
                        <Link
                          href={`/cs/orders/${item.id}`}
                          className="rounded-lg bg-[#14213D] px-3 py-1.5 text-xs font-extrabold text-white"
                        >
                          فتح
                        </Link>
                      ) : null
                    ) : (
                      <button
                        type="button"
                        onClick={() => void openOrder(item.id)}
                        className="rounded-lg bg-[#FCA311] px-3 py-1.5 text-xs font-extrabold text-black"
                      >
                        مكالمة
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="print-only hidden" dir="rtl">
        {printMode === "late" ? (
          <section>
            <h1 className="mb-2 text-center text-lg font-bold">أوردرات متأخرة في التسليم</h1>
            <p className="mb-2 text-center text-xs">
              {new Date().toLocaleString("ar-EG")} · عدد الصفوف: {latePrintRows.length}
              {lateDateFilter ? ` · يوم القفل ${formatLateFreezeDay(lateDateFilter)}` : " · كل الأيام المقفولة"}
            </p>
            <table className="w-full border-collapse text-[10px]">
              <thead>
                <tr>
                  {["الأوردر", "العميل", "الموبايل", "تاريخ القفل", "العمر", "الحالة"].map((h) => (
                    <th key={h} className="border border-black px-1 py-1 text-right">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {latePrintRows.map((row) => (
                  <tr key={row.confirmationId}>
                    <td className="border border-black px-1 py-1">#{row.wooOrderNumber}</td>
                    <td className="border border-black px-1 py-1">{row.customerName || "—"}</td>
                    <td className="border border-black px-1 py-1" dir="ltr">
                      {row.phone || "—"}
                    </td>
                    <td className="border border-black px-1 py-1" dir="ltr">
                      {formatLateFreezeDay(row.freezeDay)}
                    </td>
                    <td className="border border-black px-1 py-1">{lateSinceFreezeLabel(lateDaysSinceFreezeDay(row.freezeDay))}</td>
                    <td className="border border-black px-1 py-1">{row.statusLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : printMode === "sheet" || printMode === "bosta_sheet" || applied.shipping === "sayed_temima" ? (
          Array.from({ length: Math.max(1, printingCourierId ? 1 : printCopyCount) }, (_, copy) => (
          <section key={copy} className={copy + 1 < Math.max(1, printingCourierId ? 1 : printCopyCount) ? "print-copy" : undefined}>
          <h1 className="mb-2 text-center text-lg font-bold">
            {printMode === "bosta_sheet"
              ? applied.dateFrom === applied.dateTo
                ? `شيت مخزن بوسطة — ${applied.dateFrom}`
                : `شيت مخزن بوسطة — ${applied.dateFrom} → ${applied.dateTo}`
              : `${
                  applied.dateFrom === applied.dateTo
                    ? formatSayedSheetHeading(applied.dateFrom)
                    : `شيت مخزن سيد تميمة — ${applied.dateFrom} → ${applied.dateTo}`
                }${
                  printingCourierId
                    ? ` — ${couriers.find((courier) => courier.id === printingCourierId)?.name || "المندوب"}`
                    : ""
                }`}
          </h1>
          {printMode === "bosta_sheet" ? (
            <div className="mb-2 text-center text-xs">
              {bostaIsReprint ? <p className="font-bold">إعادة طباعة التقرير</p> : null}
              {bostaPrintBatches.length > 0 ? (
                <p>
                  تم إرسال{" "}
                  {bostaPrintBatches
                    .map((batch) => `${warehouseBatchSendLabel(batch)} ${batch.orderCount}`)
                    .join(" · ")}
                </p>
              ) : null}
              <p>
                {bostaCurrentBatchNo > 0
                  ? `${bostaIsReprint ? "هذه الإعادة" : "هذه الطباعة"} (${warehouseBatchPrintOrdinal(bostaCurrentBatchNo)}): ${printRows.length}`
                  : new Date().toLocaleString("ar-EG")}
                {" · "}
                عدد الصفوف: {printRows.length}
                {printCopyCount > 1 && !printingCourierId ? ` · نسخة ${copy + 1}` : ""}
              </p>
            </div>
          ) : (
            <div className="mb-2 text-center text-xs">
              <p>
                عدد الصفوف: {printRows.length}
                {printCopyCount > 1 && !printingCourierId ? ` · نسخة ${copy + 1}` : ""}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 font-bold">
                <span className="inline-flex items-center gap-1.5">
                  صادر{" "}
                  <span className="rounded bg-black px-2 py-0.5 text-white">
                    {printTemimaTotals.issued.toLocaleString("ar-EG")}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  ديبوزت{" "}
                  <span className="rounded bg-black px-2 py-0.5 text-white">
                    {printTemimaTotals.cashDeposit.toLocaleString("ar-EG")}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  خصم{" "}
                  <span className="rounded bg-black px-2 py-0.5 text-white">
                    {printTemimaTotals.approvedDiscount.toLocaleString("ar-EG")}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  صافي{" "}
                  <span className="rounded bg-black px-2 py-0.5 text-white">
                    {printTemimaTotals.net.toLocaleString("ar-EG")}
                  </span>
                </span>
              </div>
            </div>
          )}
          <table
            className={`w-full border-collapse ${printMode === "bosta_sheet" ? "text-[10px]" : "print-temima-sheet text-[12px]"}`}
          >
            {printMode !== "bosta_sheet" ? (
              <colgroup>
                <col className="print-temima-col-serial" />
                <col className="print-temima-col-equal" />
                <col className="print-temima-col-equal" />
                <col className="print-temima-col-phone" />
                <col className="print-temima-col-products" />
                <col className="print-temima-col-narrow" />
                <col className="print-temima-col-narrow" />
                <col className="print-temima-col-narrow" />
                <col className="print-temima-col-narrow" />
                <col className="print-temima-col-narrow" />
              </colgroup>
            ) : null}
            <thead>
              <tr>
                {(printMode === "bosta_sheet"
                  ? ["مسلسل", "الرقم", "الاسم", "الموبايل", "العنوان", "المنتجات", "عدد القطع", "رقم الفاتورة", "ديبوزت", "الصافي"]
                  : ["م", "الرقم", "الاسم", "الموبايل", "المنتجات", "رقم الفاتورة", "صادر", "ديبوزت", "خصم معتمد", "الصافي"]
                ).map((h) => (
                  <th key={h} className="border border-black px-1 py-1 text-right">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {printRows.map((item, index) => {
                const dup = dupMeta.get(item.id);
                const money = printMode === "bosta_sheet" ? sheetDepositNet(item) : null;
                const temima = printMode === "bosta_sheet" ? null : temimaSheetMoney(item);
                const phones = temimaPrintPhones(
                  item.customerSnapshot?.phone,
                  item.customerSnapshot?.phone2,
                );
                return (
                  <tr key={item.id} className={dup ? dup.colorClass : undefined}>
                    <td className="border border-black px-1 py-1 text-center">{item.sheetSerial && item.sheetSerial > 0 ? item.sheetSerial : index + 1}</td>
                    <td className="border border-black px-1 py-1">#{item.wooOrderNumber}</td>
                    <td className="border border-black px-1 py-1 break-words">{item.customerSnapshot?.customerName}</td>
                    {printMode === "bosta_sheet" ? (
                      <td className="border border-black px-1 py-1" dir="ltr">
                        {[item.customerSnapshot?.phone, item.customerSnapshot?.phone2]
                          .map((p) => String(p || "").trim())
                          .filter(Boolean)
                          .join(" · ")}
                        {dup ? ` (×${dup.count})` : ""}
                      </td>
                    ) : (
                      <td className="border border-black px-1 py-1 text-center leading-tight" dir="ltr">
                        {phones.map((phone, phoneIdx) => (
                          <span key={`${phone}-${phoneIdx}`} className="block">
                            {phone}
                          </span>
                        ))}
                      </td>
                    )}
                    {printMode === "bosta_sheet" ? (
                      <td className="border border-black px-1 py-1 break-words">
                        {item.customerSnapshot?.addressFull || item.customerSnapshot?.address || ""}
                      </td>
                    ) : null}
                    <td className="border border-black px-1 py-1 whitespace-pre-line break-words">
                      {formatOrderNames(item)}
                      {printMode !== "bosta_sheet" &&
                      item.settlementDisposition === "collect" &&
                      (!item.shippingCompany || item.shippingCompany === "sayed_temima") ? (
                        <span className="mt-1 block font-extrabold">
                          قيمة الشحن: {temimaShippingCalculation(item.temimaShippingFee ?? 75, item.temimaShippingCount || 1)}
                        </span>
                      ) : null}
                    </td>
                    {printMode === "bosta_sheet" ? (
                      <td className="border border-black px-1 py-1 text-center">{sheetPieceCount(item)}</td>
                    ) : null}
                    <td className="border border-black px-1 py-1 print-temima-money" dir="ltr">
                      {item.invoiceNumber || ""}
                    </td>
                    {printMode === "bosta_sheet" ? (
                      <>
                        <td className="border border-black px-1 py-1">{money?.deposit ? money.deposit : ""}</td>
                        <td className="border border-black px-1 py-1">{money?.net}</td>
                      </>
                    ) : (
                      <>
                        <td className="border border-black px-1 py-1 print-temima-money">{temima?.issued || ""}</td>
                        <td className="border border-black px-1 py-1 print-temima-money">{temima?.cashDeposit ? temima.cashDeposit : ""}</td>
                        <td className="border border-black px-1 py-1 print-temima-money">{temima?.approvedDiscount ? temima.approvedDiscount : ""}</td>
                        <td className="border border-black px-1 py-1 print-temima-money">{temima?.net}</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td
                  className="border border-black px-1 py-1 font-bold"
                  colSpan={printMode === "bosta_sheet" ? 8 : 6}
                >
                  المجموع
                </td>
                {printMode === "bosta_sheet" ? (
                  <>
                    <td className="border border-black px-1 py-1 font-bold">
                      {printRows.reduce((sum, row) => sum + sheetDepositNet(row).deposit, 0).toLocaleString("ar-EG")}
                    </td>
                    <td className="border border-black px-1 py-1 font-bold">
                      {printRows.reduce((sum, row) => sum + sheetDepositNet(row).net, 0).toLocaleString("ar-EG")}
                    </td>
                  </>
                ) : (
                  <>
                    <td className="border border-black px-1 py-1 font-bold print-temima-money">
                      {printTemimaTotals.issued.toLocaleString("ar-EG")}
                    </td>
                    <td className="border border-black px-1 py-1 font-bold print-temima-money">
                      {printTemimaTotals.cashDeposit.toLocaleString("ar-EG")}
                    </td>
                    <td className="border border-black px-1 py-1 font-bold print-temima-money">
                      {printTemimaTotals.approvedDiscount.toLocaleString("ar-EG")}
                    </td>
                    <td className="border border-black px-1 py-1 font-bold print-temima-money">
                      {printTemimaTotals.net.toLocaleString("ar-EG")}
                    </td>
                  </>
                )}
              </tr>
            </tfoot>
          </table>
          </section>
          ))
        ) : (
          <>
          <h1 className="mb-2 text-center text-lg font-bold">قائمة الطلبات</h1>
          <p className="mb-2 text-center text-xs">
            {new Date().toLocaleString("ar-EG")} · عدد الصفوف: {printRows.length}
          </p>
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr>
                {["الرقم", "الاسم", "موبايل", "العنوان", "رقم الفاتورة", "الإجمالي", "الشحن", "المسؤول"].map((h) => (
                  <th key={h} className="border border-black px-1 py-1 text-right">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {printRows.map((item) => {
                const dup = dupMeta.get(item.id);
                return (
                  <tr key={item.id} className={dup ? dup.colorClass : undefined}>
                    <td className="border border-black px-1 py-1">#{item.wooOrderNumber}</td>
                    <td className="border border-black px-1 py-1">{item.customerSnapshot?.customerName}</td>
                    <td className="border border-black px-1 py-1" dir="ltr">
                      {[item.customerSnapshot?.phone, item.customerSnapshot?.phone2]
                        .map((p) => String(p || "").trim())
                        .filter(Boolean)
                        .join(" · ")}
                      {dup ? ` (×${dup.count})` : ""}
                    </td>
                    <td className="border border-black px-1 py-1">
                      {item.customerSnapshot?.addressFull || item.customerSnapshot?.address || ""}
                    </td>
                    <td className="border border-black px-1 py-1" dir="ltr">
                      {item.invoiceNumber || ""}
                    </td>
                    <td className="border border-black px-1 py-1">{item.customerSnapshot?.total}</td>
                    <td className="border border-black px-1 py-1">
                      {item.shippingCompany
                        ? SHIPPING_COMPANY_LABEL[item.shippingCompany] || item.shippingCompany
                        : ""}
                      {item.shippingCompany === "sayed_temima" &&
                      item.settlementDisposition === "collect" &&
                      (isCourierSupervisor || showOfficialMarks || (isSupervisor && !isHomeConfirmOnly)) ? (
                        <span className="mt-1 block font-extrabold">
                          قيمة الشحن: {temimaShippingCalculation(item.temimaShippingFee ?? 75, item.temimaShippingCount || 1)}
                        </span>
                      ) : null}
                    </td>
                    <td className="border border-black px-1 py-1">{item.assignedAgent?.name || ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </>
        )}
      </div>

      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          .print-only,
          .print-only * {
            visibility: visible !important;
          }
          .print-only {
            display: block !important;
            position: absolute;
            top: 0;
            right: 0;
            left: 0;
            width: 100%;
            height: auto;
            padding: 8mm;
            background: white;
            box-sizing: border-box;
          }
          .print-temima-sheet {
            width: 100% !important;
            table-layout: fixed !important;
            font-size: 12px !important;
          }
          .print-temima-sheet th,
          .print-temima-sheet td {
            font-size: 12px !important;
            padding: 3px 4px !important;
            overflow-wrap: anywhere;
            word-break: break-word;
          }
          .print-temima-col-serial {
            width: 3.5% !important;
          }
          .print-temima-col-equal {
            width: 9% !important;
          }
          .print-temima-col-phone {
            width: 12% !important;
          }
          .print-temima-col-products {
            width: 41.5% !important;
          }
          .print-temima-col-narrow {
            width: 5% !important;
          }
          .print-temima-sheet .print-temima-money {
            padding: 2px 2px !important;
            white-space: nowrap;
            font-size: 11px !important;
            text-align: center;
          }
          .no-print {
            display: none !important;
          }
          .print-copy {
            break-after: page;
            page-break-after: always;
          }
          @page {
            size: A4;
            margin: 8mm;
          }
        }
      `}</style>
      <PartialDeliveryModal
        open={Boolean(partialTarget)}
        confirmationId={partialTarget?.id || 0}
        wooOrderNumber={partialTarget?.wooOrderNumber}
        apiPath="/api/cs/courier-dispatch"
        onClose={() => setPartialTarget(null)}
        onSaved={(text) => {
          setMessage(text);
          window.location.reload();
        }}
      />
    </div>
  );
}
