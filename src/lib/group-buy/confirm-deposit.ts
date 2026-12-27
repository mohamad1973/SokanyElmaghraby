import "server-only";

import { getPrismaClient } from "@/lib/db";
import { GB_ORDER_STATUS } from "@/lib/group-buy/constants";
import { ensureBuyerWalletSchema } from "@/lib/group-buy/ensure-buyer-wallet";
import { campaignQtySnapshot } from "@/lib/group-buy/campaign-qty";
import { ensureGbListingColumns } from "@/lib/group-buy/ensure-listing-columns";
import { ensureGbOrderShippingColumns } from "@/lib/group-buy/ensure-order-shipping";
import { lockDepositForOrder } from "@/lib/group-buy/wallet";
import { createToolianoOrder } from "@/lib/tooliano-orders";

export async function confirmGroupBuyDeposit(orderId: string) {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false as const, status: 503, message: "تعذر الاتصال بقاعدة البيانات." };
  }

  try {
    await ensureGbOrderShippingColumns();
    await ensureBuyerWalletSchema();
    await ensureGbListingColumns();
  } catch (error) {
    console.error("[confirm-deposit] ensure columns failed", error);
  }

  const order = await prisma.gbGroupBuyOrder.findUnique({
    where: { id: orderId },
    include: { submission: true, buyer: true },
  });

  if (!order) {
    return { ok: false as const, status: 404, message: "الحجز غير موجود." };
  }

  if (order.status !== GB_ORDER_STATUS.PENDING_PAYMENT) {
    return {
      ok: false as const,
      status: 400,
      message: `الحجز بحالة ${order.status} — التأكيد للعربون المعلّق فقط.`,
    };
  }

  if (order.toolianoOrderId) {
    return {
      ok: false as const,
      status: 400,
      message: "تم إنشاء طلب أدمن لهذا الحجز مسبقًا.",
      toolianoOrderId: order.toolianoOrderId,
    };
  }

  const customerName = String(order.customerName || order.buyer.phone || "").trim();
  const phone = String(order.phone || order.buyer.phone || "").trim();
  const governorate = String(order.governorate || "").trim();
  const area = String(order.area || "").trim();
  const address = String(order.address || "").trim();

  if (!customerName || !phone || !governorate || !area || !address) {
    return {
      ok: false as const,
      status: 400,
      message:
        "بيانات الشحن ناقصة على هذا الحجز (اسم/موبايل/محافظة/منطقة/عنوان). اطلب من العميل إعادة الحجز بالعنوان الكامل.",
    };
  }

  const submission = order.submission;
  const remaining = campaignQtySnapshot(submission).remaining;
  if (order.quantity > remaining) {
    return {
      ok: false as const,
      status: 400,
      message: `المتبقي في الحملة ${Math.max(0, remaining)} فقط — لا يمكن تأكيد كمية ${order.quantity}.`,
    };
  }

  const adminNote = [
    `شراء جماعي — حجز ${order.id}`,
    `عربون مدفوع: ${order.depositAmount} ج.م`,
    order.depositPaidViaWallet ? "العربون مدفوع من والِت المشتري" : null,
    `إجمالي الحملة: ${order.lineTotal} ج.م`,
    `متبقي COD: ${order.codAmount} ج.م`,
    order.orderNote,
    order.customerNote ? `ملاحظة العميل: ${order.customerNote}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

  const created = await createToolianoOrder({
    name: customerName,
    phone,
    governorate,
    area,
    address,
    note: adminNote,
    paymentMethod: "cod",
    totalOverride: order.codAmount,
    items: [
      {
        productId: submission.wooProductId && submission.wooProductId > 0 ? submission.wooProductId : 0,
        quantity: order.quantity,
        price: String(order.unitGroupPrice),
        name: submission.productName,
      },
    ],
  });

  if (!created.ok) {
    return { ok: false as const, status: 500, message: created.message };
  }

  await prisma.$transaction([
    prisma.gbGroupBuyOrder.update({
      where: { id: order.id },
      data: {
        status: GB_ORDER_STATUS.RESERVED_COD,
        toolianoOrderId: created.order.id,
      },
    }),
    prisma.gbProductSubmission.update({
      where: { id: order.submissionId },
      data: { reservedQuantity: { increment: order.quantity } },
    }),
  ]);

  try {
    await lockDepositForOrder(order.id);
  } catch (error) {
    console.error("[confirm-deposit] wallet lock failed", error);
  }

  return {
    ok: true as const,
    status: 200,
    message: "تم تأكيد العربون وخصم الكمية وإنشاء طلب في لوحة الأدمن.",
    toolianoOrderId: created.order.id,
    orderNumber: created.order.orderNumber,
  };
}
