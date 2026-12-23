import { redirect } from "next/navigation";

import { ensureCsTables, ensureDefaultCsAgent, listActiveCsAgents } from "@/lib/cs/agents";
import { listCsConfirmationsForViewer, resolveCsViewer, serializeCsQueueItem } from "@/lib/cs/confirmations";
import { requireCsSession } from "@/lib/session-guards";

import { ReportsHub } from "./reports-hub";

export default async function CsReportsPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string; view?: string }>;
}) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) redirect("/cs/login");

  await ensureCsTables();
  await ensureDefaultCsAgent();
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const isSupervisor = viewer.isSupervisor || Boolean(session.user.csIsSupervisor);
  const isAdmin = viewer.isAdmin || Boolean(session.user.csIsAdmin);
  const isAccounting = Boolean(viewer.isAccounting);
  const isScManager = Boolean(viewer.isScManager) || isAdmin;
  const allowed = isSupervisor || isAdmin || isAccounting || isScManager;
  if (!allowed) redirect("/cs");

  const params = (await searchParams) || {};
  const requested = params.tab;
  const salesView = params.view === "summary" || params.view === "detail" ? params.view : "";
  let tab:
    | "catalog"
    | "overview"
    | "home-confirm"
    | "missing-invoice"
    | "cash-payouts"
    | "customer-returns"
    | "customer-sales"
    | "sc-intake"
    | "staff-duties"
    | "staff-performance" =
    requested === "overview"
      ? "overview"
      : requested === "home-confirm"
        ? "home-confirm"
        : requested === "staff-duties"
          ? "staff-duties"
          : requested === "staff-performance"
            ? "staff-performance"
            : requested === "missing-invoice"
              ? "missing-invoice"
              : requested === "cash-payouts"
                ? "cash-payouts"
                : requested === "customer-returns"
                  ? "customer-returns"
                  : requested === "customer-sales"
                    ? "customer-sales"
                    : requested === "sc-intake"
                      ? "sc-intake"
                      : "catalog";
  if (!(isSupervisor || isAdmin)) {
    const allowedTabs = new Set<string>(["catalog"]);
    if (isAccounting) {
      allowedTabs.add("missing-invoice");
      allowedTabs.add("cash-payouts");
      allowedTabs.add("customer-returns");
      allowedTabs.add("customer-sales");
    }
    if (isScManager) allowedTabs.add("sc-intake");
    if (!allowedTabs.has(tab)) {
      tab = "catalog";
    }
  }

  let overview = {
    total: 0,
    byStatus: [] as Array<{ status: string; count: number }>,
    byAgent: [] as Array<{ name: string; count: number; confirmed: number }>,
  };

  if ((isSupervisor || isAdmin) && tab === "overview") {
    const agents = await listActiveCsAgents();
    const rows = await listCsConfirmationsForViewer({
      agentId: session.user.csAgentId,
      isSupervisor: true,
    });
    const items = rows.map(serializeCsQueueItem);

    const byStatusMap: Record<string, number> = {};
    const byAgentMap: Record<string, { name: string; count: number; confirmed: number }> = {};

    for (const a of agents) {
      byAgentMap[String(a.id)] = { name: a.name, count: 0, confirmed: 0 };
    }

    for (const item of items) {
      byStatusMap[item.status] = (byStatusMap[item.status] || 0) + 1;
      const aid = item.assignedAgent?.id;
      if (aid != null) {
        const key = String(aid);
        if (!byAgentMap[key]) {
          byAgentMap[key] = { name: item.assignedAgent?.name || `#${aid}`, count: 0, confirmed: 0 };
        }
        byAgentMap[key].count += 1;
        if (item.status === "CONFIRMED") byAgentMap[key].confirmed += 1;
      }
    }

    overview = {
      total: items.length,
      byStatus: Object.entries(byStatusMap).map(([status, count]) => ({ status, count })),
      byAgent: Object.values(byAgentMap),
    };
  }

  return (
    <ReportsHub
      tab={tab}
      salesView={salesView}
      overview={overview}
      flags={{
        isSupervisor,
        isAdmin,
        isAccounting,
        isScManager,
        canSettlement: Boolean(viewer.isShipping || isSupervisor || isAdmin),
        canTransfers: Boolean(viewer.canAccessTransfers || viewer.isTransfers || isSupervisor || isAdmin),
        canMaintenanceHub: Boolean(
          viewer.canAccessMaintenanceHub || viewer.isMaintenance || viewer.isMaintenanceTech || viewer.isAccounting,
        ),
        canBosta: Boolean(isAdmin || (isSupervisor && !viewer.isCourierSupervisor)),
        canMonaAccounts: Boolean((isSupervisor || isAdmin) && !viewer.isCourierSupervisor),
        isMonaCourier: Boolean(viewer.isMonaCourier),
        isCourierSupervisor: Boolean(viewer.isCourierSupervisor),
        canSeeOrders: Boolean(viewer.canSeeOrders),
      }}
    />
  );
}
