import { NextResponse } from "next/server";

import { isDatabaseConfigured } from "@/lib/db";
import {
  AdminProductError,
  updateAdminProduct,
  type AdminProductInput,
} from "@/lib/group-buy/admin-products";
import { ensureGbGradeWarrantyColumns } from "@/lib/group-buy/ensure-grade-warranty";
import { ensureGbListingColumns } from "@/lib/group-buy/ensure-listing-columns";
import { requireAdminSession } from "@/lib/session-guards";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await requireAdminSession())) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }
  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as AdminProductInput | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  try {
    await ensureGbGradeWarrantyColumns();
    await ensureGbListingColumns();
    const submission = await updateAdminProduct(id, body);
    if (!submission) {
      return NextResponse.json({ message: "الصنف غير موجود." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, submission });
  } catch (error) {
    if (error instanceof AdminProductError) {
      return NextResponse.json({ message: error.message }, { status: 400 });
    }
    console.error("[admin-products] update failed", error);
    return NextResponse.json({ message: "تعذر حفظ التعديلات. حاول مرة أخرى." }, { status: 500 });
  }
}
