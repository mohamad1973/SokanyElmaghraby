import { NextResponse } from "next/server";

import { resolveWalletActor } from "@/lib/customer-wallet";
import { isDatabaseConfigured } from "@/lib/db";
import { ensureBuyerWalletSchema } from "@/lib/group-buy/ensure-buyer-wallet";
import { requestWalletWithdrawal } from "@/lib/group-buy/wallet";

export async function POST(request: Request) {
  const session = await resolveWalletActor();
  if (!session?.userId) {
    return NextResponse.json({ message: "سجّل الدخول أولاً." }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  const payload = (await request.json().catch(() => null)) as {
    amount?: number;
    method?: string;
    destination?: string;
  } | null;

  try {
    await ensureBuyerWalletSchema();
    const withdrawal = await requestWalletWithdrawal({
      userId: session.userId,
      amount: Number(payload?.amount || 0),
      method: String(payload?.method || ""),
      destination: String(payload?.destination || ""),
    });
    return NextResponse.json({
      ok: true,
      withdrawal,
      message: "تم تسجيل طلب السحب. سيراجعه الأدمن ثم يحوّل المبلغ.",
    });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر تسجيل طلب السحب." },
      { status: 400 },
    );
  }
}
