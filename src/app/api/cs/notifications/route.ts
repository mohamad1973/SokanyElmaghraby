import { NextResponse } from "next/server";

import {
  listOpenAdminNotifications,
  type MaintenanceReceivedCountNotificationBody,
} from "@/lib/admin-notifications";
import { isTransfersRole } from "@/lib/cs/agents";
import { listPendingDepositApprovals } from "@/lib/cs/deposit-approvals";
import {
  listPendingDiscountApprovals,
  listUnseenDiscountDecisionsForAgent,
} from "@/lib/cs/discount-approvals";
import { listPendingOrderItemAdds } from "@/lib/cs/order-item-adds";
import {
  listCustomerReturnWaybillNotices,
  listPendingMaintenanceForTech,
} from "@/lib/cs/maintenance-notices";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import {
  isDismissed,
  listDismissedKeys,
  scInboxDismissKind,
} from "@/lib/cs/notification-dismiss";
import { cairoTodayYmd } from "@/lib/cs/order-window";
import { getDutyBriefingForAgent } from "@/lib/cs/staff-performance";
import { listScManagerInbox } from "@/lib/cs/sc-intake";
import { requireCsSession } from "@/lib/session-guards";

async function resolveDutyBriefing(agentId: number, dismissed: Set<string>) {
  const today = cairoTodayYmd();
  if (isDismissed(dismissed, "duty_briefing", today)) return null;
  return getDutyBriefingForAgent(agentId, today);
}

export async function GET() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }

  const agentId = session.user.csAgentId;
  const viewer = await resolveCsViewer(agentId);
  const isCsAdmin =
    Boolean(session.user.csIsAdmin) || viewer.role === "admin" || session.user.csRole === "admin";
  const transfersOnly = isTransfersRole(viewer.role) || Boolean(session.user.csIsTransfers);
  const emptyStock = [] as const;
  const emptyTotals = {
    handedToCarrier: 0,
    confirmDelivery: 0,
    followUpDue: 0,
    depositDecisions: 0,
    discountDecisions: 0,
    pendingDeposits: 0,
    customerReturnWaybills: 0,
    pendingMaintenance: 0,
    pendingMaintenanceReceived: 0,
    scInbox: 0,
    stockAlerts: 0,
    dutyBriefing: 0,
    all: 0,
  };

  const dismissed = await listDismissedKeys(agentId);
  const dutyBriefing = await resolveDutyBriefing(agentId, dismissed);
  const dutyCount = dutyBriefing ? 1 : 0;

  // CS desk agents (خدمة العملاء): lightweight discount decisions + daily duty briefing.
  const isOpsRole = isCsAdmin || viewer.isShipping || viewer.isMaintenanceTech || viewer.isScManager;
  if (!isOpsRole && !transfersOnly) {
    const discountDecisions = await listUnseenDiscountDecisionsForAgent({
      agentId,
      isSupervisor: viewer.isSupervisor,
    });
    return NextResponse.json({
      handedToCarrier: [],
      confirmDelivery: [],
      followUpDue: [],
      depositDecisions: [],
      discountDecisions,
      pendingDeposits: [],
      customerReturnWaybills: [],
      pendingMaintenance: [],
      scInbox: [],
      stockAlerts: emptyStock,
      dutyBriefing,
      totals: {
        ...emptyTotals,
        discountDecisions: discountDecisions.length,
        dutyBriefing: dutyCount,
        all: discountDecisions.length + dutyCount,
      },
    });
  }

  let scInbox =
    viewer.isScManager || viewer.isAdmin
      ? (await listScManagerInbox()).map((item) => ({
          id: item.id,
          kind: item.kind,
          customerName: item.customerName,
          customerPhone: item.customerPhone,
          productName: item.productName,
          centerName: item.centerName,
          statusLabel: item.statusLabel,
        }))
      : [];

  // Reception intake belongs in the report, not the bell; keep return/exchange pending.
  scInbox = scInbox.filter((item) => item.kind !== "intake");

  scInbox = scInbox.filter(
    (item) => !isDismissed(dismissed, scInboxDismissKind(item.kind), String(item.id)),
  );

  // CS store admin: pending deposit/discount approvals + item adds (no agent follow-ups)
  if (isCsAdmin) {
    const [pendingDepositsRaw, pendingDiscountsRaw, pendingItemAddsRaw, openAdminNotifs] =
      await Promise.all([
        listPendingDepositApprovals(),
        listPendingDiscountApprovals(),
        listPendingOrderItemAdds(),
        listOpenAdminNotifications({ limit: 50 }),
      ]);
    const pendingDeposits = pendingDepositsRaw.filter(
      (row) => !isDismissed(dismissed, "deposit", String(row.id)),
    );
    const pendingDiscounts = pendingDiscountsRaw.filter(
      (row) => !isDismissed(dismissed, "discount", String(row.id)),
    );
    const pendingItemAdds = pendingItemAddsRaw.filter(
      (row) => !isDismissed(dismissed, "item_add", String(row.id)),
    );
    const pendingMaintenanceReceived = openAdminNotifs
      .filter((row) => row.type === "maintenance_received_count")
      .filter((row) => !isDismissed(dismissed, "maintenance_received", String(row.id)))
      .map((row) => {
        const body = (row.body || {}) as Partial<MaintenanceReceivedCountNotificationBody>;
        return {
          id: row.id,
          title: row.title,
          day: String(body.day || ""),
          actualCount: Number(body.actualCount) || 0,
          systemCount:
            body.systemCount == null || !Number.isFinite(Number(body.systemCount))
              ? null
              : Number(body.systemCount),
          agentId: Number(body.agentId) || 0,
          agentName: body.agentName ? String(body.agentName) : null,
          createdAt: row.createdAt,
        };
      });
    return NextResponse.json({
      handedToCarrier: [],
      confirmDelivery: [],
      followUpDue: [],
      depositDecisions: [],
      pendingDeposits,
      pendingDiscounts,
      pendingItemAdds,
      pendingMaintenanceReceived,
      scInbox,
      stockAlerts: emptyStock,
      dutyBriefing,
      totals: {
        ...emptyTotals,
        pendingDeposits: pendingDeposits.length,
        pendingDiscounts: pendingDiscounts.length,
        pendingItemAdds: pendingItemAdds.length,
        pendingMaintenanceReceived: pendingMaintenanceReceived.length,
        scInbox: scInbox.length,
        dutyBriefing: dutyCount,
        all:
          pendingDeposits.length +
          pendingDiscounts.length +
          pendingItemAdds.length +
          pendingMaintenanceReceived.length +
          scInbox.length +
          dutyCount,
      },
    });
  }

  if (transfersOnly) {
    return NextResponse.json({
      handedToCarrier: [],
      confirmDelivery: [],
      followUpDue: [],
      depositDecisions: [],
      pendingDeposits: [],
      scInbox,
      stockAlerts: emptyStock,
      dutyBriefing,
      totals: {
        ...emptyTotals,
        scInbox: scInbox.length,
        dutyBriefing: dutyCount,
        all: scInbox.length + dutyCount,
      },
    });
  }

  // Shipping / maintenance / SC manager: operational notices only.
  const customerReturnWaybillsRaw = viewer.isShipping ? await listCustomerReturnWaybillNotices() : [];
  const pendingMaintenanceRaw = viewer.isMaintenanceTech ? await listPendingMaintenanceForTech() : [];
  const customerReturnWaybills = customerReturnWaybillsRaw.filter(
    (row) => !isDismissed(dismissed, "customer_return_waybill", String(row.trackingNumber)),
  );
  const pendingMaintenance = pendingMaintenanceRaw.filter(
    (row) =>
      !isDismissed(
        dismissed,
        "maintenance",
        `${row.trackingNumber}:${row.productId ?? "r"}`,
      ),
  );
  const operational =
    customerReturnWaybills.length + pendingMaintenance.length + scInbox.length + dutyCount;

  return NextResponse.json({
    handedToCarrier: [],
    confirmDelivery: [],
    followUpDue: [],
    depositDecisions: [],
    pendingDeposits: [],
    customerReturnWaybills,
    pendingMaintenance,
    scInbox,
    stockAlerts: emptyStock,
    dutyBriefing,
    totals: {
      ...emptyTotals,
      customerReturnWaybills: customerReturnWaybills.length,
      pendingMaintenance: pendingMaintenance.length,
      scInbox: scInbox.length,
      dutyBriefing: dutyCount,
      all: operational,
    },
  });
}
