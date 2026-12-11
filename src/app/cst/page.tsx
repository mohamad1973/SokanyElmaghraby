import Link from "next/link";

import { listToolianoOrders } from "@/lib/tooliano-orders";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{ search?: string; status?: string }>;
};

const statuses = [
  { value: "all", label: "الكل" },
  { value: "NEW", label: "جديد" },
  { value: "CONFIRMED", label: "مؤكد" },
  { value: "CANCELLED", label: "ملغى" },
  { value: "POSTPONED", label: "مؤجل" },
];

const statusLabel: Record<string, string> = {
  NEW: "جديد",
  CONFIRMED: "مؤكد",
  CANCELLED: "ملغى",
  POSTPONED: "مؤجل",
};

export default async function CstQueuePage({ searchParams }: PageProps) {
  const params = await searchParams;
  const listed = await listToolianoOrders({
    search: params.search,
    status: params.status,
    perPage: "50",
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold">طابور التأكيد</h1>
        <p className="mt-1 text-sm text-[#14213D]/70">طلبات موقع توليانو فقط</p>
      </div>

      <form className="flex flex-wrap gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5" action="/cst">
        <input
          name="search"
          defaultValue={params.search || ""}
          placeholder="رقم / موبايل / اسم"
          className="min-w-56 flex-1 rounded-xl border border-black/10 px-3 py-2 text-sm"
        />
        <select name="status" defaultValue={params.status || "all"} className="rounded-xl border border-black/10 px-3 py-2 text-sm">
          {statuses.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <button type="submit" className="rounded-xl bg-[#14213D] px-4 py-2 text-sm font-bold text-white">
          بحث
        </button>
      </form>

      {listed.error ? (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{listed.error}</p>
      ) : null}

      {!listed.error && listed.orders.length === 0 ? (
        <p className="rounded-xl bg-white p-6 text-center text-sm text-[#14213D]/70 shadow-sm">لا توجد طلبات.</p>
      ) : null}

      <div className="space-y-2">
        {listed.orders.map((order) => (
          <Link
            key={order.id}
            href={`/cst/orders/${order.id}`}
            className="block rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5 transition hover:ring-[#FCA311]/60"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-extrabold text-[#14213D]">
                  {order.orderNumber} · {order.customerName}
                </p>
                <p className="mt-1 text-sm" dir="ltr">
                  {order.phone}
                </p>
                <p className="mt-1 text-xs text-[#14213D]/60">
                  {order.governorate} · {order.area}
                </p>
              </div>
              <div className="text-left">
                <span className="rounded-full bg-[#14213D]/10 px-2 py-1 text-xs font-bold">
                  {statusLabel[order.status] || order.status}
                </span>
                <p className="mt-2 text-sm font-bold">
                  {order.total} {order.currency}
                </p>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
