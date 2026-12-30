"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { ProductContentFields, ProductMainImageField } from "@/components/vendor/product-content-fields";
import { VendorGradeWarrantyFields } from "@/components/vendor/vendor-grade-warranty-fields";
import type { VendorMenuOption } from "@/lib/group-buy/listing-kind";
import {
  editableProductContent,
  emptyProductContent,
  type ProductContent,
  type StoredProductContent,
} from "@/lib/group-buy/product-content";

const UPLOAD_ENDPOINT = "/api/admin/upload";
const fieldClass =
  "mt-1 block w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-zinc-500";

export type AdminEditableProduct = StoredProductContent & {
  id: string;
  listingKind: string;
  productName: string;
  productType: string;
  productImageUrl: string | null;
  suggestedQuantity: number;
  suggestedRetailPrice: number | null;
  suggestedGroupPrice: number | null;
  fakeReservedQuantity: number;
  menuCategoryId: number | null;
  menuCategorySlug: string | null;
  menuCategoryTitle: string | null;
  canEditCore: boolean;
};

function optionKey(option: Pick<VendorMenuOption, "id" | "slug">) {
  return `${option.id}:${option.slug}`;
}

function ProductForm({
  product,
  menuOptions,
  onDone,
  onCancel,
}: {
  product?: AdminEditableProduct;
  menuOptions: VendorMenuOption[];
  onDone: (href?: string) => void;
  onCancel: () => void;
}) {
  const editing = Boolean(product);
  const showCore = !product || product.canEditCore;

  const matched = product?.menuCategorySlug
    ? menuOptions.find((option) => option.selectable && option.slug === product.menuCategorySlug) ||
      menuOptions.find((option) => option.selectable && option.id === product.menuCategoryId)
    : undefined;
  const options: VendorMenuOption[] =
    product?.menuCategorySlug && !matched
      ? [
          {
            id: product.menuCategoryId || 0,
            slug: product.menuCategorySlug,
            title: product.menuCategoryTitle || product.menuCategorySlug,
            depth: 0,
            selectable: true,
          },
          ...menuOptions,
        ]
      : menuOptions;
  const initialCategory = matched || (product?.menuCategorySlug ? options[0] : undefined);

  const [listingKind, setListingKind] = useState(product?.listingKind || "CATALOG");
  const [categoryKey, setCategoryKey] = useState(initialCategory ? optionKey(initialCategory) : "");
  const [productName, setProductName] = useState(product?.productName || "");
  const [productType, setProductType] = useState(product?.productType || "");
  const [quantity, setQuantity] = useState(String(product?.suggestedQuantity ?? 10));
  const [fakeReserved, setFakeReserved] = useState(String(product?.fakeReservedQuantity ?? 0));
  const [retail, setRetail] = useState(product?.suggestedRetailPrice ? String(product.suggestedRetailPrice) : "");
  const [group, setGroup] = useState(product?.suggestedGroupPrice ? String(product.suggestedGroupPrice) : "");
  const [days, setDays] = useState("7");
  const [image, setImage] = useState(product?.productImageUrl || "");
  const [content, setContent] = useState<ProductContent>(() =>
    product ? editableProductContent(product) : emptyProductContent(),
  );
  const [grade, setGrade] = useState("FIRST");
  const [warrantyPeriod, setWarrantyPeriod] = useState("");
  const [warrantyType, setWarrantyType] = useState("");
  const [defectNature, setDefectNature] = useState("");
  const [outletDefect, setOutletDefect] = useState("");
  const [uploadingMain, setUploadingMain] = useState(false);
  const [uploadingContent, setUploadingContent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const catalog = listingKind === "CATALOG";
  const uploading = uploadingMain || uploadingContent;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!image) {
      setError("ارفع الصورة الرئيسية للصنف.");
      return;
    }
    const category = options.find((option) => option.selectable && optionKey(option) === categoryKey);
    if (showCore && catalog && !category) {
      setError("اختار تصنيف المنيو.");
      return;
    }

    const core = showCore
      ? {
          updateCore: editing,
          listingKind,
          productName,
          productType,
          suggestedQuantity: Number(quantity),
          suggestedRetailPrice: retail ? Number(retail) : null,
          suggestedGroupPrice: catalog ? Number(retail) : Number(group),
          fakeReservedQuantity: catalog ? 0 : Number(fakeReserved || 0),
          menuCategoryId: catalog ? category?.id : undefined,
          menuCategorySlug: catalog ? category?.slug : undefined,
          menuCategoryTitle: catalog ? category?.title : undefined,
        }
      : {};
    const createOnly = editing
      ? {}
      : { dealDurationDays: Number(days || 7), grade, warrantyPeriod, warrantyType, defectNature, outletDefect };

    setBusy(true);
    try {
      const res = await fetch(
        product ? `/api/admin/group-buy/submissions/${product.id}/content` : "/api/admin/group-buy/submissions",
        {
          method: product ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...core, ...createOnly, ...content, productImageUrl: image }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as { message?: string; href?: string };
      if (!res.ok) {
        setError(data.message || "تعذر حفظ الصنف.");
        return;
      }
      onDone(data.href);
    } catch {
      setError("خطأ في الاتصال.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-2">
      {!editing ? (
        <label className="text-sm font-bold sm:col-span-2">
          نوع الصنف
          <select value={listingKind} onChange={(e) => setListingKind(e.target.value)} className={fieldClass}>
            <option value="CATALOG">منتج عادي في المنيو العلوية</option>
            <option value="GROUP_BUY">شراء جماعي</option>
          </select>
        </label>
      ) : null}

      {showCore ? (
        <>
          <label className="text-sm font-bold sm:col-span-2">
            اسم الصنف
            <input
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              maxLength={190}
              required
              className={fieldClass}
            />
          </label>
          {catalog ? (
            <label className="text-sm font-bold sm:col-span-2">
              تصنيف المنيو
              <select
                value={categoryKey}
                onChange={(e) => setCategoryKey(e.target.value)}
                required
                className={fieldClass}
              >
                <option value="">اختار التصنيف من المنيو</option>
                {options.map((option, index) => (
                  <option
                    key={`${optionKey(option)}:${index}`}
                    value={option.selectable ? optionKey(option) : `group-${index}`}
                    disabled={!option.selectable}
                  >
                    {`${"— ".repeat(option.depth)}${option.title}${option.selectable ? "" : " (عنوان تجميعي)"}`}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="text-sm font-bold">
              النوع
              <input
                value={productType}
                onChange={(e) => setProductType(e.target.value)}
                placeholder="أجهزة / منزلية..."
                className={fieldClass}
              />
            </label>
          )}
          <label className="text-sm font-bold">
            {catalog ? "الكمية / المخزون" : "الكمية المستهدفة"}
            <input
              type="number"
              min={1}
              step={1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              required
              className={fieldClass}
            />
          </label>
          <label className="text-sm font-bold">
            {catalog ? "سعر البيع" : "سعر التجزئة"}
            <input
              type="number"
              min={catalog ? 1 : 0}
              step="0.01"
              value={retail}
              onChange={(e) => setRetail(e.target.value)}
              required={catalog}
              className={fieldClass}
            />
          </label>
          {!catalog ? (
            <>
              <label className="text-sm font-bold">
                السعر الجماعي
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                  required
                  className={fieldClass}
                />
              </label>
              <label className="text-sm font-bold">
                عدد محجوز وهمي
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={fakeReserved}
                  onChange={(e) => setFakeReserved(e.target.value)}
                  className={fieldClass}
                />
              </label>
              {!editing ? (
                <label className="text-sm font-bold">
                  مدة العرض (أيام)
                  <input
                    type="number"
                    min={1}
                    max={365}
                    step={1}
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                    required
                    className={fieldClass}
                  />
                </label>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}

      {!editing ? (
        <VendorGradeWarrantyFields
          grade={grade}
          warrantyPeriod={warrantyPeriod}
          warrantyType={warrantyType}
          defectNature={defectNature}
          outletDefect={outletDefect}
          onGradeChange={setGrade}
          onWarrantyPeriodChange={setWarrantyPeriod}
          onWarrantyTypeChange={setWarrantyType}
          onDefectNatureChange={setDefectNature}
          onOutletDefectChange={setOutletDefect}
          fieldClass={fieldClass}
        />
      ) : null}

      <ProductMainImageField
        value={image}
        onChange={setImage}
        uploadEndpoint={UPLOAD_ENDPOINT}
        onUploadingChange={setUploadingMain}
      />
      <ProductContentFields
        value={content}
        onChange={setContent}
        uploadEndpoint={UPLOAD_ENDPOINT}
        onUploadingChange={setUploadingContent}
      />

      {error ? (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-bold text-red-700 sm:col-span-2">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button
          type="submit"
          disabled={busy || uploading}
          className="rounded-full bg-zinc-900 px-6 py-2.5 text-sm font-bold text-white disabled:opacity-50"
        >
          {busy ? "جاري الحفظ…" : uploading ? "جاري رفع الصور…" : editing ? "حفظ بيانات الصنف" : "إنشاء ونشر على توليانو"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="rounded-full border border-black/10 px-6 py-2.5 text-sm font-bold"
        >
          إلغاء
        </button>
      </div>
    </form>
  );
}

export function AdminCreateProduct({ menuOptions }: { menuOptions: VendorMenuOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [createdHref, setCreatedHref] = useState("");

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-bold">إضافة صنف توليانو</h2>
          <p className="mt-1 text-xs text-zinc-600">
            الصنف يُنشر فوراً باسم «توليانو» على موقع توليانو فقط.
          </p>
        </div>
        {!open ? (
          <button
            type="button"
            onClick={() => {
              setCreatedHref("");
              setOpen(true);
            }}
            className="rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-bold text-white"
          >
            + صنف جديد
          </button>
        ) : null}
      </div>
      {createdHref ? (
        <p className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800">
          تم إنشاء الصنف ونشره.{" "}
          <a href={createdHref} target="_blank" rel="noreferrer" className="underline">
            فتح صفحة الصنف
          </a>
        </p>
      ) : null}
      {open ? (
        <ProductForm
          menuOptions={menuOptions}
          onCancel={() => setOpen(false)}
          onDone={(href) => {
            setOpen(false);
            setCreatedHref(href || "");
            router.refresh();
          }}
        />
      ) : null}
    </section>
  );
}

export function AdminEditProduct({
  product,
  menuOptions,
}: {
  product: AdminEditableProduct;
  menuOptions: VendorMenuOption[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);

  return (
    <div className="mt-3">
      {!open ? (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setSaved(false);
              setOpen(true);
            }}
            className="rounded-md border border-black/15 px-3 py-2 text-xs font-bold hover:bg-zinc-50"
          >
            تعديل الصور والوصف والمواصفات
          </button>
          {saved ? <span className="text-xs font-bold text-emerald-700">تم حفظ بيانات الصنف.</span> : null}
        </div>
      ) : (
        <div className="rounded-xl border border-black/10 p-4">
          <p className="text-sm font-bold">تعديل: {product.productName}</p>
          <ProductForm
            product={product}
            menuOptions={menuOptions}
            onCancel={() => setOpen(false)}
            onDone={() => {
              setOpen(false);
              setSaved(true);
              router.refresh();
            }}
          />
        </div>
      )}
    </div>
  );
}
