import { redirect } from "next/navigation";

import { canAccessTemimaLedgerAccounts, ensureCsTables } from "@/lib/cs/agents";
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
  if (
    !canAccessTemimaLedgerAccounts({
      isAdmin: viewer.isAdmin,
      isSupervisor: viewer.isSupervisor,
      isAccounting: viewer.isAccounting,
      csIsSupervisor: session.user.csIsSupervisor,
    })
  ) {
    redirect("/cs");
  }

  return (
    <div>
      <TemimaAccountsTabs active="balance" showBalance />
      <TemimaBalanceShell />
    </div>
  );
}
