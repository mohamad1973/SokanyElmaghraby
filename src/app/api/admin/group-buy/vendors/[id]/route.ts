import { NextResponse } from "next/server";

import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { GB_APPROVAL_STATUS } from "@/lib/group-buy/constants";
import { requireAdminSession } from "@/lib/session-guards";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await requireAdminSession())) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return NextResponse.json({ message: "تعذر الاتصال بقاعدة البيانات." }, { status: 503 });
  }

  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as {
    action?: "approve" | "reject";
    adminNote?: string;
  } | null;

  if (body?.action !== "approve" && body?.action !== "reject") {
    return NextResponse.json({ message: "action مطلوبة." }, { status: 400 });
  }

  const profile = await prisma.gbVendorProfile.findUnique({ where: { id } });
  if (!profile) {
    return NextResponse.json({ message: "الفيندور غير موجود." }, { status: 404 });
  }

  const status =
    body.action === "approve" ? GB_APPROVAL_STATUS.APPROVED : GB_APPROVAL_STATUS.REJECTED;

  await prisma.gbVendorProfile.update({
    where: { id },
    data: {
      status,
      adminNote: body.adminNote?.trim() || null,
      reviewedAt: new Date(),
    },
  });

  return NextResponse.json({ ok: true, status });
}
