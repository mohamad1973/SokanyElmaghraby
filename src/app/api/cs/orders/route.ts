import { NextResponse } from "next/server";

import { isAccountingRole } from "@/lib/cs/agents";
import { CS_QUEUE_PAGE_SIZE, listCsQueuePage, resolveCsViewer } from "@/lib/cs/confirmations";
import { listVisibleSayedSheet } from "@/lib/cs/temima-sheet-edits";
import { listTemimaFrozenDays } from "@/lib/cs/temima-sheet-freeze";
import { temimaShippingFeeAmount } from "@/lib/cs/temima-shipping-fee";
import { temimaShippingCounts } from "@/lib/cs/temima-shipping-multiplier";
import { closedTemimaWeekIds, openSettlementMarks, temimaCollectIsLargeByConfirmation } from "@/lib/cs/temima-settlement";
import { requireCsSession } from "@/lib/session-guards";

export async function GET(request: Request) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }

  const viewer = await resolveCsViewer(session.user.csAgentId);
  const url = new URL(request.url);
  if (url.searchParams.get("sheet") === "temima") {
    const canSeeSheet = viewer.isAdmin || viewer.isSupervisor || viewer.isCourierSupervisor;
    if (!canSeeSheet) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
    const from = url.searchParams.get("from") || "";
    const to = url.searchParams.get("to") || "";
    const items = await listVisibleSayedSheet(from, to);
    const ids = items.map((item) => item.id);
    const [marks, closedWeeks, frozenDays, largeById] = await Promise.all([
      openSettlementMarks(ids),
      closedTemimaWeekIds(ids),
      listTemimaFrozenDays(from, to),
      temimaCollectIsLargeByConfirmation(ids),
    ]);
    const shippingCounts = await temimaShippingCounts([...largeById.keys()]);
    return NextResponse.json({
      items: items.map((item) => ({
        ...item,
        settlementDisposition: marks.get(item.id) || "",
        temimaWeekClosed: closedWeeks.has(item.id),
        temimaShippingFee: temimaShippingFeeAmount(Boolean(largeById.get(item.id)), shippingCounts.get(item.id) || 1),
      })),
      frozenDays: [...frozenDays],
      total: items.length,
      hasMore: false,
      nextCursor: null,
    });
  }
  const pageRaw = Number(url.searchParams.get("page") || "1");
  const canPrintAll = viewer.isAdmin || (viewer.isSupervisor && !viewer.isCourierSupervisor);
  const agentRaw = Number(url.searchParams.get("agent") || "");
  const page = await listCsQueuePage({
    agentId: session.user.csAgentId,
    isSupervisor: viewer.isSupervisor || Boolean(session.user.csIsSupervisor),
    seeAll: viewer.isAccounting || isAccountingRole(session.user.csRole),
    homeConfirmOnly: Boolean(viewer.isHomeConfirmOnly),
    query: url.searchParams.get("q") || "",
    dateFrom: url.searchParams.get("from") || "",
    dateTo: url.searchParams.get("to") || "",
    dateBasis: url.searchParams.get("basis") || "",
    status: url.searchParams.get("status") || "",
    shipping: url.searchParams.get("shipping") || "",
    agentFilterId: Number.isInteger(agentRaw) && agentRaw > 0 ? agentRaw : null,
    payment: url.searchParams.get("payment") || "",
    followUp: url.searchParams.get("follow") || "",
    tracking: url.searchParams.get("tracking") || "",
    waybill: url.searchParams.get("waybill") || "",
    warehouse: url.searchParams.get("warehouse") || "",
    page: Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1,
    limit: CS_QUEUE_PAGE_SIZE,
    all: canPrintAll && url.searchParams.get("all") === "1",
  });

  const ids = page.items.map((item) => item.id);
  const [marks, closedWeeks, largeById] = await Promise.all([
    openSettlementMarks(ids),
    closedTemimaWeekIds(ids),
    temimaCollectIsLargeByConfirmation(ids),
  ]);
  const shippingCounts = await temimaShippingCounts([...largeById.keys()]);
  return NextResponse.json({
    ...page,
    items: page.items.map((item) => ({
      ...item,
      settlementDisposition: marks.get(item.id) || "",
      temimaWeekClosed: closedWeeks.has(item.id),
      temimaShippingFee:
        item.shippingCompany === "sayed_temima"
          ? temimaShippingFeeAmount(Boolean(largeById.get(item.id)), shippingCounts.get(item.id) || 1)
          : null,
    })),
  });
}
