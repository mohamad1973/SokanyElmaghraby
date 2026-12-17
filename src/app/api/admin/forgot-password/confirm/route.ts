import { NextResponse } from "next/server";

import {
  forceSetStoreAdminPassword,
  getStoreAdminRecoveryPhone,
  phonesMatchForAdminRecovery,
} from "@/lib/store-admin-auth";
import { clientIpFromRequest, rateLimit } from "@/lib/runtime-security";
import { verifyOtp } from "@/lib/whatsapp-otp";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`admin-forgot-confirm:${ip}`, 8, 60_000);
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
  } | null;

  const phone = String(payload?.phone || "").trim();
  const otp = String(payload?.otp || "").trim();
  const password = String(payload?.password || "");
  const recoveryPhone = getStoreAdminRecoveryPhone();

  if (!phone || !otp || !password) {
    return NextResponse.json({ message: "الموبايل والكود وكلمة المرور الجديدة مطلوبين." }, { status: 400 });
  }

  if (!recoveryPhone || !phonesMatchForAdminRecovery(phone, recoveryPhone)) {
    return NextResponse.json({ message: "تعذر التحقق. تأكد من الرقم والكود." }, { status: 400 });
  }

  try {
    await verifyOtp(recoveryPhone, otp, "reset_password");
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "كود التحقق غير صحيح أو منتهي." },
      { status: 400 },
    );
  }

  try {
    const result = await forceSetStoreAdminPassword(password);
    if (!result.ok) {
      return NextResponse.json({ message: result.message }, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      username: result.username,
      message: "تم تغيير كلمة مرور الأدمن بنجاح.",
    });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر إعادة تعيين كلمة المرور." },
      { status: 500 },
    );
  }
}
