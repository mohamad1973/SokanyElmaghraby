import "server-only";

import type { AdminOrder } from "@/lib/orders";
import { getAdminOrder, getWooAdminOrders } from "@/lib/orders";
import { getPrismaClient } from "@/lib/db";
import {
  CS_CHECKLIST_ITEMS,
  CS_CONFIRMATION_STATUS,
  CS_FOLLOWUP_ITEMS,
  isCsShippingCompany,
  type CsChecklistAnswerInput,
  type CsShippingCompany,
  validateChecklistAnswers,
} from "@/lib/cs/checklist";
import { ensureCsTables } from "@/lib/cs/agents";
import { listTemimaCutoffs } from "@/lib/cs/temima-cutoff";
import { resolveHandedToCarrierAt } from "@/lib/cs/temima-sheet";
import { markDiscountApprovalNotificationsDone } from "@/lib/admin-notifications";
import { attachBostaWaybillByOrderReference, syncCsBostaWaybill } from "@/lib/cs/bosta-waybill";
import {
  parseWooOrderNumber,
} from "@/lib/cs/assignments";
import {
  cairoDaysAgoYmd,
  cairoYmdBounds,
  isWithinCairoLastDays,
  isWithinCairoTodayOrYesterday,
  fulfillmentAccountAmount,
  effectivePaymentState,
  resolvePaymentState,
  type CsPaymentState,
} from "@/lib/cs/order-window";
import { getShipmentsByOrderIds } from "@/lib/shipping/shipments";
import { isDisplayablePlaceName, looksLikeLocationCode, resolveSnapshotLocation } from "@/lib/cs/resolve-location";
import {
  monaCourierBucketFromName,
  resolveMonaCourierIdForShipping,
} from "@/lib/cs/mona-courier";
import {
  ensureCsSokanyWaybill,
  ensureSokanyAwbTables,
  resolveAssignableCarrierCode,
} from "@/lib/cs/sokany-waybill";
import { usesSokanyWaybillPrint } from "@/lib/cs/sokany-waybill-types";

export type CsQueueSnapshot = {
  customerName?: string;
  phone?: string;
  /** Secondary checkout / optional phone from Woo. */
  phone2?: string;
  address?: string;
  addressFull?: string;
  governorate?: string;
  area?: string;
  total?: string;
  wooTotal?: string;
  waybillTotal?: string;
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
  items?: Array<{ name: string; quantity?: number; total?: string; sku?: string }>;
  freeShippingHint?: string;
  number?: string;
  currency?: string;
  status?: string;
};

async function trackingMapForOrders(orderIds: number[]) {
  try {
    const map = await getShipmentsByOrderIds(orderIds);
    const out = new Map<number, string | null>();
    for (const id of orderIds) {
      out.set(id, map.get(id)?.trackingNumber || null);
    }
    return out;
  } catch {
    return new Map<number, string | null>();
  }
}

function snapshotFromOrder(order: AdminOrder, trackingNumber?: string | null) {
  const paymentState = resolvePaymentState({
    paymentMethod: order.paymentMethod,
    paymentMethodId: order.paymentMethodId,
    wooStatus: order.status,
    datePaid: order.datePaid,
  });
  return {
    id: order.id,
    number: order.number,
    customerName: order.customerName,
    phone: order.phone,
    phone2: String(order.phone2 || "").trim() || undefined,
    address: order.address,
    governorate: order.governorate,
    area: order.area,
    status: order.status,
    wooStatus: order.status,
    paymentMethod: order.paymentMethod,
    paymentMethodId: order.paymentMethodId || null,
    datePaid: order.datePaid || null,
    paymentState,
    total: order.total,
    currency: order.currency,
    dateCreated: order.dateCreated,
    paidOnlineHighlight: paymentState === "paid",
    trackingNumber: trackingNumber || order.shipping?.trackingNumber || null,
    items: order.items,
    freeShippingHint: "راجع رسوم الشحن مع العميل حسب سياسة المتجر",
  };
}

/** Keep the distributed assignee; only claim unassigned orders for the acting agent. */
function preserveAssignedAgentId(existingAssigneeId: number | null | undefined, actorAgentId: number) {
  return existingAssigneeId != null && existingAssigneeId > 0 ? existingAssigneeId : actorAgentId;
}

function sortByOrderNumberDesc<T extends { wooOrderNumber: string }>(rows: T[]) {
  return [...rows].sort(
    (a, b) => parseWooOrderNumber(b.wooOrderNumber) - parseWooOrderNumber(a.wooOrderNumber),
  );
}

/** Order total at/above this (EGP) shows the optional deposit card on the call sheet. */
export const CS_DEPOSIT_THRESHOLD = 5000;

export const CS_DEPOSIT_COMPANY_PHONES = ["01000260262", "01037333490"] as const;

export type CsDepositPayMethod = "wallet" | "instapay";

export function parseDepositAmount(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "object" && value !== null && "toNumber" in value) {
    const n = (value as { toNumber: () => number }).toNumber();
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
  }
  const n = typeof value === "number" ? value : Number(String(value).replace(/,/g, "").trim());
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

export function serializeDepositAmount(value: unknown): number | null {
  return parseDepositAmount(value);
}

export function normalizeDepositPayMethod(value: unknown): CsDepositPayMethod | null {
  const s = String(value || "").trim().toLowerCase();
  if (s === "wallet" || s === "instapay") return s;
  return null;
}

export function normalizeDepositFromNumber(value: unknown): string | null {
  const s = String(value || "").trim();
  return s || null;
}

export function parseOrderTotalDelta(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "object" && value !== null && "toNumber" in value) {
    const n = (value as { toNumber: () => number }).toNumber();
    if (!Number.isFinite(n) || n === 0) return null;
    return Math.round(n * 100) / 100;
  }
  const n = typeof value === "number" ? value : Number(String(value).replace(/,/g, "").trim());
  if (!Number.isFinite(n) || n === 0) return null;
  return Math.round(n * 100) / 100;
}

export function normalizeDepositInstapayName(value: unknown): string | null {
  const s = String(value || "").trim().replace(/\s+/g, " ").slice(0, 191);
  return s || null;
}

export function normalizeDepositToPhone(value: unknown): string | null {
  const s = String(value || "").trim();
  if ((CS_DEPOSIT_COMPANY_PHONES as readonly string[]).includes(s)) return s;
  return null;
}

const SYNC_PAGE_SIZE = 100;
const SYNC_PAGES_PER_TICK = 4;
const SKIP_WOO_STATUS = new Set(["trash", "auto-draft", "checkout-draft"]);

type CsSyncState = { nextPage: number; slowPage: number; historyDone: boolean };

function syncFlagOn(value: unknown) {
  return value === true || value === "1" || Number(value) === 1;
}

async function readCsSyncState(prisma: NonNullable<ReturnType<typeof getPrismaClient>>): Promise<CsSyncState> {
  const rows = await prisma.$queryRaw<
    Array<{ nextPage: number | bigint; slowPage: number | bigint; historyDone: boolean | number | bigint }>
  >`SELECT nextPage, slowPage, historyDone FROM CsOrderSyncState WHERE id = 1`;
  if (!rows.length) {
    await prisma.$executeRaw`INSERT INTO CsOrderSyncState (id, nextPage, slowPage, historyDone) VALUES (1, 1, 1, false)`;
    return { nextPage: 1, slowPage: 1, historyDone: false };
  }
  const row = rows[0];
  return {
    nextPage: Math.max(1, Number(row.nextPage) || 1),
    slowPage: Math.max(1, Number(row.slowPage) || 1),
    historyDone: syncFlagOn(row.historyDone),
  };
}

async function writeCsSyncState(prisma: NonNullable<ReturnType<typeof getPrismaClient>>, state: CsSyncState) {
  await prisma.$executeRaw`
    UPDATE CsOrderSyncState
    SET nextPage = ${state.nextPage}, slowPage = ${state.slowPage}, historyDone = ${state.historyDone}
    WHERE id = 1
  `;
}

async function importWooOrdersForCs(
  prisma: NonNullable<ReturnType<typeof getPrismaClient>>,
  orders: AdminOrder[],
) {
  const kept = orders.filter((order) => !SKIP_WOO_STATUS.has(order.status));
  const tracking = await trackingMapForOrders(kept.map((order) => order.id));
  const shipmentByWoo = new Map<number, { governorate: string; area: string }>();
  try {
    const ships = await getShipmentsByOrderIds(kept.map((order) => order.id));
    for (const [wooId, ship] of ships) {
      if (ship?.governorate || ship?.area) {
        shipmentByWoo.set(wooId, { governorate: ship.governorate || "", area: ship.area || "" });
      }
    }
  } catch {
    // shipping tables optional
  }

  let imported = 0;
  for (const order of kept) {
    const snap = snapshotFromOrder(order, tracking.get(order.id)) as CsQueueSnapshot & {
      governorate?: string;
      area?: string;
    };
    const fromShip = shipmentByWoo.get(order.id);
    if (fromShip) {
      const govBad = !snap.governorate || snap.governorate === "غير محدد" || looksLikeLocationCode(snap.governorate);
      const areaBad = !snap.area || snap.area === "غير محدد" || looksLikeLocationCode(snap.area);
      if (govBad && fromShip.governorate && !looksLikeLocationCode(fromShip.governorate)) {
        snap.governorate = fromShip.governorate;
      }
      if (areaBad && fromShip.area && !looksLikeLocationCode(fromShip.area)) {
        snap.area = fromShip.area;
      }
    }

    const existing = await prisma.csOrderConfirmation.findUnique({ where: { wooOrderId: order.id } });
    if (existing) {
      await prisma.csOrderConfirmation.update({
        where: { id: existing.id },
        data: {
          wooOrderNumber: order.number,
          customerSnapshot: snap,
          ...(!existing.shippingCompany ? { shippingCompany: "bosta" } : {}),
        },
      });
      continue;
    }

    const created = await prisma.csOrderConfirmation.create({
      data: {
        wooOrderId: order.id,
        wooOrderNumber: order.number,
        status: CS_CONFIRMATION_STATUS.PENDING,
        customerSnapshot: snap,
        shippingCompany: "bosta",
      },
    });
    imported += 1;
  }

  return { imported, kept: kept.length };
}

async function runSyncRecentOrdersForCs(_options?: { perPage?: number }) {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false as const, message: "قاعدة البيانات غير متصلة.", imported: 0, totalFetched: 0 };
  }

  await ensureCsTables();
  const state = await readCsSyncState(prisma);
  let imported = 0;
  let totalFetched = 0;
  let pagesUsed = 0;
  let pageOneOrders: AdminOrder[] = [];

  async function pullPage(page: number) {
    const result = await getWooAdminOrders({ perPage: String(SYNC_PAGE_SIZE), page: String(page) });
    if (result.error) return { error: result.error, rawCount: 0, imported: 0 };
    const saved = await importWooOrdersForCs(prisma!, result.orders);
    imported += saved.imported;
    totalFetched += result.orders.length;
    pagesUsed += 1;
    if (page === 1) pageOneOrders = result.orders;
    return { error: null as string | null, rawCount: result.orders.length, imported: saved.imported };
  }

  if (!state.historyDone) {
    if (state.nextPage > 1) {
      const newest = await pullPage(1);
      if (newest.error) {
        await writeCsSyncState(prisma, state);
        return { ok: false as const, message: newest.error, imported, totalFetched };
      }
    }
    while (pagesUsed < SYNC_PAGES_PER_TICK) {
      const pulled = await pullPage(state.nextPage);
      if (pulled.error) {
        await writeCsSyncState(prisma, state);
        return { ok: false as const, message: pulled.error, imported, totalFetched };
      }
      if (pulled.rawCount < SYNC_PAGE_SIZE) {
        state.historyDone = true;
        state.nextPage = 1;
        state.slowPage = 2;
        break;
      }
      state.nextPage += 1;
    }
  } else {
    let page = 1;
    while (pagesUsed < SYNC_PAGES_PER_TICK) {
      const pulled = await pullPage(page);
      if (pulled.error) {
        await writeCsSyncState(prisma, state);
        return { ok: false as const, message: pulled.error, imported, totalFetched };
      }
      if (pulled.rawCount < SYNC_PAGE_SIZE || pulled.imported === 0) break;
      page += 1;
    }
    if (pagesUsed < SYNC_PAGES_PER_TICK) {
      const pulled = await pullPage(state.slowPage);
      if (pulled.error) {
        await writeCsSyncState(prisma, state);
        return { ok: false as const, message: pulled.error, imported, totalFetched };
      }
      state.slowPage = pulled.rawCount < SYNC_PAGE_SIZE ? 1 : state.slowPage + 1;
    }
  }

  await writeCsSyncState(prisma, state);
  if (state.historyDone && pageOneOrders.length) {
    await linkMissingBostaWaybills(prisma, pageOneOrders);
  }
  return { ok: true as const, imported, totalFetched };
}

let csSyncInFlight: ReturnType<typeof runSyncRecentOrdersForCs> | null = null;

export function syncRecentOrdersForCs(options?: { perPage?: number }) {
  if (!csSyncInFlight) {
    const run = runSyncRecentOrdersForCs(options).finally(() => {
      csSyncInFlight = null;
    });
    csSyncInFlight = run;
  }
  return csSyncInFlight;
}

async function linkMissingBostaWaybills(
  prisma: NonNullable<ReturnType<typeof getPrismaClient>>,
  orders: AdminOrder[],
) {
  const missing = await prisma.csOrderConfirmation.findMany({
    where: {
      AND: [
        { OR: [{ trackingNumber: null }, { trackingNumber: "" }] },
        { OR: [{ shippingCompany: "bosta" }, { shippingCompany: null }] },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 15,
  });
  const trackingByOrder = new Map(orders.map((order) => [order.id, order.bostaTrackingNumber || ""]));
  for (const row of missing) {
    if (String(row.trackingNumber || "").trim()) continue;
    const snap = (row.customerSnapshot as { trackingNumber?: string | null } | null) || null;
    await attachBostaWaybillByOrderReference({
      confirmationId: row.id,
      wooOrderId: row.wooOrderId,
      wooOrderNumber: row.wooOrderNumber,
      snapshot: (row.customerSnapshot as Record<string, unknown> | null) || null,
      knownTracking: trackingByOrder.get(row.wooOrderId) || snap?.trackingNumber || null,
      onlyIfFound: row.shippingCompany === "sayed_temima",
    });
  }
}

export async function enqueueOrderFromWebhook(order: AdminOrder) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  await ensureCsTables();
  const tracking = await trackingMapForOrders([order.id]);

  const saved = await prisma.csOrderConfirmation.upsert({
    where: { wooOrderId: order.id },
    create: {
      wooOrderId: order.id,
      wooOrderNumber: order.number,
      status: CS_CONFIRMATION_STATUS.PENDING,
      customerSnapshot: snapshotFromOrder(order, tracking.get(order.id)),
      shippingCompany: "bosta",
    },
    update: {
      wooOrderNumber: order.number,
      customerSnapshot: snapshotFromOrder(order, tracking.get(order.id)),
    },
  });
  if (!String(saved.trackingNumber || "").trim() && saved.shippingCompany === "bosta") {
    await attachBostaWaybillByOrderReference({
      confirmationId: saved.id,
      wooOrderId: saved.wooOrderId,
      wooOrderNumber: saved.wooOrderNumber,
      snapshot: (saved.customerSnapshot as Record<string, unknown> | null) || null,
      knownTracking: order.bostaTrackingNumber || null,
    });
  }
}

async function confirmationIdsForViewer(
  prisma: NonNullable<ReturnType<typeof getPrismaClient>>,
  opts: { agentId: number; isSupervisor: boolean; seeAll?: boolean },
) {
  if (!opts.isSupervisor && !opts.seeAll) {
    const rows = await prisma.$queryRawUnsafe<Array<{ id: number | bigint }>>(
      "SELECT id FROM CsOrderConfirmation WHERE assignedAgentId = ? ORDER BY id DESC LIMIT 2000",
      opts.agentId,
    );
    return rows.map((row) => Number(row.id));
  }
  const since = cairoDaysAgoYmd(32);
  const sinceAt = `${since} 00:00:00`;
  const rows = await prisma.$queryRawUnsafe<Array<{ id: number | bigint }>>(
    `SELECT id FROM CsOrderConfirmation
     WHERE (
       LEFT(JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.dateCreated')), 10) >= ?
       OR (confirmedAt IS NOT NULL AND confirmedAt >= ?)
       OR (handedToCarrierAt IS NOT NULL AND handedToCarrierAt >= ?)
       OR (startedAt IS NOT NULL AND startedAt >= ?)
     )
     ORDER BY id DESC
     LIMIT 8000`,
    since,
    sinceAt,
    sinceAt,
    sinceAt,
  );
  return rows.map((row) => Number(row.id));
}

function isCsMissingColumnError(error: unknown) {
  const code =
    typeof error === "object" && error && "code" in error
      ? String((error as { code?: string }).code || "")
      : "";
  const message = error instanceof Error ? error.message : String(error);
  return code === "P2022" || /P2022|does not exist in the current database|Unknown column/i.test(message);
}

async function loadConfirmationsByIds(prisma: NonNullable<ReturnType<typeof getPrismaClient>>, ids: number[]) {
  const load = async () => {
    const rows = [];
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      if (!chunk.length) continue;
      const part = await prisma.csOrderConfirmation.findMany({
        where: { id: { in: chunk } },
        include: { assignedAgent: true, confirmedByAgent: true },
      });
      rows.push(...part);
    }
    return rows;
  };
  try {
    return await load();
  } catch (error) {
    if (!isCsMissingColumnError(error)) throw error;
    console.error("[cs] loadConfirmationsByIds missing column, retry after migrate:", error);
    await ensureCsTables({ force: true });
    return await load();
  }
}

function isQueueYmd(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function queueLikePattern(query: string) {
  return `%${query.trim().slice(0, 80).replace(/[\\%_]/g, "")}%`;
}

/** Split free-text search into tokens (space-separated). Cap keeps SQL bounded. */
export function splitCsSearchTokens(query: string, max = 20) {
  return String(query || "")
    .trim()
    .split(/\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .slice(0, max);
}

function tokenMatchSqlClause() {
  return `(
      wooOrderNumber LIKE ?
      OR trackingNumber LIKE ?
      OR CAST(customerSnapshot AS CHAR) LIKE ?
      OR fulfillmentKind LIKE ?
      OR EXISTS (
        SELECT 1 FROM CsSokanyWaybill w
        WHERE w.confirmationId = CsOrderConfirmation.id AND w.tracking LIKE ?
      )
      OR EXISTS (
        SELECT 1 FROM CsOrderConfirmation p
        WHERE p.id = CsOrderConfirmation.parentConfirmationId AND p.wooOrderNumber LIKE ?
      )
    )`;
}

export async function listCsConfirmationsForViewer(opts: {
  agentId: number;
  isSupervisor: boolean;
  seeAll?: boolean;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  await ensureCsTables();

  type Row = Awaited<ReturnType<typeof prisma.csOrderConfirmation.findMany>>[number] & {
    assignedAgent?: { id: number; name: string } | null;
    answers?: Array<{ itemKey: string; confirmed: boolean; value: string | null; note: string | null }>;
    shippingCompany?: string | null;
    handedToCarrier?: boolean;
    deliveredToCustomer?: boolean;
    customerFollowUp?: boolean;
  };

  let rows: Row[] = [];
  try {
    const ids = await confirmationIdsForViewer(prisma, opts);
    rows = (await loadConfirmationsByIds(prisma, ids)) as Row[];
  } catch (error) {
    console.error("[cs] listCsConfirmationsForViewer failed, retry after migrate:", error);
    await ensureCsTables({ force: true });
    try {
      const ids = await confirmationIdsForViewer(prisma, opts);
      rows = (await loadConfirmationsByIds(prisma, ids)) as Row[];
    } catch (retryError) {
      console.error("[cs] listCsConfirmationsForViewer legacy fallback:", retryError);
      const legacy = await prisma.$queryRawUnsafe<
        Array<{
          id: number;
          wooOrderId: number;
          wooOrderNumber: string;
          status: string;
          assignedAgentId: number | null;
          customerSnapshot: unknown;
          failReason: string | null;
          startedAt: Date | null;
          confirmedAt: Date | null;
          createdAt: Date;
          updatedAt: Date;
        }>
      >(
        `SELECT \`id\`, \`wooOrderId\`, \`wooOrderNumber\`, \`status\`, \`assignedAgentId\`, \`customerSnapshot\`, \`failReason\`, \`startedAt\`, \`confirmedAt\`, \`createdAt\`, \`updatedAt\`
         FROM \`CsOrderConfirmation\` ORDER BY \`createdAt\` DESC LIMIT 3000`,
      );
      const agentIds = [...new Set(legacy.map((r) => r.assignedAgentId).filter(Boolean))] as number[];
      const agents =
        agentIds.length > 0
          ? await prisma.csAgent.findMany({ where: { id: { in: agentIds } } })
          : [];
      const agentById = new Map(agents.map((a) => [a.id, a]));
      rows = legacy.map((r) => ({
        ...r,
        shippingCompany: null,
        trackingNumber: null,
        waybillPrinted: false,
        depositAmount: null,
        depositPaid: false,
        depositPayMethod: null,
        depositFromNumber: null,
        depositToPhone: null,
        depositToMethod: null,
        depositPaidAt: null,
        depositProofUrl: null,
        depositApprovalStatus: "none",
        depositApprovalRequestedAt: null,
        depositApprovalDecidedAt: null,
        depositAgentDecisionSeenAt: null,
        handedToCarrier: false,
        deliveredToCustomer: false,
        customerFollowUp: false,
        handedToCarrierAt: null,
        deliveredToCustomerAt: null,
        customerFollowUpAt: null,
        assignedAgent: r.assignedAgentId ? agentById.get(r.assignedAgentId) || null : null,
        answers: [],
      })) as unknown as Row[];
    }
  }

  await attachDistributedAt(rows);

  if (!(opts.isSupervisor || opts.seeAll)) {
    return sortByOrderNumberDesc(rows.filter((row) => row.assignedAgentId === opts.agentId));
  }

  const inWindow = rows.filter((row) => {
    const distributedAt = (row as { distributedAt?: string | null }).distributedAt;
    if (distributedAt && isWithinCairoLastDays(distributedAt, 30)) return true;
    const snap = row.customerSnapshot as { dateCreated?: string } | null;
    if (isWithinCairoLastDays(snap?.dateCreated, 30)) return true;
    const workIso = [
      row.confirmedAt instanceof Date ? row.confirmedAt.toISOString() : row.confirmedAt,
      row.handedToCarrierAt instanceof Date ? row.handedToCarrierAt.toISOString() : row.handedToCarrierAt,
      row.startedAt instanceof Date ? row.startedAt.toISOString() : row.startedAt,
    ];
    return workIso.some((iso) => typeof iso === "string" && isWithinCairoLastDays(iso, 30));
  });

  return sortByOrderNumberDesc(inWindow);
}

export const CS_QUEUE_PAGE_SIZE = 200;

function sheetQueueItemMatches(
  item: ReturnType<typeof serializeCsQueueItem>,
  opts: {
    agentId: number;
    query?: string;
    followUp?: string;
    payment?: string;
    agentFilterId?: number | null;
    tracking?: string;
    waybill?: string;
    warehouse?: string;
  },
  seeAll: boolean,
) {
  if (!seeAll && item.assignedAgent?.id !== opts.agentId) return false;
  const query = (opts.query || "").trim().toLowerCase();
  if (query) {
    const snap = item.customerSnapshot;
    const hay = [
      item.wooOrderNumber,
      item.trackingNumber,
      item.parentWooOrderNumber,
      item.fulfillmentKind === "exchange" ? "استبدال" : item.fulfillmentKind === "return" ? "استرجاع" : "",
      snap?.customerName,
      snap?.phone,
      snap?.phone2,
      snap?.address,
      snap?.addressFull,
      snap?.area,
      snap?.governorate,
      snap?.parentWooOrderNumber,
      snap?.trackingNumber,
      snap?.legacyRef,
      ...(snap?.items || []).map((line) => line.name),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!hay.includes(query)) return false;
  }
  if (opts.followUp && opts.followUp !== "all") {
    if (opts.followUp === "handed" && !item.handedToCarrier) return false;
    if (opts.followUp === "delivered" && !item.deliveredToCustomer) return false;
    if (opts.followUp === "followup" && !item.customerFollowUp) return false;
    if (opts.followUp === "handed_pending" && item.handedToCarrier) return false;
    if (opts.followUp === "delivered_pending" && item.deliveredToCustomer) return false;
    if (opts.followUp === "followup_pending" && item.customerFollowUp) return false;
  }
  const payment = opts.payment === "paid_online" ? "paid" : opts.payment || "all";
  if (payment === "paid" || payment === "awaiting_payment" || payment === "cod") {
    const state = item.customerSnapshot?.paymentState || "cod";
    if (state !== payment) return false;
  }
  if (opts.agentFilterId && opts.agentFilterId > 0 && item.assignedAgent?.id !== opts.agentFilterId) return false;
  if (opts.tracking === "missing") {
    const tracking = String(item.trackingNumber || item.customerSnapshot?.trackingNumber || "").trim();
    if (tracking && tracking !== "null") return false;
  }
  if (opts.waybill === "not_printed" && item.waybillPrinted) return false;
  if (opts.waybill === "report_not_printed" && item.warehouseSheetPrinted) return false;
  if (opts.warehouse === "down" && !String(item.invoiceNumber || "").trim()) return false;
  return true;
}

const QUEUE_STATUSES = new Set(["PENDING", "IN_PROGRESS", "CONFIRMED", "FAILED_CONTACT", "CANCELLED", "DISTRIBUTED"]);

export async function listCsQueuePage(opts: {
  agentId: number;
  isSupervisor: boolean;
  seeAll?: boolean;
  /** Home-confirm desk: hide saved/cancelled; keep open + لم يرد across days. */
  homeConfirmOnly?: boolean;
  dateFrom?: string;
  dateTo?: string;
  dateBasis?: string;
  query?: string;
  status?: string;
  shipping?: string;
  agentFilterId?: number | null;
  payment?: string;
  followUp?: string;
  tracking?: string;
  waybill?: string;
  warehouse?: string;
  page?: number;
  limit?: number;
  all?: boolean;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { items: [], total: 0, page: 1, pageSize: CS_QUEUE_PAGE_SIZE, hasMore: false };

  const run = async () => {
  await ensureSokanyAwbTables();

  const seeAll = Boolean(opts.isSupervisor || opts.seeAll);
  const homeConfirmOnly = Boolean(opts.homeConfirmOnly) && !seeAll;
  const pageSize = opts.all ? 5000 : Math.min(CS_QUEUE_PAGE_SIZE, Math.max(1, opts.limit || CS_QUEUE_PAGE_SIZE));
  const page = opts.all ? 1 : Math.max(1, Math.floor(opts.page || 1));
  const offset = (page - 1) * pageSize;
  const where: string[] = [];
  const params: Array<string | number | Date> = [];
  if (!seeAll) {
    where.push("assignedAgentId = ?");
    params.push(opts.agentId);
  }

  const query = (opts.query || "").trim();
  const dateFrom = opts.dateFrom || "";
  const dateTo = opts.dateTo || "";
  const status = QUEUE_STATUSES.has(opts.status || "") ? String(opts.status) : "all";
  const fromBounds = isQueueYmd(dateFrom) ? cairoYmdBounds(dateFrom) : null;
  const toBounds = isQueueYmd(dateTo) ? cairoYmdBounds(dateTo) : null;

  // Home desk never works saved/cancelled rows — they leave her queue permanently.
  if (homeConfirmOnly && (status === "CONFIRMED" || status === "CANCELLED")) {
    return { items: [], total: 0, page, pageSize, hasMore: false };
  }

  const sheetMode =
    !query &&
    status === "CONFIRMED" &&
    opts.shipping === "sayed_temima" &&
    isQueueYmd(dateFrom) &&
    isQueueYmd(dateTo);
  if (sheetMode) {
    const { listUnifiedSayedSheet } = await import("@/lib/cs/temima-sheet-edits");
    let items = await listUnifiedSayedSheet(dateFrom, dateTo);
    items = items.filter((item) => sheetQueueItemMatches(item, opts, seeAll));
    const total = items.length;
    const pageItems = items.slice(offset, offset + pageSize);
    return {
      items: pageItems,
      total,
      page,
      pageSize,
      hasMore: offset + pageItems.length < total,
    };
  }
  if (query) {
    const tokens = splitCsSearchTokens(query);
    if (tokens.length <= 1) {
      const pattern = queueLikePattern(tokens[0] || query);
      where.push(tokenMatchSqlClause());
      params.push(pattern, pattern, pattern, pattern, pattern, pattern);
    } else {
      const parts: string[] = [];
      for (const token of tokens) {
        const pattern = queueLikePattern(token);
        parts.push(tokenMatchSqlClause());
        params.push(pattern, pattern, pattern, pattern, pattern, pattern);
      }
      where.push(`(${parts.join(" OR ")})`);
    }
  }
  if (!query && status === "DISTRIBUTED") {
    where.push("assignedAgentId IS NOT NULL");
    if (fromBounds && toBounds) {
      where.push(`EXISTS (
        SELECT 1 FROM CsOrderAssignment a
        WHERE a.agentId = CsOrderConfirmation.assignedAgentId
        AND CAST(REPLACE(REPLACE(CsOrderConfirmation.wooOrderNumber, '#', ''), ' ', '') AS UNSIGNED)
            BETWEEN LEAST(a.wooOrderNumberFrom, a.wooOrderNumberTo) AND GREATEST(a.wooOrderNumberFrom, a.wooOrderNumberTo)
        AND a.createdAt >= ? AND a.createdAt < ?
      )`);
      params.push(fromBounds.start, toBounds.endExclusive);
    }
  } else if (!query && homeConfirmOnly) {
    // Open home work + لم يرد carry across days; do not clip by dateCreated window.
  } else if (!query && isQueueYmd(dateFrom) && isQueueYmd(dateTo)) {
    if (opts.warehouse === "down" && fromBounds && toBounds) {
      where.push("invoiceNumberAt >= ? AND invoiceNumberAt < ?");
      params.push(fromBounds.start, toBounds.endExclusive);
    } else if (opts.dateBasis === "saved" && fromBounds && toBounds) {
      where.push("confirmedAt >= ? AND confirmedAt < ?");
      params.push(fromBounds.start, toBounds.endExclusive);
    } else if (seeAll) {
      // Include return/exchange children created today even if snapshot.dateCreated was copied from an older parent.
      if (fromBounds && toBounds) {
        where.push(`(
          (LEFT(JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.dateCreated')), 10) >= ? AND LEFT(JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.dateCreated')), 10) <= ?)
          OR (
            fulfillmentKind IN ('return', 'exchange')
            AND confirmedAt >= ? AND confirmedAt < ?
          )
        )`);
        params.push(dateFrom, dateTo, fromBounds.start, toBounds.endExclusive);
      } else {
        where.push(
          "LEFT(JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.dateCreated')), 10) >= ? AND LEFT(JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.dateCreated')), 10) <= ?",
        );
        params.push(dateFrom, dateTo);
      }
    } else if (fromBounds && toBounds) {
      where.push(`(
        (LEFT(JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.dateCreated')), 10) >= ? AND LEFT(JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.dateCreated')), 10) <= ?)
        OR (confirmedAt >= ? AND confirmedAt < ?)
        OR (startedAt >= ? AND startedAt < ?)
        OR (handedToCarrierAt >= ? AND handedToCarrierAt < ?)
        OR (
          fulfillmentKind IN ('return', 'exchange')
          AND confirmedAt >= ? AND confirmedAt < ?
        )
      )`);
      params.push(
        dateFrom,
        dateTo,
        fromBounds.start,
        toBounds.endExclusive,
        fromBounds.start,
        toBounds.endExclusive,
        fromBounds.start,
        toBounds.endExclusive,
        fromBounds.start,
        toBounds.endExclusive,
      );
    }
  }
  if (homeConfirmOnly) {
    if (status === "PENDING" || status === "IN_PROGRESS" || status === "FAILED_CONTACT") {
      where.push("status = ?");
      params.push(status);
    } else {
      // all / DISTRIBUTED / anything else → open home desk statuses only
      where.push("status IN ('PENDING', 'IN_PROGRESS', 'FAILED_CONTACT')");
    }
  } else if (!query && status !== "all" && status !== "DISTRIBUTED") {
    where.push("status = ?");
    params.push(status);
  }
  if (!query && status === "CONFIRMED" && opts.followUp && opts.followUp !== "all") {
    if (opts.followUp === "handed") where.push("handedToCarrier = 1");
    else if (opts.followUp === "delivered") where.push("deliveredToCustomer = 1");
    else if (opts.followUp === "followup") where.push("customerFollowUp = 1");
    else if (opts.followUp === "handed_pending") where.push("handedToCarrier = 0");
    else if (opts.followUp === "delivered_pending") where.push("deliveredToCustomer = 0");
    else if (opts.followUp === "followup_pending") where.push("customerFollowUp = 0");
  }
  const payment = opts.payment === "paid_online" ? "paid" : opts.payment || "all";
  if (payment === "paid" || payment === "awaiting_payment" || payment === "cod") {
    where.push(
      "COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.paymentState')), 'null'), 'cod') = ?",
    );
    params.push(payment);
  }
  if (
    opts.shipping === "bosta" ||
    opts.shipping === "sayed_temima" ||
    opts.shipping === "eid" ||
    opts.shipping === "momen"
  ) {
    if (opts.shipping === "eid" || opts.shipping === "momen") {
      const { listMonaCourierAgents } = await import("@/lib/cs/mona-courier");
      const courierIds = (await listMonaCourierAgents())
        .filter((agent) => monaCourierBucketFromName(agent.name) === opts.shipping)
        .map((agent) => agent.id);
      if (courierIds.length) {
        where.push(
          `(shippingCompany = ? OR monaCourierId IN (${courierIds.map(() => "?").join(",")}))`,
        );
        params.push(opts.shipping, ...courierIds);
      } else {
        where.push("shippingCompany = ?");
        params.push(opts.shipping);
      }
    } else {
      where.push("shippingCompany = ?");
      params.push(opts.shipping);
    }
  } else if (opts.shipping && opts.shipping !== "all") {
    where.push("shippingCompany = ?");
    params.push(opts.shipping);
  }
  if (opts.agentFilterId && opts.agentFilterId > 0) {
    where.push("assignedAgentId = ?");
    params.push(opts.agentFilterId);
  }
  if (opts.tracking === "missing") {
    where.push(`(
      (trackingNumber IS NULL OR TRIM(trackingNumber) = '')
      AND (
        JSON_EXTRACT(customerSnapshot, '$.trackingNumber') IS NULL
        OR TRIM(JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.trackingNumber'))) IN ('', 'null')
      )
    )`);
  }
  if (opts.waybill === "not_printed") {
    where.push("(waybillPrinted = 0 OR waybillPrinted IS NULL)");
  }
  if (opts.waybill === "report_not_printed") {
    where.push("(warehouseSheetPrinted = 0 OR warehouseSheetPrinted IS NULL)");
  }
  if (opts.warehouse === "down") {
    where.push("(invoiceNumber IS NOT NULL AND TRIM(invoiceNumber) <> '')");
    where.push("status = ?");
    params.push(CS_CONFIRMATION_STATUS.CONFIRMED);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const counted = await prisma.$queryRawUnsafe<Array<{ n: bigint | number }>>(
    `SELECT COUNT(*) AS n FROM CsOrderConfirmation ${whereSql}`,
    ...params,
  );
  const total = Number(counted[0]?.n ?? 0);
  const idRows = await prisma.$queryRawUnsafe<Array<{ id: number | bigint }>>(
    `SELECT id FROM CsOrderConfirmation ${whereSql} ORDER BY id DESC LIMIT ${pageSize} OFFSET ${offset}`,
    ...params,
  );
  const pageIds = idRows.map((row) => Number(row.id));
  const loaded = await loadConfirmationsByIds(prisma, pageIds);
  const byId = new Map(loaded.map((row) => [row.id, row]));
  const ordered = pageIds
    .map((id) => byId.get(id))
    .filter((row): row is NonNullable<typeof row> => Boolean(row));
  await attachDistributedAt(ordered);
  const monaMeta = await loadMonaCourierMeta(ordered.map((row) => row.id));
  return {
    items: ordered.map((row) => {
      const mona = monaMeta.get(row.id);
      return serializeCsQueueItem({
        ...row,
        monaCourierId: mona?.monaCourierId ?? null,
        monaCourierName: mona?.monaCourierName ?? null,
      });
    }),
    total,
    page,
    pageSize,
    hasMore: offset + ordered.length < total,
  };
  };

  await ensureCsTables();
  try {
    return await run();
  } catch (error) {
    if (!isCsMissingColumnError(error)) throw error;
    console.error("[cs] listCsQueuePage missing column, retry after migrate:", error);
    await ensureCsTables({ force: true });
    return await run();
  }
}

/** @deprecated use listCsConfirmationsForViewer */
export async function listCsConfirmations(status?: string) {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  await ensureCsTables();
  const rows = await prisma.csOrderConfirmation.findMany({
    where: status && status !== "all" ? { status } : undefined,
    include: { assignedAgent: true, confirmedByAgent: true },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  return sortByOrderNumberDesc(
    rows.filter((row) => {
      const snap = row.customerSnapshot as { dateCreated?: string } | null;
      return isWithinCairoTodayOrYesterday(snap?.dateCreated);
    }),
  );
}

export function serializeCsQueueItem(row: {
  id: number;
  wooOrderId: number;
  wooOrderNumber: string;
  status: string;
  shippingCompany?: string | null;
  monaCourierId?: number | null;
  monaCourierName?: string | null;
  trackingNumber?: string | null;
  waybillPrinted?: boolean | null;
  warehouseSheetPrinted?: boolean | null;
  fulfillmentKind?: string | null;
  parentConfirmationId?: number | null;
  depositAmount?: unknown;
  depositPaid?: boolean | null;
  depositPayMethod?: string | null;
  depositFromNumber?: string | null;
  depositToPhone?: string | null;
  depositToMethod?: string | null;
  depositPaidAt?: Date | string | null;
  depositProofUrl?: string | null;
  depositApprovalStatus?: string | null;
  orderTotalDelta?: unknown;
  discountApprovalStatus?: string | null;
  handedToCarrier?: boolean | null;
  handedToCarrierAt?: Date | string | null;
  deliveredToCustomer?: boolean | null;
  customerFollowUp?: boolean | null;
  shippingAssignedAt?: Date | string | null;
  courierAgentId?: number | null;
  courierOutcome?: string | null;
  courierRefusalReason?: string | null;
  salesOrderNumber?: string | null;
  invoiceNumber?: string | null;
  invoiceNumberAt?: Date | string | null;
  bostaStatus?: string | null;
  bostaShippingFee?: unknown;
  customerSnapshot?: unknown;
  startedAt?: Date | string | null;
  confirmedAt?: Date | string | null;
  confirmationEditedAt?: Date | string | null;
  updatedAt?: Date | string | null;
  distributedAt?: Date | string | null;
  createdAt: Date;
  assignedAgent?: { id: number; name: string } | null;
  confirmedByAgent?: { id: number; name: string } | null;
  answers?: Array<{ itemKey: string; confirmed: boolean; value: string | null; note: string | null }>;
}) {
  const raw = (row.customerSnapshot as CsQueueSnapshot | null) || null;
  const paymentState: CsPaymentState = effectivePaymentState({
    paymentMethod: raw?.paymentMethod,
    paymentMethodId: raw?.paymentMethodId,
    wooStatus: raw?.wooStatus || raw?.status,
    datePaid: raw?.datePaid,
    paymentState: raw?.paymentState,
  });
  const paidOnlineHighlight = paymentState === "paid";

  const shippingFromAnswer = row.answers?.find((a) => a.itemKey === "shipping_company")?.value;
  const monaBucket = monaCourierBucketFromName(String(row.monaCourierName || ""));
  const shippingCompany =
    String(row.shippingCompany || "").trim() ||
    (isCsShippingCompany(shippingFromAnswer) ? shippingFromAnswer : String(shippingFromAnswer || "").trim()) ||
    (monaBucket === "eid" || monaBucket === "momen" ? monaBucket : null) ||
    "bosta";
  const trackingNumber =
    (row.trackingNumber && String(row.trackingNumber).trim()) ||
    (raw?.trackingNumber && String(raw.trackingNumber).trim()) ||
    null;

  const loc = resolveSnapshotLocation({
    governorate: raw?.governorate,
    area: raw?.area,
    address: raw?.address,
  });
  const addressOnly = loc.address || raw?.address || "";
  const govOk = Boolean(loc.governorate);
  const areaOk = Boolean(loc.area);
  const signedAccount = fulfillmentAccountAmount(raw, row.fulfillmentKind);
  const displayTotal = signedAccount != null ? String(signedAccount) : String(raw?.waybillTotal || raw?.total || "");
  const snapKind = String((raw as { fulfillmentKind?: string } | null)?.fulfillmentKind || "").trim();
  const fulfillmentKind =
    row.fulfillmentKind === "exchange" || snapKind === "exchange"
      ? ("exchange" as const)
      : row.fulfillmentKind === "return" || snapKind === "return"
        ? ("return" as const)
        : null;
  const parentConfirmationId =
    row.parentConfirmationId ??
    (typeof (raw as { parentConfirmationId?: number } | null)?.parentConfirmationId === "number"
      ? (raw as { parentConfirmationId?: number }).parentConfirmationId!
      : null);
  const parentWooOrderNumber = String(
    (raw as { parentWooOrderNumber?: string } | null)?.parentWooOrderNumber || "",
  ).trim() || null;
  const partialRaw = (raw as { partialDelivery?: Record<string, unknown> } | null)?.partialDelivery;
  const partialDelivery =
    partialRaw && typeof partialRaw === "object"
      ? {
          successTotal:
            partialRaw.successTotal == null ? null : Number(partialRaw.successTotal),
          refuseTotal: partialRaw.refuseTotal == null ? null : Number(partialRaw.refuseTotal),
          refusedChildId:
            partialRaw.refusedChildId == null ? null : Number(partialRaw.refusedChildId),
          refusedWooOrderNumber: String(partialRaw.refusedWooOrderNumber || "").trim() || null,
        }
      : null;

  return {
    id: row.id,
    wooOrderId: row.wooOrderId,
    wooOrderNumber: row.wooOrderNumber,
    status: row.status,
    shippingCompany,
    monaCourierId: row.monaCourierId ?? null,
    monaCourierName: row.monaCourierName ? String(row.monaCourierName) : null,
    trackingNumber,
    waybillPrinted: Boolean(row.waybillPrinted),
    warehouseSheetPrinted: Boolean(row.warehouseSheetPrinted),
    fulfillmentKind,
    parentConfirmationId: parentConfirmationId || null,
    parentWooOrderNumber,
    partialDelivery,
    depositAmount: serializeDepositAmount(row.depositAmount),
    depositPaid: Boolean(row.depositPaid),
    depositPayMethod: normalizeDepositPayMethod(row.depositPayMethod),
    depositFromNumber: normalizeDepositFromNumber(row.depositFromNumber),
    depositToPhone: normalizeDepositToPhone(row.depositToPhone) || (row.depositToPhone ? String(row.depositToPhone).trim() || null : null),
    depositToMethod: normalizeDepositPayMethod(row.depositToMethod),
    depositPaidAt: row.depositPaidAt
      ? typeof row.depositPaidAt === "string"
        ? row.depositPaidAt
        : row.depositPaidAt.toISOString()
      : null,
    depositProofUrl: row.depositProofUrl ? String(row.depositProofUrl) : null,
    depositApprovalStatus: (() => {
      const s = String(row.depositApprovalStatus || "").trim().toLowerCase();
      if (s === "pending" || s === "approved" || s === "rejected") return s;
      return "none";
    })(),
    orderTotalDelta: (() => {
      const n = Number(row.orderTotalDelta);
      return Number.isFinite(n) ? n : null;
    })(),
    discountApprovalStatus: (() => {
      const s = String(row.discountApprovalStatus || "").trim().toLowerCase();
      if (s === "pending" || s === "approved" || s === "rejected") return s;
      return "none";
    })(),
    handedToCarrier: Boolean(row.handedToCarrier),
    handedToCarrierAt: row.handedToCarrierAt
      ? typeof row.handedToCarrierAt === "string"
        ? row.handedToCarrierAt
        : row.handedToCarrierAt.toISOString()
      : null,
    deliveredToCustomer: Boolean(row.deliveredToCustomer),
    customerFollowUp: Boolean(row.customerFollowUp),
    shippingAssignedAt: row.shippingAssignedAt
      ? typeof row.shippingAssignedAt === "string"
        ? row.shippingAssignedAt
        : row.shippingAssignedAt.toISOString()
      : null,
    courierAgentId: row.courierAgentId ?? null,
    courierOutcome: row.courierOutcome || null,
    courierRefusalReason: row.courierRefusalReason ? String(row.courierRefusalReason) : null,
    salesOrderNumber: row.salesOrderNumber ? String(row.salesOrderNumber) : null,
    invoiceNumber: row.invoiceNumber ? String(row.invoiceNumber) : null,
    invoiceNumberAt: row.invoiceNumberAt
      ? typeof row.invoiceNumberAt === "string"
        ? row.invoiceNumberAt
        : row.invoiceNumberAt.toISOString()
      : null,
    bostaStatus: row.bostaStatus ? String(row.bostaStatus) : null,
    bostaShippingFee: row.bostaShippingFee == null ? null : Number(row.bostaShippingFee),
    assignedAgent: row.assignedAgent
      ? { id: row.assignedAgent.id, name: row.assignedAgent.name }
      : null,
    confirmedByAgent: row.confirmedByAgent
      ? { id: row.confirmedByAgent.id, name: row.confirmedByAgent.name }
      : null,
    customerSnapshot: raw
      ? {
          customerName: raw.customerName,
          phone: raw.phone,
          phone2: String(raw.phone2 || "").trim() || undefined,
          address: addressOnly,
          // Empty when unresolved codes (EG / 25 / …) so UI can hide the columns
          area: areaOk ? loc.area : "",
          governorate: govOk ? loc.governorate : "",
          addressFull:
            String(raw.addressFull || "").trim() ||
            [addressOnly, areaOk ? loc.area : "", govOk ? loc.governorate : ""]
              .filter(Boolean)
              .join(" — "),
          total: displayTotal || raw.total,
          dateCreated: raw.dateCreated,
          paymentMethod: raw.paymentMethod,
          paymentMethodId: raw.paymentMethodId || null,
          paymentState,
          datePaid: raw.datePaid || null,
          paidOnlineHighlight,
          wooStatus: raw.wooStatus || raw.status,
          trackingNumber,
          parentWooOrderNumber: parentWooOrderNumber || undefined,
          legacyRef: String(raw.legacyRef || "").trim() || undefined,
          items: (raw.items || []).map((item) => ({
            name: item.name,
            quantity: item.quantity,
            total: item.total,
            sku: item.sku,
          })),
        }
      : null,
    startedAt: row.startedAt
      ? typeof row.startedAt === "string"
        ? row.startedAt
        : row.startedAt.toISOString()
      : null,
    confirmedAt: row.confirmedAt
      ? typeof row.confirmedAt === "string"
        ? row.confirmedAt
        : row.confirmedAt.toISOString()
      : null,
    confirmationEditedAt: row.confirmationEditedAt
      ? typeof row.confirmationEditedAt === "string"
        ? row.confirmationEditedAt
        : row.confirmationEditedAt.toISOString()
      : null,
    updatedAt: row.updatedAt
      ? typeof row.updatedAt === "string"
        ? row.updatedAt
        : row.updatedAt.toISOString()
      : null,
    distributedAt: row.distributedAt
      ? typeof row.distributedAt === "string"
        ? row.distributedAt
        : row.distributedAt.toISOString()
      : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Latest assignment createdAt whose range covers this order for its assigned agent. */
async function attachDistributedAt(
  rows: Array<{
    wooOrderNumber: string;
    assignedAgentId?: number | null;
    assignedAgent?: { id: number; name: string } | null;
    distributedAt?: string | null;
  }>,
) {
  const prisma = getPrismaClient();
  if (!prisma || rows.length === 0) return;
  const ranges = await prisma.csOrderAssignment.findMany({
    select: {
      agentId: true,
      wooOrderNumberFrom: true,
      wooOrderNumberTo: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
  for (const row of rows) {
    const agentId = row.assignedAgentId || row.assignedAgent?.id || null;
    if (!agentId) {
      row.distributedAt = null;
      continue;
    }
    const n = parseWooOrderNumber(row.wooOrderNumber);
    if (!n) {
      row.distributedAt = null;
      continue;
    }
    const match = ranges.find((range) => {
      if (range.agentId !== agentId) return false;
      const from = Math.min(range.wooOrderNumberFrom, range.wooOrderNumberTo);
      const to = Math.max(range.wooOrderNumberFrom, range.wooOrderNumberTo);
      return n >= from && n <= to;
    });
    row.distributedAt = match ? match.createdAt.toISOString() : null;
  }
}

export async function getCsConfirmation(id: number) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  await ensureCsTables();

  return prisma.csOrderConfirmation.findUnique({
    where: { id },
    include: { assignedAgent: true, confirmedByAgent: true, answers: true },
  });
}

/** If snapshot lacks phone2, pull live Woo order meta and persist without touching checklist answers. */
export async function hydrateConfirmationPhone2(id: number) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  await ensureCsTables();

  const row = await prisma.csOrderConfirmation.findUnique({ where: { id } });
  if (!row) return null;
  const snap = ((row.customerSnapshot as Record<string, unknown> | null) || {}) as Record<string, unknown>;
  if (String(snap.phone2 || "").trim()) {
    return getCsConfirmation(id);
  }

  try {
    const { getAdminOrderByWooId } = await import("@/lib/orders");
    const live = await getAdminOrderByWooId(Number(row.wooOrderId));
    const phone2 = String(live?.phone2 || "").trim();
    if (!phone2) return getCsConfirmation(id);

    await prisma.csOrderConfirmation.update({
      where: { id },
      data: {
        customerSnapshot: { ...snap, phone2 } as never,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[cs] hydrateConfirmationPhone2:", message.slice(0, 200));
  }

  return getCsConfirmation(id);
}

export async function startCsConfirmation(id: number, agentId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();

  const row = await prisma.csOrderConfirmation.findUnique({ where: { id } });
  if (!row) return { ok: false as const, message: "الطلب غير موجود." };

  if (row.status === CS_CONFIRMATION_STATUS.CONFIRMED) {
    const confirmation = await getCsConfirmation(id);
    return { ok: true as const, confirmation: confirmation! };
  }

  const live = await getAdminOrder(String(row.wooOrderId));
  const tracking = await trackingMapForOrders([row.wooOrderId]);
  const snapshot = live
    ? snapshotFromOrder(live, tracking.get(row.wooOrderId))
    : row.customerSnapshot;

  const fresh = await prisma.csOrderConfirmation.findUnique({ where: { id } });
  if (!fresh) return { ok: false as const, message: "الطلب غير موجود." };
  if (
    fresh.status === CS_CONFIRMATION_STATUS.CONFIRMED ||
    fresh.status === CS_CONFIRMATION_STATUS.FAILED_CONTACT ||
    fresh.status === CS_CONFIRMATION_STATUS.CANCELLED
  ) {
    const confirmation = await getCsConfirmation(id);
    return { ok: true as const, confirmation: confirmation! };
  }

  const startedNow = !row.startedAt;
  const startedAt = row.startedAt || new Date();
  const updated = await prisma.csOrderConfirmation.update({
    where: { id },
    data: {
      status: CS_CONFIRMATION_STATUS.IN_PROGRESS,
      assignedAgentId: preserveAssignedAgentId(row.assignedAgentId, agentId),
      startedAt,
      customerSnapshot: snapshot ?? undefined,
    },
    include: { answers: true, assignedAgent: true, confirmedByAgent: true },
  });
  if (startedNow) {
    try {
      const { recordOrderActivity } = await import("@/lib/cs/order-activity");
      await recordOrderActivity({
        confirmationId: id,
        actorAgentId: agentId,
        action: "start",
        detail: "بدء مكالمة",
        at: startedAt instanceof Date ? startedAt : new Date(startedAt),
      });
    } catch (error) {
      console.error("[cs] start activity record failed", error);
    }
  }

  return { ok: true as const, confirmation: updated };
}

function waybillSnapshot(
  snapshot: Record<string, unknown>,
  answers: CsChecklistAnswerInput[],
  opts?: { orderTotalDelta?: number | null },
) {
  const text = (key: string) => {
    const item = answers.find((answer) => answer.itemKey === key);
    return String(item?.value || "").trim();
  };
  const next = { ...snapshot };
  const name = text("customer_name");
  const phone = text("primary_phone");
  const address = text("address_complete");
  const governorate = text("governorate_confirm");
  const area = text("area_confirm");
  const invoiceTotal = text("invoice_total");
  if (name) next.customerName = name;
  if (phone) next.phone = phone;
  if (address) next.address = address;
  // Agent Bosta-dropdown confirmations win over Woo/site snapshot place names.
  if (governorate) next.governorate = governorate;
  if (area) next.area = area;
  const addr = String(next.address || "").trim();
  const gov = String(next.governorate || "").trim();
  const ar = String(next.area || "").trim();
  next.addressFull = [addr, ar, gov].filter(Boolean).join(" · ");

  // Keep original Woo total for COD/delta math; expose waybillTotal for local print.
  const rawBase = Number(String(next.wooTotal || next.total || "").replace(/,/g, ""));
  if (Number.isFinite(rawBase) && !next.wooTotal) next.wooTotal = String(rawBase);
  const base = Number(String(next.wooTotal || next.total || "").replace(/,/g, ""));
  const delta = Number(opts?.orderTotalDelta);
  const approvedDelta = Number.isFinite(delta) && delta < 0 ? delta : 0;
  if (invoiceTotal) {
    // Strip currency text ("1500 EGP") before parsing.
    const absolute = Number(String(invoiceTotal).replace(/,/g, "").replace(/[^\d.]/g, ""));
    if (Number.isFinite(absolute)) {
      // Auto-prefill equals Woo total — still apply approved discount. Manual override kept as-is.
      const looksLikeWooPrefill =
        Number.isFinite(base) && Math.abs(absolute - base) < 0.02;
      next.waybillTotal = String(
        Math.max(0, looksLikeWooPrefill && approvedDelta < 0 ? base + approvedDelta : absolute),
      );
    }
  } else if (Number.isFinite(base)) {
    next.waybillTotal = String(Math.max(0, base + approvedDelta));
  }
  return next;
}

function shippingCompanyFromAnswers(answers: CsChecklistAnswerInput[]): CsShippingCompany | null {
  const item = answers.find((a) => a.itemKey === "shipping_company");
  const value = String(item?.value || "").trim();
  return isCsShippingCompany(value) ? value : null;
}

async function loadMonaCourierMeta(ids: number[]) {
  const prisma = getPrismaClient();
  const map = new Map<number, { monaCourierId: number | null; monaCourierName: string | null }>();
  if (!prisma || !ids.length) return map;
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  for (let i = 0; i < unique.length; i += 400) {
    const chunk = unique.slice(i, i + 400);
    if (!chunk.length) continue;
    const rows = await prisma.$queryRawUnsafe<
      Array<{ id: number | bigint; monaCourierId: number | bigint | null; courierName: string | null }>
    >(
      `SELECT c.id, c.monaCourierId, a.name AS courierName
       FROM CsOrderConfirmation c
       LEFT JOIN CsAgent a ON a.id = c.monaCourierId
       WHERE c.id IN (${chunk.map(() => "?").join(",")})`,
      ...chunk,
    );
    for (const row of rows) {
      const courierId = row.monaCourierId == null ? null : Number(row.monaCourierId);
      map.set(Number(row.id), {
        monaCourierId: courierId && courierId > 0 ? courierId : null,
        monaCourierName: row.courierName ? String(row.courierName) : null,
      });
    }
  }
  return map;
}

async function persistChecklistAnswers(confirmationId: number, answers: CsChecklistAnswerInput[]) {
  const prisma = getPrismaClient();
  if (!prisma || !answers.length) return;
  const allKeys = new Set([
    ...CS_CHECKLIST_ITEMS.map((item) => item.key),
    ...CS_FOLLOWUP_ITEMS.map((item) => item.key),
  ]);
  for (const answer of answers) {
    if (!allKeys.has(answer.itemKey)) continue;
    await prisma.csChecklistAnswer.upsert({
      where: {
        confirmationId_itemKey: {
          confirmationId,
          itemKey: answer.itemKey,
        },
      },
      create: {
        confirmationId,
        itemKey: answer.itemKey,
        confirmed: Boolean(answer.confirmed),
        value: answer.value ?? (answer.yesNo ? answer.yesNo : null),
        note: answer.note ?? null,
      },
      update: {
        confirmed: Boolean(answer.confirmed),
        value: answer.value ?? (answer.yesNo ? answer.yesNo : null),
        note: answer.note ?? null,
      },
    });
  }
}

function bostaResultFields(state: Awaited<ReturnType<typeof syncCsBostaWaybill>> | null) {
  if (!state) return {};
  return {
    bostaMessage: state.message,
    trackingNumber: state.trackingNumber,
    bostaStatus: state.bostaStatus,
    bostaStatusLabel: state.bostaStatusLabel,
    bostaShippingFee: state.bostaShippingFee,
    bostaSyncedAt: state.bostaSyncedAt,
    bostaSyncError: state.bostaSyncError,
    cod: state.cod,
    lastEvent: state.lastEvent,
  };
}

async function attachSokanyWaybillIfDesk(shippingCompany: string | null, confirmationId: number) {
  if (!usesSokanyWaybillPrint(shippingCompany)) return {};
  try {
    const result = await ensureCsSokanyWaybill(confirmationId);
    if (!result.ok) return {};
    return { trackingNumber: result.waybill.tracking };
  } catch {
    return {};
  }
}

async function alignSplitPackagesToShippingCompany(confirmationId: number) {
  try {
    const { alignWaybillPackagesToShippingCompany } = await import("@/lib/cs/waybill-packages");
    await alignWaybillPackagesToShippingCompany(confirmationId);
  } catch (error) {
    console.error("[confirmations] split carrier align failed", error);
  }
}

async function pushBostaIfNeeded(input: {
  row: {
    id: number;
    wooOrderId: number;
    wooOrderNumber: string;
    customerSnapshot: unknown;
    shippingCompany?: string | null;
    orderTotalDelta?: unknown;
    depositAmount?: unknown;
    depositPaid?: boolean | null;
    depositApprovalStatus?: string | null;
    discountApprovalStatus?: string | null;
  };
  answers: CsChecklistAnswerInput[];
  shippingCompany: string | null;
  trackingNumber: string | null;
  bostaStatus: string | null;
  bostaShippingFee: number | null;
  allowCreate: boolean;
  orderTotalDelta?: number | null;
  depositAmount?: number | null;
  depositPaid?: boolean | null;
  depositApprovalStatus?: string | null;
  agentId?: number | null;
  actorName?: string | null;
}) {
  if (input.shippingCompany !== "bosta") return null;
  if (!input.allowCreate && !input.trackingNumber) return null;
  const discountApproved =
    String(input.row.discountApprovalStatus || "").toLowerCase() === "approved";
  const deltaFromRow = parseOrderTotalDelta(input.row.orderTotalDelta);
  const orderTotalDelta =
    input.orderTotalDelta !== undefined
      ? input.orderTotalDelta
      : discountApproved && deltaFromRow != null && deltaFromRow < 0
        ? deltaFromRow
        : null;
  const depositAmount =
    input.depositAmount !== undefined
      ? input.depositAmount
      : parseDepositAmount(input.row.depositAmount);
  const depositPaid =
    input.depositPaid !== undefined ? input.depositPaid : Boolean(input.row.depositPaid);
  const depositApprovalStatus =
    input.depositApprovalStatus !== undefined
      ? input.depositApprovalStatus
      : input.row.depositApprovalStatus || null;
  let actorName = String(input.actorName || "").trim();
  if (!actorName && input.agentId) {
    try {
      const { getCsAgentById } = await import("@/lib/cs/agents");
      const agent = await getCsAgentById(input.agentId);
      actorName = String(agent?.name || "").trim();
    } catch {
      actorName = "";
    }
  }
  const hadTracking = Boolean(String(input.trackingNumber || "").trim());
  const state = await syncCsBostaWaybill({
    confirmationId: input.row.id,
    wooOrderId: input.row.wooOrderId,
    wooOrderNumber: input.row.wooOrderNumber,
    shippingCompany: input.shippingCompany,
    trackingNumber: input.trackingNumber,
    bostaStatus: input.bostaStatus,
    bostaShippingFee: input.bostaShippingFee,
    answers: input.answers,
    snapshot: (input.row.customerSnapshot as Record<string, unknown> | null) || null,
    orderTotalDelta,
    depositAmount,
    depositPaid,
    depositApprovalStatus,
    actorName: actorName || null,
  });
  if (state?.trackingNumber && !state.bostaSyncError) {
    const prisma = getPrismaClient();
    if (prisma) {
      await prisma.csOrderConfirmation.update({
        where: { id: input.row.id },
        data: { waybillPrinted: false } as never,
      });
    }
    if (input.agentId) {
      try {
        const { recordOrderActivity } = await import("@/lib/cs/order-activity");
        const isCreate = !hadTracking && Boolean(state.trackingNumber);
        await recordOrderActivity({
          confirmationId: input.row.id,
          actorAgentId: input.agentId,
          action: "shipping",
          detail: isCreate
            ? actorName
              ? `إنشاء بوليصة بوسطة · ${actorName}`
              : "إنشاء بوليصة بوسطة"
            : actorName
              ? `تحديث بوليصة بوسطة · ${actorName}`
              : "تحديث بوليصة بوسطة",
          trackingNumber: state.trackingNumber,
        });
      } catch (error) {
        console.error("[cs] pushBosta activity failed", error);
      }
    }
  }
  return state;
}

export async function saveCsConfirmation(input: {
  id: number;
  agentId: number;
  answers: CsChecklistAnswerInput[];
  finalize: boolean;
  failContact?: boolean;
  cancelOrder?: boolean;
  /** Post-save cancel: leave Temima sheet, mark CANCELLED, audit in صلاحية */
  cancelAfterSave?: boolean;
  failReason?: string;
  /** Freeform numbered customer notes → customerSnapshot.customerNote */
  customerNote?: string | null;
  trackingNumber?: string | null;
  waybillPrinted?: boolean;
  depositAmount?: number | string | null;
  depositPaid?: boolean;
  depositPayMethod?: string | null;
  depositFromNumber?: string | null;
  depositInstapayName?: string | null;
  depositToPhone?: string | null;
  depositToMethod?: string | null;
  orderTotalDelta?: number | string | null;
  salesOrderNumber?: string | null;
  postCancel?: {
    invoice?: "before" | "after" | "";
    systemNo?: string | null;
    refundPaid?: boolean;
  };
  followUp?: {
    handedToCarrier?: boolean;
    deliveredToCustomer?: boolean;
    customerFollowUp?: boolean;
  };
  sheetDayChoice?: "previous" | "today";
  canEditSavedInfo?: boolean;
  homeConfirmMode?: boolean;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة.", missing: [] as string[] };
  await ensureCsTables();

  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: input.id },
    include: { answers: true },
  });
  if (!row) return { ok: false as const, message: "الطلب غير موجود.", missing: [] };

  if (input.homeConfirmMode) {
    if (row.assignedAgentId != null && row.assignedAgentId !== input.agentId) {
      return { ok: false as const, message: "هذا الأوردر غير موكّل لكِ.", missing: [] as string[] };
    }
    const snap = ((row.customerSnapshot as Record<string, unknown> | null) || {}) as Record<string, unknown>;
    const note = input.failReason?.trim() || null;
    if (input.answers?.length) await persistChecklistAnswers(input.id, input.answers);
    const patched = waybillSnapshot(snap, input.answers || []);
    const text = (key: string) =>
      String(input.answers?.find((answer) => answer.itemKey === key)?.value || "").trim();
    const name = text("customer_name");
    const phone = text("primary_phone");
    const address = text("address_complete");
    const governorate = text("governorate_confirm");
    const area = text("area_confirm");
    if (name) patched.customerName = name;
    if (phone) patched.phone = phone;
    if (address) patched.address = address;
    if (governorate) patched.governorate = governorate;
    if (area) patched.area = area;
    patched.addressFull = [address || patched.address, area || patched.area, governorate || patched.governorate]
      .map((part) => String(part || "").trim())
      .filter(Boolean)
      .join(" · ");
    const nextSnap = {
      ...patched,
      homeConfirmNote: note,
      customerNote: note,
    };
    if (input.failContact) {
      const at = new Date();
      await prisma.csOrderConfirmation.update({
        where: { id: input.id },
        data: {
          status: CS_CONFIRMATION_STATUS.FAILED_CONTACT,
          failReason: note || "تأجيل",
          assignedAgentId: preserveAssignedAgentId(row.assignedAgentId, input.agentId),
          customerSnapshot: nextSnap,
        } as never,
      });
      try {
        const { recordOrderActivity } = await import("@/lib/cs/order-activity");
        await recordOrderActivity({
          confirmationId: input.id,
          actorAgentId: input.agentId,
          action: "fail_contact",
          detail: note || "تأجيل",
          at,
        });
      } catch (error) {
        console.error("[cs] home-confirm fail_contact activity failed", error);
      }
      return { ok: true as const, status: CS_CONFIRMATION_STATUS.FAILED_CONTACT, missing: [] as string[] };
    }
    if (input.cancelOrder) {
      const at = new Date();
      await prisma.csOrderConfirmation.update({
        where: { id: input.id },
        data: {
          status: CS_CONFIRMATION_STATUS.CANCELLED,
          failReason: note || "لاغى",
          assignedAgentId: preserveAssignedAgentId(row.assignedAgentId, input.agentId),
          customerSnapshot: nextSnap,
        } as never,
      });
      try {
        const { recordOrderActivity } = await import("@/lib/cs/order-activity");
        await recordOrderActivity({
          confirmationId: input.id,
          actorAgentId: input.agentId,
          action: "cancel",
          detail: note || "لاغى",
          at,
        });
      } catch (error) {
        console.error("[cs] home-confirm cancel activity failed", error);
      }
      return { ok: true as const, status: CS_CONFIRMATION_STATUS.CANCELLED, missing: [] as string[] };
    }
    if (!input.finalize) {
      await prisma.csOrderConfirmation.update({
        where: { id: input.id },
        data: {
          status: CS_CONFIRMATION_STATUS.IN_PROGRESS,
          assignedAgentId: preserveAssignedAgentId(row.assignedAgentId, input.agentId),
          customerSnapshot: nextSnap,
        } as never,
      });
      return { ok: true as const, status: CS_CONFIRMATION_STATUS.IN_PROGRESS, missing: [] as string[] };
    }
    const alreadySaved = row.status === CS_CONFIRMATION_STATUS.CONFIRMED && Boolean(row.confirmedAt);
    const savedAt = new Date();
    // Blocks Temima sheet until a normal CS save clears this flag.
    const homeSnap = { ...nextSnap, homeConfirmSaved: true };
    await prisma.csOrderConfirmation.update({
      where: { id: input.id },
      data: {
        status: CS_CONFIRMATION_STATUS.CONFIRMED,
        ...(alreadySaved
          ? { confirmationEditedAt: savedAt, confirmedByAgentId: input.agentId }
          : { confirmedAt: savedAt, confirmedByAgentId: input.agentId }),
        failReason: null,
        assignedAgentId: preserveAssignedAgentId(row.assignedAgentId, input.agentId),
        customerSnapshot: homeSnap,
      } as never,
    });
    try {
      const { recordOrderActivity } = await import("@/lib/cs/order-activity");
      await recordOrderActivity({
        confirmationId: input.id,
        actorAgentId: input.agentId,
        action: alreadySaved ? "edit" : "save",
        detail: alreadySaved ? "تعديل حفظ تأكيدات منزل" : "حفظ تأكيدات منزل",
        at: savedAt,
      });
    } catch (error) {
      console.error("[cs] home-confirm activity record failed", error);
    }
    return { ok: true as const, status: CS_CONFIRMATION_STATUS.CONFIRMED, missing: [] as string[] };
  }

  const sheetChoice =
    input.sheetDayChoice === "previous" || input.sheetDayChoice === "today" ? input.sheetDayChoice : null;
  let closedSheetDay = "";
  const leavingSheet = Boolean(
    input.failContact || input.cancelOrder || input.cancelAfterSave || input.postCancel?.refundPaid,
  );
  if (
    !leavingSheet &&
    row.status === CS_CONFIRMATION_STATUS.CONFIRMED &&
    row.confirmedAt &&
    row.shippingCompany === "sayed_temima"
  ) {
    const { closedPreviousSayedSheetDay } = await import("@/lib/cs/temima-sheet-edits");
    const day = await closedPreviousSayedSheetDay({
      id: row.id,
      confirmedAt: row.confirmedAt,
      shippingCompany: row.shippingCompany,
      status: row.status,
    });
    if (day && !sheetChoice) {
      const { formatSayedSheetHeading } = await import("@/lib/cs/temima-sheet");
      const label = formatSayedSheetHeading(day);
      return {
        ok: false as const,
        message: `الشيت كان مقفول على الأوردر في ${label}. هل تريد التعديل في اليوم السابق أم إظهاره في اليوم الحالي؟`,
        missing: [] as string[],
        needsSheetDayChoice: true as const,
        closedDayYmd: day,
        closedDayLabel: label,
      };
    }
    closedSheetDay = day || "";
  }
  const savedOrderId = row.id;
  async function applySheetChoice() {
    if (!closedSheetDay || !sheetChoice) return;
    const { placeSayedOrderOnChosenDay } = await import("@/lib/cs/temima-sheet-edits");
    await placeSayedOrderOnChosenDay(savedOrderId, sheetChoice, closedSheetDay);
  }

  const snap = ((row.customerSnapshot as Record<string, unknown> | null) || {}) as Record<string, unknown>;
  const mergeCustomerNote = (base: Record<string, unknown>) => {
    if (input.customerNote === undefined) return base;
    return {
      ...base,
      customerNote: String(input.customerNote || "").trim() || null,
    };
  };
  const typed = row as {
    trackingNumber?: string | null;
    waybillPrinted?: boolean | null;
    depositAmount?: unknown;
    depositPaid?: boolean | null;
    depositPayMethod?: string | null;
    depositFromNumber?: string | null;
    depositInstapayName?: string | null;
    depositToPhone?: string | null;
    depositToMethod?: string | null;
    orderTotalDelta?: unknown;
    discountApprovalStatus?: string | null;
    depositApprovalStatus?: string | null;
    postCancelAt?: Date | null;
    handedToCarrier?: boolean | null;
    bostaStatus?: string | null;
    bostaShippingFee?: unknown;
  };
  const nextTracking =
    input.trackingNumber !== undefined
      ? String(input.trackingNumber || "").trim() || null
      : (typed.trackingNumber ?? null);
  const nextWaybill =
    input.waybillPrinted !== undefined ? Boolean(input.waybillPrinted) : Boolean(typed.waybillPrinted);
  const storedApprovedDeposit =
    String(typed.depositApprovalStatus || "")
      .trim()
      .toLowerCase() === "approved"
      ? parseDepositAmount(typed.depositAmount)
      : null;
  const incomingDepositAmount =
    input.depositAmount !== undefined ? parseDepositAmount(input.depositAmount) : undefined;
  const nextDepositAmount =
    incomingDepositAmount !== undefined
      ? incomingDepositAmount == null && storedApprovedDeposit != null && storedApprovedDeposit > 0
        ? storedApprovedDeposit
        : incomingDepositAmount
      : parseDepositAmount(typed.depositAmount);
  const nextDepositPaid =
    input.depositPaid !== undefined ? Boolean(input.depositPaid) : Boolean(typed.depositPaid);
  const nextDepositPayMethod =
    input.depositPayMethod !== undefined
      ? normalizeDepositPayMethod(input.depositPayMethod)
      : normalizeDepositPayMethod(typed.depositPayMethod);
  const nextDepositFromNumber =
    input.depositFromNumber !== undefined
      ? normalizeDepositFromNumber(input.depositFromNumber)
      : normalizeDepositFromNumber(typed.depositFromNumber);
  const nextDepositInstapayName =
    nextDepositPayMethod === "instapay"
      ? input.depositInstapayName !== undefined
        ? normalizeDepositInstapayName(input.depositInstapayName)
        : normalizeDepositInstapayName(typed.depositInstapayName)
      : null;
  const nextDepositToPhone =
    input.depositToPhone !== undefined
      ? normalizeDepositToPhone(input.depositToPhone)
      : normalizeDepositToPhone(typed.depositToPhone);
  const nextDepositToMethod =
    input.depositToMethod !== undefined
      ? normalizeDepositPayMethod(input.depositToMethod)
      : normalizeDepositPayMethod(typed.depositToMethod);

  const shippingMetaPatch: {
    trackingNumber?: string | null;
    waybillPrinted?: boolean;
    depositAmount?: number | null;
    depositPaid?: boolean;
    depositPayMethod?: string | null;
    depositFromNumber?: string | null;
    depositInstapayName?: string | null;
    depositToPhone?: string | null;
    depositToMethod?: string | null;
    orderTotalDelta?: unknown;
    customerSnapshot?: Record<string, unknown>;
  } = {};
  if (input.trackingNumber !== undefined) {
    shippingMetaPatch.trackingNumber = nextTracking;
    shippingMetaPatch.customerSnapshot = { ...snap, trackingNumber: nextTracking };
  }
  if (input.waybillPrinted !== undefined) {
    shippingMetaPatch.waybillPrinted = nextWaybill;
  }
  if (input.depositAmount !== undefined) {
    shippingMetaPatch.depositAmount = nextDepositAmount;
  }
  if (input.depositPaid !== undefined) {
    shippingMetaPatch.depositPaid = nextDepositPaid;
  }
  if (input.depositPayMethod !== undefined) {
    shippingMetaPatch.depositPayMethod = nextDepositPayMethod;
  }
  if (input.depositFromNumber !== undefined) {
    shippingMetaPatch.depositFromNumber = nextDepositFromNumber;
  }
  if (input.depositInstapayName !== undefined || input.depositPayMethod !== undefined) {
    shippingMetaPatch.depositInstapayName = nextDepositInstapayName;
  }
  if (input.depositToPhone !== undefined) {
    shippingMetaPatch.depositToPhone = nextDepositToPhone;
  }
  if (input.depositToMethod !== undefined) {
    shippingMetaPatch.depositToMethod = nextDepositToMethod;
  }
  if (input.orderTotalDelta !== undefined) {
    shippingMetaPatch.orderTotalDelta = parseOrderTotalDelta(input.orderTotalDelta);
  }

  const moneyRowFields = () => ({
    orderTotalDelta:
      shippingMetaPatch.orderTotalDelta !== undefined
        ? shippingMetaPatch.orderTotalDelta
        : typed.orderTotalDelta,
    depositAmount: nextDepositAmount,
    depositPaid:
      input.depositPaid !== undefined ? nextDepositPaid : Boolean(typed.depositPaid),
    depositApprovalStatus: typed.depositApprovalStatus || null,
    discountApprovalStatus: typed.discountApprovalStatus || null,
  });

  const salesOrderPatch =
    input.salesOrderNumber !== undefined
      ? { salesOrderNumber: String(input.salesOrderNumber || "").trim() || null }
      : {};

  const hasShippingMetaUpdate =
    input.trackingNumber !== undefined ||
    input.waybillPrinted !== undefined ||
    input.depositAmount !== undefined ||
    input.depositPaid !== undefined ||
    input.depositPayMethod !== undefined ||
    input.depositFromNumber !== undefined ||
    input.depositInstapayName !== undefined ||
    input.depositToPhone !== undefined ||
    input.depositToMethod !== undefined ||
    input.orderTotalDelta !== undefined;

  const followUpEditable =
    row.status === CS_CONFIRMATION_STATUS.CONFIRMED || Boolean(typed.postCancelAt);

  if (input.cancelAfterSave) {
    const alreadyCancelled =
      row.status === CS_CONFIRMATION_STATUS.CANCELLED && Boolean(typed.postCancelAt);
    if (alreadyCancelled) {
      return { ok: true as const, status: CS_CONFIRMATION_STATUS.CANCELLED, missing: [] as string[] };
    }
    if (row.status !== CS_CONFIRMATION_STATUS.CONFIRMED) {
      return {
        ok: false as const,
        message: "الإلغاء بعد الحفظ للأوردرات المحفوظة فقط.",
        missing: [] as string[],
      };
    }
    if (!input.canEditSavedInfo) {
      const { isTemimaConfirmationOnFrozenSheet } = await import("@/lib/cs/temima-sheet-edits");
      const sheet = await isTemimaConfirmationOnFrozenSheet(input.id);
      if (sheet.frozen) {
        return {
          ok: false as const,
          message: "الشيت متقفّل. التعديل والإلغاء للأدمن فقط.",
          missing: [] as string[],
        };
      }
    }
    if (typed.handedToCarrier) {
      return {
        ok: false as const,
        message: "لا يمكن الإلغاء بعد التسليم لشركة الشحن.",
        missing: [] as string[],
      };
    }
    const reason = String(input.failReason || "").trim();
    if (!reason) {
      return { ok: false as const, message: "اكتب سبب الإلغاء.", missing: [] as string[] };
    }
    const now = new Date();
    try {
      const { listTemimaCutoffs } = await import("@/lib/cs/temima-cutoff");
      const { sayedSheetYmd } = await import("@/lib/cs/temima-sheet");
      const { excludeTemimaOrder } = await import("@/lib/cs/temima-sheet-edits");
      const { cairoTodayYmd } = await import("@/lib/cs/order-window");
      const cutoffs = await listTemimaCutoffs();
      const sheetDay = sayedSheetYmd(
        {
          id: row.id,
          confirmedAt: row.confirmedAt,
          confirmationEditedAt: row.confirmationEditedAt,
          shippingAssignedAt: row.shippingAssignedAt,
          shippingCompany: row.shippingCompany,
          status: CS_CONFIRMATION_STATUS.CONFIRMED,
          handedToCarrier: typed.handedToCarrier,
          handedToCarrierAt: row.handedToCarrierAt,
          customerSnapshot: row.customerSnapshot,
        } as never,
        cutoffs,
      );
      const days = new Set<string>();
      if (sheetDay) days.add(sheetDay);
      days.add(cairoTodayYmd());
      for (const day of days) {
        await excludeTemimaOrder(day, input.id);
      }
    } catch (error) {
      console.error("[confirmations] cancelAfterSave temima cleanup failed", error);
    }
    await prisma.csOrderConfirmation.update({
      where: { id: input.id },
      data: {
        status: CS_CONFIRMATION_STATUS.CANCELLED,
        failReason: reason,
        postCancelAt: now,
        postCancelRefundPaid: false,
        postCancelInvoice: null,
        postCancelSystemNo: null,
        assignedAgentId: preserveAssignedAgentId(row.assignedAgentId, input.agentId),
      } as never,
    });
    try {
      const { recordOrderActivity } = await import("@/lib/cs/order-activity");
      await recordOrderActivity({
        confirmationId: input.id,
        actorAgentId: input.agentId,
        action: "cancel_after_save",
        detail: reason,
        at: now,
      });
    } catch (error) {
      console.error("[confirmations] cancelAfterSave activity failed", error);
    }
    return { ok: true as const, status: CS_CONFIRMATION_STATUS.CANCELLED, missing: [] as string[] };
  }

  // Post-confirmation follow-up update (includes tracking / waybill / deposit / cancel / sales order)
  if (
    followUpEditable &&
    (input.followUp || hasShippingMetaUpdate || input.salesOrderNumber !== undefined || input.postCancel)
  ) {
    if (!input.canEditSavedInfo && row.shippingCompany === "sayed_temima") {
      const { isTemimaConfirmationOnFrozenSheet } = await import("@/lib/cs/temima-sheet-edits");
      const sheet = await isTemimaConfirmationOnFrozenSheet(input.id);
      if (sheet.frozen) {
        return {
          ok: false as const,
          message: "الشيت متقفّل. التعديل والإلغاء للأدمن فقط.",
          missing: [] as string[],
        };
      }
    }
    const now = new Date();
    const data: Record<string, unknown> = { ...shippingMetaPatch };
    const editSaved = Boolean(input.canEditSavedInfo);
    const post = input.postCancel;
    const restoringAfterCancel =
      row.status === CS_CONFIRMATION_STATUS.CANCELLED &&
      Boolean(typed.postCancelAt) &&
      !post?.refundPaid;
    if (row.status === CS_CONFIRMATION_STATUS.CONFIRMED || restoringAfterCancel) {
      if (row.confirmedAt) data.confirmationEditedAt = now;
      else data.confirmedAt = now;
    }
    if (restoringAfterCancel) {
      data.status = CS_CONFIRMATION_STATUS.CONFIRMED;
      data.postCancelAt = null;
      data.postCancelRefundPaid = false;
      data.postCancelInvoice = null;
      data.postCancelSystemNo = null;
      data.failReason = null;
      data.assignedAgentId = preserveAssignedAgentId(row.assignedAgentId, input.agentId);
      try {
        const { listTemimaCutoffs } = await import("@/lib/cs/temima-cutoff");
        const { sayedSheetYmd } = await import("@/lib/cs/temima-sheet");
        const { includeTemimaOrders } = await import("@/lib/cs/temima-sheet-edits");
        const { cairoTodayYmd } = await import("@/lib/cs/order-window");
        const cutoffs = await listTemimaCutoffs();
        const sheetDay = sayedSheetYmd(
          {
            id: row.id,
            confirmedAt: row.confirmedAt,
            confirmationEditedAt: row.confirmationEditedAt,
            shippingAssignedAt: row.shippingAssignedAt,
            shippingCompany: row.shippingCompany,
            status: CS_CONFIRMATION_STATUS.CONFIRMED,
            handedToCarrier: typed.handedToCarrier,
            handedToCarrierAt: row.handedToCarrierAt,
            customerSnapshot: row.customerSnapshot,
          } as never,
          cutoffs,
        );
        const days = new Set<string>();
        if (sheetDay) days.add(sheetDay);
        days.add(cairoTodayYmd());
        for (const day of days) {
          await includeTemimaOrders(day, [input.id]);
        }
      } catch (error) {
        console.error("[confirmations] restore-after-cancel temima include failed", error);
      }
    }
    if (input.followUp) {
      data.handedToCarrier = Boolean(input.followUp.handedToCarrier);
      data.deliveredToCustomer = Boolean(input.followUp.deliveredToCustomer);
      data.customerFollowUp = Boolean(input.followUp.customerFollowUp);
      if (input.followUp.handedToCarrier) {
        const cutoffs = await listTemimaCutoffs();
        data.handedToCarrierAt = resolveHandedToCarrierAt(row.handedToCarrierAt, row.confirmedAt, now, cutoffs);
      }
      data.deliveredToCustomerAt = input.followUp.deliveredToCustomer ? now : null;
      data.customerFollowUpAt = input.followUp.customerFollowUp ? now : null;
    }
    Object.assign(data, salesOrderPatch);
    if (post?.refundPaid) {
      const invoice = post.invoice === "after" ? "after" : post.invoice === "before" ? "before" : "";
      if (!invoice) {
        return { ok: false as const, message: "حدّد الإلغاء قبل الفاتورة أو بعد الفاتورة.", missing: [] as string[] };
      }
      const systemNo = String(post.systemNo || "").trim();
      if (invoice === "after" && !systemNo) {
        return { ok: false as const, message: "اكتب رقم الإلغاء على السيستم.", missing: [] as string[] };
      }
      const handingOver = input.followUp
        ? Boolean(input.followUp.handedToCarrier)
        : Boolean(typed.handedToCarrier);
      if (handingOver) {
        return { ok: false as const, message: "لا يمكن الإلغاء بعد التسليم لشركة الشحن.", missing: [] as string[] };
      }
      data.status = CS_CONFIRMATION_STATUS.CANCELLED;
      data.postCancelInvoice = invoice;
      data.postCancelSystemNo = invoice === "after" ? systemNo : null;
      data.postCancelRefundPaid = true;
      data.postCancelAt = now;
      data.failReason = "الغاء بعد التأكيد";
    }
    const storedAnswers: CsChecklistAnswerInput[] = row.answers.map((answer) => ({
      itemKey: answer.itemKey,
      confirmed: Boolean(answer.confirmed),
      value: answer.value,
      note: answer.note,
    }));
    // Admin always; desk staff (Bosta + Temima/Eid/Momen) may refresh answers into snapshot after save.
    const shippingCode = String(row.shippingCompany || "").trim();
    const allowAnswerEdit =
      editSaved || usesSokanyWaybillPrint(shippingCode) || shippingCode === "bosta";
    const followAnswers = allowAnswerEdit && input.answers?.length ? input.answers : storedAnswers;
    const followDelta =
      input.orderTotalDelta !== undefined
        ? parseOrderTotalDelta(input.orderTotalDelta)
        : parseOrderTotalDelta(typed.orderTotalDelta);
    const followSnapshot = post?.refundPaid
      ? { ...snap, ...((data.customerSnapshot as Record<string, unknown> | undefined) || {}) }
      : waybillSnapshot(
          { ...snap, ...((data.customerSnapshot as Record<string, unknown> | undefined) || {}) },
          followAnswers,
          { orderTotalDelta: followDelta },
        );
    if (!post?.refundPaid) data.customerSnapshot = followSnapshot;
    await prisma.csOrderConfirmation.update({
      where: { id: input.id },
      data: data as never,
    });
    if (allowAnswerEdit && input.answers?.length && !post?.refundPaid) {
      await persistChecklistAnswers(input.id, input.answers);
    }
    try {
      const { recordOrderActivity } = await import("@/lib/cs/order-activity");
      if (post?.refundPaid) {
        await recordOrderActivity({
          confirmationId: input.id,
          actorAgentId: input.agentId,
          action: "cancel_after_save",
          detail: "الغاء بعد التأكيد (قديم)",
          at: now,
        });
      } else if (restoringAfterCancel) {
        await recordOrderActivity({
          confirmationId: input.id,
          actorAgentId: input.agentId,
          action: "edit",
          detail: "إرجاع بعد الإلغاء — حفظ مرة أخرى",
          at: now,
        });
      } else if (input.followUp) {
        const bits: string[] = [];
        if (input.followUp.handedToCarrier) bits.push("تسليم لشركة الشحن");
        if (input.followUp.deliveredToCustomer) bits.push("تسليم للعميل");
        if (input.followUp.customerFollowUp) bits.push("متابعة العميل");
        await recordOrderActivity({
          confirmationId: input.id,
          actorAgentId: input.agentId,
          action: "follow_up",
          detail: bits.length ? bits.join(" · ") : "حفظ متابعة",
          at: now,
        });
      } else if (hasShippingMetaUpdate) {
        await recordOrderActivity({
          confirmationId: input.id,
          actorAgentId: input.agentId,
          action: "edit",
          detail: "تعديل بيانات شحن / ديبوزت",
          at: now,
        });
      }
    } catch (error) {
      console.error("[confirmations] follow-up activity failed", error);
    }
    const followFee = typed.bostaShippingFee == null ? null : Number(typed.bostaShippingFee);
    // Follow-up save must not create a new AWB — only update if tracking already exists.
    const bosta = post?.refundPaid
      ? null
      : await pushBostaIfNeeded({
          row: { ...row, customerSnapshot: followSnapshot, ...moneyRowFields() },
          answers: followAnswers,
          shippingCompany: row.shippingCompany,
          trackingNumber: nextTracking,
          bostaStatus: typed.bostaStatus || null,
          bostaShippingFee: Number.isFinite(followFee) ? followFee : null,
          allowCreate: false,
          agentId: input.agentId,
        });
    if (!post?.refundPaid) await applySheetChoice();
    const sokany = post?.refundPaid
      ? {}
      : await attachSokanyWaybillIfDesk(row.shippingCompany, input.id);
    if (!post?.refundPaid) await alignSplitPackagesToShippingCompany(input.id);
    return {
      ok: true as const,
      status: post?.refundPaid ? CS_CONFIRMATION_STATUS.CANCELLED : CS_CONFIRMATION_STATUS.CONFIRMED,
      missing: [] as string[],
      ...bostaResultFields(bosta),
      ...sokany,
    };
  }

  // Allow saving tracking / waybill / deposit alone (no checklist payload)
  if (
    !input.finalize &&
    !input.failContact &&
    !input.cancelOrder &&
    !input.followUp &&
    (!input.answers || input.answers.length === 0) &&
    hasShippingMetaUpdate &&
    Object.keys(shippingMetaPatch).length > 0
  ) {
    if (!input.canEditSavedInfo && row.shippingCompany === "sayed_temima") {
      const { isTemimaConfirmationOnFrozenSheet } = await import("@/lib/cs/temima-sheet-edits");
      const sheet = await isTemimaConfirmationOnFrozenSheet(input.id);
      if (sheet.frozen) {
        return {
          ok: false as const,
          message: "الشيت متقفّل. التعديل والإلغاء للأدمن فقط.",
          missing: [] as string[],
        };
      }
    }
    await prisma.csOrderConfirmation.update({
      where: { id: input.id },
      data: {
        ...shippingMetaPatch,
        ...salesOrderPatch,
        assignedAgentId: preserveAssignedAgentId(row.assignedAgentId, input.agentId),
      } as never,
    });
    await applySheetChoice();
    const depositMetaTouched =
      input.depositAmount !== undefined ||
      input.depositPaid !== undefined ||
      input.depositPayMethod !== undefined;
    if (depositMetaTouched) {
      try {
        const { reallocateWaybillPackageCodsFromLiveMoney } = await import("@/lib/cs/waybill-packages");
        await reallocateWaybillPackageCodsFromLiveMoney(input.id);
      } catch (error) {
        console.error("[confirmations] package COD reallocate failed", error);
      }
      try {
        const { syncConfirmationMoneyToBosta } = await import("@/lib/cs/bosta-waybill");
        await syncConfirmationMoneyToBosta(input.id);
      } catch (error) {
        console.error("[confirmations] bosta money sync after deposit meta failed", error);
      }
      try {
        await ensureCsSokanyWaybill(input.id);
      } catch (error) {
        console.error("[confirmations] sokany money sync after deposit meta failed", error);
      }
    }
    return { ok: true as const, status: row.status, missing: [] as string[] };
  }

  const pendingDiscountClear =
    String(typed.discountApprovalStatus || "")
      .trim()
      .toLowerCase() === "pending"
      ? {
          orderTotalDelta: null,
          discountApprovalStatus: null,
          discountApprovalRequestedAt: null,
          discountApprovalDecidedAt: null,
          discountAgentDecisionSeenAt: null,
        }
      : {};

  if (input.failContact) {
    const at = new Date();
    const detail = input.failReason?.trim() || "لم يرد";
    await prisma.csOrderConfirmation.update({
      where: { id: input.id },
      data: {
        status: CS_CONFIRMATION_STATUS.FAILED_CONTACT,
        failReason: detail,
        assignedAgentId: preserveAssignedAgentId(row.assignedAgentId, input.agentId),
        customerSnapshot: mergeCustomerNote(snap),
        ...pendingDiscountClear,
      } as never,
    });
    if (Object.keys(pendingDiscountClear).length) {
      try {
        await markDiscountApprovalNotificationsDone(input.id);
      } catch (error) {
        console.error("[confirmations] discount notify clear on failContact failed", error);
      }
    }
    try {
      const { recordOrderActivity } = await import("@/lib/cs/order-activity");
      await recordOrderActivity({
        confirmationId: input.id,
        actorAgentId: input.agentId,
        action: "fail_contact",
        detail,
        at,
      });
    } catch (error) {
      console.error("[confirmations] fail_contact activity failed", error);
    }
    return { ok: true as const, status: CS_CONFIRMATION_STATUS.FAILED_CONTACT, missing: [] as string[] };
  }

  if (input.cancelOrder) {
    const at = new Date();
    const detail = String(input.failReason || "").trim();
    if (!detail) {
      return { ok: false as const, message: "اكتب سبب الإلغاء.", missing: [] as string[] };
    }
    await prisma.csOrderConfirmation.update({
      where: { id: input.id },
      data: {
        status: CS_CONFIRMATION_STATUS.CANCELLED,
        failReason: detail,
        assignedAgentId: preserveAssignedAgentId(row.assignedAgentId, input.agentId),
        customerSnapshot: mergeCustomerNote(snap),
        ...pendingDiscountClear,
      } as never,
    });
    if (Object.keys(pendingDiscountClear).length) {
      try {
        await markDiscountApprovalNotificationsDone(input.id);
      } catch (error) {
        console.error("[confirmations] discount notify clear on cancelOrder failed", error);
      }
    }
    try {
      const { recordOrderActivity } = await import("@/lib/cs/order-activity");
      await recordOrderActivity({
        confirmationId: input.id,
        actorAgentId: input.agentId,
        action: "cancel",
        detail,
        at,
      });
    } catch (error) {
      console.error("[confirmations] cancel activity failed", error);
    }
    return { ok: true as const, status: CS_CONFIRMATION_STATUS.CANCELLED, missing: [] as string[] };
  }

  await persistChecklistAnswers(input.id, input.answers);

  const shippingFromRow = String(row.shippingCompany || "").trim() || null;
  const shippingCompany = shippingFromRow || shippingCompanyFromAnswers(input.answers);
  const snapshotDelta =
    input.orderTotalDelta !== undefined
      ? parseOrderTotalDelta(input.orderTotalDelta)
      : parseOrderTotalDelta(typed.orderTotalDelta);
  const nextSnapshot = mergeCustomerNote(
    waybillSnapshot(
      {
        ...snap,
        ...(nextTracking ? { trackingNumber: nextTracking } : {}),
        // CS save counts for Temima sheet; home-confirm-only saves must not.
        homeConfirmSaved: false,
      },
      input.answers,
      { orderTotalDelta: snapshotDelta },
    ),
  );

  if (!input.finalize) {
    await prisma.csOrderConfirmation.update({
      where: { id: input.id },
      data: {
        status: CS_CONFIRMATION_STATUS.IN_PROGRESS,
        assignedAgentId: preserveAssignedAgentId(row.assignedAgentId, input.agentId),
        ...shippingMetaPatch,
        ...salesOrderPatch,
        customerSnapshot: nextSnapshot,
      } as never,
    });
    const draftFee = typed.bostaShippingFee == null ? null : Number(typed.bostaShippingFee);
    const draftBosta = await pushBostaIfNeeded({
      row: { ...row, customerSnapshot: nextSnapshot, ...moneyRowFields() },
      answers: input.answers,
      shippingCompany,
      trackingNumber: nextTracking,
      bostaStatus: typed.bostaStatus || null,
      bostaShippingFee: Number.isFinite(draftFee) ? draftFee : null,
      allowCreate: false,
      agentId: input.agentId,
    });
    return {
      ok: true as const,
      status: CS_CONFIRMATION_STATUS.IN_PROGRESS,
      missing: [] as string[],
      ...bostaResultFields(draftBosta),
    };
  }

  // Ensure shipping_company answer is present for validation when supervisor already set it
  const answersForValidation = [...input.answers];
  if (shippingFromRow) {
    const idx = answersForValidation.findIndex((a) => a.itemKey === "shipping_company");
    const filled = {
      itemKey: "shipping_company",
      confirmed: true,
      value: shippingFromRow,
      note: null as string | null,
      yesNo: null as "yes" | "no" | null,
    };
    if (idx >= 0) answersForValidation[idx] = { ...answersForValidation[idx], ...filled };
    else answersForValidation.push(filled);
  }

  const validation = validateChecklistAnswers(answersForValidation, {
    shippingCompany,
  });
  if (!validation.ok) {
    return {
      ok: false as const,
      message: "استكمل كل البنود الإلزامية قبل الحفظ النهائي.",
      missing: validation.missing,
    };
  }

  if (!shippingCompany) {
    return {
      ok: false as const,
      message: "يجب أن تحدد المشرفة شركة الشحن أولاً من قائمة الأوردرات.",
      missing: ["shipping_company"],
    };
  }

  if (nextDepositAmount != null && nextDepositAmount > 0) {
    const approval = String((row as { depositApprovalStatus?: string | null }).depositApprovalStatus || "")
      .trim()
      .toLowerCase();
    const storedDeposit = parseDepositAmount(typed.depositAmount);
    if (approval !== "approved" || storedDeposit == null || Math.abs(storedDeposit - nextDepositAmount) > 0.001) {
      return {
        ok: false as const,
        message:
          approval === "approved"
            ? "اطلب الموافقة على قيمة الديبوزت الجديدة."
            : "لا يُحفظ الأوردر قبل موافقة الديبوزت.",
        missing: [] as string[],
      };
    }
  } else if (input.depositAmount !== undefined) {
    shippingMetaPatch.depositPaid = false;
  }

  const nextDelta =
    input.orderTotalDelta !== undefined
      ? parseOrderTotalDelta(input.orderTotalDelta)
      : parseOrderTotalDelta(typed.orderTotalDelta);
  if (nextDelta != null && nextDelta < 0) {
    const discountApproval = String(
      (row as { discountApprovalStatus?: string | null }).discountApprovalStatus || "",
    )
      .trim()
      .toLowerCase();
    const storedDelta = parseOrderTotalDelta(typed.orderTotalDelta);
    if (
      discountApproval !== "approved" ||
      storedDelta == null ||
      storedDelta >= 0 ||
      Math.abs(storedDelta - nextDelta) > 0.001
    ) {
      return {
        ok: false as const,
        message:
          discountApproval === "approved"
            ? "اطلب الموافقة على قيمة الخصم الجديدة."
            : "لا يُحفظ الأوردر قبل موافقة الخصم.",
        missing: [] as string[],
      };
    }
  }

  const alreadySaved = row.status === CS_CONFIRMATION_STATUS.CONFIRMED && Boolean(row.confirmedAt);
  if (alreadySaved && !input.canEditSavedInfo && (shippingCompany === "sayed_temima" || row.shippingCompany === "sayed_temima")) {
    const { isTemimaConfirmationOnFrozenSheet } = await import("@/lib/cs/temima-sheet-edits");
    const sheet = await isTemimaConfirmationOnFrozenSheet(input.id);
    if (sheet.frozen) {
      return {
        ok: false as const,
        message: "الشيت متقفّل. التعديل والإلغاء للأدمن فقط.",
        missing: [] as string[],
      };
    }
  }
  const savedAt = new Date();
  const shippingChanged = Boolean(shippingCompany) && row.shippingCompany !== shippingCompany;
  await prisma.csOrderConfirmation.update({
    where: { id: input.id },
    data: {
      status: CS_CONFIRMATION_STATUS.CONFIRMED,
      ...(alreadySaved
        ? { confirmationEditedAt: savedAt, confirmedByAgentId: input.agentId }
        : { confirmedAt: savedAt, confirmedByAgentId: input.agentId }),
      assignedAgentId: preserveAssignedAgentId(row.assignedAgentId, input.agentId),
      shippingCompany,
      ...(shippingChanged ? { shippingAssignedAt: savedAt } : {}),
      failReason: null,
      ...shippingMetaPatch,
      ...salesOrderPatch,
      customerSnapshot: nextSnapshot,
    } as never,
  });
  try {
    const { recordOrderActivity } = await import("@/lib/cs/order-activity");
    await recordOrderActivity({
      confirmationId: input.id,
      actorAgentId: input.agentId,
      action: alreadySaved ? "edit" : "save",
      detail: alreadySaved
        ? `تعديل حفظ · ${shippingCompany || "—"}`
        : `حفظ · ${shippingCompany || "—"}`,
      at: savedAt,
    });
    if (shippingChanged) {
      await recordOrderActivity({
        confirmationId: input.id,
        actorAgentId: input.agentId,
        action: "shipping",
        detail: `شركة الشحن · ${shippingCompany || "—"}`,
        at: savedAt,
      });
    }
  } catch (error) {
    console.error("[cs] confirmation activity record failed", error);
  }

  // Checklist save must not create a Bosta AWB. Create only via «إنشاء بوليصة».
  const savedFee = typed.bostaShippingFee == null ? null : Number(typed.bostaShippingFee);
  const bosta = await pushBostaIfNeeded({
    row: { ...row, shippingCompany, customerSnapshot: nextSnapshot, ...moneyRowFields() },
    answers: input.answers,
    shippingCompany,
    trackingNumber: nextTracking,
    bostaStatus: typed.bostaStatus || null,
    bostaShippingFee: Number.isFinite(savedFee) ? savedFee : null,
    allowCreate: false,
    agentId: input.agentId,
  });

  await applySheetChoice();
  await syncDeskCourierAssignment({
    id: input.id,
    company: shippingCompany,
    status: CS_CONFIRMATION_STATUS.CONFIRMED,
  });
  const sokany = await attachSokanyWaybillIfDesk(shippingCompany, input.id);
  await alignSplitPackagesToShippingCompany(input.id);
  return {
    ok: true as const,
    status: CS_CONFIRMATION_STATUS.CONFIRMED,
    missing: [] as string[],
    ...bostaResultFields(bosta),
    ...sokany,
  };
}

export async function setCsInvoiceNumber(input: { id: number; invoiceNumber: string | null; agentId: number }) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();

  const viewer = await resolveCsViewer(input.agentId);
  if (!viewer.isAccounting && !viewer.isSupervisor && !viewer.isAdmin) {
    return { ok: false as const, message: "للمشرفة أو الحسابات فقط." };
  }

  const row = await prisma.csOrderConfirmation.findUnique({ where: { id: input.id } });
  if (!row) return { ok: false as const, message: "الطلب غير موجود." };
  if (row.status === CS_CONFIRMATION_STATUS.CANCELLED) {
    return { ok: false as const, message: "لا فاتورة لأوردر ملغي." };
  }

  const invoiceNumber = String(input.invoiceNumber || "").replace(/\D/g, "").slice(0, 10) || null;
  const prevInvoice = String((row as { invoiceNumber?: string | null }).invoiceNumber || "").trim() || null;
  const prevAt = (row as { invoiceNumberAt?: Date | string | null }).invoiceNumberAt || null;
  let invoiceNumberAt: Date | null = null;
  if (invoiceNumber) {
    invoiceNumberAt =
      invoiceNumber === prevInvoice && prevAt
        ? prevAt instanceof Date
          ? prevAt
          : new Date(prevAt)
        : new Date();
  }
  await prisma.csOrderConfirmation.update({
    where: { id: input.id },
    data: { invoiceNumber, invoiceNumberAt } as never,
  });
  return {
    ok: true as const,
    invoiceNumber,
    invoiceNumberAt: invoiceNumberAt ? invoiceNumberAt.toISOString() : null,
  };
}

export async function markWarehouseSheetPrinted(input: {
  ids: number[];
  agentId: number;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();

  const viewer = await resolveCsViewer(input.agentId);
  const allowed = viewer.isAdmin || (viewer.isSupervisor && !viewer.isCourierSupervisor);
  if (!allowed) {
    return { ok: false as const, message: "غير مصرح." };
  }

  const ids = [...new Set(input.ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
  if (!ids.length) return { ok: true as const, count: 0 };

  const result = await prisma.csOrderConfirmation.updateMany({
    where: { id: { in: ids } },
    data: { warehouseSheetPrinted: true } as never,
  });
  return { ok: true as const, count: result.count };
}

export async function setCsHandedToCarrier(input: {
  id: number;
  handedToCarrier: boolean;
  agentId: number;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();

  const viewer = await resolveCsViewer(input.agentId);
  const allowed = viewer.isAdmin || (viewer.isSupervisor && !viewer.isCourierSupervisor);
  if (!allowed) {
    return { ok: false as const, message: "للأدمن ومشرفة خدمة العملاء فقط." };
  }

  const row = await prisma.csOrderConfirmation.findUnique({ where: { id: input.id } });
  if (!row) return { ok: false as const, message: "الطلب غير موجود." };
  if (row.status !== CS_CONFIRMATION_STATUS.CONFIRMED) {
    return { ok: false as const, message: "التسليم لشركة الشحن بعد تأكيد الأوردر." };
  }

  const now = new Date();
  const handedToCarrierAt = input.handedToCarrier
    ? resolveHandedToCarrierAt(row.handedToCarrierAt, row.confirmedAt, now, await listTemimaCutoffs())
    : row.handedToCarrierAt;
  await prisma.csOrderConfirmation.update({
    where: { id: input.id },
    data: {
      handedToCarrier: input.handedToCarrier,
      handedToCarrierAt,
    },
  });
  try {
    const { recordOrderActivity } = await import("@/lib/cs/order-activity");
    await recordOrderActivity({
      confirmationId: input.id,
      actorAgentId: input.agentId,
      action: "follow_up",
      detail: input.handedToCarrier ? "تسليم لشركة الشحن" : "إلغاء تسليم لشركة الشحن",
      at: now,
    });
  } catch (error) {
    console.error("[confirmations] handedToCarrier activity failed", error);
  }
  return {
    ok: true as const,
    handedToCarrier: input.handedToCarrier,
    handedToCarrierAt: handedToCarrierAt ? handedToCarrierAt.toISOString() : null,
  };
}

/** Desk (Eid/Momen/Temima) assignment is stored as intent until the call is CONFIRMED. */
async function syncDeskCourierAssignment(input: {
  id: number;
  company: string | null;
  status: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const confirmed = input.status === CS_CONFIRMATION_STATUS.CONFIRMED;
  const deskCourier =
    confirmed && (input.company === "eid" || input.company === "momen")
      ? await resolveMonaCourierIdForShipping(input.company)
      : null;

  if (deskCourier) {
    await prisma.$executeRaw`
      UPDATE CsOrderConfirmation
      SET monaCourierId = ${deskCourier},
          monaAssignedAt = COALESCE(monaAssignedAt, NOW(3))
      WHERE id = ${input.id}
    `;
  } else {
    await prisma.$executeRaw`
      UPDATE CsOrderConfirmation
      SET monaCourierId = NULL, monaAssignedAt = NULL
      WHERE id = ${input.id}
    `;
  }
}

export async function setCsShippingCompany(input: {
  id: number;
  shippingCompany: string | null;
  agentId: number;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();

  const viewer = await resolveCsViewer(input.agentId);
  if (!viewer.isSupervisor) {
    return { ok: false as const, message: "للمشرفة فقط." };
  }

  const row = await prisma.csOrderConfirmation.findUnique({ where: { id: input.id } });
  if (!row) return { ok: false as const, message: "الطلب غير موجود." };

  const company = await resolveAssignableCarrierCode(input.shippingCompany);

  const shippingAt = new Date();
  const shippingChanged = row.shippingCompany !== company;
  await prisma.csOrderConfirmation.update({
    where: { id: input.id },
    data: {
      shippingCompany: company,
      ...(shippingChanged ? { shippingAssignedAt: company ? shippingAt : null } : {}),
    },
  });

  await syncDeskCourierAssignment({
    id: input.id,
    company,
    status: row.status,
  });
  if (row.status === CS_CONFIRMATION_STATUS.CONFIRMED) {
    await attachSokanyWaybillIfDesk(company, input.id);
  }
  await alignSplitPackagesToShippingCompany(input.id);

  if (company) {
    await prisma.csChecklistAnswer.upsert({
      where: {
        confirmationId_itemKey: {
          confirmationId: input.id,
          itemKey: "shipping_company",
        },
      },
      create: {
        confirmationId: input.id,
        itemKey: "shipping_company",
        confirmed: true,
        value: company,
      },
      update: {
        confirmed: true,
        value: company,
      },
    });
  }

  if (shippingChanged) {
    try {
      const { recordOrderActivity } = await import("@/lib/cs/order-activity");
      await recordOrderActivity({
        confirmationId: input.id,
        actorAgentId: input.agentId,
        action: "shipping",
        detail: `شركة الشحن · ${company || "—"}`,
        at: shippingAt,
      });
    } catch (error) {
      console.error("[confirmations] shipping activity failed", error);
    }
  }

  return { ok: true as const, shippingCompany: company };
}

export async function isOrderCsConfirmed(wooOrderId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return false;
  await ensureCsTables();
  const row = await prisma.csOrderConfirmation.findUnique({
    where: { wooOrderId },
    select: { status: true },
  });
  if (!row) return true;
  return row.status === CS_CONFIRMATION_STATUS.CONFIRMED;
}

export async function resolveCsViewer(agentId: number) {
  const { getCsAgentById, csFlagsFromRoles, parseCsRoles } = await import("@/lib/cs/agents");
  await ensureCsTables();
  const agent = await getCsAgentById(agentId);
  if (!agent) {
    return {
      isSupervisor: false,
      isAdmin: false,
      isTransfers: false,
      isShipping: false,
      isAccounting: false,
      isMaintenance: false,
      isMaintenanceTech: false,
      canAccessTransfers: false,
      canSeeOrders: true,
      canAccessMaintenanceHub: false,
      isCourierSupervisor: false,
      isCourier: false,
      isMonaCourier: false,
      isScManager: false,
      isScStaff: false,
      isAgent: false,
      isStaff: false,
      isStaffOnly: false,
      isHomeConfirm: false,
      isHomeConfirmOnly: false,
      canAccessScCenters: false,
      role: "agent" as const,
      roles: ["agent"] as const,
      agent: null,
    };
  }
  const flags = csFlagsFromRoles(
    parseCsRoles(agent as { role?: string; roles?: string | string[] | null; isSupervisor?: boolean; username?: string }),
  );
  return {
    ...flags,
    agent,
  };
}
