import { NextResponse } from "next/server";

import { clearBuyerSession } from "@/lib/buyer-account";

export async function POST() {
  await clearBuyerSession();
  return NextResponse.json({ ok: true });
}
