import { NextResponse } from "next/server";

import {
  assignCourierOrder,
  loadCourierDispatch,
  markCourierOutcome,
  saveCourierAreas,
  saveCourierCashDay,
  unassignCourierOrder,
} from "@/lib/cs/courier-dispatch";
import { applyPartialDelivery, listPartialDeliveryLines } from "@/lib/cs/partial-delivery";
import { applySupervisorOrderResult, clearSupervisorOrderResult } from "@/lib/cs/temima-settlement";
import { ensureCsTables } from "@/lib/cs/agents";
import { temimaShippingDetails } from "@/lib/cs/temima-shipping-details";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { requireCsSession } from "@/lib/session-guards";

async function viewerOrNull() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) return null;
  await ensureCsTables();
  const viewer = await resolveCsViewer(session.user.csAgentId);
  if (!viewer.isCourierSupervisor && !viewer.isCourier && !viewer.isAdmin) return null;
  return { session, viewer };
}

export async function GET(request: Request) {
  const access = await viewerOrNull();
  if (!access) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  const url = new URL(request.url);
  const day = url.searchParams.get("day") || "";
  const courierId = Number(url.searchParams.get("courierId") || "");
  if (courierId && access.viewer.isAdmin) {
    const data = await loadCourierDispatch(courierId, "courier", day);
    return NextResponse.json(data);
  }
  const mode = access.viewer.isCourierSupervisor || access.viewer.isAdmin ? "supervisor" : "courier";
  const data = await loadCourierDispatch(access.session.user.csAgentId!, mode, day);
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const access = await viewerOrNull();
  if (!access) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as {
    action?: string;
    confirmationId?: number;
    orderNumber?: string;
    courierId?: number;
    areas?: string[];
    outcome?: string;
    reason?: string;
    amount?: number;
    marks?: Array<{ index: number; outcome: "delivered" | "refused" }>;
  } | null;
  if (!body?.action) return NextResponse.json({ message: "طلب ناقص." }, { status: 400 });

  if (body.action === "partial-lines") {
    const confirmationId = Number(body.confirmationId);
    if (!confirmationId) return NextResponse.json({ message: "الأوردر ناقص." }, { status: 400 });
    const listed = await listPartialDeliveryLines(confirmationId);
    return NextResponse.json(listed.ok ? listed : { message: listed.message }, { status: listed.ok ? 200 : 400 });
  }

  if (body.action === "partial-delivery") {
    const confirmationId = Number(body.confirmationId);
    if (!confirmationId) return NextResponse.json({ message: "الأوردر ناقص." }, { status: 400 });
    const isFieldCourier = Boolean(access.viewer.isCourier) && !access.viewer.isCourierSupervisor && !access.viewer.isAdmin;
    const channel = isFieldCourier ? "temima_courier" : "temima";
    const courierId = isFieldCourier
      ? access.session.user.csAgentId!
      : access.viewer.isAdmin && body.courierId
        ? Number(body.courierId)
        : access.session.user.csAgentId!;
    const saved = await applyPartialDelivery({
      confirmationId,
      agentId: access.session.user.csAgentId!,
      marks: Array.isArray(body.marks) ? body.marks : [],
      channel,
      courierId,
      reason: body.reason,
    });
    return NextResponse.json(saved.ok ? saved : { message: saved.message }, { status: saved.ok ? 200 : 400 });
  }

  if (body.action === "deliver") {
    const confirmationId = Number(body.confirmationId);
    if (!confirmationId) return NextResponse.json({ message: "الأوردر ناقص." }, { status: 400 });
    const outcome = body.outcome === "refused" || body.outcome === "postponed" ? body.outcome : "delivered";
    const courierId = access.viewer.isAdmin && body.courierId ? Number(body.courierId) : access.viewer.isCourier ? access.session.user.csAgentId : 0;
    if (!courierId) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
    const result = await markCourierOutcome(confirmationId, courierId, outcome, body.reason);
    return NextResponse.json(result.ok ? result : { message: result.message }, { status: result.ok ? 200 : 400 });
  }

  if (!access.viewer.isCourierSupervisor && !access.viewer.isAdmin) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  }

  if (body.action === "assign") {
    const courierId = Number(body.courierId);
    if (!courierId) return NextResponse.json({ message: "اختار المندوب." }, { status: 400 });
    const result = await assignCourierOrder({
      confirmationId: body.confirmationId ? Number(body.confirmationId) : undefined,
      orderNumber: body.orderNumber,
      courierId,
    });
    return NextResponse.json(result.ok ? result : { message: result.message }, { status: result.ok ? 200 : 400 });
  }

  if (body.action === "unassign") {
    const confirmationId = Number(body.confirmationId);
    if (!confirmationId) return NextResponse.json({ message: "الأوردر ناقص." }, { status: 400 });
    const result = await unassignCourierOrder(confirmationId);
    return NextResponse.json(result.ok ? result : { message: result.message }, { status: result.ok ? 200 : 400 });
  }

  if (body.action === "clear") {
    const confirmationId = Number(body.confirmationId);
    if (!confirmationId) return NextResponse.json({ message: "الأوردر ناقص." }, { status: 400 });
    const cleared = await clearSupervisorOrderResult(confirmationId);
    return NextResponse.json(cleared.ok ? cleared : { message: cleared.message }, { status: cleared.ok ? 200 : 400 });
  }

  if (body.action === "disposition" || body.action === "result") {
    const confirmationId = Number(body.confirmationId);
    const result =
      body.outcome === "delivered"
        ? "delivered"
        : body.outcome === "postponed"
          ? "postponed"
          : body.outcome === "returned" || body.outcome === "refused"
            ? "returned"
            : "";
    if (!confirmationId || !result) {
      return NextResponse.json({ message: "الطلب ناقص." }, { status: 400 });
    }
    const marked = await applySupervisorOrderResult({
      confirmationId,
      result,
      agentId: access.session.user.csAgentId!,
      allowClosed: access.viewer.isAdmin || access.viewer.isCourierSupervisor,
    });
    if (marked.ok) {
      try {
        const shipping = (await temimaShippingDetails([confirmationId])).get(confirmationId);
        return NextResponse.json({ ...marked, shipping });
      } catch (error) {
        console.warn("[cs] shipping details after marking:", error);
      }
    }
    return NextResponse.json(marked.ok ? marked : { message: marked.message }, { status: marked.ok ? 200 : 400 });
  }

  if (body.action === "collect") {
    const courierId = Number(body.courierId);
    if (!courierId) return NextResponse.json({ message: "اختار المندوب." }, { status: 400 });
    const result = await saveCourierCashDay(courierId, Number(body.amount));
    return NextResponse.json(result.ok ? result : { message: result.message }, { status: result.ok ? 200 : 400 });
  }

  if (body.action === "areas") {
    const courierId = Number(body.courierId);
    if (!courierId) return NextResponse.json({ message: "المندوب ناقص." }, { status: 400 });
    const result = await saveCourierAreas(courierId, Array.isArray(body.areas) ? body.areas : []);
    return NextResponse.json(result.ok ? result : { message: result.message }, { status: result.ok ? 200 : 400 });
  }

  return NextResponse.json({ message: "طلب غير معروف." }, { status: 400 });
}
