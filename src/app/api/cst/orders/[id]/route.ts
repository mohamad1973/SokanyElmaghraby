import { NextResponse } from "next/server";

import { requireAdminSession } from "@/lib/session-guards";
import {
  getToolianoOrderById,
  TOOLIANO_ORDER_STATUSES,
  updateToolianoOrderStatus,
  type ToolianoOrderStatus,
} from "@/lib/tooliano-orders";

export const dynamic = "force-dynamic";

type RouteProps = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: RouteProps) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  const { id } = await params;
  const order = await getToolianoOrderById(id);
  if (!order) return NextResponse.json({ message: "الطلب غير موجود." }, { status: 404 });
  return NextResponse.json({ order });
}

export async function PATCH(request: Request, { params }: RouteProps) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { status?: string } | null;
  const status = String(body?.status || "").trim().toUpperCase();
  if (!(TOOLIANO_ORDER_STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ message: "حالة غير صالحة." }, { status: 400 });
  }
  const orderId = Number(String(id).replace(/^TL-/i, ""));
  if (!Number.isFinite(orderId) || orderId < 1) {
    return NextResponse.json({ message: "معرّف غير صالح." }, { status: 400 });
  }
  const updated = await updateToolianoOrderStatus(orderId, status as ToolianoOrderStatus);
  if (!updated.ok) return NextResponse.json({ message: updated.message }, { status: 400 });
  return NextResponse.json({ ok: true, order: updated.order });
}
