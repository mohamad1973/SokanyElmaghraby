import { NextResponse } from "next/server";

import { isDatabaseConfigured } from "@/lib/db";
import { runStockAlertCheck } from "@/lib/cs/stock-alerts";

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

  try {
    const result = await runStockAlertCheck();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "فشل فحص المخزون.";
    return NextResponse.json({ ok: false, message }, { status: 502 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
