import { NextResponse } from "next/server";

import { getPrismaClient } from "@/lib/db";
import { GB_APPROVAL_STATUS, GB_LISTING_KIND } from "@/lib/group-buy/constants";
import { ensureGbGradeWarrantyColumns } from "@/lib/group-buy/ensure-grade-warranty";
import { ensureGbListingColumns } from "@/lib/group-buy/ensure-listing-columns";
import { parseGradeWarranty } from "@/lib/group-buy/grade-warranty";
import { parseFakeReservedQuantity } from "@/lib/group-buy/campaign-qty";
import { normalizeListingKind, parseListingCategory } from "@/lib/group-buy/listing-kind";
import { parseProductContent, type ProductContentInput } from "@/lib/group-buy/product-content";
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

  try {
    await ensureGbGradeWarrantyColumns();
    await ensureGbListingColumns();
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر تجهيز حقول الفرز والضمان." },
      { status: 500 },
    );
  }

  const { id } = await context.params;
  const existing = await prisma.gbProductSubmission.findUnique({ where: { id } });
  if (!existing || existing.vendorId !== session.userId) {
    return NextResponse.json({ message: "العرض غير موجود." }, { status: 404 });
  }
  if (!EDITABLE.has(existing.status)) {
    return NextResponse.json({ message: "لا يمكن تعديل هذا العرض بعد الموافقة." }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as ({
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
    listingKind?: string;
    menuCategoryId?: number;
    menuCategorySlug?: string;
    menuCategoryTitle?: string;
    fakeReservedQuantity?: number;
  } & ProductContentInput) | null;

  const productName = body?.productName?.trim() || existing.productName;
  const productType = body?.productType?.trim() || existing.productType;
  const suggestedQuantity = Number(body?.suggestedQuantity ?? existing.suggestedQuantity);
  const suggestedRetailPrice = Number(
    body?.suggestedRetailPrice ?? existing.suggestedRetailPrice ?? 0,
  );
  const productImageUrl = toAbsoluteMediaUrl(
    String(body?.productImageUrl ?? existing.productImageUrl ?? "").trim(),
  );

  const listingKindInput = body?.listingKind ?? existing.listingKind;
  if (!normalizeListingKind(listingKindInput)) {
    return NextResponse.json(
      { message: "اختار نوع الإدراج: شراء جماعي أو منتج عادي في المنيو." },
      { status: 400 },
    );
  }

  let listing;
  try {
    listing = parseListingCategory({
      listingKind: listingKindInput,
      menuCategoryId: body?.menuCategoryId ?? existing.menuCategoryId,
      menuCategorySlug: body?.menuCategorySlug ?? existing.menuCategorySlug,
      menuCategoryTitle: body?.menuCategoryTitle ?? existing.menuCategoryTitle,
    });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تصنيف المنيو مطلوب." },
      { status: 400 },
    );
  }

  const isCatalog = listing.listingKind === GB_LISTING_KIND.CATALOG;
  const suggestedGroupPrice = isCatalog
    ? suggestedRetailPrice
    : Number(body?.suggestedGroupPrice ?? existing.suggestedGroupPrice ?? 0);

  if (!productName || suggestedQuantity < 1 || suggestedGroupPrice <= 0) {
    return NextResponse.json({ message: "بيانات المنتج غير مكتملة." }, { status: 400 });
  }
  if (isCatalog && suggestedRetailPrice <= 0) {
    return NextResponse.json({ message: "سعر البيع مطلوب للمنتج العادي." }, { status: 400 });
  }

  let fakeReservedQuantity = 0;
  if (!isCatalog) {
    try {
      fakeReservedQuantity = parseFakeReservedQuantity(
        body?.fakeReservedQuantity ?? existing.fakeReservedQuantity,
        suggestedQuantity,
      );
    } catch (error) {
      return NextResponse.json(
        { message: error instanceof Error ? error.message : "المحجوز الوهمي غير صالح." },
        { status: 400 },
      );
    }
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

  let content;
  try {
    content = parseProductContent(body, { productName, mainImage: productImageUrl });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "بيانات الصنف غير صالحة." },
      { status: 400 },
    );
  }

  const settlement = Math.round(suggestedGroupPrice * 0.86 * 100) / 100;

  const submission = await prisma.gbProductSubmission.update({
    where: { id },
    data: {
      productName,
      productType: isCatalog ? listing.menuCategoryTitle || productType : productType,
      productDescription:
        body?.productDescription !== undefined
          ? String(body.productDescription || "").trim()
          : existing.productDescription,
      suggestedQuantity,
      suggestedRetailPrice: suggestedRetailPrice > 0 ? suggestedRetailPrice : null,
      suggestedGroupPrice,
      vendorSettlementUnitPrice: settlement,
      productImageUrl,
      status: GB_APPROVAL_STATUS.PENDING,
      adminNote: null,
      reviewedAt: null,
      ...specs,
      ...listing,
      ...content,
      fakeReservedQuantity,
    },
  });

  return NextResponse.json({ ok: true, submission });
}
