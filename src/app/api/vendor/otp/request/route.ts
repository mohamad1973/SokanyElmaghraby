import { NextResponse } from "next/server";

import { requestBuyerOtp } from "@/lib/group-buy/buyer-otp";
import { isValidBuyerPhone, normalizeBuyerPhone } from "@/lib/group-buy/buyer-phone";
import { clientIpFromRequest, rateLimit } from "@/lib/runtime-security";
import { findVendorByPhone } from "@/lib/vendor-account";

export async function POST(request: Request) {
  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`vendor-otp-request:${ip}`, 10, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { message: "محاولات كثيرة — حاول بعد دقيقة." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limited.retryAfterMs / 1000)) } },
    );
  }

  const payload = (await request.json().catch(() => null)) as { phone?: string } | null;
  const phone = normalizeBuyerPhone(payload?.phone || "");
  if (!isValidBuyerPhone(phone)) {
    return NextResponse.json({ message: "أدخل رقم موبايل صحيح." }, { status: 400 });
  }

  try {
    const vendor = await findVendorByPhone(phone);
    if (!vendor) {
      return NextResponse.json({ message: "لا يوجد حساب تاجر بهذا الرقم." }, { status: 404 });
    }
    const result = await requestBuyerOtp(phone);
    if (!result.ok) {
      return NextResponse.json({ message: result.message || "تعذر إرسال الكود." }, { status: 502 });
    }
    return NextResponse.json({ ok: true, purpose: result.purpose, testMode: result.testMode });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر إرسال الكود." },
      { status: 400 },
    );
  }
}
