import { NextResponse } from "next/server";

import { isShippingRole } from "@/lib/cs/agents";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import {
  closeTemimaBalanceWeek,
  deleteTemimaBalanceMovement,
  loadTemimaBalanceWeek,
  postTemimaBalanceCash,
  postTemimaBalanceReturn,
  syncTemimaBalanceIssues,
  type TemimaCashMethod,
} from "@/lib/cs/temima-balance";
import { requireCsSession } from "@/lib/session-guards";

export const maxDuration = 60;

async function accessOf() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) return null;
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const shipping =
    viewer.isAdmin || viewer.isShipping || isShippingRole(viewer.role) || isShippingRole(session.user.csRole);
  const accounting = Boolean(viewer.isAdmin || viewer.isAccounting || viewer.isSupervisor);
  const follow = viewer.isSupervisor || viewer.isAdmin || Boolean(session.user.csIsSupervisor);
  if (!shipping && !follow && !accounting) return null;
  return {
    agentId: session.user.csAgentId,
    canEdit: Boolean(viewer.isAdmin || viewer.isAccounting || shipping),
    canClose: Boolean(viewer.isAdmin || viewer.isAccounting),
  };
}

export async function GET(request: Request) {
  const access = await accessOf();
  if (!access) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  const url = new URL(request.url);
  const week = url.searchParams.get("week") || undefined;
  const loaded = await loadTemimaBalanceWeek(week);
  if (!loaded.ok) return NextResponse.json({ message: loaded.message }, { status: 400 });
  return NextResponse.json({ ...loaded, canEdit: access.canEdit, canClose: access.canClose });
}

export async function POST(request: Request) {
  const access = await accessOf();
  if (!access) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  let body: {
    action?: string;
    week?: string;
    amount?: number;
    method?: string;
    paidAt?: string;
    refText?: string;
    note?: string;
    confirmationId?: number;
    wooOrderNumber?: string;
    movementId?: number;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  if (body.action === "sync") {
    if (!access.canEdit) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
    const synced = await syncTemimaBalanceIssues(body.week);
    return NextResponse.json(synced.ok ? synced : { message: synced.message }, { status: synced.ok ? 200 : 400 });
  }

  if (body.action === "cash") {
    if (!access.canEdit) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
    const method = body.method as TemimaCashMethod;
    const saved = await postTemimaBalanceCash({
      weekStart: body.week,
      amount: Number(body.amount),
      method,
      paidAt: body.paidAt,
      refText: body.refText,
      note: body.note,
      agentId: access.agentId,
    });
    return NextResponse.json(saved.ok ? saved : { message: saved.message }, { status: saved.ok ? 200 : 400 });
  }

  if (body.action === "return") {
    if (!access.canEdit) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
    const saved = await postTemimaBalanceReturn({
      weekStart: body.week,
      amount: Number(body.amount),
      confirmationId: body.confirmationId,
      wooOrderNumber: body.wooOrderNumber,
      note: body.note,
      agentId: access.agentId,
    });
    return NextResponse.json(saved.ok ? saved : { message: saved.message }, { status: saved.ok ? 200 : 400 });
  }

  if (body.action === "delete") {
    if (!access.canEdit) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
    const saved = await deleteTemimaBalanceMovement({
      weekStart: body.week,
      movementId: Number(body.movementId),
    });
    return NextResponse.json(saved.ok ? saved : { message: saved.message }, { status: saved.ok ? 200 : 400 });
  }

  if (body.action === "close") {
    if (!access.canClose) return NextResponse.json({ message: "إقفال الأسبوع للحسابات/الأدمن." }, { status: 403 });
    const saved = await closeTemimaBalanceWeek({
      weekStart: body.week,
      agentId: access.agentId,
      note: body.note,
    });
    return NextResponse.json(saved.ok ? saved : { message: saved.message }, { status: saved.ok ? 200 : 400 });
  }

  return NextResponse.json({ message: "طلب ناقص." }, { status: 400 });
}
