import { NextResponse } from "next/server";

import { resetCustomerPasswordWithOtp } from "@/lib/customer-account";
import { findBuyerByPhone, openCustomerSessionForPhone } from "@/lib/customer-wallet";
import { verifyBuyerOtp } from "@/lib/group-buy/buyer-otp";
import { clientIpFromRequest, rateLimit } from "@/lib/runtime-security";

export async function POST(request: Request) {
  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`otp-reset:${ip}`, 10, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { message: "محاولات كثيرة — حاول بعد دقيقة." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limited.retryAfterMs / 1000)) } },
    );
  }

  const payload = (await request.json().catch(() => null)) as {
    phone?: string;
    otp?: string;
    password?: string;
    purpose?: string;
  } | null;

  if (!payload?.phone || !payload.otp || !payload.password) {
    return NextResponse.json({ message: "رقم الموبايل والكود وكلمة المرور الجديدة مطلوبة." }, { status: 400 });
  }

  if (payload.password.length < 8) {
    return NextResponse.json({ message: "كلمة المرور يجب ألا تقل عن 8 أحرف." }, { status: 400 });
  }

  try {
    try {
      await resetCustomerPasswordWithOtp({
        phone: payload.phone,
        otp: payload.otp,
        newPassword: payload.password,
      });
    } catch (resetError) {
      const buyer = await findBuyerByPhone(payload.phone);
      if (!buyer) {
        throw resetError;
      }
      await verifyBuyerOtp(payload.phone, payload.otp, payload.purpose);
    }

    const session = await openCustomerSessionForPhone({
      phone: payload.phone,
      password: payload.password,
    });

    return NextResponse.json({ ok: true, customer: session });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر تغيير كلمة المرور." },
      { status: 400 },
    );
  }
}
