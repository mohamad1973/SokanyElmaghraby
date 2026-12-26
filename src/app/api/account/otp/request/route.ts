import { NextResponse } from "next/server";

import { findBuyerByPhone } from "@/lib/customer-wallet";
import { requestBuyerOtp } from "@/lib/group-buy/buyer-otp";
import { clientIpFromRequest, rateLimit } from "@/lib/runtime-security";
import { requestOtp, type OtpPurpose } from "@/lib/whatsapp-otp";

export async function POST(request: Request) {
  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`otp-request:${ip}`, 10, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { message: "محاولات كثيرة — حاول بعد دقيقة." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limited.retryAfterMs / 1000)) } },
    );
  }

  const payload = (await request.json().catch(() => null)) as {
    phone?: string;
    purpose?: OtpPurpose;
  } | null;

  if (!payload?.phone) {
    return NextResponse.json({ message: "رقم الموبايل مطلوب." }, { status: 400 });
  }

  const purpose = payload.purpose || "login";

  if (!["login", "reset_password", "register"].includes(purpose)) {
    return NextResponse.json({ message: "نوع طلب التحقق غير صالح." }, { status: 400 });
  }

  try {
    const result = await requestOtp(payload.phone, purpose);

    if (!result.ok) {
      if (
        (purpose === "login" || purpose === "reset_password") &&
        result.status === "user_not_found"
      ) {
        const buyer = await findBuyerByPhone(payload.phone);
        if (buyer) {
          const fallback = await requestBuyerOtp(payload.phone);
          if (fallback.ok) {
            return NextResponse.json({ ...fallback, purpose: fallback.purpose, buyerOnly: true });
          }
        }
      }

      return NextResponse.json(
        {
          ok: false,
          status: result.status,
          message: result.message,
        },
        { status: 404 },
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
