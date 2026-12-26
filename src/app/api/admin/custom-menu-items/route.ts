import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { createCustomMenuItem, listCustomMenuItems } from "@/lib/custom-menu-items";
import { invalidateHeaderMenuCache } from "@/lib/menu";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  try {
    return NextResponse.json({ items: await listCustomMenuItems() });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر قراءة المنيو المخصصة." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json().catch(() => ({}))) as {
    title?: string;
    href?: string | null;
    parentId?: number;
    sortOrder?: number;
    iconUrl?: string | null;
  };

  try {
    const item = await createCustomMenuItem({
      title: payload.title || "",
      href: payload.href,
      parentId: payload.parentId,
      sortOrder: payload.sortOrder,
      iconUrl: payload.iconUrl,
    });
    invalidateHeaderMenuCache();
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر إضافة المنيو." },
      { status: 400 },
    );
  }
}
