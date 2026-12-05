import { NextResponse } from "next/server";

import { resolveBulkWaybillPrint } from "@/lib/cs/bulk-waybill-print";
import { isHomeConfirmOnlyAgent } from "@/lib/cs/home-confirm";
import { requireCsSession } from "@/lib/session-guards";

export async function POST(request: Request) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  if (await isHomeConfirmOnlyAgent(session.user.csAgentId)) {
    return NextResponse.json({ message: "غير مصرح لتأكيدات المنزل." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as { confirmationIds?: unknown } | null;
  const confirmationIds = Array.isArray(body?.confirmationIds)
    ? body!.confirmationIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)
    : [];
  if (!confirmationIds.length) {
    return NextResponse.json({ message: "اختَر أوردر واحد على الأقل." }, { status: 400 });
  }

  const resolved = await resolveBulkWaybillPrint(confirmationIds);
  return NextResponse.json({ ok: true, ...resolved });
}
