import { NextResponse } from "next/server";

import { isShippingRole } from "@/lib/cs/agents";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { loadTemimaBalanceMonth } from "@/lib/cs/temima-balance-month";
import { requireCsSession } from "@/lib/session-guards";

export const maxDuration = 120;

async function allowed() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) return false;
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const shipping =
    viewer.isAdmin || viewer.isShipping || isShippingRole(viewer.role) || isShippingRole(session.user.csRole);
  const accounting = Boolean(viewer.isAdmin || viewer.isAccounting || viewer.isSupervisor);
  const follow = viewer.isSupervisor || viewer.isAdmin || Boolean(session.user.csIsSupervisor);
  return shipping || follow || accounting;
}

export async function GET(request: Request) {
  if (!(await allowed())) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  const url = new URL(request.url);
  const loaded = await loadTemimaBalanceMonth(url.searchParams.get("month") || undefined);
  if (!loaded.ok) return NextResponse.json({ message: loaded.message }, { status: 400 });
  return NextResponse.json(loaded);
}
