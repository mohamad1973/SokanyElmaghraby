"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Link } from "@/i18n/navigation";

type Submission = {
  id: string;
  productName: string;
  productType: string;
  status: string;
  suggestedQuantity: number;
  suggestedGroupPrice: number | null;
  campaignOutcome: string;
  publishedOnStore: boolean;
  createdAt: string;
};

export function VendorDashboardClient({
  username,
  companyName,
  vendorStatus,
  submissions: initial,
  canSubmit,
}: {
  username: string;
  companyName: string | null;
  vendorStatus: string | null;
  submissions: Submission[];
  canSubmit: boolean;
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

  async function logout() {
    await fetch("/api/vendor/logout", { method: "POST" });
    router.push("/vendor/login");
    router.refresh();
  }

  async function submitProduct(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/vendor/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productName,
          productType,
          productDescription,
          suggestedQuantity: Number(suggestedQuantity),
          suggestedRetailPrice: suggestedRetailPrice ? Number(suggestedRetailPrice) : undefined,
          suggestedGroupPrice: Number(suggestedGroupPrice),
        }),
      });
      const data = (await res.json()) as { message?: string; submission?: Submission };
      if (!res.ok) throw new Error(data.message || "فشل الإرسال");
      if (data.submission) {
        setSubmissions((prev) => [data.submission as Submission, ...prev]);
      }
      setProductName("");
      setProductType("");
      setProductDescription("");
      setSuggestedQuantity("10");
      setSuggestedRetailPrice("");
      setSuggestedGroupPrice("");
      setMessage("تم إرسال المنتج للمراجعة.");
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
          <h2 className="text-lg font-bold">إضافة منتج للشراء الجماعي</h2>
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
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-full bg-brand-gold px-5 py-3 text-sm font-bold text-black disabled:opacity-60"
              >
                {busy ? "جاري الإرسال..." : "إرسال للمراجعة"}
              </button>
              {message ? <p className="mt-2 text-sm text-zinc-600">{message}</p> : null}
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
              <div key={item.id} className="grid gap-2 p-5 text-sm sm:grid-cols-[1fr_auto]">
                <div>
                  <p className="font-bold text-zinc-950">{item.productName}</p>
                  <p className="text-zinc-600">
                    {item.productType} — كمية {item.suggestedQuantity} — سعر جماعي{" "}
                    {item.suggestedGroupPrice ?? "—"} ج.م
                  </p>
                </div>
                <div className="text-xs font-bold text-zinc-700">
                  <p>الحالة: {item.status}</p>
                  <p>الحملة: {item.campaignOutcome}</p>
                  <p>{item.publishedOnStore ? "منشور على المتجر" : "غير منشور"}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
