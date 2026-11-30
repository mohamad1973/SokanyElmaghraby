import "server-only";

import { captureDeskReturnFromConfirmation } from "@/lib/cs/bosta-return-capture";
import { ensureCsTables } from "@/lib/cs/agents";
import { CS_CONFIRMATION_STATUS } from "@/lib/cs/checklist";
import { markCourierOutcome } from "@/lib/cs/courier-dispatch";
import { markMonaOutcome, markMonaSupervisorResult } from "@/lib/cs/mona-courier";
import { extractOrderLines, type WaybillPackageLine } from "@/lib/cs/waybill-packages";
import { applySupervisorOrderResult } from "@/lib/cs/temima-settlement";
import { getPrismaClient } from "@/lib/db";

export type PartialLineOutcome = "delivered" | "refused";

export type PartialLineMark = {
  index: number;
  outcome: PartialLineOutcome;
};

export type PartialDeliveryChannel = "temima" | "temima_courier" | "mona" | "mona_courier";

export type PartialDeliveryLineView = WaybillPackageLine & {
  outcome?: PartialLineOutcome | null;
};

function money(value: unknown) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

function apportion(lines: WaybillPackageLine[], orderBase: number) {
  const sum = lines.reduce((acc, line) => acc + Math.max(0, line.lineTotal), 0);
  if (sum > 0) return lines.map((line) => ({ ...line, lineTotal: money(line.lineTotal) }));
  const qty = lines.reduce((acc, line) => acc + Math.max(1, line.quantity), 0);
  if (qty <= 0 || orderBase <= 0) return lines.map((line) => ({ ...line, lineTotal: 0 }));
  let assigned = 0;
  return lines.map((line, i) => {
    if (i === lines.length - 1) {
      return { ...line, lineTotal: money(orderBase - assigned) };
    }
    const share = money((orderBase * Math.max(1, line.quantity)) / qty);
    assigned += share;
    return { ...line, lineTotal: share };
  });
}

export async function listPartialDeliveryLines(confirmationId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();
  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    select: { id: true, wooOrderNumber: true, customerSnapshot: true },
  });
  if (!row) return { ok: false as const, message: "الأوردر غير موجود." };
  const snap = (row.customerSnapshot || {}) as Record<string, unknown>;
  const base = money(snap.waybillTotal ?? snap.wooTotal ?? snap.total);
  const lines = apportion(extractOrderLines(snap), base);
  const prior = (snap.partialDelivery || null) as
    | { marks?: Array<{ index: number; outcome: string }> }
    | null;
  const markMap = new Map(
    (prior?.marks || [])
      .filter((m) => m && (m.outcome === "delivered" || m.outcome === "refused"))
      .map((m) => [Number(m.index), m.outcome as PartialLineOutcome]),
  );
  return {
    ok: true as const,
    confirmationId: row.id,
    wooOrderNumber: row.wooOrderNumber,
    lines: lines.map((line) => ({
      ...line,
      outcome: markMap.get(line.index) || null,
    })) as PartialDeliveryLineView[],
  };
}

async function nextPartialSeq(parentId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return 1;
  const count = await prisma.csOrderConfirmation.count({
    where: { parentConfirmationId: parentId },
  });
  return count + 1;
}

async function createPartialRefuseChild(input: {
  parentId: number;
  agentId: number;
  refusedLines: WaybillPackageLine[];
  refuseTotal: number;
  channel: PartialDeliveryChannel;
  monaCourierId: number | null;
  shippingCompany: string | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };

  const parent = await prisma.csOrderConfirmation.findUnique({
    where: { id: input.parentId },
    include: { answers: true },
  });
  if (!parent) return { ok: false as const, message: "الأوردر الأصلي غير موجود." };
  const parentTyped = parent as { parentConfirmationId?: number | null };
  if (parentTyped.parentConfirmationId) {
    return { ok: false as const, message: "لا يمكن تسليم جزئي من أوردر فرعي." };
  }

  const parentSnap = (parent.customerSnapshot || {}) as Record<string, unknown>;
  const answerMap = new Map(parent.answers.map((row) => [row.itemKey, row]));
  const textAnswer = (key: string) => String(answerMap.get(key)?.value || "").trim();
  const customerName =
    textAnswer("customer_name") || String(parentSnap.customerName || "").trim();
  const phone = textAnswer("primary_phone") || String(parentSnap.phone || "").trim();
  const address = textAnswer("address_complete") || String(parentSnap.address || "").trim();
  const governorate =
    textAnswer("governorate_confirm") || String(parentSnap.governorate || "").trim();
  const area = textAnswer("area_confirm") || String(parentSnap.area || "").trim();

  const seq = await nextPartialSeq(parent.id);
  const wooOrderNumber = `${parent.wooOrderNumber}-P${seq}`;
  const wooOrderId = 1_900_000_000 + (parent.id % 1_000_000) * 100 + Math.min(99, seq);
  const now = new Date();
  const refuseTotal = money(input.refuseTotal);
  const items = input.refusedLines.map((line) => ({
    name: `${line.name} (رفض جزئي)`,
    quantity: line.quantity,
    sku: line.sku || "",
    total: String(line.lineTotal),
    role: "return",
  }));

  const desk =
    input.channel === "mona" || input.channel === "mona_courier"
      ? String(input.shippingCompany || "").trim() || "momen"
      : "sayed_temima";

  const snapshot = {
    customerName,
    phone,
    address,
    governorate,
    area,
    addressFull: [address, area, governorate].filter(Boolean).join(" — "),
    total: "0",
    wooTotal: "0",
    waybillTotal: "0",
    paymentMethod: "الدفع عند الاستلام",
    paymentMethodId: "cod",
    paymentState: "cod" as const,
    wooStatus: "processing",
    datePaid: null,
    dateCreated: String(parentSnap.dateCreated || "").trim() || now.toISOString(),
    number: wooOrderNumber,
    items,
    fulfillmentKind: "return",
    partialRefuse: true,
    partialRefuseGoodsValue: refuseTotal,
    parentConfirmationId: parent.id,
    parentWooOrderNumber: parent.wooOrderNumber,
    note: `تسليم جزئي — رفض من أوردر #${parent.wooOrderNumber}`,
  };

  const created = await prisma.csOrderConfirmation.create({
    data: {
      wooOrderId,
      wooOrderNumber,
      status: CS_CONFIRMATION_STATUS.CONFIRMED,
      assignedAgentId: parent.assignedAgentId || input.agentId,
      confirmedByAgentId: input.agentId,
      customerSnapshot: snapshot,
      shippingCompany: desk === "sayed_temima" ? "sayed_temima" : desk,
      confirmedAt: parent.confirmedAt || now,
      shippingAssignedAt: now,
      handedToCarrier: true,
      handedToCarrierAt: now,
      parentConfirmationId: parent.id,
      fulfillmentKind: "return",
      ...(input.monaCourierId
        ? {
            monaCourierId: input.monaCourierId,
            monaAssignedAt: now,
            monaOutcome: "refused",
            monaRefusalReason: "تسليم جزئي — رفض أصناف",
            monaSupervisorResult: "refused",
          }
        : {}),
      ...(desk === "sayed_temima"
        ? {
            temimaSupervisorResult: "return",
          }
        : {}),
    } as never,
  });

  for (const row of [
    { itemKey: "customer_name", value: customerName },
    { itemKey: "primary_phone", value: phone },
    { itemKey: "address_complete", value: address },
    { itemKey: "governorate_confirm", value: governorate },
    { itemKey: "area_confirm", value: area || governorate },
    {
      itemKey: "address_landmarks",
      value: `تسليم جزئي — رفض من #${parent.wooOrderNumber}`,
    },
  ]) {
    if (!row.value) continue;
    await prisma.csChecklistAnswer.create({
      data: {
        confirmationId: created.id,
        itemKey: row.itemKey,
        confirmed: true,
        value: row.value,
      },
    });
  }

  if (desk === "sayed_temima") {
    await applySupervisorOrderResult({
      confirmationId: created.id,
      result: "returned",
      agentId: input.agentId,
      allowClosed: true,
    });
  } else {
    await captureDeskReturnFromConfirmation(created.id);
  }

  return { ok: true as const, childId: created.id, wooOrderNumber };
}

export async function applyPartialDelivery(input: {
  confirmationId: number;
  agentId: number;
  marks: PartialLineMark[];
  channel: PartialDeliveryChannel;
  courierId?: number | null;
  reason?: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureCsTables();

  const confirmationId = Number(input.confirmationId);
  if (!Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: false as const, message: "الأوردر غير موجود." };
  }

  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
  });
  if (!row) return { ok: false as const, message: "الأوردر غير موجود." };
  const typed = row as {
    parentConfirmationId?: number | null;
    shippingCompany?: string | null;
    monaCourierId?: number | null;
    courierAgentId?: number | null;
  };
  if (typed.parentConfirmationId) {
    return { ok: false as const, message: "لا يمكن تسليم جزئي من أوردر فرعي." };
  }

  const snap = (row.customerSnapshot || {}) as Record<string, unknown>;
  if (snap.partialDelivery && (snap.partialDelivery as { refusedChildId?: number }).refusedChildId) {
    return { ok: false as const, message: "الأوردر عليه تسليم جزئي بالفعل." };
  }

  const base = money(snap.waybillTotal ?? snap.wooTotal ?? snap.total);
  const lines = apportion(extractOrderLines(snap), base);
  if (lines.length < 2) {
    return { ok: false as const, message: "التسليم الجزئي محتاج صنفين على الأقل." };
  }

  const markMap = new Map<number, PartialLineOutcome>();
  for (const mark of input.marks || []) {
    if (mark.outcome !== "delivered" && mark.outcome !== "refused") continue;
    markMap.set(Number(mark.index), mark.outcome);
  }
  for (const line of lines) {
    if (!markMap.has(line.index)) {
      return { ok: false as const, message: `علِّم نتيجة لكل صنف (ناقص: ${line.name}).` };
    }
  }

  const deliveredLines = lines.filter((line) => markMap.get(line.index) === "delivered");
  const refusedLines = lines.filter((line) => markMap.get(line.index) === "refused");
  if (!deliveredLines.length || !refusedLines.length) {
    return { ok: false as const, message: "لازم يكون فيه أصناف تم بنجاح وأصناف مرفوضة." };
  }

  const successTotal = money(deliveredLines.reduce((acc, line) => acc + line.lineTotal, 0));
  const refuseTotal = money(refusedLines.reduce((acc, line) => acc + line.lineTotal, 0));
  if (successTotal <= 0) {
    return { ok: false as const, message: "قيمة الأصناف المسلَّمة صفر — راجع أسعار الأصناف." };
  }

  const child = await createPartialRefuseChild({
    parentId: confirmationId,
    agentId: input.agentId,
    refusedLines,
    refuseTotal,
    channel: input.channel,
    monaCourierId:
      input.channel === "mona" || input.channel === "mona_courier"
        ? typed.monaCourierId || Number(input.courierId) || null
        : null,
    shippingCompany: typed.shippingCompany || null,
  });
  if (!child.ok) return child;

  const nextSnap: Record<string, unknown> = {
    ...snap,
    waybillTotal: String(successTotal),
    partialDelivery: {
      at: new Date().toISOString(),
      successTotal,
      refuseTotal,
      originalTotal: base,
      refusedChildId: child.childId,
      refusedWooOrderNumber: child.wooOrderNumber,
      marks: lines.map((line) => ({
        index: line.index,
        name: line.name,
        quantity: line.quantity,
        lineTotal: line.lineTotal,
        outcome: markMap.get(line.index),
      })),
      reason: String(input.reason || "").trim() || "تسليم جزئي",
    },
  };

  await prisma.csOrderConfirmation.update({
    where: { id: confirmationId },
    data: { customerSnapshot: nextSnap } as never,
  });

  if (input.channel === "temima" || input.channel === "temima_courier") {
    if (input.channel === "temima_courier") {
      const courierId = Number(input.courierId) || Number(typed.courierAgentId) || 0;
      if (courierId) {
        const field = await markCourierOutcome(
          confirmationId,
          courierId,
          "delivered",
          input.reason,
        );
        if (!field.ok) return field;
      }
    }
    const marked = await applySupervisorOrderResult({
      confirmationId,
      result: "delivered",
      agentId: input.agentId,
      allowClosed: true,
    });
    if (!marked.ok) return marked;
    // Frozen sheet totals otherwise keep the full order value after partial success.
    await prisma.$executeRaw`
      UPDATE CsCarrierWeekLine
      SET orderTotal = ${successTotal}
      WHERE confirmationId = ${confirmationId}
    `;
  } else if (input.channel === "mona_courier") {
    const courierId = Number(input.courierId) || Number(typed.monaCourierId) || 0;
    if (!courierId) return { ok: false as const, message: "المندوب غير معروف." };
    const field = await markMonaOutcome({
      confirmationId,
      courierId,
      outcome: "delivered",
      reason: input.reason,
    });
    if (!field.ok) return field;
  } else {
    const marked = await markMonaSupervisorResult(confirmationId, "delivered");
    if (!marked.ok) return marked;
  }

  return {
    ok: true as const,
    message: `تسليم جزئي: نجاح ${successTotal} ج.م · رفض في #${child.wooOrderNumber}`,
    successTotal,
    refuseTotal,
    refusedChildId: child.childId,
    refusedWooOrderNumber: child.wooOrderNumber,
  };
}
