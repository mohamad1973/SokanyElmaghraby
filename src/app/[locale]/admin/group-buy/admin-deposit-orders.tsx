"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export type PendingDepositOrder = {
  id: string;
  quantity: number;
  depositAmount: number;
  codAmount: number;
  orderNote: string | null;
  createdAt: string;
  productName: string;
  buyerPhone: string | null;
  buyerUsername: string;
};

export function AdminDepositOrders({ orders }: { orders: PendingDepositOrder[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function run(id: string, action: "confirm-deposit" | "cancel") {
    const label =
      action === "confirm-deposit"
        ? "موافقة بعد الدفع وخصم الكمية من الحملة؟"
        : "إلغاء هذا الحجز المعلّق؟";
    if (!window.confirm(label)) return;

    setBusyId(id);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/group-buy/orders/${id}/${action}`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setMessage(data.message || "فشل الطلب");
      } else {
        setMessage(data.message || "تم");
        router.refresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm" dir="rtl">
      <h2 className="font-bold">حجوزات بانتظار العربون ({orders.length})</h2>
      <p className="mt-1 text-xs text-zinc-500">
        المسار: /admin/group-buy — بعد التأكد من التحويل اضغط «موافقة بعد الدفع» لتخصم الكمية من العداد.
      </p>
      {message ? <p className="mt-3 text-sm font-bold text-amber-900">{message}</p> : null}
      <div className="mt-4 space-y-3">
        {orders.length === 0 ? <p className="text-sm text-zinc-500">لا يوجد حجوزات معلّقة.</p> : null}
        {orders.map((order) => (
          <div key={order.id} className="rounded-xl border border-black/5 p-3 text-sm">
            <p className="font-bold">{order.productName}</p>
            <p className="mt-1 text-zinc-600">
              كمية {order.quantity} — عربون {order.depositAmount.toLocaleString("ar-EG")} ج.م — متبقي COD{" "}
              {order.codAmount.toLocaleString("ar-EG")} ج.م
            </p>
            <p className="mt-1 text-xs text-zinc-500" dir="ltr">
              {order.buyerPhone || order.buyerUsername} · {order.id} ·{" "}
              {new Date(order.createdAt).toLocaleString("ar-EG")}
            </p>
            {order.orderNote ? (
              <p className="mt-2 text-xs leading-6 text-amber-900">{order.orderNote}</p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyId === order.id}
                onClick={() => void run(order.id, "confirm-deposit")}
                className="rounded-md bg-brand-gold px-3 py-2 text-xs font-bold text-black disabled:opacity-50"
              >
                موافقة بعد الدفع
              </button>
              <button
                type="button"
                disabled={busyId === order.id}
                onClick={() => void run(order.id, "cancel")}
                className="rounded-md border border-red-200 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50"
              >
                إلغاء الحجز
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
