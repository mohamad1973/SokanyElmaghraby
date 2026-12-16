"use client";

import { FormEvent, useState } from "react";

type Props = {
  submissionId: string;
  remaining: number;
  groupPrice: number;
  maxQtyPerOrder?: number;
  orderNotePreview?: string | null;
};

type PaySuccess = {
  orderId: string;
  depositAmount: number;
  codAmount: number;
  orderNote: string | null;
  instapayUrl: string | null;
  vodafoneUrl: string | null;
  message: string;
};

export function GroupBuyReserveForm({
  submissionId,
  remaining,
  groupPrice,
  maxQtyPerOrder = 3,
  orderNotePreview,
}: Props) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [pay, setPay] = useState<PaySuccess | null>(null);
  const maxQty = Math.max(1, Math.min(remaining, maxQtyPerOrder));

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setPay(null);
    const form = new FormData(event.currentTarget);

    try {
      const response = await fetch("/api/group-buy/reserve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submissionId,
          quantity: Number(form.get("quantity") || 1),
          buyerPhone: String(form.get("buyerPhone") || ""),
          buyerName: String(form.get("buyerName") || ""),
        }),
      });
      const data = (await response.json()) as Partial<PaySuccess> & { message?: string };
      if (!response.ok) {
        setError(data.message || "تعذر الحجز.");
        return;
      }
      setPay({
        orderId: String(data.orderId || ""),
        depositAmount: Number(data.depositAmount || 0),
        codAmount: Number(data.codAmount || 0),
        orderNote: data.orderNote ?? null,
        instapayUrl: data.instapayUrl ?? null,
        vodafoneUrl: data.vodafoneUrl ?? null,
        message: data.message || "تم تسجيل الحجز.",
      });
    } catch {
      setError("خطأ في الاتصال.");
    } finally {
      setLoading(false);
    }
  }

  if (pay) {
    return (
      <div className="mt-8 space-y-4 rounded-[2rem] bg-brand-cream p-6" dir="rtl">
        <h2 className="inline-flex rounded-lg bg-zinc-950 px-3 py-1.5 text-xl font-bold text-emerald-400">
          ادفع العربون الآن
        </h2>
        <p className="text-sm leading-7 text-zinc-700">{pay.message}</p>
        <div className="rounded-2xl bg-white p-4 text-sm shadow-sm">
          <p className="font-bold">مبلغ العربون: {pay.depositAmount.toLocaleString("ar-EG")} ج.م</p>
          <p className="mt-1 text-zinc-600">المتبقي عند الاستلام: {pay.codAmount.toLocaleString("ar-EG")} ج.م</p>
          <p className="mt-1 text-xs text-zinc-500" dir="ltr">
            رقم الحجز: {pay.orderId}
          </p>
          {pay.orderNote ? (
            <p className="mt-3 text-xs leading-6 text-amber-900">ملاحظة الطلب: {pay.orderNote}</p>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {pay.instapayUrl ? (
            <a
              href={pay.instapayUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center rounded-full bg-[#6C2BD9] px-5 py-3 text-sm font-bold text-white"
            >
              دفع إنستا باي
            </a>
          ) : null}
          {pay.vodafoneUrl ? (
            <a
              href={pay.vodafoneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center rounded-full bg-[#E60000] px-5 py-3 text-sm font-bold text-white"
            >
              فودافون كاش
            </a>
          ) : null}
        </div>

        {pay.vodafoneUrl ? (
          <div className="rounded-2xl bg-white p-4 text-center shadow-sm">
            <p className="text-sm font-bold text-zinc-800">أو امسح QR فودافون كاش</p>
            <p className="mt-1 text-xs text-zinc-500">محمد محمود عبدالعليم عزب</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/payments/vodafone-cash-qr.png"
              alt="رمز فودافون كاش"
              className="mx-auto mt-3 h-auto w-full max-w-[240px]"
            />
          </div>
        ) : null}

        <p className="text-xs leading-6 text-zinc-600">
          اضغط الزر لفتح الدفع على جهازك، أو امسح QR فودافون. بعد التحويل انتظر تأكيد الإدارة — الكمية تُخصم بعد
          الموافقة. اكتب رقم الموبايل أو رقم الحجز في ملاحظة التحويل إن أمكن.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mt-8 space-y-4 rounded-[2rem] bg-brand-cream p-6" dir="rtl">
      <h2 className="text-xl font-bold">احجز الآن</h2>
      <p className="text-sm text-zinc-600">
        السعر {groupPrice} ج.م — المتبقي {remaining} قطعة — أقصى {maxQtyPerOrder} للفرد في الحجز الواحد
      </p>
      {orderNotePreview ? (
        <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm leading-7 text-amber-950">
          سيُسجَّل على الطلب: {orderNotePreview}
        </p>
      ) : null}
      <label className="block text-sm font-bold">
        الكمية
        <input
          name="quantity"
          type="number"
          min={1}
          max={maxQty}
          defaultValue={1}
          required
          className="mt-1 w-full rounded-2xl border border-black/10 bg-white px-4 py-3"
        />
      </label>
      <label className="block text-sm font-bold">
        الاسم
        <input name="buyerName" className="mt-1 w-full rounded-2xl border border-black/10 bg-white px-4 py-3" />
      </label>
      <label className="block text-sm font-bold">
        موبايل
        <input
          name="buyerPhone"
          required
          className="mt-1 w-full rounded-2xl border border-black/10 bg-white px-4 py-3"
        />
      </label>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <button
        type="submit"
        disabled={loading || remaining < 1}
        className="rounded-full bg-brand-gold px-6 py-3 text-sm font-bold text-black disabled:opacity-50"
      >
        {loading ? "جاري الحجز..." : "تأكيد الحجز ودفع العربون"}
      </button>
    </form>
  );
}
