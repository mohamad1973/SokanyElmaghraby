import { NextResponse } from "next/server";

import {
  findCustomerByPhone,
  loginCustomerWithOtp,
  setCustomerPasswordById,
  setCustomerSession,
} from "@/lib/customer-account";
import { findBuyerByPhone, linkCustomerWallet, openCustomerSessionForPhone } from "@/lib/customer-wallet";
import { verifyBuyerOtp } from "@/lib/group-buy/buyer-otp";
import { clientIpFromRequest, rateLimit } from "@/lib/runtime-security";
import { verifyOtp } from "@/lib/whatsapp-otp";

export async function POST(request: Request) {
  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`otp-login:${ip}`, 20, 60_000);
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

  if (!payload?.phone || !payload.otp) {
    return NextResponse.json({ message: "رقم الموبايل وكود التحقق مطلوبان." }, { status: 400 });
  }

  if (payload.password && payload.password.length < 8) {
    return NextResponse.json({ message: "كلمة المرور يجب ألا تقل عن 8 أحرف." }, { status: 400 });
  }

  try {
    if (payload.purpose === "reset_password") {
      await verifyOtp(payload.phone, payload.otp, "reset_password");
      const existing = await findCustomerByPhone(payload.phone);
      if (!existing) {
        const buyer = await findBuyerByPhone(payload.phone);
        if (!buyer) {
          throw new Error("لا يوجد حساب متجر بهذا الرقم.");
        }
        const session = await openCustomerSessionForPhone({
          phone: payload.phone,
          name: buyer.displayName || undefined,
          password: payload.password,
        });
        return NextResponse.json({ ok: true, customer: session });
      }
      if (payload.password) {
        await setCustomerPasswordById(existing.customerId, payload.password);
      }
      await setCustomerSession(existing);
      await linkCustomerWallet(existing).catch(() => null);
      return NextResponse.json({ ok: true, customer: existing });
    }

    try {
      const session = await loginCustomerWithOtp({
        phone: payload.phone,
        otp: payload.otp,
      });
      if (payload.password) {
        await setCustomerPasswordById(session.customerId, payload.password);
      }
      await setCustomerSession(session);
      await linkCustomerWallet(session).catch(() => null);
      return NextResponse.json({ ok: true, customer: session });
    } catch (loginError) {
      const buyer = await findBuyerByPhone(payload.phone);
      if (!buyer) {
        throw loginError;
      }
      await verifyBuyerOtp(payload.phone, payload.otp, payload.purpose);
      const session = await openCustomerSessionForPhone({
        phone: payload.phone,
        name: buyer.displayName || undefined,
        password: payload.password,
      });
      return NextResponse.json({ ok: true, customer: session });
    }
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر تسجيل الدخول." },
      { status: 401 },
    );
  }
}
