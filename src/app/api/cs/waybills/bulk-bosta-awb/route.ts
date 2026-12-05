import { NextResponse } from "next/server";

import {
  alignCsBostaWaybillBeforePrint,
  ensureBostaCodAligned,
  ensureBostaDescriptionAligned,
  ensureBostaPlaceAligned,
} from "@/lib/cs/bosta-waybill";
import { markWaybillsPrinted } from "@/lib/cs/bulk-waybill-print";
import { usesSokanyWaybillPrint } from "@/lib/cs/sokany-waybill-types";
import { ensureSplitBostaCodAligned, listWaybillPackages } from "@/lib/cs/waybill-packages";
import { isHomeConfirmOnlyAgent } from "@/lib/cs/home-confirm";
import { recordOrderActivityMany } from "@/lib/cs/order-activity";
import { getPrismaClient } from "@/lib/db";
import { fetchBostaAwbPdfMany } from "@/lib/shipping/bosta-client";
import { requireCsSession } from "@/lib/session-guards";

export async function POST(request: Request) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  if (await isHomeConfirmOnlyAgent(session.user.csAgentId)) {
    return NextResponse.json({ message: "غير مصرح لتأكيدات المنزل." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as {
    trackings?: unknown;
    confirmationIds?: unknown;
  } | null;

  const trackings = Array.isArray(body?.trackings)
    ? body!.trackings.map((t) => String(t || "").trim()).filter(Boolean)
    : [];
  const confirmationIds = Array.isArray(body?.confirmationIds)
    ? body!.confirmationIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)
    : [];

  if (!trackings.length) {
    return NextResponse.json({ message: "مفيش أرقام تراك للطباعة." }, { status: 400 });
  }

  const prisma = getPrismaClient();
  const idsToAlign = [...confirmationIds];
  if (prisma && !idsToAlign.length && trackings.length) {
    const rows = await prisma.csOrderConfirmation.findMany({
      where: { trackingNumber: { in: trackings } },
      select: { id: true, trackingNumber: true },
    });
    for (const row of rows) {
      if (Number.isInteger(row.id) && row.id > 0) idsToAlign.push(row.id);
    }
  }

  const printTrackings = [...trackings];
  const skipped: Array<{ confirmationId: number; tracking: string; message: string }> = [];
  for (const confirmationId of [...new Set(idsToAlign)]) {
    const companyRow = prisma
      ? await prisma.csOrderConfirmation.findUnique({
          where: { id: confirmationId },
          select: { shippingCompany: true, trackingNumber: true },
        })
      : null;
    if (usesSokanyWaybillPrint(companyRow?.shippingCompany)) {
      const tracking = String(companyRow?.trackingNumber || "").trim();
      skipped.push({
        confirmationId,
        tracking,
        message: "الأوردر على شركة شحن سوكاني. اطبعي بوالص الأجزاء من بوليصة سوكاني.",
      });
      const packages = await listWaybillPackages(confirmationId);
      const remove = new Set(
        [tracking, ...packages.map((pkg) => String(pkg.tracking || "").trim())].filter(Boolean),
      );
      for (let i = printTrackings.length - 1; i >= 0; i -= 1) {
        if (remove.has(printTrackings[i]) || printTrackings[i].startsWith("SK-")) {
          printTrackings.splice(i, 1);
        }
      }
      continue;
    }
    const packages = await listWaybillPackages(confirmationId);
    if (packages.length >= 2) {
      const split = await ensureSplitBostaCodAligned(confirmationId);
      for (const fail of split.failed) {
        skipped.push({ confirmationId, tracking: fail.tracking, message: fail.message });
      }
      const describedSplit = await ensureBostaDescriptionAligned(confirmationId);
      if (!describedSplit.ok) {
        skipped.push({
          confirmationId,
          tracking: String(companyRow?.trackingNumber || "").trim(),
          message: describedSplit.message || "وصف الشحنة فاضي على بوسطة.",
        });
        const remove = new Set(
          [
            String(companyRow?.trackingNumber || "").trim(),
            ...packages.map((pkg) => String(pkg.tracking || "").trim()),
          ].filter(Boolean),
        );
        for (let i = printTrackings.length - 1; i >= 0; i -= 1) {
          if (remove.has(printTrackings[i])) printTrackings.splice(i, 1);
        }
      }
      continue;
    }
    const align = await ensureBostaCodAligned(confirmationId);
    const staleCod =
      align.expectedCod != null &&
      align.liveCod != null &&
      Math.abs(align.liveCod - align.expectedCod) >= 1;
    if ((!align.ok && align.message) || staleCod) {
      const row = prisma
        ? await prisma.csOrderConfirmation.findUnique({
            where: { id: confirmationId },
            select: { trackingNumber: true },
          })
        : null;
      const tracking = String(row?.trackingNumber || "").trim();
      skipped.push({
        confirmationId,
        tracking,
        message:
          align.message ||
          `قيمة التحصيل على بوسطة (${align.liveCod}) مش مطابقة للمطلوب (${align.expectedCod}).`,
      });
      if (tracking) {
        const idx = printTrackings.indexOf(tracking);
        if (idx >= 0) printTrackings.splice(idx, 1);
      }
      continue;
    }
    await alignCsBostaWaybillBeforePrint(confirmationId);
    const described = await ensureBostaDescriptionAligned(confirmationId);
    if (!described.ok) {
      const row = prisma
        ? await prisma.csOrderConfirmation.findUnique({
            where: { id: confirmationId },
            select: { trackingNumber: true },
          })
        : null;
      const tracking = String(row?.trackingNumber || "").trim();
      skipped.push({
        confirmationId,
        tracking,
        message: described.message || "وصف الشحنة فاضي على بوسطة.",
      });
      if (tracking) {
        const idx = printTrackings.indexOf(tracking);
        if (idx >= 0) printTrackings.splice(idx, 1);
      }
      continue;
    }
    const place = await ensureBostaPlaceAligned(confirmationId);
    if (!place.ok) {
      const row = prisma
        ? await prisma.csOrderConfirmation.findUnique({
            where: { id: confirmationId },
            select: { trackingNumber: true },
          })
        : null;
      const tracking = String(row?.trackingNumber || "").trim();
      skipped.push({
        confirmationId,
        tracking,
        message: place.message || "محافظة بوسطة مش مطابقة للكارت.",
      });
      if (tracking) {
        const idx = printTrackings.indexOf(tracking);
        if (idx >= 0) printTrackings.splice(idx, 1);
      }
    }
  }

  if (!printTrackings.length) {
    return NextResponse.json(
      {
        message:
          skipped[0]?.message ||
          "تعذر طباعة البوالص لأن قيمة التحصيل (ديبوزت/خصم) مش متزامنة مع بوسطة.",
        skipped,
        code: "cod_mismatch",
      },
      { status: 400 },
    );
  }

  const printed = await fetchBostaAwbPdfMany(printTrackings);
  if (!printed.ok) {
    return NextResponse.json({ message: printed.message, skipped }, { status: 400 });
  }

  const printedIds = confirmationIds.filter(
    (id) => !skipped.some((row) => row.confirmationId === id),
  );
  if (printedIds.length) {
    await markWaybillsPrinted(printedIds);
    const actorName = String(session.user.name || "").trim();
    try {
      await recordOrderActivityMany(
        printedIds.map((confirmationId) => ({
          confirmationId,
          actorAgentId: session.user.csAgentId,
          action: "other" as const,
          detail: actorName ? `طباعة بوليصة بوسطة (جماعي) · ${actorName}` : "طباعة بوليصة بوسطة (جماعي)",
        })),
      );
    } catch (error) {
      console.error("[cs] bulk bosta print activity failed", error);
    }
  }

  const printedCount =
    "printedCount" in printed && typeof printed.printedCount === "number"
      ? printed.printedCount
      : printTrackings.length;
  const failedCount =
    ("failedTrackings" in printed && Array.isArray(printed.failedTrackings)
      ? printed.failedTrackings.length
      : 0) + skipped.length;

  return new NextResponse(Buffer.from(printed.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="bosta-bulk-awb.pdf"`,
      "X-Bosta-Printed-Count": String(printedCount),
      "X-Bosta-Failed-Count": String(failedCount),
      "X-Bosta-Cod-Skipped": String(skipped.length),
    },
  });
}
