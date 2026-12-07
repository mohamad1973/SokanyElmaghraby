import { redirect } from "next/navigation";

import { ensureCsTables, isShippingRole } from "@/lib/cs/agents";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { monaCourierBucketFromName } from "@/lib/cs/mona-courier";
import { requireCsSession } from "@/lib/session-guards";

import { TemimaAccountsTabs } from "../temima-accounts-tabs";
import { TemimaShippingClient } from "../temima-shipping-client";

export default async function TemimaShippingValuePage() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) redirect("/cs/login");
  await ensureCsTables();
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const shipping =
    viewer.isAdmin || viewer.isShipping || isShippingRole(viewer.role) || isShippingRole(session.user.csRole);
  const follow = viewer.isSupervisor || viewer.isAdmin || Boolean(session.user.csIsSupervisor);
  const isEid =
    Boolean(viewer.isMonaCourier) && monaCourierBucketFromName(String(viewer.agent?.name || "")) === "eid";
  if (!shipping && !follow && !isEid) redirect("/cs");

  return (
    <div className="space-y-0">
      <TemimaAccountsTabs active="shipping" showBalance={shipping || follow} />
      <TemimaShippingClient canMark={isEid} />
    </div>
  );
}
