import { NextResponse } from "next/server";

import { dismissNotification } from "@/lib/cs/notification-dismiss";
import { requireCsSession } from "@/lib/session-guards";

export async function POST(request: Request) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    kind?: string;
    refKey?: string;
  } | null;

  const result = await dismissNotification({
    agentId: session.user.csAgentId,
    kind: String(body?.kind || ""),
    refKey: String(body?.refKey || ""),
  });

  if (!result.ok) {
    return NextResponse.json({ message: result.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
