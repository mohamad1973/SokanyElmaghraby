import NextAuth from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { clientIpFromRequest, rateLimit } from "@/lib/runtime-security";

const handler = NextAuth(authOptions);

export const GET = handler;

export async function POST(request: Request, context: { params: Promise<{ nextauth: string[] }> }) {
  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`nextauth:${ip}`, 40, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { message: "محاولات كثيرة — حاول بعد دقيقة." },
      {
        status: 429,
        headers: { "Retry-After": String(Math.ceil(limited.retryAfterMs / 1000)) },
      },
    );
  }
  return handler(request, context);
}
