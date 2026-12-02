import { NextResponse } from "next/server";

import { isHomeConfirmOnlyAgent } from "@/lib/cs/home-confirm";
import { recordOrderActivity } from "@/lib/cs/order-activity";
import { createWaybillPackageDelivery } from "@/lib/cs/waybill-packages";
import { requireCsSession } from "@/lib/session-guards";

type Context = { params: Promise<{ id: string; index: string }> };

export async function POST(request: Request, context: Context) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  if (await isHomeConfirmOnlyAgent(session.user.csAgentId)) {
    return NextResponse.json({ message: "غير مصرح لتأكيدات المنزل." }, { status: 403 });
  }
  const { id, index } = await context.params;
  const confirmationId = Number(id);
  const packageIndex = Number(index);
  if (!Number.isInteger(confirmationId) || !Number.isInteger(packageIndex) || packageIndex < 1) {
    return NextResponse.json({ message: "معرف غير صالح." }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as { force?: boolean } | null;
  const force = Boolean(body?.force);
  const actorName = String(session.user.name || "").trim() || null;

  const result = await createWaybillPackageDelivery({
    confirmationId,
    packageIndex,
    force,
    actorName,
  });
  if (!result.ok) {
    return NextResponse.json({ message: result.message }, { status: 400 });
  }

  if (!("alreadyExists" in result && result.alreadyExists)) {
    try {
      await recordOrderActivity({
        confirmationId,
        actorAgentId: session.user.csAgentId,
        action: "shipping",
        detail: actorName
          ? `إنشاء بوليصة بوسطة · جزء ${packageIndex} · ${actorName}`
          : `إنشاء بوليصة بوسطة · جزء ${packageIndex}`,
        trackingNumber: "tracking" in result ? String(result.tracking || "") : null,
      });
    } catch (error) {
      console.error("[cs] package create activity failed", error);
    }
  }

  return NextResponse.json(result);
}
