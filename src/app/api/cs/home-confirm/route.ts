import { NextResponse } from "next/server";

import { listHomeConfirmAgents, stampHomeConfirmRange } from "@/lib/cs/home-confirm";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { requireCsSession } from "@/lib/session-guards";

async function requireSupervisor() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) return null;
  const viewer = await resolveCsViewer(session.user.csAgentId);
  if (!viewer.isSupervisor && !session.user.csIsSupervisor) return null;
  return session;
}

export async function GET() {
  const session = await requireSupervisor();
  if (!session) return NextResponse.json({ message: "للمشرفة فقط." }, { status: 403 });
  const agents = await listHomeConfirmAgents();
  return NextResponse.json({
    ok: true,
    agents: agents.map((agent) => ({ agentId: agent.id, name: agent.name })),
  });
}

export async function POST(request: Request) {
  const session = await requireSupervisor();
  if (!session) return NextResponse.json({ message: "للمشرفة فقط." }, { status: 403 });

  let body: {
    mode?: "range" | "shifts";
    agentId?: number;
    from?: number;
    to?: number;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  if (body.mode === "shifts") {
    return NextResponse.json(
      { message: "توزيع الشيفت التلقائي اتوقف. استخدمي توزيع المدى فقط." },
      { status: 400 },
    );
  }

  if (body.mode !== "range") {
    return NextResponse.json({ message: "طلب ناقص — وزّعي بالمدى (من رقم إلى رقم)." }, { status: 400 });
  }

  const result = await stampHomeConfirmRange({
    agentId: Number(body.agentId),
    from: Number(body.from),
    to: Number(body.to),
  });
  if (!result.ok) return NextResponse.json({ message: result.message }, { status: 400 });
  return NextResponse.json({
    ok: true,
    stamped: result.stamped,
    warning: "warning" in result ? result.warning || "" : "",
  });
}
