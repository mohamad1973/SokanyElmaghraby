"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { VendorGradeWarrantyFields } from "@/components/vendor/vendor-grade-warranty-fields";
import { VendorProductImageField } from "@/components/vendor/vendor-product-image-field";
import { Link } from "@/i18n/navigation";

type Submission = {
  id: string;
  productName: string;
  productType: string;
  productDescription?: string;
  status: string;
  suggestedQuantity: number;
  suggestedRetailPrice?: number | null;
  suggestedGroupPrice: number | null;
  productImageUrl?: string | null;
  adminNote?: string | null;
  campaignOutcome: string;
  publishedOnStore: boolean;
  createdAt: string;
  productCondition?: string | null;
  warrantyPeriod?: string | null;
  warrantyType?: string | null;
  defectNature?: string | null;
  outletDefect?: string | null;
  outletKind?: string | null;
};

const EDITABLE = new Set(["PENDING", "NEEDS_REVISION", "REJECTED"]);

export function VendorDashboardClient({
  username,
  companyName,
  vendorStatus,
  submissions: initial,
  canSubmit,
  adminNote: profileAdminNote,
}: {
  username: string;
  companyName: string | null;
  vendorStatus: string | null;
  submissions: Submission[];
  canSubmit: boolean;
  adminNote?: string | null;
}) {
  const router = useRouter();
  const [submissions, setSubmissions] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [productName, setProductName] = useState("");
  const [productType, setProductType] = useState("");
  const [productDescription, setProductDescription] = useState("");
  const [suggestedQuantity, setSuggestedQuantity] = useState("10");
  const [suggestedRetailPrice, setSuggestedRetailPrice] = useState("");
  const [suggestedGroupPrice, setSuggestedGroupPrice] = useState("");
  const [productImageUrl, setProductImageUrl] = useState("");
  const [grade, setGrade] = useState("");
  const [warrantyPeriod, setWarrantyPeriod] = useState("");
  const [warrantyType, setWarrantyType] = useState("");
  const [defectNature, setDefectNature] = useState("");
  const [outletDefect, setOutletDefect] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  async function logout() {
    await fetch("/api/vendor/logout", { method: "POST" });
    router.push("/vendor/login");
    router.refresh();
  }

  function startEdit(item: Submission) {
    setEditingId(item.id);
    setProductName(item.productName);
    setProductType(item.productType);
    setProductDescription(item.productDescription || "");
    setSuggestedQuantity(String(item.suggestedQuantity));
    setSuggestedRetailPrice(item.suggestedRetailPrice != null ? String(item.suggestedRetailPrice) : "");
    setSuggestedGroupPrice(item.suggestedGroupPrice != null ? String(item.suggestedGroupPrice) : "");
    setProductImageUrl(item.productImageUrl || "");
    setGrade(
      item.productCondition === "SECOND" || item.outletKind === "فرز تاني" ? "SECOND" : item.productCondition === "FIRST" || item.outletKind === "فرز أول" ? "FIRST" : "",
    );
    setWarrantyPeriod(item.warrantyPeriod || "");
    setWarrantyType(item.warrantyType || "");
    setDefectNature(item.defectNature || "");
    setOutletDefect(item.outletDefect || "");
    setMessage("");
  }

  function resetForm() {
    setEditingId(null);
    setProductName("");
    setProductType("");
    setProductDescription("");
    setSuggestedQuantity("10");
    setSuggestedRetailPrice("");
    setSuggestedGroupPrice("");
    setProductImageUrl("");
    setGrade("");
    setWarrantyPeriod("");
    setWarrantyType("");
    setDefectNature("");
    setOutletDefect("");
  }

  async function submitProduct(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      if (!productImageUrl.trim()) {
        throw new Error("ارفع صورة المنتج أو أدخل رابطاً صالحاً.");
      }
      const payload = {
        productName,
        productType,
        productDescription,
        suggestedQuantity: Number(suggestedQuantity),
        suggestedRetailPrice: suggestedRetailPrice ? Number(suggestedRetailPrice) : undefined,
        suggestedGroupPrice: Number(suggestedGroupPrice),
        productImageUrl,
        grade,
        warrantyPeriod,
        warrantyType,
        defectNature,
        outletDefect,
      };
      const res = await fetch(
        editingId ? `/api/vendor/submissions/${editingId}` : "/api/vendor/submissions",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = (await res.json()) as { message?: string; submission?: Submission };
      if (!res.ok) throw new Error(data.message || "فشل الإرسال");
      if (data.submission) {
        setSubmissions((prev) => {
          const without = prev.filter((row) => row.id !== data.submission!.id);
          return [data.submission as Submission, ...without];
        });
      }
      resetForm();
      setMessage(editingId ? "تم تعديل العرض وإعادة إرساله للمراجعة." : "تم إرسال المنتج للمراجعة.");
      router.refresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "فشل الإرسال");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8" dir="rtl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-bold text-brand-gold">لوحة البائع</p>
          <h1 className="mt-1 text-3xl font-bold text-zinc-950">مرحباً، {username}</h1>
          <p className="mt-2 text-sm text-zinc-600">
            {companyName || "فيندور"} — الحالة: {vendorStatus || "—"}
          </p>
          {profileAdminNote ? (
            <p className="mt-2 text-sm font-bold text-amber-800">ملاحظة الأدمن: {profileAdminNote}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/Groupbuying" className="rounded-full border border-black/10 px-4 py-2 text-sm font-bold">
            فرص الشراء الجماعي
          </Link>
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-full bg-[#1d2327] px-4 py-2 text-sm font-bold text-white"
          >
            تسجيل الخروج
          </button>
        </div>
      </div>

      {!canSubmit ? (
        <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          حسابك بانتظار موافقة الإدارة. بعد الموافقة تقدر تضيف منتجات جديدة من هنا.
        </p>
      ) : null}

      {canSubmit ? (
        <section className="rounded-2xl border border-black/10 bg-white p-5">
          <h2 className="text-lg font-bold">
            {editingId ? "تعديل العرض وإعادة الإرسال" : "إضافة منتج للشراء الجماعي"}
          </h2>
          <form onSubmit={submitProduct} className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-bold sm:col-span-2">
              <span>اسم المنتج</span>
              <input
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                className="w-full rounded-xl border border-black/10 px-3 py-2"
                required
              />
            </label>
            <label className="space-y-1 text-sm font-bold">
              <span>النوع</span>
              <input
                value={productType}
                onChange={(e) => setProductType(e.target.value)}
                className="w-full rounded-xl border border-black/10 px-3 py-2"
                placeholder="أجهزة / منزلية..."
              />
            </label>
            <label className="space-y-1 text-sm font-bold">
              <span>الكمية المقترحة</span>
              <input
                type="number"
                min={1}
                value={suggestedQuantity}
                onChange={(e) => setSuggestedQuantity(e.target.value)}
                className="w-full rounded-xl border border-black/10 px-3 py-2"
                required
              />
            </label>
            <label className="space-y-1 text-sm font-bold">
              <span>سعر التجزئة</span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={suggestedRetailPrice}
                onChange={(e) => setSuggestedRetailPrice(e.target.value)}
                className="w-full rounded-xl border border-black/10 px-3 py-2"
              />
            </label>
            <label className="space-y-1 text-sm font-bold">
              <span>السعر الجماعي</span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={suggestedGroupPrice}
                onChange={(e) => setSuggestedGroupPrice(e.target.value)}
                className="w-full rounded-xl border border-black/10 px-3 py-2"
                required
              />
            </label>
            <label className="space-y-1 text-sm font-bold sm:col-span-2">
              <span>الوصف</span>
              <textarea
                value={productDescription}
                onChange={(e) => setProductDescription(e.target.value)}
                className="min-h-24 w-full rounded-xl border border-black/10 px-3 py-2"
              />
            </label>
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
            />
            <VendorProductImageField
              value={productImageUrl}
              onChange={setProductImageUrl}
              uploadEndpoint="/api/vendor/upload-image"
            />
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-full bg-brand-gold px-5 py-3 text-sm font-bold text-black disabled:opacity-60"
              >
                {busy ? "جاري الإرسال..." : editingId ? "حفظ وإعادة الإرسال" : "إرسال للمراجعة"}
              </button>
              {editingId ? (
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-full border border-black/10 px-5 py-3 text-sm font-bold"
                >
                  إلغاء التعديل
                </button>
              ) : null}
              {message ? <p className="w-full text-sm text-zinc-600">{message}</p> : null}
            </div>
          </form>
        </section>
      ) : null}

      <section className="rounded-2xl border border-black/10 bg-white">
        <div className="border-b border-black/5 px-5 py-3 font-bold">عروضي ({submissions.length})</div>
        <div className="divide-y divide-black/5">
          {submissions.length === 0 ? (
            <p className="p-5 text-sm text-zinc-500">لا توجد عروض بعد.</p>
          ) : (
            submissions.map((item) => (
              <div key={item.id} className="grid gap-3 p-5 text-sm sm:grid-cols-[96px_1fr_auto]">
                {item.productImageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.productImageUrl}
                    alt={item.productName}
                    className="h-20 w-20 rounded-xl object-cover ring-1 ring-black/10"
                  />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-xl bg-zinc-100 text-xs text-zinc-500">
                    بلا صورة
                  </div>
                )}
                <div>
                  <p className="font-bold text-zinc-950">{item.productName}</p>
                  <p className="text-zinc-600">
                    {item.productType} — كمية {item.suggestedQuantity} — سعر جماعي{" "}
                    {item.suggestedGroupPrice ?? "—"} ج.م
                  </p>
                  {item.adminNote ? (
                    <p className="mt-1 text-xs font-bold text-amber-800">ملاحظة الأدمن: {item.adminNote}</p>
                  ) : null}
                </div>
                <div className="space-y-2 text-xs font-bold text-zinc-700">
                  <p>الحالة: {item.status}</p>
                  <p>الحملة: {item.campaignOutcome}</p>
                  <p>{item.publishedOnStore ? "منشور على المتجر" : "غير منشور"}</p>
                  {canSubmit && EDITABLE.has(item.status) ? (
                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      className="rounded-full border border-black/10 px-3 py-1.5"
                    >
                      تعديل وإعادة إرسال
                    </button>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
