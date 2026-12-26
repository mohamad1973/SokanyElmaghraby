import { NextResponse } from "next/server";

import { clearBuyerSession } from "@/lib/buyer-account";
import { clearCustomerSession } from "@/lib/customer-account";

export async function POST() {
  await clearCustomerSession();
  await clearBuyerSession();

  return NextResponse.json({ ok: true });
}
