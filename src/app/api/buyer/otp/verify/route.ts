import { NextResponse } from "next/server";

import {
  buyerSessionFromUser,
  markBuyerPhoneVerified,
  setBuyerSession,
  upsertBuyerAccount,
} from "@/lib/buyer-account";
import { isDatabaseConfigured } from "@/lib/db";
import { openCustomerSessionForPhone } from "@/lib/customer-wallet";
import { verifyBuyerOtp } from "@/lib/group-buy/buyer-otp";
import { isValidBuyerPhone, normalizeBuyerPhone } from "@/lib/group-buy/buyer-phone";
import { clientIpFromRequest, rateLimit } from "@/lib/runtime-security";

export async function POST(request: Request) {
  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`buyer-otp-verify:${ip}`, 12, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { message: "محاولات كثيرة — حاول بعد دقيقة." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limited.retryAfterMs / 1000)) } },
    );
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  const payload = (await request.json().catch(() => null)) as {
    phone?: string;
    otp?: string;
    purpose?: string;
  } | null;

  const phone = normalizeBuyerPhone(payload?.phone || "");
  const otp = String(payload?.otp || "").replace(/\D/g, "");
  if (!isValidBuyerPhone(phone) || otp.length < 4) {
    return NextResponse.json({ message: "أدخل الموبايل وكود التحقق." }, { status: 400 });
  }

  try {
    await verifyBuyerOtp(phone, otp, payload?.purpose);
    const buyer = await upsertBuyerAccount({ phone });
    const verified = await markBuyerPhoneVerified(buyer.id);
    const session = buyerSessionFromUser(verified);
    await setBuyerSession(session);
    await openCustomerSessionForPhone({
      phone,
      name: verified.displayName || undefined,
    }).catch(() => null);
    return NextResponse.json({ ok: true, buyer: session });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر التحقق من الكود." },
      { status: 400 },
    );
  }
}
