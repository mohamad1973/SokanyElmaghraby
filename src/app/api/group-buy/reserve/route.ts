import { NextResponse } from "next/server";

import { buyerSessionFromUser, upsertBuyerAccount } from "@/lib/buyer-account";
import { getCustomerSession, normalizeEgyptianPhone } from "@/lib/customer-account";
import { linkCustomerWallet } from "@/lib/customer-wallet";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { requestBuyerOtp } from "@/lib/group-buy/buyer-otp";
import { isValidBuyerPhone, normalizeBuyerPhone } from "@/lib/group-buy/buyer-phone";
import {
  GB_APPROVAL_STATUS,
  GB_CAMPAIGN_OUTCOME,
  GB_DEPOSIT_PERCENT,
  GB_ORDER_STATUS,
} from "@/lib/group-buy/constants";
import { getGroupBuyDepositPaymentMethods } from "@/lib/group-buy/deposit-payment";
import { ensureBuyerWalletSchema } from "@/lib/group-buy/ensure-buyer-wallet";
import { ensureGbGradeWarrantyColumns } from "@/lib/group-buy/ensure-grade-warranty";
import { ensureGbListingColumns } from "@/lib/group-buy/ensure-listing-columns";
import { ensureGbOrderShippingColumns } from "@/lib/group-buy/ensure-order-shipping";
import { campaignQtySnapshot } from "@/lib/group-buy/campaign-qty";
import { buildOutletOrderNote, outletLotFromSubmission } from "@/lib/group-buy/outlet-lot";
import { getBuyerWalletSnapshot } from "@/lib/group-buy/wallet";

type Body = {
  submissionId?: string;
  quantity?: number;
  buyerPhone?: string;
  buyerName?: string;
  governorate?: string;
  area?: string;
  address?: string;
  customerNote?: string;
};

function paymentPayload(order: {
  id: string;
  depositAmount: number;
  codAmount: number;
  lineTotal: number;
  orderNote: string | null;
}) {
  const pay = getGroupBuyDepositPaymentMethods();
  return {
    ok: true,
    needsOtp: false,
    orderId: order.id,
    depositAmount: order.depositAmount,
    codAmount: order.codAmount,
    lineTotal: order.lineTotal,
    orderNote: order.orderNote,
    instapayUrl: pay.instapayUrl,
    vodafoneUrl: pay.vodafoneUrl,
    message: "تم تسجيل الحجز. ادفع العربون الآن عبر إنستا باي أو فودافون كاش أو من رصيد الوالت المتاح.",
  };
}

export async function POST(request: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return NextResponse.json({ message: "تعذر الاتصال بقاعدة البيانات." }, { status: 503 });
  }

  try {
    await ensureGbOrderShippingColumns();
    await ensureBuyerWalletSchema();
    await ensureGbGradeWarrantyColumns();
    await ensureGbListingColumns();
  } catch (error) {
    console.error("[group-buy/reserve] ensure columns failed", error);
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  const customer = await getCustomerSession();
  if (!customer) {
    return NextResponse.json(
      { message: "سجّل دخول حساب العميل قبل الحجز.", redirectUrl: "/account/login" },
      { status: 401 },
    );
  }

  const submissionId = body.submissionId?.trim();
  const quantity = Math.floor(Number(body.quantity || 0));
  const buyerPhone = normalizeBuyerPhone(customer.phone || body.buyerPhone || "");
  const buyerName = String(body.buyerName || customer.name || "").trim();
  const governorate = String(body.governorate || "").trim();
  const area = String(body.area || "").trim();
  const address = String(body.address || "").trim();
  const customerNote = String(body.customerNote || "").trim();

  if (
    !submissionId ||
    quantity < 1 ||
    !isValidBuyerPhone(buyerPhone) ||
    !buyerName ||
    !governorate ||
    !area ||
    !address
  ) {
    return NextResponse.json(
      { message: "أدخل الكمية والاسم وموبايل مصري صحيح والمحافظة والمنطقة والعنوان." },
      { status: 400 },
    );
  }

  const submission = await prisma.gbProductSubmission.findUnique({
    where: { id: submissionId },
  });

  if (
    !submission ||
    submission.status !== GB_APPROVAL_STATUS.APPROVED ||
    !submission.publishedOnStore ||
    submission.adminHidden ||
    submission.listingKind === "CATALOG" ||
    submission.campaignOutcome === GB_CAMPAIGN_OUTCOME.FAILED ||
    submission.campaignOutcome === GB_CAMPAIGN_OUTCOME.SUCCEEDED
  ) {
    return NextResponse.json({ message: "الحملة غير متاحة للحجز." }, { status: 400 });
  }

  if (
    submission.campaignEndsAt &&
    submission.campaignEndsAt.getTime() < Date.now() &&
    submission.campaignOutcome === GB_CAMPAIGN_OUTCOME.ACTIVE
  ) {
    return NextResponse.json({ message: "انتهى وقت الحملة." }, { status: 400 });
  }

  const outlet = outletLotFromSubmission(submission);
  if (quantity > outlet.maxQtyPerOrder) {
    return NextResponse.json(
      {
        message: `البيع للأفراد فقط — أقصى كمية للحجز الواحد ${outlet.maxQtyPerOrder} قطع.`,
      },
      { status: 400 },
    );
  }

  const remaining = campaignQtySnapshot(submission).remaining;
  if (quantity > remaining) {
    return NextResponse.json(
      { message: `المتبقي للحجز ${Math.max(0, remaining)} فقط.` },
      { status: 400 },
    );
  }

  const unit = Number(submission.suggestedGroupPrice || 0);
  if (unit <= 0) {
    return NextResponse.json({ message: "سعر المجموعة غير مضبوط." }, { status: 400 });
  }

  const lineTotal = unit * quantity;
  const depositAmount = Math.round(lineTotal * (GB_DEPOSIT_PERCENT / 100));
  const codAmount = Math.max(0, lineTotal - depositAmount);
  const orderNote = buildOutletOrderNote({
    isOutletLot: outlet.isOutletLot,
    outletDefect: outlet.outletDefect,
    warrantyMonths: outlet.warrantyMonths,
    warrantyPeriod: outlet.warrantyPeriod,
    warrantyType: outlet.warrantyType,
    defectNature: outlet.defectNature,
    stampMethod: outlet.stampMethod,
    outletKind: outlet.outletKind,
    productCondition: outlet.productCondition,
    productName: submission.productName,
  });
  const noteWithBuyer = [
    orderNote,
    `المشتري: ${buyerName}`,
    `موبايل: ${buyerPhone}`,
    `${governorate} — ${area}`,
    address,
    customerNote ? `ملاحظة العميل: ${customerNote}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

  if (normalizeEgyptianPhone(customer.phone || "") !== buyerPhone) {
    return NextResponse.json(
      { message: "رقم الموبايل لازم يكون نفس رقم حساب العميل." },
      { status: 400 },
    );
  }

  const buyer = (await linkCustomerWallet(customer)) || (await upsertBuyerAccount({ phone: buyerPhone, displayName: buyerName }));
  const alreadyVerified = Boolean(buyer.phoneVerifiedAt || customer.phone);

  const order = await prisma.gbGroupBuyOrder.create({
    data: {
      buyerId: buyer.id,
      submissionId,
      quantity,
      unitGroupPrice: unit,
      lineTotal,
      depositPercent: GB_DEPOSIT_PERCENT,
      depositAmount,
      codAmount,
      status: GB_ORDER_STATUS.PENDING_PAYMENT,
      orderNote: noteWithBuyer || null,
      customerName: buyerName,
      phone: buyerPhone,
      governorate,
      area,
      address,
      customerNote: customerNote || null,
      otpVerifiedAt: alreadyVerified ? new Date() : null,
    },
  });

  if (!alreadyVerified) {
    try {
      const otp = await requestBuyerOtp(buyerPhone);
      if (!otp.ok) {
        return NextResponse.json(
          {
            ok: false,
            needsOtp: true,
            orderId: order.id,
            phone: buyerPhone,
            message: otp.message || "تعذر إرسال كود واتساب. حاول مرة أخرى.",
          },
          { status: 502 },
        );
      }

      return NextResponse.json({
        ok: true,
        needsOtp: true,
        orderId: order.id,
        phone: buyerPhone,
        purpose: otp.purpose,
        expiresInMinutes: otp.expiresInMinutes,
        message: "تم حفظ بياناتك. أدخل كود واتساب لتأكيد الرقم قبل الدفع.",
      });
    } catch (error) {
      return NextResponse.json(
        {
          ok: false,
          needsOtp: true,
          orderId: order.id,
          phone: buyerPhone,
          message: error instanceof Error ? error.message : "تعذر إرسال كود واتساب.",
        },
        { status: 502 },
      );
    }
  }

  const wallet = await getBuyerWalletSnapshot(buyer.id);
  return NextResponse.json({
    ...paymentPayload(order),
    buyer: buyerSessionFromUser(buyer),
    walletAvailable: wallet.wallet.availableBalance,
  });
}
