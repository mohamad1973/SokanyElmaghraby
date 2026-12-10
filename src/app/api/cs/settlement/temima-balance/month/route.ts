import { NextResponse } from "next/server";

import { canAccessTemimaLedgerAccounts } from "@/lib/cs/agents";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { loadTemimaBalanceMonth } from "@/lib/cs/temima-balance-month";
import { requireCsSession } from "@/lib/session-guards";

export const maxDuration = 300;

async function allowed() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) return false;
  const viewer = await resolveCsViewer(session.user.csAgentId);
  return canAccessTemimaLedgerAccounts({
    isAdmin: viewer.isAdmin,
    isSupervisor: viewer.isSupervisor,
    isAccounting: viewer.isAccounting,
    csIsSupervisor: session.user.csIsSupervisor,
  });
}

export async function GET(request: Request) {
  if (!(await allowed())) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  const url = new URL(request.url);
  const loaded = await loadTemimaBalanceMonth(url.searchParams.get("month") || undefined);
  if (!loaded.ok) return NextResponse.json({ message: loaded.message }, { status: 400 });
  return NextResponse.json(loaded);
}
