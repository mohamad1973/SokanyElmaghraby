import { NextResponse } from "next/server";

import { getPrismaClient } from "@/lib/db";
import { GB_APPROVAL_STATUS } from "@/lib/group-buy/constants";
import { ensureGbGradeWarrantyColumns } from "@/lib/group-buy/ensure-grade-warranty";
import { parseGradeWarranty } from "@/lib/group-buy/grade-warranty";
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

  const productName = body?.productName?.trim();
  const productType = body?.productType?.trim() || "منتج";
  const suggestedQuantity = Number(body?.suggestedQuantity || 0);
  const suggestedGroupPrice = Number(body?.suggestedGroupPrice || 0);
  const productImageUrl = toAbsoluteMediaUrl(String(body?.productImageUrl || "").trim());

  if (!productName || suggestedQuantity < 1 || suggestedGroupPrice <= 0) {
    return NextResponse.json(
      { message: "اسم المنتج والكمية والسعر الجماعي مطلوبة." },
      { status: 400 },
    );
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

  try {
    await ensureGbGradeWarrantyColumns();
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
      productType,
      productDescription: body?.productDescription?.trim() || "",
      suggestedQuantity,
      suggestedRetailPrice: body?.suggestedRetailPrice ? Number(body.suggestedRetailPrice) : null,
      suggestedGroupPrice,
      vendorSettlementUnitPrice: settlement,
      productImageUrl,
      status: GB_APPROVAL_STATUS.PENDING,
      ...specs,
    },
  });

  return NextResponse.json({ ok: true, submission });
}
