import { NextResponse } from "next/server";

import { ensureCsTables } from "@/lib/cs/agents";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { listTemimaCutoffs, listTemimaSheetLockers, lockTemimaCutoff } from "@/lib/cs/temima-cutoff";
import { canLockTemimaCutoff } from "@/lib/cs/temima-sheet";
import { captureTemimaSheetFreeze } from "@/lib/cs/temima-sheet-edits";
import { hasTemimaFreezeDay } from "@/lib/cs/temima-sheet-freeze";
import { requireCsSession } from "@/lib/session-guards";

async function viewerOrNull() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) return null;
  await ensureCsTables();
  const viewer = await resolveCsViewer(session.user.csAgentId);
  if (!viewer.isSupervisor && !viewer.isAdmin) return null;
  if (viewer.isCourierSupervisor && !viewer.isAdmin && !viewer.isSupervisor) return null;
  return { ...viewer, agentId: session.user.csAgentId };
}

export async function GET() {
  const viewer = await viewerOrNull();
  if (!viewer) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  const cutoffs = await listTemimaCutoffs();
  if (!viewer.isAdmin) return NextResponse.json({ cutoffs });
  const lockers = await listTemimaSheetLockers();
  return NextResponse.json({ cutoffs, lockers });
}

export async function POST(request: Request) {
  const viewer = await viewerOrNull();
  if (!viewer) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  if (
    !canLockTemimaCutoff({
      isAdmin: viewer.isAdmin,
      username: viewer.agent?.username,
    })
  ) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as { now?: boolean; minutes?: number } | null;
  if (!body || (!body.now && !Number.isInteger(body.minutes))) {
    return NextResponse.json({ message: "الساعة غير صحيحة." }, { status: 400 });
  }
  const result = body.now
    ? await lockTemimaCutoff(undefined, viewer.isAdmin, viewer.agentId)
    : await lockTemimaCutoff(body.minutes, viewer.isAdmin, viewer.agentId);
  if (!result.ok) {
    return NextResponse.json({ message: result.message }, { status: 400 });
  }
  if (!result.frozen) await captureTemimaSheetFreeze(result.dayYmd);
  const frozen = await hasTemimaFreezeDay(result.dayYmd);
  if (!viewer.isAdmin) return NextResponse.json({ ...result, frozen });
  const lockers = await listTemimaSheetLockers();
  const locker = lockers.find((row) => row.dayYmd === result.dayYmd);
  return NextResponse.json({ ...result, frozen, lockedByUsername: locker?.username || "" });
}
