import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { deleteCustomMenuItem, updateCustomMenuItem } from "@/lib/custom-menu-items";
import { invalidateHeaderMenuCache } from "@/lib/menu";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const displayId = Number(id);
  const payload = (await request.json().catch(() => ({}))) as {
    title?: string;
    href?: string | null;
    parentId?: number;
    sortOrder?: number;
    iconUrl?: string | null;
    clearIcon?: boolean;
  };

  try {
    const item = await updateCustomMenuItem(displayId, payload);
    invalidateHeaderMenuCache();
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر حفظ المنيو." },
      { status: 400 },
    );
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const displayId = Number(id);

  try {
    const result = await deleteCustomMenuItem(displayId);
    invalidateHeaderMenuCache();
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر حذف المنيو." },
      { status: 400 },
    );
  }
}
