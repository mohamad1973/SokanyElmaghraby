import { NextResponse } from "next/server";

import { handleVendorImageUploadRequest } from "@/lib/vendor-image-upload";

export const runtime = "nodejs";

export async function POST(request: Request) {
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
