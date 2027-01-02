import { redirect } from "next/navigation";

import { canAccessTemimaLedgerAccounts, ensureCsTables, normalizeCsUsername } from "@/lib/cs/agents";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { monaCourierBucketFromName } from "@/lib/cs/mona-courier";
import { canPickOrderShippingCompany } from "@/lib/cs/order-shipping-access";
import { requireCsSession } from "@/lib/session-guards";

import { TemimaAccountsTabs } from "../temima-accounts-tabs";
import { TemimaShippingClient } from "../temima-shipping-client";

export default async function TemimaShippingValuePage() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) redirect("/cs/login");
  await ensureCsTables();
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const username = normalizeCsUsername(
    String(viewer.agent?.username || viewer.agent?.email?.split("@")[0] || ""),
  );
  const canPickCompany = canPickOrderShippingCompany({
    isAdmin: viewer.isAdmin,
    username,
  });
  const canLedger = canAccessTemimaLedgerAccounts({
    isAdmin: viewer.isAdmin,
    isSupervisor: viewer.isSupervisor,
    isAccounting: viewer.isAccounting,
    csIsSupervisor: session.user.csIsSupervisor,
  });
  const isEid =
    Boolean(viewer.isMonaCourier) && monaCourierBucketFromName(String(viewer.agent?.name || "")) === "eid";
  if (!canLedger && !isEid && !canPickCompany) redirect("/cs");

  return (
    <div className="space-y-0">
      <TemimaAccountsTabs active="shipping" showBalance={canLedger} />
      <TemimaShippingClient
        canMark={Boolean(viewer.isAdmin) || isEid || canPickCompany}
        canPickCompany={canPickCompany}
      />
    </div>
  );
}
