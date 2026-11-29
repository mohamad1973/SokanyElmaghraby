"use client";

import { useEffect, useRef, useState } from "react";

const ACCEPT = "image/jpeg,image/png,image/webp";

function normalizeUploadedUrl(url: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  if (trimmed.startsWith("/")) return trimmed;
  return trimmed;
}

function looksLikeImageUrl(value: string) {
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

type Props = {
  value?: string;
  name?: string;
  uploadEndpoint?: string;
  onChange?: (url: string) => void;
  required?: boolean;
};

export function VendorProductImageField({
  value = "",
  name = "productImageUrl",
  uploadEndpoint = "/api/vendor/upload-image",
  onChange,
  required = true,
}: Props) {
  const [imageUrl, setImageUrl] = useState(normalizeUploadedUrl(value));
  const [preview, setPreview] = useState(normalizeUploadedUrl(value));
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    setImageUrl(normalizeUploadedUrl(value));
    setPreview(normalizeUploadedUrl(value));
  }, [value]);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  function commit(next: string) {
    const normalized = normalizeUploadedUrl(next);
    setImageUrl(normalized);
    setPreview(normalized);
    onChange?.(normalized);
  }

  async function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    const localPreview = URL.createObjectURL(file);
    objectUrlRef.current = localPreview;
    setPreview(localPreview);
    setUploading(true);

    const body = new FormData();
    body.append("image", file);

    try {
      const res = await fetch(uploadEndpoint, { method: "POST", body });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setError(data.error || "فشل رفع الصورة");
        setPreview(imageUrl || "");
        return;
      }
      commit(data.url);
    } catch {
      setError("تعذر الاتصال أثناء رفع الصورة");
      setPreview(imageUrl || "");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  return (
    <div className="space-y-2 sm:col-span-2">
      <p className="text-sm font-bold text-zinc-950">
        صورة المنتج {required ? <span className="text-red-600">*</span> : null}
      </p>
      <input type="hidden" name={name} value={imageUrl} required={required} />
      <label className="block text-xs font-bold text-zinc-600">
        رفع من الجهاز (JPG / PNG / WebP — حتى 5MB)
        <input
          type="file"
          accept={ACCEPT}
          onChange={(e) => void onFileChange(e)}
          disabled={uploading}
          className="mt-1 block w-full text-sm"
        />
      </label>
      <label className="block text-xs font-bold text-zinc-600">
        أو رابط صورة
        <input
          type="url"
          value={imageUrl}
          onChange={(e) => {
            setError(null);
            commit(e.target.value);
          }}
          placeholder="https://..."
          className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 text-sm"
          dir="ltr"
        />
      </label>
      {uploading ? <p className="text-xs font-bold text-zinc-500">جاري الرفع…</p> : null}
      {error ? <p className="text-xs font-bold text-red-700">{error}</p> : null}
      {preview && (looksLikeImageUrl(imageUrl) || preview.startsWith("blob:")) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={preview}
          alt="معاينة المنتج"
          className="mt-2 h-36 w-36 rounded-xl object-cover ring-1 ring-black/10"
        />
      ) : null}
    </div>
  );
}
