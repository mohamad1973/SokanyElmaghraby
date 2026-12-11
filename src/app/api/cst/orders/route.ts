import { NextResponse } from "next/server";

import { requireAdminSession } from "@/lib/session-guards";
import { listToolianoOrders } from "@/lib/tooliano-orders";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ message: "غير مصرح." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const listed = await listToolianoOrders({
    page: searchParams.get("page") || "1",
    perPage: searchParams.get("per_page") || "50",
    status: searchParams.get("status") || "all",
    search: searchParams.get("search") || "",
    after: searchParams.get("after") || "",
    before: searchParams.get("before") || "",
  });

  return NextResponse.json(listed);
}
