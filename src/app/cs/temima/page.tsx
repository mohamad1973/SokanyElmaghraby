import { redirect } from "next/navigation";

import { ensureCsTables, ensureDefaultCsAgent } from "@/lib/cs/agents";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { listCourierAgents } from "@/lib/cs/courier-dispatch";
import { cairoTodayYmd } from "@/lib/cs/order-window";
import { listTemimaCutoffs, listTemimaSheetLockers } from "@/lib/cs/temima-cutoff";
import { listTemimaFrozenDays } from "@/lib/cs/temima-sheet-freeze";
import { listTemimaSheetEdits, listUnifiedSayedSheet } from "@/lib/cs/temima-sheet-edits";
import { temimaShippingFeeAmount } from "@/lib/cs/temima-shipping-fee";
import { temimaShippingCounts } from "@/lib/cs/temima-shipping-multiplier";
import { closedTemimaWeekIds, openSettlementMarks, temimaCollectIsLargeByConfirmation } from "@/lib/cs/temima-settlement";
import { requireCsSession } from "@/lib/session-guards";

import { CsQueueClient } from "../cs-queue-client";

export default async function CsTemimaSheetPage() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) redirect("/cs/login");

  await ensureCsTables();
  await ensureDefaultCsAgent();

  const viewer = await resolveCsViewer(session.user.csAgentId);
  if (!viewer.isAdmin && !viewer.isSupervisor && !viewer.isCourierSupervisor) redirect("/cs");

  const today = cairoTodayYmd();
  const [sheet, temimaSheetEdits, couriers, temimaCutoffs, frozenTemimaDays, temimaSheetLockers] = await Promise.all([
    listUnifiedSayedSheet(today, today),
    listTemimaSheetEdits(),
    listCourierAgents(),
    listTemimaCutoffs(),
    listTemimaFrozenDays("2024-01-01", today),
    viewer.isAdmin ? listTemimaSheetLockers() : Promise.resolve([]),
  ]);
  const sheetIds = sheet.map((item) => item.id);
  const [marks, closedWeeks, largeById] = await Promise.all([
    openSettlementMarks(sheetIds),
    closedTemimaWeekIds(sheetIds),
    temimaCollectIsLargeByConfirmation(sheetIds),
  ]);
  const shippingCounts = await temimaShippingCounts([...largeById.keys()]);
  const items = sheet.map((item) => ({
    ...item,
    settlementDisposition: (marks.get(item.id) || "") as "" | "collect" | "return" | "postpone",
    temimaWeekClosed: closedWeeks.has(item.id),
    temimaShippingFee: temimaShippingFeeAmount(Boolean(largeById.get(item.id)), shippingCounts.get(item.id) || 1),
  }));

  return (
    <CsQueueClient
      initialItems={items}
      isSupervisor={false}
      isAccounting={false}
      agents={[]}
      couriers={couriers}
      isCourierSupervisor
      showOfficialMarks
      canPressOfficial={viewer.isCourierSupervisor || viewer.isAdmin}
      canEditClosedWeek={viewer.isAdmin}
      canOpenOrders={viewer.isAdmin}
      canEditTemimaSheet={viewer.isAdmin}
      canEditInvoice={viewer.isAdmin || viewer.isSupervisor}
      canPrintQueue={viewer.isAdmin || viewer.isSupervisor || viewer.isCourierSupervisor}
      canReopenTemimaSheet={viewer.isAdmin}
      frozenTemimaDays={[...frozenTemimaDays]}
      temimaCutoffs={temimaCutoffs}
      temimaSheetLockers={temimaSheetLockers}
      temimaSheetEdits={temimaSheetEdits}
    />
  );
}
