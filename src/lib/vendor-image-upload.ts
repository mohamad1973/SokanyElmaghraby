import "server-only";

import { saveMediaAsset } from "@/lib/admin-media";
import { clientIpFromRequest, rateLimit, sniffImageMime } from "@/lib/runtime-security";

export const VENDOR_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function validateVendorImageFile(mimeType: string, sizeBytes: number): string | null {
  if (!ALLOWED_MIME.has(mimeType)) {
    return "نوع الملف غير مدعوم — استخدم JPG أو PNG أو WebP";
  }
  if (sizeBytes > VENDOR_IMAGE_MAX_BYTES) {
    return "حجم الصورة يجب ألا يتجاوز 5 ميجابايت";
  }
  if (sizeBytes < 1) {
    return "الملف فارغ";
  }
  return null;
}

export function isValidProductImageUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/api/media/")) return true;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function publicSiteBase() {
  const raw =
    process.env.NEXTAUTH_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "") ||
    "https://tooliano.com";
  return raw.replace(/\/$/, "");
}

export function toAbsoluteMediaUrl(pathOrUrl: string) {
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  return `${publicSiteBase()}${trimmed.startsWith("/") ? trimmed : `/${trimmed}`}`;
}

export async function uploadVendorProductImage(input: {
  buffer: Buffer;
  mimeType: string;
  originalName: string;
}) {
  const validationError = validateVendorImageFile(input.mimeType, input.buffer.length);
  if (validationError) {
    throw new Error(validationError);
  }

  const ext = EXT_BY_MIME[input.mimeType] || "jpg";
  const safeBase = input.originalName
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const filename = `vendor-${safeBase || "product"}-${Date.now()}.${ext}`;

  const saved = await saveMediaAsset({
    filename,
    mimeType: input.mimeType,
    size: input.buffer.length,
    purpose: "vendor-product",
    data: input.buffer,
  });

  return {
    url: toAbsoluteMediaUrl(saved.url),
    storage: "database" as const,
    id: saved.id,
  };
}

export async function handleVendorImageUploadRequest(request: Request) {
  const ip = clientIpFromRequest(request);
  const limited = rateLimit(`vendor-upload:${ip}`, 20, 60_000);
  if (!limited.ok) {
    throw new Error("محاولات رفع كثيرة — حاول بعد دقيقة.");
  }

  const formData = await request.formData();
  const file = formData.get("image") || formData.get("file");
  if (!(file instanceof File)) {
    throw new Error("لم يتم إرسال صورة.");
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const sniffed = sniffImageMime(buffer);
  if (!sniffed) {
    throw new Error("نوع الملف غير مدعوم — استخدم JPG أو PNG أو WebP");
  }
  return uploadVendorProductImage({
    buffer,
    mimeType: sniffed,
    originalName: file.name || "product.jpg",
  });
}
