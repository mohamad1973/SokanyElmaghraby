import { NextResponse } from "next/server";

import { captureBostaHeadingReturns } from "@/lib/cs/bosta-return-capture";
import { isDatabaseConfigured } from "@/lib/db";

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
    const result = await captureBostaHeadingReturns();
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "فشل حفظ مرتجعات بوسطة.";
    return NextResponse.json({ ok: false, message }, { status: 502 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
