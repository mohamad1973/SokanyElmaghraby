import { redirect } from "next/navigation";

import { ensureCsTables, isShippingRole } from "@/lib/cs/agents";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { ensureTemimaBalanceTables } from "@/lib/cs/temima-balance";
import { requireCsSession } from "@/lib/session-guards";

import { TemimaAccountsTabs } from "../temima-accounts-tabs";
import { TemimaBalanceShell } from "../temima-balance-shell";

export default async function TemimaBalancePage() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) redirect("/cs/login");
  await ensureCsTables();
  await ensureTemimaBalanceTables();
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const shipping =
    viewer.isAdmin || viewer.isShipping || isShippingRole(viewer.role) || isShippingRole(session.user.csRole);
  const accounting = Boolean(viewer.isAdmin || viewer.isAccounting || viewer.isSupervisor);
  const follow = viewer.isSupervisor || viewer.isAdmin || Boolean(session.user.csIsSupervisor);
  if (!shipping && !follow && !accounting) redirect("/cs");

  return (
    <div>
      <TemimaAccountsTabs active="balance" showBalance />
      <TemimaBalanceShell />
    </div>
  );
}
