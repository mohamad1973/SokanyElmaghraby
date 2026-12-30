"use client";

import { useRef, useState } from "react";

import {
  MAX_DESCRIPTION_IMAGES,
  MAX_GALLERY_IMAGES,
  MAX_SPEC_ROWS,
  normalizeContentImageUrl,
  type DescriptionBlock,
  type ProductContent,
} from "@/lib/group-buy/product-content";

const ACCEPT = "image/jpeg,image/png,image/webp";
const COMPRESS_ABOVE_BYTES = 1.5 * 1024 * 1024;
const MAX_SIDE = 1800;

const inputClass =
  "w-full min-w-0 rounded-xl border border-black/10 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-zinc-500";
const smallButton =
  "rounded-lg border border-black/10 bg-white px-2.5 py-1.5 text-xs font-bold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40";
const addButton =
  "inline-flex cursor-pointer items-center rounded-full border border-black/15 bg-white px-4 py-2 text-xs font-bold text-zinc-900 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40";

/** تصغير صور الموبايل الكبيرة قبل الرفع حتى لا تتجاوز حد الحجم. */
async function shrinkImage(file: File): Promise<File> {
  if (file.size <= COMPRESS_ABOVE_BYTES || typeof createImageBitmap !== "function") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "image"}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export async function uploadProductImage(file: File, endpoint: string) {
  if (!ACCEPT.split(",").includes(file.type)) {
    throw new Error("نوع الملف غير مدعوم — استخدم JPG أو PNG أو WebP");
  }
  const body = new FormData();
  body.append("file", await shrinkImage(file));
  body.append("purpose", "tooliano-product");
  const response = await fetch(endpoint, { method: "POST", body });
  const data = (await response.json().catch(() => ({}))) as {
    url?: string;
    error?: string;
    message?: string;
  };
  if (!response.ok || !data.url) {
    throw new Error(
      data.error || data.message || (response.status === 413 ? "حجم الصورة كبير جداً." : "فشل رفع الصورة"),
    );
  }
  return data.url;
}

function move<T>(items: T[], index: number, delta: number) {
  const target = index + delta;
  if (target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function ImagePicker({
  label,
  disabled,
  multiple = true,
  onFiles,
}: {
  label: string;
  disabled?: boolean;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
}) {
  return (
    <label className={`${addButton} ${disabled ? "pointer-events-none opacity-40" : ""}`}>
      {label}
      <input
        type="file"
        accept={ACCEPT}
        multiple={multiple}
        disabled={disabled}
        className="sr-only"
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}

export function ProductMainImageField({
  value,
  onChange,
  uploadEndpoint,
  onUploadingChange,
}: {
  value: string;
  onChange: (url: string) => void;
  uploadEndpoint: string;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const preview = normalizeContentImageUrl(value);

  async function upload(file: File) {
    setUploading(true);
    onUploadingChange?.(true);
    setError("");
    try {
      onChange(await uploadProductImage(file, uploadEndpoint));
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل رفع الصورة");
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
    }
  }

  return (
    <div className="space-y-2 sm:col-span-2">
      <p className="text-sm font-bold">
        الصورة الرئيسية <span className="text-red-600">*</span>
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="الصورة الرئيسية" className="h-24 w-24 rounded-xl object-cover ring-1 ring-black/10" />
        ) : null}
        <ImagePicker
          label={uploading ? "جاري الرفع…" : preview ? "تغيير الصورة" : "رفع الصورة الرئيسية"}
          multiple={false}
          disabled={uploading}
          onFiles={(files) => void upload(files[0])}
        />
      </div>
      {error ? <p className="text-xs font-bold text-red-700">{error}</p> : null}
    </div>
  );
}

type Props = {
  value: ProductContent;
  onChange: (next: ProductContent) => void;
  uploadEndpoint: string;
  onUploadingChange?: (uploading: boolean) => void;
};

export function ProductContentFields({ value, onChange, uploadEndpoint, onUploadingChange }: Props) {
  const [uploading, setUploading] = useState<"gallery" | "description" | null>(null);
  const [galleryError, setGalleryError] = useState("");
  const [descriptionError, setDescriptionError] = useState("");
  const latest = useRef(value);
  latest.current = value;

  const { gallery, descriptionBlocks, specs } = value;
  const descriptionImages = descriptionBlocks.filter((block) => block.type === "image").length;

  function update(patch: Partial<ProductContent>) {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    onChange(next);
  }

  async function uploadMany(
    target: "gallery" | "description",
    files: File[],
    room: number,
    limitMessage: string,
    onUploaded: (url: string) => void,
  ) {
    const setError = target === "gallery" ? setGalleryError : setDescriptionError;
    setError(files.length > room ? limitMessage : "");
    setUploading(target);
    onUploadingChange?.(true);
    try {
      for (const file of files.slice(0, Math.max(0, room))) {
        onUploaded(normalizeContentImageUrl(await uploadProductImage(file, uploadEndpoint)));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل رفع الصورة");
    } finally {
      setUploading(null);
      onUploadingChange?.(false);
    }
  }

  function setBlocks(blocks: DescriptionBlock[]) {
    update({ descriptionBlocks: blocks.length ? blocks : [{ type: "text", text: "" }] });
  }

  return (
    <div className="space-y-5 sm:col-span-2" dir="rtl">
      <fieldset className="space-y-3 rounded-2xl border border-black/10 p-4">
        <legend className="px-2 text-sm font-bold">
          صور إضافية (جاليري) — {gallery.length} من {MAX_GALLERY_IMAGES}
        </legend>
        <p className="text-xs text-zinc-500">تظهر تحت الصورة الرئيسية في صفحة الصنف. اختياري.</p>
        {gallery.length ? (
          <ul className="flex flex-wrap gap-3">
            {gallery.map((url, index) => (
              <li key={url} className="w-28 space-y-1.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`صورة جاليري ${index + 1}`}
                  className="h-28 w-28 rounded-xl object-cover ring-1 ring-black/10"
                />
                <div className="flex justify-between gap-1">
                  <button
                    type="button"
                    className={smallButton}
                    aria-label={`تقديم الصورة ${index + 1}`}
                    disabled={index === 0}
                    onClick={() => update({ gallery: move(gallery, index, -1) })}
                  >
                    →
                  </button>
                  <button
                    type="button"
                    className={`${smallButton} text-red-700`}
                    aria-label={`حذف الصورة ${index + 1}`}
                    onClick={() => update({ gallery: gallery.filter((_, i) => i !== index) })}
                  >
                    ×
                  </button>
                  <button
                    type="button"
                    className={smallButton}
                    aria-label={`تأخير الصورة ${index + 1}`}
                    disabled={index === gallery.length - 1}
                    onClick={() => update({ gallery: move(gallery, index, 1) })}
                  >
                    ←
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        <ImagePicker
          label={uploading === "gallery" ? "جاري الرفع…" : "+ إضافة صور للجاليري"}
          disabled={Boolean(uploading) || gallery.length >= MAX_GALLERY_IMAGES}
          onFiles={(files) =>
            void uploadMany(
              "gallery",
              files,
              MAX_GALLERY_IMAGES - gallery.length,
              `الحد الأقصى ${MAX_GALLERY_IMAGES} صور إضافية.`,
              (url) => {
                const current = latest.current.gallery;
                if (url && !current.includes(url)) update({ gallery: [...current, url] });
              },
            )
          }
        />
        {galleryError ? <p className="text-xs font-bold text-red-700">{galleryError}</p> : null}
      </fieldset>

      <fieldset className="space-y-3 rounded-2xl border border-black/10 p-4">
        <legend className="px-2 text-sm font-bold">وصف الصنف</legend>
        <p className="text-xs text-zinc-500">اكتب الوصف وأضف صوراً بين الفقرات بالترتيب الذي يظهر للعميل.</p>
        {descriptionBlocks.map((block, index) => (
          <div key={index} className="space-y-2 rounded-xl bg-zinc-50 p-3">
            {block.type === "text" ? (
              <textarea
                value={block.text}
                rows={4}
                aria-label={`فقرة الوصف ${index + 1}`}
                placeholder="اكتب وصف الصنف هنا…"
                className={inputClass}
                onChange={(event) =>
                  setBlocks(
                    descriptionBlocks.map((item, i) =>
                      i === index ? { type: "text", text: event.target.value } : item,
                    ),
                  )
                }
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={block.url} alt={`صورة الوصف ${index + 1}`} className="mx-auto max-h-64 rounded-xl" />
            )}
            {descriptionBlocks.length > 1 || block.type === "image" ? (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  className={smallButton}
                  disabled={index === 0}
                  onClick={() => setBlocks(move(descriptionBlocks, index, -1))}
                >
                  لأعلى
                </button>
                <button
                  type="button"
                  className={smallButton}
                  disabled={index === descriptionBlocks.length - 1}
                  onClick={() => setBlocks(move(descriptionBlocks, index, 1))}
                >
                  لأسفل
                </button>
                <button
                  type="button"
                  className={`${smallButton} text-red-700`}
                  onClick={() => setBlocks(descriptionBlocks.filter((_, i) => i !== index))}
                >
                  حذف
                </button>
              </div>
            ) : null}
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={addButton}
            onClick={() => setBlocks([...descriptionBlocks, { type: "text", text: "" }])}
          >
            + إضافة فقرة
          </button>
          <ImagePicker
            label={uploading === "description" ? "جاري الرفع…" : "+ إضافة صورة في الوصف"}
            disabled={Boolean(uploading) || descriptionImages >= MAX_DESCRIPTION_IMAGES}
            onFiles={(files) =>
              void uploadMany(
                "description",
                files,
                MAX_DESCRIPTION_IMAGES - descriptionImages,
                `الحد الأقصى ${MAX_DESCRIPTION_IMAGES} صور في الوصف.`,
                (url) => {
                  if (url) setBlocks([...latest.current.descriptionBlocks, { type: "image", url }]);
                },
              )
            }
          />
        </div>
        {descriptionError ? <p className="text-xs font-bold text-red-700">{descriptionError}</p> : null}
      </fieldset>

      <fieldset className="space-y-3 rounded-2xl border border-black/10 p-4">
        <legend className="px-2 text-sm font-bold">جدول مواصفات الصنف</legend>
        <p className="text-xs text-zinc-500">
          مثال: اسم البيان «اللون» والقيمة «أسود». اختياري، حتى {MAX_SPEC_ROWS} صفاً.
        </p>
        {specs.length ? (
          <table className="w-full table-fixed border-collapse text-sm">
            <thead>
              <tr className="text-right text-xs text-zinc-600">
                <th className="w-[38%] pb-1.5 font-bold">اسم البيان</th>
                <th className="px-2 pb-1.5 font-bold">القيمة</th>
                <th className="w-12 pb-1.5">
                  <span className="sr-only">حذف</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {specs.map((spec, index) => (
                <tr key={index}>
                  <td className="py-1">
                    <input
                      value={spec.label}
                      maxLength={80}
                      aria-label={`اسم البيان ${index + 1}`}
                      placeholder="مثال: القدرة"
                      className={inputClass}
                      onChange={(event) =>
                        update({
                          specs: specs.map((row, i) => (i === index ? { ...row, label: event.target.value } : row)),
                        })
                      }
                    />
                  </td>
                  <td className="px-2 py-1">
                    <input
                      value={spec.value}
                      maxLength={300}
                      aria-label={`القيمة ${index + 1}`}
                      placeholder="مثال: 25 وات"
                      className={inputClass}
                      onChange={(event) =>
                        update({
                          specs: specs.map((row, i) => (i === index ? { ...row, value: event.target.value } : row)),
                        })
                      }
                    />
                  </td>
                  <td className="py-1 text-center">
                    <button
                      type="button"
                      className={`${smallButton} text-red-700`}
                      aria-label={`حذف الصف ${index + 1}`}
                      onClick={() => update({ specs: specs.filter((_, i) => i !== index) })}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <button
          type="button"
          className={addButton}
          disabled={specs.length >= MAX_SPEC_ROWS}
          onClick={() => update({ specs: [...specs, { label: "", value: "" }] })}
        >
          + إضافة صف
        </button>
      </fieldset>
    </div>
  );
}
