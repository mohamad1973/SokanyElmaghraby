import { NextResponse } from "next/server";

import { loadScOrg, resolveScAccess } from "@/lib/cs/sc-centers";
import {
  markScCashPayoutPaid,
  saveScCashRefundCodes,
  setScCashPayoutPath,
  suggestCashRefundAmount,
  type CashPayoutPath,
} from "@/lib/cs/sc-cash-payout";
import {
  SC_DEFECTS,
  SC_PURCHASE_SOURCES,
  SC_TICKET_STATUS,
  decideScRefund,
  declineScTicket,
  listScManagerInbox,
  loadScTicket,
  receiveScTicket,
  requestScRefund,
  saveScIntake,
  saveScTicketPriority,
  saveScQuote,
  searchScCustomer,
  createScTicketWaybill,
} from "@/lib/cs/sc-intake";
import { requireCsSession } from "@/lib/session-guards";

async function gate() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) return null;
  const access = await resolveScAccess(session.user.csAgentId);
  if (!access.canOpen) return null;
  return { session, access, agentId: session.user.csAgentId };
}

export async function GET(request: Request) {
  const ctx = await gate();
  if (!ctx) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  const url = new URL(request.url);
  const inbox = url.searchParams.get("inbox");
  const ticketId = Number(url.searchParams.get("ticketId") || 0);
  const query = (url.searchParams.get("q") || url.searchParams.get("phone") || "").trim();

  if (inbox === "1") {
    if (!ctx.access.isManager) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
    const items = await listScManagerInbox();
    return NextResponse.json({ ok: true, access: ctx.access, items });
  }

  if (ticketId) {
    const loaded = await loadScTicket(ctx.access, ticketId);
    if (!loaded.ok) return NextResponse.json({ message: loaded.message }, { status: 404 });
    return NextResponse.json({ ok: true, access: ctx.access, ticket: loaded.ticket });
  }

  const org = ctx.access.isManager ? await loadScOrg() : { centers: [] };
  const meta = {
    ok: true,
    access: ctx.access,
    sources: SC_PURCHASE_SOURCES,
    defects: SC_DEFECTS,
    statuses: SC_TICKET_STATUS,
    centers: org.centers.map((center) => ({ id: center.id, name: center.name })),
  };

  if (!query) return NextResponse.json(meta);
  const found = await searchScCustomer(ctx.access, query);
  if (!found.ok) return NextResponse.json({ message: found.message }, { status: 400 });
  return NextResponse.json({ ...meta, ...found });
}

export async function POST(request: Request) {
  const ctx = await gate();
  if (!ctx) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  let body: {
    action?: string;
    ticketId?: number;
    name?: string;
    phone?: string;
    address?: string;
    centerId?: number;
    wooProductId?: number | null;
    productName?: string;
    productCode?: string;
    purchaseSource?: string;
    purchaseSourceNote?: string;
    purchaseDate?: string;
    usageKind?: string;
    visualKind?: string;
    powerCut?: boolean;
    defects?: string[];
    defectOther?: string;
    invoiceUrls?: string[];
    productUrls?: string[];
    complaintUrls?: string[];
    complaintNote?: string;
    customerRequest?: string;
    staffProposal?: string;
    confirmationId?: number | null;
    wooOrderNumber?: string;
    priority?: boolean;
    carrier?: "bosta" | "sayed_temima" | "eid" | "momen";
    monaCourierId?: number | null;
    techSpecs?: string;
    inWarranty?: boolean;
    partAvailable?: boolean;
    chargeType?: "paid" | "warranty_free";
    cost?: number | null;
    durationText?: string;
    techNotes?: string;
    kind?: "return" | "exchange";
    reason?: string;
    decision?: "approved" | "rejected";
    note?: string;
    path?: CashPayoutPath;
    amount?: number | null;
    shippingDeduct?: number | null;
    toPhone?: string | null;
    toMethod?: string | null;
    instapayName?: string | null;
    customerName?: string | null;
    fromAccount?: string | null;
    returnNumber?: string | null;
    customerCode?: string | null;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  const action = body.action || "intake";
  if (action === "intake") {
    const saved = await saveScIntake(ctx.access, ctx.agentId, {
      name: String(body.name || ""),
      phone: String(body.phone || ""),
      address: String(body.address || ""),
      centerId: body.centerId,
      wooProductId: body.wooProductId,
      productName: String(body.productName || ""),
      productCode: body.productCode,
      purchaseSource: String(body.purchaseSource || ""),
      purchaseSourceNote: body.purchaseSourceNote,
      purchaseDate: body.purchaseDate,
      usageKind: String(body.usageKind || ""),
      visualKind: String(body.visualKind || ""),
      powerCut: Boolean(body.powerCut),
      defects: body.defects,
      defectOther: body.defectOther,
      invoiceUrls: body.invoiceUrls,
      productUrls: body.productUrls,
      complaintUrls: body.complaintUrls,
      complaintNote: body.complaintNote,
      customerRequest: body.customerRequest,
      staffProposal: body.staffProposal,
      confirmationId: body.confirmationId,
      wooOrderNumber: body.wooOrderNumber,
      priority: Boolean(body.priority),
    });
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json({ ok: true, id: saved.id });
  }

  if (action === "priority") {
    const saved = await saveScTicketPriority(
      ctx.access,
      ctx.agentId,
      Number(body.ticketId),
      body.priority === true || String(body.priority) === "1",
    );
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json({ ok: true, priority: saved.priority });
  }

  if (action === "quote") {
    const saved = await saveScQuote(ctx.access, ctx.agentId, {
      ticketId: Number(body.ticketId),
      techSpecs: String(body.techSpecs || ""),
      inWarranty: Boolean(body.inWarranty),
      partAvailable: Boolean(body.partAvailable),
      chargeType: body.chargeType === "warranty_free" ? "warranty_free" : "paid",
      cost: body.cost,
      durationText: String(body.durationText || ""),
      techNotes: body.techNotes,
    });
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === "receive") {
    const saved = await receiveScTicket(ctx.access, ctx.agentId, Number(body.ticketId), body.techNotes);
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === "decline") {
    const saved = await declineScTicket(ctx.access, ctx.agentId, Number(body.ticketId), body.note);
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === "refund") {
    const saved = await requestScRefund(ctx.access, ctx.agentId, {
      ticketId: Number(body.ticketId),
      kind: body.kind === "exchange" ? "exchange" : "return",
      reason: String(body.reason || ""),
    });
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === "decide") {
    const saved = await decideScRefund(ctx.access, ctx.agentId, {
      ticketId: Number(body.ticketId),
      decision: body.decision === "rejected" ? "rejected" : "approved",
      note: body.note,
    });
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === "waybill") {
    const carrier =
      body.carrier === "bosta" || body.carrier === "sayed_temima" || body.carrier === "eid" || body.carrier === "momen"
        ? body.carrier
        : null;
    if (!carrier) return NextResponse.json({ message: "اختار شركة الشحن." }, { status: 400 });
    const saved = await createScTicketWaybill(ctx.access, ctx.agentId, {
      ticketId: Number(body.ticketId),
      carrier,
      monaCourierId: body.monaCourierId,
    });
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json(saved);
  }

  if (action === "cash-payout") {
    const path =
      body.path === "carrier" || body.path === "accounts" || body.path === "none" ? body.path : null;
    if (!path) return NextResponse.json({ message: "اختَر مسار المرتد النقدي." }, { status: 400 });
    const saved = await setScCashPayoutPath(ctx.access, ctx.agentId, {
      ticketId: Number(body.ticketId),
      path,
      amount: body.amount,
      shippingDeduct: body.shippingDeduct,
      toPhone: body.toPhone,
      toMethod: body.toMethod,
      instapayName: body.instapayName,
      customerName: body.customerName,
      note: body.note,
      fromAccount: body.fromAccount,
    });
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json({ ok: true, net: "net" in saved ? saved.net : undefined });
  }

  if (action === "cash-payout-paid") {
    const saved = await markScCashPayoutPaid(ctx.agentId, Number(body.ticketId));
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === "cash-payout-codes") {
    const saved = await saveScCashRefundCodes(
      ctx.agentId,
      {
        ticketId: Number(body.ticketId),
        returnNumber: body.returnNumber,
        customerCode: body.customerCode,
      },
      ctx.access,
    );
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json({
      ok: true,
      returnNumber: saved.returnNumber,
      customerCode: saved.customerCode,
    });
  }

  if (action === "cash-payout-suggest") {
    const loaded = await loadScTicket(ctx.access, Number(body.ticketId));
    if (!loaded.ok) return NextResponse.json({ message: loaded.message }, { status: 404 });
    const amount = await suggestCashRefundAmount({
      confirmationId: loaded.ticket.confirmationId,
      wooOrderNumber: loaded.ticket.wooOrderNumber,
    });
    return NextResponse.json({
      ok: true,
      amount,
      customerName: loaded.ticket.customerName,
      phone: loaded.ticket.customerPhone,
    });
  }

  return NextResponse.json({ message: "طلب ناقص." }, { status: 400 });
}
