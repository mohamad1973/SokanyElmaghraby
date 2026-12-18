import { NextResponse } from "next/server";

import { upsertBuyerAccount } from "@/lib/buyer-account";
import { isDatabaseConfigured } from "@/lib/db";
import { requestBuyerOtp } from "@/lib/group-buy/buyer-otp";
import { isValidBuyerPhone, normalizeBuyerPhone } from "@/lib/group-buy/buyer-phone";
import { clientIpFromRequest, rateLimit } from "@/lib/runtime-security";

export async function POST(request: Request) {
  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`buyer-otp-request:${ip}`, 8, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { message: "محاولات كثيرة — حاول بعد دقيقة." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limited.retryAfterMs / 1000)) } },
    );
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  const payload = (await request.json().catch(() => null)) as { phone?: string } | null;
  const phone = normalizeBuyerPhone(payload?.phone || "");
  if (!isValidBuyerPhone(phone)) {
    return NextResponse.json({ message: "رقم الموبايل غير صحيح." }, { status: 400 });
  }

  try {
    await upsertBuyerAccount({ phone });
    const result = await requestBuyerOtp(phone);
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, status: result.status, message: result.message },
        { status: 502 },
      );
    }
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر إرسال كود التحقق." },
      { status: 500 },
    );
  }
}
