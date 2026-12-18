import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { ensureBuyerWalletSchema } from "@/lib/group-buy/ensure-buyer-wallet";
import { reviewWalletWithdrawal } from "@/lib/group-buy/wallet";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "admin") {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  const payload = (await request.json().catch(() => null)) as {
    action?: "paid" | "reject";
    adminNote?: string;
  } | null;

  if (payload?.action !== "paid" && payload?.action !== "reject") {
    return NextResponse.json({ message: "إجراء غير صالح." }, { status: 400 });
  }

  try {
    await ensureBuyerWalletSchema();
    const { id } = await context.params;
    await reviewWalletWithdrawal({
      withdrawalId: id,
      action: payload.action,
      adminNote: payload.adminNote,
    });
    return NextResponse.json({
      ok: true,
      message: payload.action === "paid" ? "تم تعليم السحب كمحوَّل." : "تم رفض السحب وإرجاع الرصيد.",
    });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر مراجعة السحب." },
      { status: 400 },
    );
  }
}
