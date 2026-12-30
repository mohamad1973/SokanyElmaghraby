import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import {
  GB_APPROVAL_STATUS,
  GB_CAMPAIGN_OUTCOME,
  TOOLIANO_HOUSE_VENDOR_ID,
} from "@/lib/group-buy/constants";
import { ensureGbGradeWarrantyColumns } from "@/lib/group-buy/ensure-grade-warranty";
import { gradeLabel, parseGradeWarranty } from "@/lib/group-buy/grade-warranty";
import { ensureGbListingColumns } from "@/lib/group-buy/ensure-listing-columns";
import { publishCatalogListingOnTooliano } from "@/lib/group-buy/catalog-products";
import { isCatalogListing } from "@/lib/group-buy/listing-kind";
import { deleteWooProduct, publishSubmissionToWoo } from "@/lib/group-buy/publish-woo";

type Body = {
  action?: "approve" | "reject" | "needs_revision" | "update_outlet" | "hide" | "delete";
  adminNote?: string;
  dealDurationDays?: number;
  isOutletLot?: boolean;
  outletDefect?: string;
  outletKind?: string;
  stampMethod?: string;
  warrantyMonths?: number | null;
  warrantyPeriod?: string;
  warrantyType?: string;
  defectNature?: string;
  grade?: string;
  maxQtyPerOrder?: number;
};

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "admin") {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return NextResponse.json({ message: "تعذر الاتصال بقاعدة البيانات." }, { status: 503 });
  }

  const { id } = await context.params;
  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    /* empty */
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

  const submission = await prisma.gbProductSubmission.findUnique({
    where: { id },
    include: { vendor: { include: { vendorProfile: true } } },
  });

  if (!submission) {
    return NextResponse.json({ message: "العرض غير موجود." }, { status: 404 });
  }

  if (body.action === "update_outlet") {
    let specs;
    try {
      specs = parseGradeWarranty({
        grade: body.grade,
        warrantyPeriod: body.warrantyPeriod,
        warrantyType: body.warrantyType,
        defectNature: body.defectNature,
        outletDefect: body.outletDefect,
      });
    } catch (error) {
      return NextResponse.json(
        { message: error instanceof Error ? error.message : "بيانات الفرز والضمان غير مكتملة." },
        { status: 400 },
      );
    }

    const updated = await prisma.gbProductSubmission.update({
      where: { id },
      data: {
        ...specs,
        maxQtyPerOrder: Math.max(1, Math.floor(Number(body.maxQtyPerOrder) || 3)),
      },
    });
    return NextResponse.json({ ok: true, submission: updated });
  }

  if (body.action === "delete") {
    if (submission.wooProductId) {
      const deleted = await deleteWooProduct(submission.wooProductId);
      if (!deleted.ok && !/404|invalid_id|woocommerce_rest_product_invalid_id/i.test(deleted.message)) {
        return NextResponse.json(
          { message: `تعذر حذف المنتج من الموقع: ${deleted.message}` },
          { status: 502 },
        );
      }
    }
    await prisma.gbProductSubmission.delete({ where: { id } });
    return NextResponse.json({ ok: true, deleted: true });
  }

  if (body.action === "hide") {
    if (isCatalogListing(submission.listingKind) && submission.wooProductId) {
      const deleted = await deleteWooProduct(submission.wooProductId);
      if (!deleted.ok && !/404|invalid_id|woocommerce_rest_product_invalid_id/i.test(deleted.message)) {
        return NextResponse.json(
          { message: `تعذر إخفاء المنتج من ووكومرس: ${deleted.message}` },
          { status: 502 },
        );
      }
    }
    await prisma.gbProductSubmission.update({
      where: { id },
      data: {
        publishedOnStore: false,
        adminHidden: true,
        adminNote: body.adminNote?.trim() || submission.adminNote,
        ...(isCatalogListing(submission.listingKind) ? { wooProductId: null, wooSyncStatus: "local" } : {}),
      },
    });
    return NextResponse.json({ ok: true, hidden: true });
  }

  if (body.action === "reject") {
    await prisma.gbProductSubmission.update({
      where: { id },
      data: {
        status: GB_APPROVAL_STATUS.REJECTED,
        adminNote: body.adminNote?.trim() || null,
        reviewedAt: new Date(),
        publishedOnStore: false,
      },
    });
    return NextResponse.json({ ok: true, status: GB_APPROVAL_STATUS.REJECTED });
  }

  if (body.action === "needs_revision") {
    const note = body.adminNote?.trim() || "";
    if (!note) {
      return NextResponse.json({ message: "اكتب ملاحظة التعديل المطلوبة." }, { status: 400 });
    }
    await prisma.gbProductSubmission.update({
      where: { id },
      data: {
        status: GB_APPROVAL_STATUS.NEEDS_REVISION,
        adminNote: note,
        reviewedAt: new Date(),
        publishedOnStore: false,
      },
    });
    return NextResponse.json({ ok: true, status: GB_APPROVAL_STATUS.NEEDS_REVISION });
  }

  const isSecondGrade =
    gradeLabel(submission) === "فرز تاني" ||
    submission.productCondition === "SECOND" ||
    submission.isOutletLot;
  if (isSecondGrade) {
    const defectNature = String(submission.defectNature || "").trim();
    const outletDefect = String(submission.outletDefect || "").trim();
    if (!defectNature) {
      return NextResponse.json(
        { message: "حدد طبيعة العيب: ظاهر أو خفي قبل الموافقة على فرز تاني." },
        { status: 400 },
      );
    }
    if (!outletDefect) {
      return NextResponse.json(
        { message: "اكتب وصف العيب قبل الموافقة على فرز تاني." },
        { status: 400 },
      );
    }
  }

  const vendorOk =
    submission.vendor.vendorProfile?.status === GB_APPROVAL_STATUS.APPROVED;
  if (!vendorOk && submission.vendor.vendorProfile) {
    await prisma.gbVendorProfile.update({
      where: { id: submission.vendor.vendorProfile.id },
      data: {
        status: GB_APPROVAL_STATUS.APPROVED,
        reviewedAt: new Date(),
      },
    });
  }

  const catalog = isCatalogListing(submission.listingKind);
  const days = Math.max(1, Number(body.dealDurationDays || submission.dealDurationDays || 7));
  const campaignEndsAt = catalog ? null : new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  const updated = await prisma.gbProductSubmission.update({
    where: { id },
    data: {
      status: GB_APPROVAL_STATUS.APPROVED,
      reviewedAt: new Date(),
      publishedOnStore: catalog ? false : true,
      adminHidden: false,
      dealDurationDays: days,
      campaignEndsAt,
      campaignOutcome: GB_CAMPAIGN_OUTCOME.ACTIVE,
      adminNote: body.adminNote?.trim() || null,
    },
  });

  if (catalog) {
    if (updated.wooProductId) {
      const deleted = await deleteWooProduct(updated.wooProductId);
      if (!deleted.ok && !/404|invalid_id|woocommerce_rest_product_invalid_id/i.test(deleted.message)) {
        return NextResponse.json(
          { message: `تعذر إزالة نسخة ووكومرس القديمة: ${deleted.message}` },
          { status: 502 },
        );
      }
      await prisma.gbProductSubmission.update({
        where: { id },
        data: { wooProductId: null },
      });
    }
    try {
      const local = await publishCatalogListingOnTooliano(updated.id);
      return NextResponse.json({
        ok: true,
        status: updated.status,
        campaignEndsAt: null,
        wooProductId: null,
        toolianoProductId: local.toolianoProductId,
        wooError: null,
      });
    } catch (error) {
      return NextResponse.json(
        { message: error instanceof Error ? error.message : "تعذر نشر المنتج على توليانو." },
        { status: 500 },
      );
    }
  }

  if (updated.vendorId === TOOLIANO_HOUSE_VENDOR_ID) {
    return NextResponse.json({
      ok: true,
      status: updated.status,
      campaignEndsAt: updated.campaignEndsAt,
      wooProductId: null,
      wooError: null,
    });
  }

  const woo = await publishSubmissionToWoo(updated);

  return NextResponse.json({
    ok: true,
    status: updated.status,
    campaignEndsAt: updated.campaignEndsAt,
    wooProductId: woo.ok ? woo.wooProductId : null,
    wooError: woo.ok ? null : woo.message,
  });
}
