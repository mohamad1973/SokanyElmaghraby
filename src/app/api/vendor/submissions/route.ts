import { NextResponse } from "next/server";

import { getPrismaClient } from "@/lib/db";
import { GB_APPROVAL_STATUS, GB_LISTING_KIND } from "@/lib/group-buy/constants";
import { ensureGbGradeWarrantyColumns } from "@/lib/group-buy/ensure-grade-warranty";
import { ensureGbListingColumns } from "@/lib/group-buy/ensure-listing-columns";
import { parseGradeWarranty } from "@/lib/group-buy/grade-warranty";
import { parseFakeReservedQuantity } from "@/lib/group-buy/campaign-qty";
import { normalizeListingKind, parseListingCategory } from "@/lib/group-buy/listing-kind";
import { parseProductContent, type ProductContentInput } from "@/lib/group-buy/product-content";
import { getVendorSession, isVendorApproved } from "@/lib/vendor-account";
import { isValidProductImageUrl, toAbsoluteMediaUrl } from "@/lib/vendor-image-upload";

export async function GET() {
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
  } catch {
    // listing can still work if columns already exist
  }

  const submissions = await prisma.gbProductSubmission.findMany({
    where: { vendorId: session.userId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return NextResponse.json({ ok: true, submissions });
}

export async function POST(request: Request) {
  const session = await getVendorSession();
  if (!session) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return NextResponse.json({ message: "تعذر الاتصال بقاعدة البيانات." }, { status: 503 });
  }

  const profile = await prisma.gbVendorProfile.findUnique({ where: { userId: session.userId } });
  if (!isVendorApproved(profile?.status)) {
    return NextResponse.json({ message: "حساب الفيندور بانتظار موافقة الإدارة." }, { status: 403 });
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

  const productName = body?.productName?.trim();
  const productType = body?.productType?.trim() || "منتج";
  const suggestedQuantity = Number(body?.suggestedQuantity || 0);
  const suggestedRetailPrice = Number(body?.suggestedRetailPrice || 0);
  const productImageUrl = toAbsoluteMediaUrl(String(body?.productImageUrl || "").trim());

  if (!normalizeListingKind(body?.listingKind)) {
    return NextResponse.json(
      { message: "اختار نوع الإدراج: شراء جماعي أو منتج عادي في المنيو." },
      { status: 400 },
    );
  }

  let listing;
  try {
    listing = parseListingCategory(body || {});
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تصنيف المنيو مطلوب." },
      { status: 400 },
    );
  }

  const isCatalog = listing.listingKind === GB_LISTING_KIND.CATALOG;
  const suggestedGroupPrice = isCatalog
    ? suggestedRetailPrice
    : Number(body?.suggestedGroupPrice || 0);

  if (!productName || suggestedQuantity < 1) {
    return NextResponse.json({ message: "اسم المنتج والكمية مطلوبان." }, { status: 400 });
  }
  if (isCatalog && suggestedRetailPrice <= 0) {
    return NextResponse.json({ message: "سعر البيع مطلوب للمنتج العادي." }, { status: 400 });
  }
  if (!isCatalog && suggestedGroupPrice <= 0) {
    return NextResponse.json(
      { message: "اسم المنتج والكمية والسعر الجماعي مطلوبة." },
      { status: 400 },
    );
  }

  let fakeReservedQuantity = 0;
  if (!isCatalog) {
    try {
      fakeReservedQuantity = parseFakeReservedQuantity(body?.fakeReservedQuantity, suggestedQuantity);
    } catch (error) {
      return NextResponse.json(
        { message: error instanceof Error ? error.message : "المحجوز الوهمي غير صالح." },
        { status: 400 },
      );
    }
  }
  if (!isValidProductImageUrl(productImageUrl)) {
    return NextResponse.json({ message: "صورة المنتج مطلوبة (رفع أو رابط صالح)." }, { status: 400 });
  }

  let specs;
  try {
    specs = parseGradeWarranty(body || {});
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

  try {
    await ensureGbGradeWarrantyColumns();
    await ensureGbListingColumns();
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر تجهيز حقول الفرز والضمان." },
      { status: 500 },
    );
  }

  const settlement = Math.round(suggestedGroupPrice * 0.86 * 100) / 100;

  const submission = await prisma.gbProductSubmission.create({
    data: {
      vendorId: session.userId,
      productName,
      productType: isCatalog ? listing.menuCategoryTitle || productType : productType,
      productDescription: body?.productDescription?.trim() || "",
      suggestedQuantity,
      suggestedRetailPrice: suggestedRetailPrice > 0 ? suggestedRetailPrice : null,
      suggestedGroupPrice,
      vendorSettlementUnitPrice: settlement,
      productImageUrl,
      status: GB_APPROVAL_STATUS.PENDING,
      ...specs,
      ...listing,
      ...content,
      fakeReservedQuantity,
    },
  });

  return NextResponse.json({ ok: true, submission });
}
