import { NextResponse } from "next/server";

import {
  alignCsBostaWaybillBeforePrint,
  ensureBostaCodAligned,
  ensureBostaDescriptionAligned,
  ensureBostaPlaceAligned,
} from "@/lib/cs/bosta-waybill";
import { isHomeConfirmOnlyAgent } from "@/lib/cs/home-confirm";
import { recordOrderActivity } from "@/lib/cs/order-activity";
import { usesSokanyWaybillPrint } from "@/lib/cs/sokany-waybill-types";
import {
  ensureSplitBostaCodAligned,
  listWaybillPackages,
  reallocateWaybillPackageCodsFromLiveMoney,
} from "@/lib/cs/waybill-packages";
import { getPrismaClient } from "@/lib/db";
import { fetchBostaAwbPdf, fetchBostaAwbPdfMany } from "@/lib/shipping/bosta-client";
import { requireCsSession } from "@/lib/session-guards";

type Context = { params: Promise<{ id: string }> };

async function resolveOwnedTrackings(confirmationId: number, opts: { tracking?: string; packageIndex?: number; all?: boolean }) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متاحة.", status: 503 };

  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    select: { trackingNumber: true, shippingCompany: true },
  });
  if (!row) return { ok: false as const, message: "الطلب غير موجود.", status: 404 };
  if (usesSokanyWaybillPrint(row.shippingCompany)) {
    return {
      ok: false as const,
      message: "الأوردر على شركة شحن سوكاني. اطبعي بوالص الأجزاء من بوليصة سوكاني.",
      status: 400,
      code: "sokany_carrier",
    };
  }

  const mainTracking = String(row.trackingNumber || "").trim();
  const packages = await listWaybillPackages(confirmationId);
  const packageTrackings = packages
    .filter((pkg) => pkg.provider === "bosta")
    .map((pkg) => ({
      packageIndex: pkg.packageIndex,
      tracking: String(pkg.tracking || "").trim(),
      bostaDeliveryId: pkg.bostaDeliveryId,
    }))
    .filter((pkg) => pkg.tracking && !pkg.tracking.startsWith("WB-"));

  const owned = new Set<string>();
  if (mainTracking) owned.add(mainTracking);
  for (const pkg of packageTrackings) owned.add(pkg.tracking);

  if (opts.all) {
    const splitTrackings = packageTrackings.map((pkg) => pkg.tracking);
    const trackings = packages.length >= 2 && splitTrackings.length ? [...new Set(splitTrackings)] : [...owned];
    if (!trackings.length) {
      return { ok: false as const, message: "مفيش بوليصة بوسطة للطباعة.", status: 400, code: "missing_waybill" };
    }
    return {
      ok: true as const,
      trackings,
      filename: `bosta-${confirmationId}-all.pdf`,
      split: packages.length >= 2,
    };
  }

  if (opts.packageIndex && opts.packageIndex > 0) {
    const pkg = packageTrackings.find((row) => row.packageIndex === opts.packageIndex);
    if (!pkg) {
      return {
        ok: false as const,
        message: "مفيش بوليصة بوسطة جاهزة للجزء ده.",
        status: 400,
        code: "missing_waybill",
      };
    }
    return {
      ok: true as const,
      trackings: [pkg.tracking],
      filename: `bosta-${pkg.tracking}.pdf`,
      split: true,
    };
  }

  const requested = String(opts.tracking || "").trim();
  if (requested) {
    if (!owned.has(requested)) {
      return { ok: false as const, message: "رقم التراك مش تابع للأوردر ده.", status: 403 };
    }
    return {
      ok: true as const,
      trackings: [requested],
      filename: `bosta-${requested}.pdf`,
      split: packages.length >= 2,
    };
  }

  if (!mainTracking) {
    return { ok: false as const, message: "مفيش بوليصة بوسطة للطباعة.", status: 400, code: "missing_waybill" };
  }
  return { ok: true as const, trackings: [mainTracking], filename: `bosta-${mainTracking}.pdf`, split: packages.length >= 2 };
}

export async function GET(request: Request, context: Context) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  if (await isHomeConfirmOnlyAgent(session.user.csAgentId)) {
    return NextResponse.json({ message: "غير مصرح لتأكيدات المنزل." }, { status: 403 });
  }
  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId)) {
    return NextResponse.json({ message: "معرف غير صالح." }, { status: 400 });
  }

  const t0 = Date.now();
  const url = new URL(request.url);
  const forceAlign = url.searchParams.get("align") === "1";
  const all = url.searchParams.get("all") === "1";
  const trackingParam = String(url.searchParams.get("tracking") || "").trim();
  const packageIndex = Number(url.searchParams.get("package") || 0);

  const resolved = await resolveOwnedTrackings(numericId, {
    tracking: trackingParam,
    packageIndex: Number.isInteger(packageIndex) ? packageIndex : 0,
    all,
  });
  if (!resolved.ok) {
    return NextResponse.json(
      { message: resolved.message, code: "code" in resolved ? resolved.code : undefined },
      { status: resolved.status },
    );
  }

  const packagesForAlign = await listWaybillPackages(numericId);
  const splitOrder = packagesForAlign.length >= 2 || Boolean("split" in resolved && resolved.split);
  if (splitOrder) {
    try {
      await reallocateWaybillPackageCodsFromLiveMoney(numericId);
    } catch (error) {
      console.error("[bosta-awb] package COD reallocate failed", error);
    }
    await ensureSplitBostaCodAligned(numericId);
  } else {
    const codAlign = await ensureBostaCodAligned(numericId);
    const staleCod =
      codAlign.expectedCod != null &&
      codAlign.liveCod != null &&
      Math.abs(codAlign.liveCod - codAlign.expectedCod) >= 1;
    if ((!codAlign.ok && codAlign.message) || staleCod) {
      return NextResponse.json(
        {
          message:
            codAlign.message ||
            `قيمة التحصيل على بوسطة (${codAlign.liveCod}) مش مطابقة للمطلوب (${codAlign.expectedCod}). الطباعة اتوقفت.`,
          code: codAlign.locked ? "cod_locked" : "cod_mismatch",
          expectedCod: codAlign.expectedCod,
          liveCod: codAlign.liveCod,
        },
        { status: 400 },
      );
    }
    await alignCsBostaWaybillBeforePrint(numericId);
  }

  const descriptionAlign = await ensureBostaDescriptionAligned(numericId);
  if (!descriptionAlign.ok) {
    return NextResponse.json(
      {
        message: descriptionAlign.message || "وصف الشحنة فاضي على بوسطة. الطباعة اتوقفت.",
        code: "missing_description",
      },
      { status: 400 },
    );
  }

  const placeAlign = await ensureBostaPlaceAligned(numericId);
  if (!placeAlign.ok) {
    return NextResponse.json(
      {
        message: placeAlign.message || "محافظة بوسطة مش مطابقة للكارت. الطباعة اتوقفت.",
        code: "place_mismatch",
        liveCity: placeAlign.liveCity,
        expectedCity: placeAlign.expectedCity,
      },
      { status: 400 },
    );
  }

  const printOne = async (tracking: string) => fetchBostaAwbPdf(tracking);

  let bytes: Uint8Array | null = null;
  if (resolved.trackings.length === 1) {
    const printed = await printOne(resolved.trackings[0]);
    if (!printed.ok) {
      const missing = /مفيش بوليصة|غير موجود|not found|404|does not exist/i.test(printed.message);
      return NextResponse.json(
        { message: printed.message, code: missing ? "missing_waybill" : "awb_error" },
        { status: 400 },
      );
    }
    bytes = printed.bytes;
  } else {
    const printed = await fetchBostaAwbPdfMany(resolved.trackings);
    if (!printed.ok) {
      return NextResponse.json({ message: printed.message, code: "awb_error" }, { status: 400 });
    }
    bytes = printed.bytes;
  }

  if (process.env.CS_PERF_LOG === "1") {
    console.info("[cs-perf] bosta-awb ms=", Date.now() - t0, "forceAlign=", forceAlign, "n=", resolved.trackings.length);
  }

  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${resolved.filename}"`,
    },
  });
}

export async function POST(_request: Request, context: Context) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  if (await isHomeConfirmOnlyAgent(session.user.csAgentId)) {
    return NextResponse.json({ message: "غير مصرح لتأكيدات المنزل." }, { status: 403 });
  }
  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId)) {
    return NextResponse.json({ message: "معرف غير صالح." }, { status: 400 });
  }
  const prisma = getPrismaClient();
  if (!prisma) {
    return NextResponse.json({ message: "قاعدة البيانات غير متاحة." }, { status: 503 });
  }
  await prisma.csOrderConfirmation.update({
    where: { id: numericId },
    data: { waybillPrinted: true },
  });
  const actorName = String(session.user.name || "").trim();
  try {
    const row = await prisma.csOrderConfirmation.findUnique({
      where: { id: numericId },
      select: { trackingNumber: true },
    });
    await recordOrderActivity({
      confirmationId: numericId,
      actorAgentId: session.user.csAgentId,
      action: "other",
      detail: actorName ? `طباعة بوليصة بوسطة · ${actorName}` : "طباعة بوليصة بوسطة",
      trackingNumber: row?.trackingNumber || null,
    });
  } catch (error) {
    console.error("[cs] bosta print activity failed", error);
  }
  return NextResponse.json({ ok: true });
}
