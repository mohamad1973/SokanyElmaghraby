"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export type AdminWithdrawalRow = {
  id: string;
  amount: number;
  method: string;
  destination: string;
  createdAt: string;
  buyerName: string;
  buyerPhone: string | null;
};

export function AdminWalletWithdrawals({ rows }: { rows: AdminWithdrawalRow[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function review(id: string, action: "paid" | "reject") {
    const label = action === "paid" ? "تأكيد تحويل هذا السحب؟" : "رفض السحب وإرجاع الرصيد؟";
    if (!window.confirm(label)) return;
    setBusyId(id);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/group-buy/withdrawals/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      setMessage(data.message || (res.ok ? "تم" : "فشل الطلب"));
      if (res.ok) router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm" dir="rtl">
      <h2 className="font-bold">طلبات سحب الوالت ({rows.length})</h2>
      <p className="mt-1 text-xs text-zinc-500">حوّل المبلغ ثم علّمه كمدفوع، أو ارفض ليرجع الرصيد المتاح.</p>
      {message ? <p className="mt-3 text-sm font-bold text-amber-900">{message}</p> : null}
      <div className="mt-4 space-y-3">
        {rows.length === 0 ? <p className="text-sm text-zinc-500">لا توجد طلبات معلّقة.</p> : null}
        {rows.map((row) => (
          <div key={row.id} className="rounded-xl border border-black/5 p-3 text-sm">
            <p className="font-bold">
              {row.buyerName} · {row.buyerPhone || "—"}
            </p>
            <p className="mt-1">
              {row.amount.toLocaleString("ar-EG")} ج.م — {row.method}
            </p>
            <p className="text-xs text-zinc-500" dir="ltr">
              {row.destination}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyId === row.id}
                onClick={() => void review(row.id, "paid")}
                className="rounded-md bg-brand-gold px-3 py-2 text-xs font-bold text-black disabled:opacity-50"
              >
                تم التحويل
              </button>
              <button
                type="button"
                disabled={busyId === row.id}
                onClick={() => void review(row.id, "reject")}
                className="rounded-md border border-red-200 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50"
              >
                رفض
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
