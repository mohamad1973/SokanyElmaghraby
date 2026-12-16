import { NextResponse } from "next/server";

import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import {
  GB_APPROVAL_STATUS,
  GB_CAMPAIGN_OUTCOME,
  GB_DEPOSIT_PERCENT,
  GB_ORDER_STATUS,
  GB_ROLES,
} from "@/lib/group-buy/constants";
import { getGroupBuyDepositPaymentMethods } from "@/lib/group-buy/deposit-payment";
import { ensureGbOrderShippingColumns } from "@/lib/group-buy/ensure-order-shipping";
import { buildOutletOrderNote, outletLotFromSubmission } from "@/lib/group-buy/outlet-lot";
import bcrypt from "bcryptjs";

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
  } catch (error) {
    console.error("[group-buy/reserve] ensure shipping columns failed", error);
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  const submissionId = body.submissionId?.trim();
  const quantity = Math.floor(Number(body.quantity || 0));
  const buyerPhone = body.buyerPhone?.replace(/\D/g, "") || "";
  const buyerName = String(body.buyerName || "").trim();
  const governorate = String(body.governorate || "").trim();
  const area = String(body.area || "").trim();
  const address = String(body.address || "").trim();
  const customerNote = String(body.customerNote || "").trim();

  if (
    !submissionId ||
    quantity < 1 ||
    buyerPhone.length < 10 ||
    !buyerName ||
    !governorate ||
    !area ||
    !address
  ) {
    return NextResponse.json(
      { message: "أدخل الكمية والاسم والموبايل والمحافظة والمنطقة والعنوان." },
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

  const remaining = submission.suggestedQuantity - submission.reservedQuantity;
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
    stampMethod: outlet.stampMethod,
    outletKind: outlet.outletKind,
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

  const username = `buyer_${buyerPhone}`;
  let buyer = await prisma.gbUser.findUnique({ where: { username } });
  if (!buyer) {
    buyer = await prisma.gbUser.create({
      data: {
        username,
        passwordHash: await bcrypt.hash(buyerPhone.slice(-6) + "_tmp", 10),
        role: GB_ROLES.BUYER,
        phone: buyerPhone,
      },
    });
  }

  // Quantity is NOT deducted until admin confirms deposit payment.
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
    },
  });

  const pay = getGroupBuyDepositPaymentMethods();

  return NextResponse.json({
    ok: true,
    orderId: order.id,
    depositAmount,
    codAmount,
    lineTotal,
    orderNote: noteWithBuyer || null,
    instapayUrl: pay.instapayUrl,
    vodafoneUrl: pay.vodafoneUrl,
    message: "تم تسجيل الحجز. ادفع العربون الآن عبر إنستا باي أو فودافون كاش، ثم سنؤكد الكمية بعد استلام الدفع.",
  });
}
