import { NextResponse } from "next/server";

import { authorizeBotLookup, lookupProductsForBot } from "@/lib/bot-product-lookup";
import { clientIpFromRequest, rateLimit } from "@/lib/runtime-security";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function readQuery(request: Request) {
  const url = new URL(request.url);
  const fromQuery = url.searchParams.get("q") || url.searchParams.get("query") || "";
  if (request.method === "GET") {
    return fromQuery;
  }

  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as
      | { q?: string; query?: string; message?: string; text?: string }
      | null;
    return String(body?.q || body?.query || body?.message || body?.text || fromQuery);
  }

  const form = await request.formData().catch(() => null);
  if (form) {
    return String(form.get("q") || form.get("query") || form.get("message") || fromQuery);
  }

  return fromQuery;
}

async function handle(request: Request) {
  if (!authorizeBotLookup(request)) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }

  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`bot-product-lookup:${ip}`, 40, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { message: "محاولات كثيرة — حاول بعد دقيقة." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limited.retryAfterMs / 1000)) } },
    );
  }

  const query = (await readQuery(request)).trim().slice(0, 180);
  const result = await lookupProductsForBot(query);
  return NextResponse.json(result);
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
