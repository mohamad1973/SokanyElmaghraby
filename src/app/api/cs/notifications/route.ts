import { NextResponse } from "next/server";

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
import { getCsNotificationsForAgent } from "@/lib/cs/notifications";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { listScManagerInbox } from "@/lib/cs/sc-intake";
import { requireCsSession } from "@/lib/session-guards";

export async function GET() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }

  const viewer = await resolveCsViewer(session.user.csAgentId);
  const isSupervisor = viewer.isSupervisor || Boolean(session.user.csIsSupervisor);
  const isCsAdmin =
    Boolean(session.user.csIsAdmin) || viewer.role === "admin" || session.user.csRole === "admin";
  const transfersOnly = isTransfersRole(viewer.role) || Boolean(session.user.csIsTransfers);
  const scInbox =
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

  // Stock threshold is report-only — never surface in the CS notification bell.
  const emptyStock = [] as const;

  // CS store admin: pending deposit/discount approvals + item adds (no agent follow-ups)
  if (isCsAdmin) {
    const [pendingDeposits, pendingDiscounts, pendingItemAdds] = await Promise.all([
      listPendingDepositApprovals(),
      listPendingDiscountApprovals(),
      listPendingOrderItemAdds(),
    ]);
    return NextResponse.json({
      handedToCarrier: [],
      confirmDelivery: [],
      followUpDue: [],
      depositDecisions: [],
      discountDecisions: [],
      pendingDeposits,
      pendingDiscounts,
      pendingItemAdds,
      scInbox,
      stockAlerts: emptyStock,
      totals: {
        handedToCarrier: 0,
        confirmDelivery: 0,
        followUpDue: 0,
        depositDecisions: 0,
        discountDecisions: 0,
        pendingDeposits: pendingDeposits.length,
        pendingDiscounts: pendingDiscounts.length,
        pendingItemAdds: pendingItemAdds.length,
        scInbox: scInbox.length,
        stockAlerts: 0,
        all: pendingDeposits.length + pendingDiscounts.length + pendingItemAdds.length + scInbox.length,
      },
    });
  }

  if (transfersOnly) {
    return NextResponse.json({
      handedToCarrier: [],
      confirmDelivery: [],
      followUpDue: [],
      depositDecisions: [],
      discountDecisions: [],
      pendingDeposits: [],
      scInbox,
      stockAlerts: emptyStock,
      totals: {
        handedToCarrier: 0,
        confirmDelivery: 0,
        followUpDue: 0,
        depositDecisions: 0,
        discountDecisions: 0,
        pendingDeposits: 0,
        scInbox: scInbox.length,
        stockAlerts: 0,
        all: scInbox.length,
      },
    });
  }

  const [data, discountDecisions] = await Promise.all([
    getCsNotificationsForAgent({
      agentId: session.user.csAgentId,
      isSupervisor,
    }),
    listUnseenDiscountDecisionsForAgent({
      agentId: session.user.csAgentId,
      isSupervisor,
    }),
  ]);

  const customerReturnWaybills =
    viewer.isShipping || viewer.isAdmin ? await listCustomerReturnWaybillNotices() : [];
  const pendingMaintenance =
    viewer.isMaintenanceTech || viewer.isAdmin ? await listPendingMaintenanceForTech() : [];

  const extra =
    customerReturnWaybills.length +
    pendingMaintenance.length +
    scInbox.length +
    discountDecisions.length;

  return NextResponse.json({
    ...data,
    discountDecisions,
    pendingDeposits: [],
    customerReturnWaybills,
    pendingMaintenance,
    scInbox,
    stockAlerts: emptyStock,
    totals: {
      ...data.totals,
      discountDecisions: discountDecisions.length,
      pendingDeposits: 0,
      customerReturnWaybills: customerReturnWaybills.length,
      pendingMaintenance: pendingMaintenance.length,
      scInbox: scInbox.length,
      stockAlerts: 0,
      all: data.totals.all + extra,
    },
  });
}
