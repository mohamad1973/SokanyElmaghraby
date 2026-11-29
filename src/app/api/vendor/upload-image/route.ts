import { NextResponse } from "next/server";

import { handleVendorImageUploadRequest } from "@/lib/vendor-image-upload";
import { getVendorSession } from "@/lib/vendor-account";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const session = await getVendorSession();
  if (!session) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }

  try {
    const result = await handleVendorImageUploadRequest(request);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "فشل رفع الصورة" },
      { status: 400 },
    );
  }
}
