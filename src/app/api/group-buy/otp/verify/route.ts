import { NextResponse } from "next/server";

import {
  buyerSessionFromUser,
  markBuyerPhoneVerified,
  setBuyerSession,
  upsertBuyerAccount,
} from "@/lib/buyer-account";
import { openCustomerSessionForPhone } from "@/lib/customer-wallet";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { verifyBuyerOtp } from "@/lib/group-buy/buyer-otp";
import { isValidBuyerPhone, normalizeBuyerPhone } from "@/lib/group-buy/buyer-phone";
import { GB_ORDER_STATUS } from "@/lib/group-buy/constants";
import { getGroupBuyDepositPaymentMethods } from "@/lib/group-buy/deposit-payment";
import { ensureBuyerWalletSchema } from "@/lib/group-buy/ensure-buyer-wallet";
import { getBuyerWalletSnapshot } from "@/lib/group-buy/wallet";
import { clientIpFromRequest, rateLimit } from "@/lib/runtime-security";

export async function POST(request: Request) {
  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`gb-otp-verify:${ip}`, 12, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { message: "محاولات كثيرة — حاول بعد دقيقة." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limited.retryAfterMs / 1000)) } },
    );
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return NextResponse.json({ message: "تعذر الاتصال بقاعدة البيانات." }, { status: 503 });
  }

  const payload = (await request.json().catch(() => null)) as {
    phone?: string;
    otp?: string;
    orderId?: string;
    purpose?: string;
  } | null;

  const phone = normalizeBuyerPhone(payload?.phone || "");
  const otp = String(payload?.otp || "").replace(/\D/g, "");
  if (!isValidBuyerPhone(phone) || otp.length < 4) {
    return NextResponse.json({ message: "أدخل الموبايل وكود التحقق." }, { status: 400 });
  }

  try {
    await ensureBuyerWalletSchema();
    await verifyBuyerOtp(phone, otp, payload?.purpose);

    const buyer = await upsertBuyerAccount({ phone });
    const verified = await markBuyerPhoneVerified(buyer.id);
    const session = buyerSessionFromUser(verified);
    await setBuyerSession(session);
    await openCustomerSessionForPhone({
      phone,
      name: verified.displayName || undefined,
    }).catch(() => null);

    let payment: Record<string, unknown> | null = null;
    if (payload?.orderId) {
      const order = await prisma.gbGroupBuyOrder.findUnique({ where: { id: payload.orderId } });
      if (!order || order.buyerId !== buyer.id || order.status !== GB_ORDER_STATUS.PENDING_PAYMENT) {
        return NextResponse.json({ message: "الحجز غير موجود أو غير قابل للدفع." }, { status: 400 });
      }

      await prisma.gbGroupBuyOrder.update({
        where: { id: order.id },
        data: { otpVerifiedAt: new Date() },
      });

      const methods = getGroupBuyDepositPaymentMethods();
      payment = {
        orderId: order.id,
        depositAmount: order.depositAmount,
        codAmount: order.codAmount,
        lineTotal: order.lineTotal,
        orderNote: order.orderNote,
        instapayUrl: methods.instapayUrl,
        vodafoneUrl: methods.vodafoneUrl,
        message: "تم تأكيد رقم الواتساب. ادفع العربون الآن.",
      };
    }

    const wallet = await getBuyerWalletSnapshot(buyer.id);

    return NextResponse.json({
      ok: true,
      buyer: session,
      walletAvailable: wallet.wallet.availableBalance,
      payment,
      message: "تم تأكيد رقم الواتساب وفتح حسابك.",
    });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر التحقق من الكود." },
      { status: 400 },
    );
  }
}
