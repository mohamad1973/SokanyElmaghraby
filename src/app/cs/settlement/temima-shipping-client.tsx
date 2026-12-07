"use client";

import { useCallback, useEffect, useState } from "react";

import { temimaShippingFeeText } from "@/lib/cs/temima-shipping-fee";

type ShippingRow = {
  confirmationId: number;
  wooOrderNumber: string;
  customerName: string;
  sheetDay: string;
  items: Array<{ name: string; quantity: number }>;
  orderValue: number;
  isLarge: boolean;
  fee: number;
};

const money = (n: number) =>
  new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 0 }).format(Math.round(n));

export function TemimaShippingClient({ canMark }: { canMark: boolean }) {
  const [rows, setRows] = useState<ShippingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [savingId, setSavingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setMessage("");
    try {
      const res = await fetch("/api/cs/settlement/temima-shipping");
      const body = (await res.json().catch(() => null)) as
        | { rows?: ShippingRow[]; message?: string }
        | null;
      if (!res.ok) {
        setMessage(body?.message || "تعذر تحميل قيمة شحن الأوردرات.");
        setRows([]);
        return;
      }
      setRows(Array.isArray(body?.rows) ? body.rows : []);
    } catch {
      setMessage("تعذر تحميل قيمة شحن الأوردرات.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function markLarge(confirmationId: number, isLarge: boolean) {
    if (!canMark) return;
    setSavingId(confirmationId);
    setMessage("");
    try {
      const res = await fetch("/api/cs/settlement/temima-shipping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmationId, isLarge }),
      });
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      setMessage(body?.message || (res.ok ? "تم." : "تعذر حفظ قيمة الشحن."));
      if (res.ok) await load();
    } catch {
      setMessage("تعذر حفظ قيمة الشحن.");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <section className="grid gap-3" dir="rtl">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14213D]">قيمة شحن أوردرات</h1>
        <p className="mt-1 text-sm font-bold text-[#14213D]/70">
          {canMark
            ? "علّم كبير لو قيمة الشحن 100. غير معلّم يبقى 75."
            : "التعليم لحساب عيد فقط. القيمة الظاهرة 75 أو 100."}
        </p>
      </div>
      {message ? <p className="text-sm font-extrabold text-[#14213D]">{message}</p> : null}
      {loading ? <p className="text-sm font-bold text-[#14213D]/70">جاري التحميل...</p> : null}
      {!loading && !rows.length ? (
        <p className="text-sm font-bold text-[#14213D]/70">مفيش أوردرات تميمة مسلّمة للتأكيد.</p>
      ) : null}
      <div className="grid gap-2">
        {rows.map((order) => (
          <article key={order.confirmationId} className="grid gap-2 rounded-2xl bg-white p-3 ring-1 ring-[#14213D]/10">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-extrabold text-[#14213D]" dir="ltr">
                  #{order.wooOrderNumber}
                </p>
                <p className="text-xs font-bold text-[#14213D]/70">
                  {order.customerName} · {order.sheetDay || "—"}
                </p>
              </div>
              <div className="text-left">
                <p className="text-xs font-bold text-[#14213D]/70">قيمة الأوردر</p>
                <p className="text-sm font-extrabold text-[#14213D]">{money(order.orderValue)} ج</p>
                <p className="mt-1 text-xs font-bold text-[#14213D]/70">
                  قيمة الشحن {temimaShippingFeeText(order.isLarge)}
                </p>
              </div>
            </div>
            <ul className="grid gap-1 text-xs font-bold text-[#14213D]">
              {order.items.length ? (
                order.items.map((item, index) => (
                  <li key={`${order.confirmationId}-${index}`}>
                    {item.name} × {item.quantity}
                  </li>
                ))
              ) : (
                <li className="text-[#14213D]/60">مفيش منتجات ظاهرة في الأوردر.</li>
              )}
            </ul>
            {canMark ? (
              <label className="flex items-center gap-2 text-xs font-extrabold text-[#14213D]">
                <input
                  type="checkbox"
                  checked={order.isLarge}
                  disabled={savingId === order.confirmationId}
                  onChange={(event) => void markLarge(order.confirmationId, event.target.checked)}
                />
                كبير
              </label>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}
