import "server-only";

/** True on the live Vercel production deployment (not local `next build`). */
export function isProductionRuntime() {
  return process.env.VERCEL_ENV === "production";
}

/**
 * NextAuth / HMAC session secret.
 * Vercel production: must come from env (no weak fallback).
 * Local/preview: allows a clear non-production fallback.
 */
export function getNextAuthSecret() {
  const fromEnv = String(process.env.NEXTAUTH_SECRET || "").trim();
  if (fromEnv) return fromEnv;
  if (isProductionRuntime()) {
    throw new Error("NEXTAUTH_SECRET must be set in production.");
  }
  return "sokany-local-dev-secret-change-before-production";
}

export function getNextAuthSecretOrNull() {
  try {
    return getNextAuthSecret();
  } catch {
    return null;
  }
}

/** Cron: require Bearer CRON_SECRET in production; allow loose auth only outside prod. */
export function authorizeCronRequest(request: Request) {
  const secret = String(process.env.CRON_SECRET || "").trim();
  if (secret) {
    return request.headers.get("authorization") === `Bearer ${secret}`;
  }
  if (isProductionRuntime()) {
    return false;
  }
  return request.headers.get("x-vercel-cron") === "1" || true;
}

/** In-memory sliding window rate limit (best-effort on serverless). */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const row = buckets.get(key);
  if (!row || row.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true as const, remaining: limit - 1 };
  }
  if (row.count >= limit) {
    return { ok: false as const, remaining: 0, retryAfterMs: row.resetAt - now };
  }
  row.count += 1;
  return { ok: true as const, remaining: limit - row.count };
}

export function clientIpFromRequest(request: Request) {
  const xf = request.headers.get("x-forwarded-for");
  if (xf) return xf.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip") || "unknown";
}

/** JPEG/PNG/WebP magic-byte sniff (rejects spoofed Content-Type). */
export function sniffImageMime(buffer: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return "image/png";
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}
