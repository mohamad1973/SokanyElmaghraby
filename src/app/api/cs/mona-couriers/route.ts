import { NextResponse } from "next/server";

import { ensureCsTables } from "@/lib/cs/agents";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { assignMonaOrder, loadMonaDesk, markMonaLarge, markMonaOutcome, markMonaSupervisorResult, monaCourierBucketFromName, recordMonaRemit, saveMonaCourierAdjust, saveMonaDayAccount, unassignMonaOrder } from "@/lib/cs/mona-courier";
import { listTemimaShippingConfirmRows } from "@/lib/cs/temima-balance";
import { markTemimaLarge } from "@/lib/cs/temima-settlement";
import { applyPartialDelivery, listPartialDeliveryLines } from "@/lib/cs/partial-delivery";
import { requireCsSession } from "@/lib/session-guards";

async function accessOrNull() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) return null;
  await ensureCsTables();
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const supervisor = (viewer.isSupervisor || viewer.isAdmin) && !viewer.isCourierSupervisor;
  if (!supervisor && !viewer.isMonaCourier) return null;
  return { session, viewer, supervisor };
}

export async function GET(request: Request) {
  const access = await accessOrNull();
  if (!access) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  const url = new URL(request.url);
  const own = url.searchParams.get("scope") === "own" || !access.supervisor;
  const requested = Number(url.searchParams.get("courierId"));
  const focus = !own && Number.isInteger(requested) && requested > 0 ? requested : undefined;
  const dayParam = url.searchParams.get("day");
  const desk = await loadMonaDesk(own ? access.session.user.csAgentId! : focus, {
    filterByDay: own,
    dayYmd: dayParam,
  });
  const isEid =
    Boolean(access.viewer.isMonaCourier) &&
    monaCourierBucketFromName(String(access.viewer.agent?.name || "")) === "eid";
  const temimaShipping = isEid ? await listTemimaShippingConfirmRows() : null;
  return NextResponse.json({
    mode: access.supervisor ? "supervisor" : "courier",
    canEditMoney: Boolean(access.supervisor && access.viewer.isAdmin),
    isEidConfirm: isEid,
    temimaShippingOrders: temimaShipping?.ok ? temimaShipping.rows : [],
    ...desk,
  });
}

export async function POST(request: Request) {
  const access = await accessOrNull();
  if (!access) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as {
    action?: string;
    orderNumber?: string;
    courierId?: number;
    confirmationId?: number;
    outcome?: string;
    reason?: string;
    isLarge?: boolean;
    amount?: number;
    collected?: number | null;
    shipping?: number;
    remitted?: number | null;
    dayYmd?: string;
    marks?: Array<{ index: number; outcome: "delivered" | "refused" }>;
  } | null;
  if (!body?.action) return NextResponse.json({ message: "الطلب ناقص." }, { status: 400 });

  if (body.action === "partial-lines") {
    const confirmationId = Number(body.confirmationId);
    if (!confirmationId) return NextResponse.json({ message: "الأوردر ناقص." }, { status: 400 });
    const listed = await listPartialDeliveryLines(confirmationId);
    return NextResponse.json(listed.ok ? listed : { message: listed.message }, { status: listed.ok ? 200 : 400 });
  }

  if (body.action === "partial-delivery") {
    const confirmationId = Number(body.confirmationId);
    if (!confirmationId) return NextResponse.json({ message: "الأوردر ناقص." }, { status: 400 });
    const channel = access.viewer.isMonaCourier && !access.supervisor ? "mona_courier" : "mona";
    const saved = await applyPartialDelivery({
      confirmationId,
      agentId: access.session.user.csAgentId!,
      marks: Array.isArray(body.marks) ? body.marks : [],
      channel,
      courierId: access.viewer.isMonaCourier ? access.session.user.csAgentId! : body.courierId,
      reason: body.reason,
    });
    return NextResponse.json(saved.ok ? saved : { message: saved.message }, { status: saved.ok ? 200 : 400 });
  }

  if (body.action === "assign") {
    if (!access.supervisor) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
    const result = await assignMonaOrder(String(body.orderNumber || ""), Number(body.courierId));
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  if (body.action === "unassign") {
    if (!access.viewer.isAdmin) return NextResponse.json({ message: "الشيل من حساب الأدمن." }, { status: 403 });
    const result = await unassignMonaOrder(Number(body.confirmationId), Number(body.courierId));
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  if (body.action === "official") {
    if (!access.supervisor) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
    if (body.outcome === "postponed") {
      return NextResponse.json({ message: "مؤجل مش متاح." }, { status: 400 });
    }
    const result =
      body.outcome === "delivered" || body.outcome === "refused"
        ? body.outcome
        : body.outcome === "" || body.outcome === "clear"
          ? null
          : undefined;
    if (result === undefined) return NextResponse.json({ message: "النتيجة ناقصة." }, { status: 400 });
    const saved = await markMonaSupervisorResult(Number(body.confirmationId), result);
    return NextResponse.json(saved, { status: saved.ok ? 200 : 400 });
  }

  if (body.action === "large") {
    if (!access.supervisor) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
    const saved = await markMonaLarge(Number(body.confirmationId), Boolean(body.isLarge));
    return NextResponse.json(saved, { status: saved.ok ? 200 : 400 });
  }

  if (body.action === "temima-shipping") {
    const isEid =
      Boolean(access.viewer.isMonaCourier) &&
      monaCourierBucketFromName(String(access.viewer.agent?.name || "")) === "eid";
    if (!isEid) return NextResponse.json({ message: "تأكيد نوع الشحن لحساب عيد فقط." }, { status: 403 });
    const saved = await markTemimaLarge(Number(body.confirmationId), Boolean(body.isLarge));
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json({
      ok: true,
      isLarge: saved.isLarge,
      message: saved.isLarge ? "اتأكد شحن مميز." : "اتأكد شحن عادي.",
    });
  }

  if (body.action === "outcome") {
    if (!access.viewer.isMonaCourier) {
      return NextResponse.json({ message: "التسليم من موبايل المندوب." }, { status: 403 });
    }
    if (body.outcome === "postponed") {
      return NextResponse.json({ message: "مؤجل مش متاح." }, { status: 400 });
    }
    const outcome = body.outcome === "delivered" || body.outcome === "refused" ? body.outcome : null;
    if (!outcome) return NextResponse.json({ message: "النتيجة ناقصة." }, { status: 400 });
    const result = await markMonaOutcome({
      confirmationId: Number(body.confirmationId),
      courierId: access.session.user.csAgentId!,
      outcome,
      reason: body.reason,
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  if (body.action === "remit") {
    if (!access.viewer.isAdmin) return NextResponse.json({ message: "التوريد من حساب الأدمن." }, { status: 403 });
    const result = await recordMonaRemit(Number(body.courierId), Number(body.amount));
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  if (body.action === "day") {
    if (!access.viewer.isAdmin) return NextResponse.json({ message: "التعديل من حساب الأدمن." }, { status: 403 });
    const saved = await saveMonaDayAccount(Number(body.courierId), String(body.dayYmd || ""), {
      collected: body.collected,
      shipping: body.shipping,
      remitted: body.remitted,
    });
    return NextResponse.json(saved, { status: saved.ok ? 200 : 400 });
  }

  if (body.action === "adjust") {
    if (!access.viewer.isAdmin) return NextResponse.json({ message: "التعديل من حساب الأدمن." }, { status: 403 });
    const result = await saveMonaCourierAdjust(Number(body.courierId), {
      collected: Number(body.collected),
      shipping: Number(body.shipping),
      remitted: Number(body.remitted),
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  return NextResponse.json({ message: "إجراء غير معروف." }, { status: 400 });
}
