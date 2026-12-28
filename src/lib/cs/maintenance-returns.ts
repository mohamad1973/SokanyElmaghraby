import "server-only";

import { getPrismaClient } from "@/lib/db";
import { listMonaCourierAgents } from "@/lib/cs/mona-courier";
import { cairoTodayYmd } from "@/lib/cs/order-window";
import {
  listCapturedBostaReturns,
  listCapturedReturns,
  type DeskReturnSource,
  type ReturnCaptureSource,
  type StoredBostaReturn,
} from "@/lib/cs/bosta-return-capture";
import { linkedProductLabel, listBostaReturnProducts, type LinkedReturnProduct } from "@/lib/cs/bosta-return-product";
import {
  listBostaReturnPriorityFlags,
  listBostaReturnReviews,
  type BostaReturnReview,
} from "@/lib/cs/bosta-return-review";
import { ensureMaintenanceLifecycleColumns, listCaptureExtras } from "@/lib/cs/bosta-return-lifecycle";
import type { ReturnCaptureKind } from "@/lib/cs/bosta-return-capture";
import { attachDeskTicketsToReturns, type DeskTicketBadge } from "@/lib/cs/sc-return-tickets";
import { originFromCaptureSource, type MaintenanceOrigin } from "@/lib/cs/maintenance-origin";
import { temimaDisplayMoneyOf } from "@/lib/cs/temima-money-display";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export type MaintenanceOrderItem = {
  name: string;
  sku: string;
  quantity: number;
};

export type MaintenanceBostaRow = {
  trackingNumber: string;
  confirmationId: number | null;
  parentConfirmationId: number | null;
  day: string;
  wooOrderNumber: string;
  customerName: string;
  phone: string;
  product: string;
  orderProduct: string;
  orderItems: MaintenanceOrderItem[];
  linkedProducts: LinkedReturnProduct[];
  kind: ReturnCaptureKind;
  statusLabel: string;
  reasonText: string;
  note: string;
  openedAt: string | null;
  review: BostaReturnReview | null;
  /** True when review/product/stub priority is set (works before inspection). */
  priority: boolean;
  searchText: string;
  source: ReturnCaptureSource;
  origin: MaintenanceOrigin;
  deskTicket: DeskTicketBadge | null;
  deskTickets: DeskTicketBadge[];
  /** Temima net collect after deposit and discount. Null when the order is unmatched or the row is not Temima. */
  collectNet: number | null;
};

export type MaintenanceCourierSection = {
  found: boolean;
  rows: MaintenanceBostaRow[];
  error?: string | null;
  detail?: string | null;
};

type Snap = {
  customerName?: string;
  phone?: string;
  address?: string;
  addressFull?: string;
  area?: string;
  governorate?: string;
  trackingNumber?: string;
  items?: Array<{ name?: string; sku?: string; quantity?: number }>;
};

function orderItemsFromSnap(items: Snap["items"]): MaintenanceOrderItem[] {
  const out: MaintenanceOrderItem[] = [];
  for (const line of items || []) {
    const name = String(line.name || "").trim();
    if (!name) continue;
    out.push({
      name,
      sku: String(line.sku || "").trim(),
      quantity: Number(line.quantity) > 0 ? Number(line.quantity) : 1,
    });
  }
  return out;
}

/** Default window is Cairo today → today; employee widens the range manually. */
export function maintenanceRange(fromInput: string, toInput: string) {
  const today = cairoTodayYmd();
  let from = DAY.test(fromInput) ? fromInput : today;
  let to = DAY.test(toInput) ? toInput : today;
  if (from > to) {
    const swap = from;
    from = to;
    to = swap;
  }
  return { from, to };
}

function orderDigits(value: string) {
  return value.replace(/\D/g, "");
}

function snapshotOf(value: unknown): Snap {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      return snapshotOf(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return value as Snap;
}

function productLabel(items: Snap["items"]) {
  return (items || [])
    .map((line) => {
      const name = String(line.name || "").trim();
      if (!name) return "";
      return line.quantity && line.quantity > 1 ? `${name} × ${line.quantity}` : name;
    })
    .filter(Boolean)
    .join("، ");
}

function searchBlob(parts: Array<string | number | null | undefined>) {
  const text = parts
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  const digits = text.replace(/\D/g, "");
  const last10 = digits.length >= 10 ? digits.slice(-10) : "";
  return [text, digits, last10].filter(Boolean).join(" ");
}

type MatchedOrder = {
  id: number;
  wooOrderNumber: string;
  invoiceNumber: string;
  trackingNumber: string;
  parentConfirmationId: number | null;
  snap: Snap;
  customerSnapshot: unknown;
  depositAmount: unknown;
  depositPaid: boolean | null;
  depositApprovalStatus: string | null;
  orderTotalDelta: unknown;
  discountApprovalStatus: string | null;
  settlementDepositOverride: number | null;
};

function temimaCollectNetOf(order: MatchedOrder) {
  return temimaDisplayMoneyOf({
    customerSnapshot: order.customerSnapshot,
    depositAmount: order.depositAmount,
    depositPaid: order.depositPaid,
    depositApprovalStatus: order.depositApprovalStatus,
    orderTotalDelta: order.orderTotalDelta,
    discountApprovalStatus: order.discountApprovalStatus,
    settlementDepositOverride: order.settlementDepositOverride,
  }).net;
}

async function matchLocalOrders(rows: Array<{ trackingNumber: string; businessReference: string }>) {
  const prisma = getPrismaClient();
  const byTracking = new Map<string, MatchedOrder>();
  const byNumber = new Map<string, MatchedOrder>();
  if (!prisma || !rows.length) return { byTracking, byNumber };
  const trackings = [...new Set(rows.map((row) => row.trackingNumber).filter(Boolean))];
  const numbers = [
    ...new Set(rows.map((row) => orderDigits(row.businessReference)).filter((value) => value.length >= 3)),
  ];
  if (!trackings.length && !numbers.length) return { byTracking, byNumber };
  const found = await prisma.csOrderConfirmation.findMany({
    where: {
      OR: [
        ...(trackings.length ? [{ trackingNumber: { in: trackings } }] : []),
        ...(numbers.length ? [{ wooOrderNumber: { in: numbers } }] : []),
      ],
    },
    select: {
      id: true,
      wooOrderNumber: true,
      trackingNumber: true,
      invoiceNumber: true,
      customerSnapshot: true,
      parentConfirmationId: true,
      depositAmount: true,
      depositPaid: true,
      depositApprovalStatus: true,
      orderTotalDelta: true,
      discountApprovalStatus: true,
      settlementDepositOverride: true,
    },
  });
  for (const row of found) {
    const override =
      row.settlementDepositOverride == null ? null : Number(row.settlementDepositOverride);
    const packed: MatchedOrder = {
      id: row.id,
      wooOrderNumber: row.wooOrderNumber,
      invoiceNumber: String(row.invoiceNumber || ""),
      trackingNumber: String(row.trackingNumber || "").trim(),
      parentConfirmationId: row.parentConfirmationId == null ? null : Number(row.parentConfirmationId),
      snap: snapshotOf(row.customerSnapshot),
      customerSnapshot: row.customerSnapshot,
      depositAmount: row.depositAmount,
      depositPaid: row.depositPaid,
      depositApprovalStatus: row.depositApprovalStatus,
      orderTotalDelta: row.orderTotalDelta,
      discountApprovalStatus: row.discountApprovalStatus,
      settlementDepositOverride: override != null && Number.isFinite(override) ? override : null,
    };
    if (packed.trackingNumber) byTracking.set(packed.trackingNumber, packed);
    const digits = orderDigits(row.wooOrderNumber);
    if (digits) byNumber.set(digits, packed);
  }
  return { byTracking, byNumber };
}

const KIND_LABEL: Record<ReturnCaptureKind, string> = {
  unsold: "جديد لم يُبع",
  refused: "رفض استلام",
  return: "استرجاع",
  exchange: "استبدال",
};

async function hydrateCapturedReturnRows(stored: StoredBostaReturn[]): Promise<MaintenanceBostaRow[]> {
  const trackings = stored.map((row) => row.trackingNumber);
  const [matched, reviews, priorityFlags, linkedProducts, extras] = await Promise.all([
    matchLocalOrders(stored),
    listBostaReturnReviews(trackings),
    listBostaReturnPriorityFlags(trackings),
    listBostaReturnProducts(trackings),
    listCaptureExtras(trackings),
  ]);
  const mapped = stored.map((row) => {
    const local =
      matched.byTracking.get(row.trackingNumber) || matched.byNumber.get(orderDigits(row.businessReference));
    const snap = local?.snap || {};
    const orderItems = orderItemsFromSnap(snap.items);
    const orderProduct = productLabel(snap.items);
    const linked = linkedProducts.get(row.trackingNumber) || [];
    const product = linked.length ? linkedProductLabel(linked) : orderProduct;
    const wooOrderNumber = local?.wooOrderNumber || row.wooOrderNumber || orderDigits(row.businessReference);
    const customerName = snap.customerName || row.customerName;
    const phone = snap.phone || row.phone;
    const extra = extras.get(row.trackingNumber);
    const review = reviews.get(row.trackingNumber) || null;
    const priority =
      Boolean(review?.priority) ||
      Boolean(priorityFlags.get(row.trackingNumber)) ||
      linked.some((item) => item.priority);
    return {
      trackingNumber: row.trackingNumber,
      confirmationId: local?.id ?? row.confirmationId,
      parentConfirmationId: local?.parentConfirmationId ?? null,
      day: row.seenDay,
      wooOrderNumber,
      customerName,
      phone,
      product,
      orderProduct,
      orderItems,
      linkedProducts: linked,
      kind: row.kind,
      statusLabel: row.source === "temima" && row.kind === "refused" ? "إلغاء سيد" : KIND_LABEL[row.kind],
      reasonText: row.reasonText,
      note: extra?.note || "",
      openedAt: extra?.openedAt || null,
      review,
      priority,
      source: row.source,
      origin: originFromCaptureSource(row.source),
      collectNet: row.source === "temima" && local ? temimaCollectNetOf(local) : null,
      searchText: searchBlob([
        row.trackingNumber,
        row.businessReference,
        wooOrderNumber,
        customerName,
        phone,
        row.phone,
        product,
        KIND_LABEL[row.kind],
        review?.label,
        row.reasonText,
        extra?.note,
        review?.techNote,
        snap.address,
        snap.addressFull,
        snap.area,
        snap.governorate,
        snap.trackingNumber,
        local?.invoiceNumber,
        local?.trackingNumber,
        row.source === "unsold_stock" ? "جديد لم يبع مخزون معيب" : "مرتجع شحن",
      ]),
    };
  });
  const withTickets = await attachDeskTicketsToReturns(mapped);
  return withTickets
    .map((row) => ({
      ...row,
      searchText: row.deskTicket ? searchBlob([row.searchText, "تكت", String(row.deskTicket.id)]) : row.searchText,
    }))
    .sort(
      (left, right) =>
        right.day.localeCompare(left.day) || right.trackingNumber.localeCompare(left.trackingNumber),
    );
}

export async function listBostaReceivedReturns(from: string, to: string) {
  try {
    await ensureMaintenanceLifecycleColumns();
    const stored = await listCapturedBostaReturns(from, to);
    return { rows: await hydrateCapturedReturnRows(stored), error: null as string | null, detail: null as string | null };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("[maintenance-returns] listBostaReceivedReturns", detail);
    return {
      rows: [],
      error: "تعذر تحميل مرتجعات بوسطة. حاول مرة أخرى." as string | null,
      detail: detail.slice(0, 200),
    };
  }
}

async function listDeskReceivedReturns(source: DeskReturnSource, from: string, to: string) {
  try {
    // Read path stays fast: no backfill on every search (cron / background sync fills captures).
    await ensureMaintenanceLifecycleColumns();
    const stored = await listCapturedReturns(from, to, [source]);
    return { rows: await hydrateCapturedReturnRows(stored), error: null as string | null, detail: null as string | null };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("[maintenance-returns] listDeskReceivedReturns", source, detail);
    return {
      rows: [] as MaintenanceBostaRow[],
      error: "تعذر تحميل مرتجعات المندوب. حاول مرة أخرى." as string | null,
      detail: detail.slice(0, 200),
    };
  }
}

export async function listTemimaReturns(from: string, to: string) {
  return listDeskReceivedReturns("temima", from, to);
}

export async function listUnsoldStockReturns(from: string, to: string) {
  try {
    await ensureMaintenanceLifecycleColumns();
    const stored = await listCapturedReturns(from, to, ["unsold_stock"]);
    return { rows: await hydrateCapturedReturnRows(stored), error: null as string | null, detail: null as string | null };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("[maintenance-returns] listUnsoldStockReturns", detail);
    return {
      rows: [] as MaintenanceBostaRow[],
      error: "تعذر تحميل المخزون المعيب. حاول مرة أخرى." as string | null,
      detail: detail.slice(0, 200),
    };
  }
}

function courierBucket(name: string) {
  const text = name.replace(/\s+/g, "");
  if (text.includes("مؤمن")) return "momen" as const;
  if (text.includes("عيد")) return "eid" as const;
  return null;
}

export async function listCourierBucketReturns(bucket: "eid" | "momen", from: string, to: string) {
  const couriers = await listMonaCourierAgents();
  const found = couriers.some((courier) => courierBucket(courier.name) === bucket);
  const listed = await listDeskReceivedReturns(bucket, from, to);
  return {
    found,
    rows: listed.rows,
    error: listed.error,
    detail: listed.detail,
  };
}

export async function listCourierReturns(from: string, to: string) {
  const [eid, momen] = await Promise.all([
    listCourierBucketReturns("eid", from, to),
    listCourierBucketReturns("momen", from, to),
  ]);
  return { eid, momen };
}
