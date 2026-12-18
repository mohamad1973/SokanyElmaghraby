import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { confirmGroupBuyDeposit } from "@/lib/group-buy/confirm-deposit";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "admin") {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  const { id } = await context.params;
  const result = await confirmGroupBuyDeposit(id);

  if (!result.ok) {
    return NextResponse.json(
      { message: result.message, toolianoOrderId: "toolianoOrderId" in result ? result.toolianoOrderId : undefined },
      { status: result.status },
    );
  }

  return NextResponse.json({
    ok: true,
    message: result.message,
    toolianoOrderId: result.toolianoOrderId,
    orderNumber: result.orderNumber,
  });
}
