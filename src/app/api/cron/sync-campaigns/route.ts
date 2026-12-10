import { NextResponse } from "next/server";

import { isDatabaseConfigured } from "@/lib/db";
import { syncExpiredCampaigns } from "@/lib/group-buy/sync-campaigns";
import { authorizeCronRequest } from "@/lib/runtime-security";

function authorize(request: Request) {
  return authorizeCronRequest(request);
}

export async function GET(request: Request) {
  if (!authorize(request)) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  const result = await syncExpiredCampaigns();
  return NextResponse.json({ ok: true, ...result });
}

export async function POST(request: Request) {
  return GET(request);
}
