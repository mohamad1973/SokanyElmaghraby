import { NextResponse } from "next/server";

import { resolveCsViewer } from "@/lib/cs/confirmations";
import { ensureTaskMatrixTables } from "@/lib/cs/task-catalog";
import { ensureStaffPerformanceTables, listStaffDutiesBoard } from "@/lib/cs/staff-performance";
import { requireCsSession } from "@/lib/session-guards";

export async function GET() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const can = viewer.isAdmin || viewer.isSupervisor || Boolean(session.user.csIsAdmin);
  if (!can) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });

  await ensureTaskMatrixTables();
  await ensureStaffPerformanceTables();
  const rows = await listStaffDutiesBoard();
  return NextResponse.json({ ok: true, rows });
}
