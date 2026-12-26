import { NextResponse } from "next/server";

import { getPrismaClient } from "@/lib/db";
import { GB_APPROVAL_STATUS } from "@/lib/group-buy/constants";
import { ensureGbGradeWarrantyColumns } from "@/lib/group-buy/ensure-grade-warranty";
import { parseGradeWarranty } from "@/lib/group-buy/grade-warranty";
import { getVendorSession } from "@/lib/vendor-account";
import { isValidProductImageUrl, toAbsoluteMediaUrl } from "@/lib/vendor-image-upload";

const EDITABLE: Set<string> = new Set([
  GB_APPROVAL_STATUS.PENDING,
  GB_APPROVAL_STATUS.NEEDS_REVISION,
  GB_APPROVAL_STATUS.REJECTED,
]);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getVendorSession();
  if (!session) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return NextResponse.json({ message: "تعذر الاتصال بقاعدة البيانات." }, { status: 503 });
  }

  const { id } = await context.params;
  const existing = await prisma.gbProductSubmission.findUnique({ where: { id } });
  if (!existing || existing.vendorId !== session.userId) {
    return NextResponse.json({ message: "العرض غير موجود." }, { status: 404 });
  }
  if (!EDITABLE.has(existing.status)) {
    return NextResponse.json({ message: "لا يمكن تعديل هذا العرض بعد الموافقة." }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as {
    productName?: string;
    productType?: string;
    productDescription?: string;
    suggestedQuantity?: number;
    suggestedRetailPrice?: number;
    suggestedGroupPrice?: number;
    productImageUrl?: string;
    grade?: string;
    warrantyPeriod?: string;
    warrantyType?: string;
    defectNature?: string;
    outletDefect?: string;
  } | null;

  const productName = body?.productName?.trim() || existing.productName;
  const productType = body?.productType?.trim() || existing.productType;
  const suggestedQuantity = Number(body?.suggestedQuantity ?? existing.suggestedQuantity);
  const suggestedGroupPrice = Number(
    body?.suggestedGroupPrice ?? existing.suggestedGroupPrice ?? 0,
  );
  const productImageUrl = toAbsoluteMediaUrl(
    String(body?.productImageUrl ?? existing.productImageUrl ?? "").trim(),
  );

  if (!productName || suggestedQuantity < 1 || suggestedGroupPrice <= 0) {
    return NextResponse.json({ message: "بيانات المنتج غير مكتملة." }, { status: 400 });
  }
  if (!isValidProductImageUrl(productImageUrl)) {
    return NextResponse.json({ message: "صورة المنتج مطلوبة." }, { status: 400 });
  }

  let specs;
  try {
    specs = parseGradeWarranty({
      grade: body?.grade ?? existing.productCondition,
      warrantyPeriod: body?.warrantyPeriod ?? existing.warrantyPeriod,
      warrantyType: body?.warrantyType ?? existing.warrantyType,
      defectNature: body?.defectNature ?? existing.defectNature,
      outletDefect: body?.outletDefect ?? existing.outletDefect,
    });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "بيانات الفرز والضمان غير مكتملة." },
      { status: 400 },
    );
  }

  try {
    await ensureGbGradeWarrantyColumns();
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر تجهيز حقول الفرز والضمان." },
      { status: 500 },
    );
  }

  const settlement = Math.round(suggestedGroupPrice * 0.86 * 100) / 100;

  const submission = await prisma.gbProductSubmission.update({
    where: { id },
    data: {
      productName,
      productType,
      productDescription:
        body?.productDescription !== undefined
          ? String(body.productDescription || "").trim()
          : existing.productDescription,
      suggestedQuantity,
      suggestedRetailPrice:
        body?.suggestedRetailPrice !== undefined
          ? Number(body.suggestedRetailPrice) || null
          : existing.suggestedRetailPrice,
      suggestedGroupPrice,
      vendorSettlementUnitPrice: settlement,
      productImageUrl,
      status: GB_APPROVAL_STATUS.PENDING,
      adminNote: null,
      reviewedAt: null,
      ...specs,
    },
  });

  return NextResponse.json({ ok: true, submission });
}
