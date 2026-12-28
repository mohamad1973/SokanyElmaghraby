import { redirect, unstable_rethrow } from "next/navigation";

import { restampTodayAssignmentsOnce } from "@/lib/cs/assignments";
import { canAccessTemimaLedgerAccounts, ensureCsTables, ensureDefaultCsAgent, isAccountingRole, isShippingRole, listActiveCsAgents } from "@/lib/cs/agents";
import { listCsQueuePage, resolveCsViewer } from "@/lib/cs/confirmations";
import { cairoTodayYmd, cairoYesterdayYmd } from "@/lib/cs/order-window";
import { listCourierAgents } from "@/lib/cs/courier-dispatch";
import { isConnectivityOutage, outageUserMessage } from "@/lib/cs/outage-message";
import { listTemimaCutoffs, listTemimaSheetLockers } from "@/lib/cs/temima-cutoff";
import { canLockTemimaCutoff } from "@/lib/cs/temima-sheet";
import { listTemimaFrozenDays } from "@/lib/cs/temima-sheet-freeze";
import { listTemimaSheetEdits, listUnifiedSayedSheet } from "@/lib/cs/temima-sheet-edits";
import { temimaShippingDetails } from "@/lib/cs/temima-shipping-details";
import { closedTemimaWeekIds, openSettlementMarks } from "@/lib/cs/temima-settlement";
import { requireCsSession } from "@/lib/session-guards";

import { CsQueueClient } from "./cs-queue-client";

function CsDbUnavailable({ message }: { message: string }) {
  return (
    <main dir="rtl" className="mx-auto flex min-h-[50vh] max-w-lg flex-col items-center justify-center px-4 text-center">
      <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-[#14213D]/15">
        <p className="text-lg font-extrabold text-[#14213D]">قاعدة البيانات غير متاحة</p>
        <p className="mt-2 text-sm font-bold text-[#14213D]/80">{message}</p>
        <a
          href="/cs"
          className="mt-4 inline-block rounded-xl bg-[#14213D] px-4 py-2.5 text-sm font-extrabold text-white"
        >
          إعادة المحاولة
        </a>
      </div>
    </main>
  );
}

export default async function CsHomePage({
  searchParams,
}: {
  searchParams?: Promise<{ late?: string }>;
}) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) redirect("/cs/login");

  try {
    await ensureCsTables();
    await ensureDefaultCsAgent();
    await restampTodayAssignmentsOnce();

    const viewer = await resolveCsViewer(session.user.csAgentId);
    if (!viewer.canSeeOrders && viewer.isCourier && !viewer.isCourierSupervisor) {
      redirect("/cs/couriers");
    }
    if (!viewer.canSeeOrders && viewer.isMonaCourier) {
      redirect("/cs/mona");
    }
    if (!viewer.canSeeOrders && (viewer.isTransfers || session.user.csIsTransfers)) {
      redirect("/cs/transfers");
    }
    if (!viewer.canSeeOrders && (viewer.isShipping || isShippingRole(session.user.csRole))) {
      redirect("/cs/daily-report");
    }
    if (!viewer.canSeeOrders && viewer.isScStaff && !viewer.isScManager && !viewer.isAdmin) {
      redirect("/cs/centers/desk");
    }
    if (!viewer.canSeeOrders && (viewer.isScManager || viewer.canAccessScCenters)) {
      redirect("/cs/centers");
    }
    if (!viewer.canSeeOrders && (viewer.isMaintenance || viewer.isMaintenanceTech)) {
      redirect("/cs/maintenance");
    }
    if (!viewer.canSeeOrders && viewer.isStaffOnly) {
      const { getJobProfile, isJobProfileComplete } = await import("@/lib/cs/job-profile");
      const profile = await getJobProfile(session.user.csAgentId);
      redirect(isJobProfileComplete(profile) ? "/cs/daily-report" : "/cs/my-tasks");
    }

    const isCourierSupervisor = viewer.isCourierSupervisor;
    const isSupervisor = viewer.isSupervisor || Boolean(session.user.csIsSupervisor);
    const isAccounting = viewer.isAccounting || isAccountingRole(session.user.csRole);

    let initialHasMore = false;
    let initialTotal = 0;
    let initialItems;
    let temimaSheetEdits: Awaited<ReturnType<typeof listTemimaSheetEdits>> = [];
    if (isCourierSupervisor) {
      const today = cairoTodayYmd();
      const sheet = await listUnifiedSayedSheet(today, today);
      const sheetIds = sheet.map((item) => item.id);
      const [marks, closedWeeks, shipping] = await Promise.all([
        openSettlementMarks(sheetIds),
        closedTemimaWeekIds(sheetIds),
        temimaShippingDetails(sheetIds),
      ]);
      initialItems = sheet.map((item) => ({
        ...item,
        settlementDisposition: (marks.get(item.id) || "") as "" | "collect" | "return" | "postpone",
        temimaWeekClosed: closedWeeks.has(item.id),
        ...shipping.get(item.id),
      }));
      temimaSheetEdits = await listTemimaSheetEdits();
    } else {
      const queue = await listCsQueuePage({
        agentId: session.user.csAgentId,
        isSupervisor,
        seeAll: isAccounting,
        homeConfirmOnly: Boolean(viewer.isHomeConfirmOnly),
        dateFrom: cairoYesterdayYmd(),
        dateTo: cairoTodayYmd(),
        limit: 200,
      });
      const queueIds = queue.items.map((item) => item.id);
      const shippingIds =
        viewer.isAdmin || isSupervisor || isAccounting
          ? queue.items.filter((item) => item.shippingCompany === "sayed_temima").map((item) => item.id)
          : [];
      const [marks, closedWeeks, shipping] = await Promise.all([
        openSettlementMarks(queueIds),
        closedTemimaWeekIds(queueIds),
        temimaShippingDetails(shippingIds),
      ]);
      initialItems = queue.items.map((item) => ({
        ...item,
        settlementDisposition: (marks.get(item.id) || "") as "" | "collect" | "return" | "postpone",
        temimaWeekClosed: closedWeeks.has(item.id),
        ...shipping.get(item.id),
      }));
      temimaSheetEdits = isSupervisor ? await listTemimaSheetEdits() : [];
      initialHasMore = queue.hasMore;
      initialTotal = queue.total;
    }
    const agents = isSupervisor
      ? (await listActiveCsAgents()).map((a) => ({ id: a.id, name: a.name }))
      : [];
    const couriers = isCourierSupervisor ? await listCourierAgents() : [];
    const today = cairoTodayYmd();
    const [temimaCutoffs, frozenTemimaDays, temimaSheetLockers] = await Promise.all([
      isCourierSupervisor || isSupervisor ? listTemimaCutoffs() : Promise.resolve([]),
      isCourierSupervisor || isSupervisor ? listTemimaFrozenDays("2024-01-01", today) : Promise.resolve(new Set<string>()),
      viewer.isAdmin ? listTemimaSheetLockers() : Promise.resolve([]),
    ]);

    const query = (await searchParams) || {};
    const initialSheetTab = query.late === "1" ? ("late" as const) : ("sheet" as const);

    return (
      <CsQueueClient
        initialItems={initialItems}
        isSupervisor={isSupervisor}
        isHomeConfirmOnly={Boolean(viewer.isHomeConfirmOnly)}
        isAccounting={isAccounting}
        agents={agents}
        couriers={couriers}
        isCourierSupervisor={isCourierSupervisor}
        showOfficialMarks={isCourierSupervisor || viewer.isAdmin || isAccounting}
        canPressOfficial={isCourierSupervisor || viewer.isAdmin}
        canEditClosedWeek={viewer.isAdmin}
        canEditTemimaShipping={Boolean(viewer.isAdmin)}
        canViewTemimaShipping={canAccessTemimaLedgerAccounts({
          isAdmin: viewer.isAdmin,
          isSupervisor: viewer.isSupervisor,
          isAccounting: viewer.isAccounting,
          csIsSupervisor: session.user.csIsSupervisor,
        })}
        canOpenOrders={!isCourierSupervisor || viewer.isAdmin}
        canSetTemimaCutoff={canLockTemimaCutoff({
          isAdmin: viewer.isAdmin,
          username: viewer.agent?.username,
        })}
        canPrintQueue={isSupervisor && !isCourierSupervisor}
        canReprintWarehouseSheet={viewer.isAdmin || (isSupervisor && !isCourierSupervisor)}
        canEditInvoice={viewer.isAdmin || isSupervisor || isAccounting}
        canHandToCarrier={viewer.isAdmin || (isSupervisor && !isCourierSupervisor)}
        canReopenTemimaSheet={viewer.isAdmin}
        frozenTemimaDays={[...frozenTemimaDays]}
        temimaCutoffs={temimaCutoffs}
        temimaSheetLockers={temimaSheetLockers}
        temimaSheetEdits={temimaSheetEdits}
        initialHasMore={initialHasMore}
        initialTotal={initialTotal}
        initialSheetTab={initialSheetTab}
      />
    );
  } catch (error) {
    unstable_rethrow(error);
    console.error("[cs] home page failed:", error);
    if (isConnectivityOutage(error)) {
      return <CsDbUnavailable message={outageUserMessage(error)} />;
    }
    throw error;
  }
}
