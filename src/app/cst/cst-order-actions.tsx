"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const actions = [
  { status: "CONFIRMED", label: "تأكيد", className: "bg-emerald-700 text-white" },
  { status: "POSTPONED", label: "تأجيل", className: "bg-amber-500 text-black" },
  { status: "CANCELLED", label: "إلغاء", className: "bg-red-700 text-white" },
  { status: "NEW", label: "إعادة لجديد", className: "bg-[#14213D] text-white" },
] as const;

export function CstOrderActions({ orderId, currentStatus }: { orderId: number; currentStatus: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  async function setStatus(status: string) {
    setBusy(status);
    setMessage("");
    try {
      const res = await fetch(`/api/cst/orders/${orderId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = (await res.json().catch(() => null)) as { message?: string } | null;
      if (!res.ok) {
        setMessage(data?.message || "فشل التحديث.");
        return;
      }
      router.refresh();
    } catch {
      setMessage("تعذر الاتصال.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <h2 className="font-extrabold">إجراءات التأكيد</h2>
      <p className="mt-1 text-xs text-[#14213D]/60">الحالة الحالية: {currentStatus}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {actions.map((action) => (
          <button
            key={action.status}
            type="button"
            disabled={Boolean(busy) || currentStatus === action.status}
            onClick={() => void setStatus(action.status)}
            className={`rounded-xl px-4 py-2 text-sm font-extrabold disabled:opacity-40 ${action.className}`}
          >
            {busy === action.status ? "..." : action.label}
          </button>
        ))}
      </div>
      {message ? <p className="mt-2 text-sm text-red-700">{message}</p> : null}
    </section>
  );
}
