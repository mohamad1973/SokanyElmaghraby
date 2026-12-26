import { NextResponse } from "next/server";

import { resolveWalletActor } from "@/lib/customer-wallet";
import { isDatabaseConfigured } from "@/lib/db";
import { ensureBuyerWalletSchema } from "@/lib/group-buy/ensure-buyer-wallet";
import { getBuyerWalletSnapshot } from "@/lib/group-buy/wallet";

export async function GET() {
  const session = await resolveWalletActor();
  if (!session?.userId) {
    return NextResponse.json({ message: "سجّل الدخول أولاً." }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  try {
    await ensureBuyerWalletSchema();
    const snapshot = await getBuyerWalletSnapshot(session.userId);
    return NextResponse.json({ ok: true, ...snapshot });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر تحميل الوالت." },
      { status: 500 },
    );
  }
}
