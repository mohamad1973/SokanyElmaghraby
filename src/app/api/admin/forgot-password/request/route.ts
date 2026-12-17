import { NextResponse } from "next/server";

import {
  getStoreAdminRecoveryPhone,
  phonesMatchForAdminRecovery,
} from "@/lib/store-admin-auth";
import { clientIpFromRequest, rateLimit } from "@/lib/runtime-security";
import { requestOtp } from "@/lib/whatsapp-otp";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`admin-forgot-request:${ip}`, 5, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { message: "محاولات كثيرة — حاول بعد دقيقة." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limited.retryAfterMs / 1000)) } },
    );
  }

  const payload = (await request.json().catch(() => null)) as { phone?: string } | null;
  const phone = String(payload?.phone || "").trim();
  const recoveryPhone = getStoreAdminRecoveryPhone();

  if (!phone) {
    return NextResponse.json({ message: "رقم الموبايل مطلوب." }, { status: 400 });
  }

  if (!recoveryPhone) {
    return NextResponse.json(
      { message: "استعادة الأدمن غير مفعّلة حالياً. تواصل مع الدعم الفني." },
      { status: 503 },
    );
  }

  // Generic success-shaped response when phone does not match — avoid revealing recovery number.
  if (!phonesMatchForAdminRecovery(phone, recoveryPhone)) {
    return NextResponse.json({
      ok: true,
      status: "otp_sent",
      message: "لو الرقم مسجّل للاستعادة هيصلك كود على واتساب خلال لحظات.",
      expiresInMinutes: 5,
    });
  }

  try {
    const result = await requestOtp(recoveryPhone, "reset_password");
    if (!result.ok) {
      return NextResponse.json(
        { message: result.message || "تعذر إرسال كود التحقق." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      status: result.status,
      message: result.testMode
        ? "تم إرسال الكود. في وضع الاختبار راجع إعدادات OTP في ووردبريس."
        : "تم إرسال كود التحقق على واتساب.",
      expiresInMinutes: result.expiresInMinutes,
      testMode: result.testMode,
    });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر إرسال كود التحقق." },
      { status: 500 },
    );
  }
}
