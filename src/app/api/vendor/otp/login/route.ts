import { NextResponse } from "next/server";

import { verifyBuyerOtp } from "@/lib/group-buy/buyer-otp";
import { isValidBuyerPhone, normalizeBuyerPhone } from "@/lib/group-buy/buyer-phone";
import { clientIpFromRequest, rateLimit } from "@/lib/runtime-security";
import { loginVendorByPhone, resetVendorPasswordByPhone, setVendorSession } from "@/lib/vendor-account";

export async function POST(request: Request) {
  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`vendor-otp-login:${ip}`, 12, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { message: "محاولات كثيرة — حاول بعد دقيقة." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limited.retryAfterMs / 1000)) } },
    );
  }

  const payload = (await request.json().catch(() => null)) as {
    phone?: string;
    otp?: string;
    purpose?: string;
    password?: string;
  } | null;

  const phone = normalizeBuyerPhone(payload?.phone || "");
  const otp = String(payload?.otp || "").replace(/\D/g, "");
  if (!isValidBuyerPhone(phone) || otp.length < 4) {
    return NextResponse.json({ message: "أدخل الموبايل وكود التحقق." }, { status: 400 });
  }

  try {
    await verifyBuyerOtp(phone, otp, payload?.purpose);
    const session = payload?.password
      ? await resetVendorPasswordByPhone(phone, payload.password)
      : await loginVendorByPhone(phone);
    await setVendorSession(session);
    return NextResponse.json({ ok: true, vendor: session });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر فتح حساب التاجر." },
      { status: 400 },
    );
  }
}
