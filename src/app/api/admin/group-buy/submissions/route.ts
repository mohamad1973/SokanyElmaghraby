import { NextResponse } from "next/server";

import { isDatabaseConfigured } from "@/lib/db";
import {
  AdminProductError,
  createAdminProduct,
  type AdminProductInput,
} from "@/lib/group-buy/admin-products";
import { ensureGbGradeWarrantyColumns } from "@/lib/group-buy/ensure-grade-warranty";
import { ensureGbListingColumns } from "@/lib/group-buy/ensure-listing-columns";
import { requireAdminSession } from "@/lib/session-guards";

export async function POST(request: Request) {
  if (!(await requireAdminSession())) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }
  const body = (await request.json().catch(() => null)) as AdminProductInput | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  try {
    await ensureGbGradeWarrantyColumns();
    await ensureGbListingColumns();
    const created = await createAdminProduct(body);
    return NextResponse.json({ ok: true, ...created });
  } catch (error) {
    if (error instanceof AdminProductError) {
      return NextResponse.json({ message: error.message }, { status: 400 });
    }
    console.error("[admin-products] create failed", error);
    return NextResponse.json({ message: "تعذر إنشاء الصنف. حاول مرة أخرى." }, { status: 500 });
  }
}
