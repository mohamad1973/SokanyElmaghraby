import { redirect } from "next/navigation";

import { canAccessTemimaLedgerAccounts, ensureCsTables, ensureDefaultCsAgent } from "@/lib/cs/agents";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { listCourierAgents } from "@/lib/cs/courier-dispatch";
import { cairoTodayYmd } from "@/lib/cs/order-window";
import { listTemimaCutoffs, listTemimaSheetLockers } from "@/lib/cs/temima-cutoff";
import { listTemimaFrozenDays } from "@/lib/cs/temima-sheet-freeze";
import { listTemimaSheetEdits, listUnifiedSayedSheet } from "@/lib/cs/temima-sheet-edits";
import { temimaShippingDetails } from "@/lib/cs/temima-shipping-details";
import { closedTemimaWeekIds, openSettlementMarks } from "@/lib/cs/temima-settlement";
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
  const [marks, closedWeeks, shipping] = await Promise.all([
    openSettlementMarks(sheetIds),
    closedTemimaWeekIds(sheetIds),
    temimaShippingDetails(sheetIds),
  ]);
  const items = sheet.map((item) => ({
    ...item,
    settlementDisposition: (marks.get(item.id) || "") as "" | "collect" | "return" | "postpone",
    temimaWeekClosed: closedWeeks.has(item.id),
    ...shipping.get(item.id),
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
      canEditTemimaShipping={Boolean(viewer.isAdmin)}
      canViewTemimaShipping={canAccessTemimaLedgerAccounts({
        isAdmin: viewer.isAdmin,
        isSupervisor: viewer.isSupervisor,
        isAccounting: viewer.isAccounting,
        csIsSupervisor: session.user.csIsSupervisor,
      })}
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
