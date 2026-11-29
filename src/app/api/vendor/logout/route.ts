import { NextResponse } from "next/server";

import { clearVendorSession } from "@/lib/vendor-account";

export async function POST() {
  await clearVendorSession();
  return NextResponse.json({ ok: true });
}
