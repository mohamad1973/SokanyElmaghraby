import Link from "next/link";
import { notFound } from "next/navigation";

import { getToolianoOrderById } from "@/lib/tooliano-orders";
import { CstOrderActions } from "../../cst-order-actions";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

const statusLabel: Record<string, string> = {
  NEW: "جديد",
  CONFIRMED: "مؤكد",
  CANCELLED: "ملغى",
  POSTPONED: "مؤجل",
};

export default async function CstOrderPage({ params }: PageProps) {
  const { id } = await params;
  const order = await getToolianoOrderById(id);
  if (!order) notFound();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold">{order.orderNumber}</h1>
          <p className="text-sm text-[#14213D]/70">{statusLabel[order.status] || order.status}</p>
        </div>
        <Link href="/cst" className="rounded-full bg-white px-3 py-1.5 text-sm font-bold shadow-sm ring-1 ring-black/10">
          رجوع للطابور
        </Link>
      </div>

      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
        <h2 className="font-extrabold">العميل</h2>
        <dl className="mt-3 space-y-2 text-sm">
          <div>
            <dt className="font-bold text-[#14213D]/60">الاسم</dt>
            <dd>{order.customerName}</dd>
          </div>
          <div>
            <dt className="font-bold text-[#14213D]/60">الموبايل</dt>
            <dd dir="ltr">{order.phone}</dd>
          </div>
          <div>
            <dt className="font-bold text-[#14213D]/60">العنوان</dt>
            <dd>
              {order.address} — {order.area} — {order.governorate}
            </dd>
          </div>
          {order.note ? (
            <div>
              <dt className="font-bold text-[#14213D]/60">ملاحظة</dt>
              <dd>{order.note}</dd>
            </div>
          ) : null}
          <div>
            <dt className="font-bold text-[#14213D]/60">الإجمالي</dt>
            <dd className="font-extrabold">
              {order.total} {order.currency} · {order.paymentMethod === "fawry" ? "فوري" : "عند الاستلام"}
            </dd>
          </div>
        </dl>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
        <h2 className="font-extrabold">الأصناف</h2>
        <ul className="mt-3 space-y-2">
          {order.items.map((item) => (
            <li key={item.id} className="rounded-xl bg-[#F5F5F0] p-3 text-sm">
              <p className="font-bold">{item.name}</p>
              <p className="text-xs text-[#14213D]/60">
                ×{item.quantity} · {item.lineTotal} {order.currency}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <CstOrderActions orderId={order.id} currentStatus={order.status} />
    </div>
  );
}
