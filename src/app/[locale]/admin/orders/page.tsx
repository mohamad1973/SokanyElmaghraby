import Link from "next/link";

import { listToolianoOrders, toolianoOrderToAdminOrder } from "@/lib/tooliano-orders";
import { OrdersExportActions } from "./orders-export-actions";

export const dynamic = "force-dynamic";

type OrdersPageProps = {
  searchParams: Promise<{
    page?: string;
    per_page?: string;
    status?: string;
    search?: string;
    after?: string;
    before?: string;
  }>;
};

const statuses = [
  { label: "كل الحالات", value: "all" },
  { label: "جديد", value: "NEW" },
  { label: "مؤكد", value: "CONFIRMED" },
  { label: "ملغى", value: "CANCELLED" },
  { label: "مؤجل", value: "POSTPONED" },
];

const statusLabel: Record<string, string> = {
  NEW: "جديد",
  CONFIRMED: "مؤكد",
  CANCELLED: "ملغى",
  POSTPONED: "مؤجل",
};

export default async function AdminOrdersPage({ searchParams }: OrdersPageProps) {
  const params = await searchParams;
  const listed = await listToolianoOrders({
    page: params.page,
    perPage: params.per_page || "50",
    status: params.status,
    search: params.search,
    after: params.after,
    before: params.before,
  });
  const orders = listed.orders.map(toolianoOrderToAdminOrder);
  const error = listed.error;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-3xl font-bold text-zinc-950">الطلبات</h1>
          <p className="mt-2 text-sm text-zinc-600">
            عرض طلبات موقع توليانو من قاعدة المشروع — منفصلة عن CS وsokany-eg.
          </p>
        </div>

        <form className="flex flex-wrap gap-3" action="/admin/orders">
          <input
            name="search"
            defaultValue={params.search || ""}
            placeholder="بحث برقم الطلب أو الهاتف أو العميل"
            className="min-w-72 rounded-md border border-black/10 bg-white px-3 py-2 text-sm outline-none focus:border-brand-gold"
          />
          <select
            name="status"
            defaultValue={params.status || "all"}
            className="rounded-md border border-black/10 bg-white px-3 py-2 text-sm outline-none focus:border-brand-gold"
          >
            {statuses.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </select>
          <select
            name="per_page"
            defaultValue={params.per_page || "50"}
            className="rounded-md border border-black/10 bg-white px-3 py-2 text-sm outline-none focus:border-brand-gold"
          >
            <option value="10">آخر 10</option>
            <option value="25">آخر 25</option>
            <option value="50">آخر 50</option>
          </select>
          <label className="grid gap-1 text-xs font-bold text-zinc-600">
            من تاريخ
            <input
              type="date"
              name="after"
              defaultValue={params.after || ""}
              className="rounded-md border border-black/10 bg-white px-3 py-2 text-sm outline-none focus:border-brand-gold"
            />
          </label>
          <label className="grid gap-1 text-xs font-bold text-zinc-600">
            إلى تاريخ
            <input
              type="date"
              name="before"
              defaultValue={params.before || ""}
              className="rounded-md border border-black/10 bg-white px-3 py-2 text-sm outline-none focus:border-brand-gold"
            />
          </label>
          <button className="rounded-md bg-brand-gold px-4 py-2 text-sm font-bold text-black" type="submit">
            فلترة
          </button>
          <Link
            href="/admin/orders"
            className="rounded-md border border-black/10 bg-white px-4 py-2 text-sm font-bold text-zinc-700 transition hover:bg-zinc-50"
          >
            مسح الفلاتر
          </Link>
        </form>
      </div>

      {error ? (
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm leading-7 text-red-700">{error}</div>
      ) : null}

      {!error && orders.length === 0 ? (
        <div className="rounded-md border border-black/10 bg-white p-8 text-center text-sm text-zinc-600">
          لا توجد طلبات توليانو مطابقة للفلاتر الحالية.
        </div>
      ) : null}

      {orders.length > 0 ? <OrdersExportActions orders={orders} /> : null}

      {orders.length > 0 ? (
        <div className="overflow-hidden rounded-md border border-brand-gray bg-white shadow-sm">
          <div className="border-b border-brand-gray bg-zinc-50 px-4 py-2 text-xs font-bold text-zinc-600">
            اسحب يمين/شمال لرؤية كل بيانات الطلب، واسحب لأعلى/أسفل عند كثرة الطلبات.
          </div>
          <div className="max-h-[70vh] overflow-auto">
            <table className="min-w-[1800px] border-collapse text-right text-sm">
              <thead className="bg-brand-navy text-brand-gold">
                <tr>
                  <th className="border-b border-brand-gray px-3 py-3">رقم الأوردر</th>
                  <th className="border-b border-brand-gray px-3 py-3">اسم العميل</th>
                  <th className="border-b border-brand-gray px-3 py-3">رقم التليفون</th>
                  <th className="border-b border-brand-gray px-3 py-3">العنوان بالتفصيل</th>
                  <th className="border-b border-brand-gray px-3 py-3">المحافظة</th>
                  <th className="border-b border-brand-gray px-3 py-3">المنطقة</th>
                  <th className="border-b border-brand-gray px-3 py-3">الأصناف والكميات</th>
                  <th className="border-b border-brand-gray px-3 py-3">الإجمالي</th>
                  <th className="border-b border-brand-gray px-3 py-3">طريقة الدفع</th>
                  <th className="border-b border-brand-gray px-3 py-3">حالة الطلب</th>
                  <th className="border-b border-brand-gray px-3 py-3">التاريخ</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id} className="odd:bg-white even:bg-zinc-50">
                    <td className="border-b border-brand-gray px-3 py-4 font-bold text-brand-navy">
                      <Link href={`/admin/orders/${order.id}`}>#{order.number}</Link>
                    </td>
                    <td className="border-b border-brand-gray px-3 py-4">{order.customerName}</td>
                    <td className="border-b border-brand-gray px-3 py-4" dir="ltr">
                      {order.phone}
                    </td>
                    <td className="border-b border-brand-gray px-3 py-4">{order.address}</td>
                    <td className="border-b border-brand-gray px-3 py-4">{order.governorate}</td>
                    <td className="border-b border-brand-gray px-3 py-4">{order.area}</td>
                    <td className="border-b border-brand-gray px-3 py-4">
                      <div className="space-y-2">
                        {order.items.map((item) => (
                          <div key={item.id} className="rounded bg-zinc-50 p-2">
                            <p className="font-bold">{item.name}</p>
                            <p className="text-xs text-zinc-500">
                              SKU: {item.sku || "-"} | Qty: {item.quantity} | Value: {item.total} {order.currency}
                            </p>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="border-b border-brand-gray px-3 py-4 font-bold">
                      {order.total} {order.currency}
                    </td>
                    <td className="border-b border-brand-gray px-3 py-4">{order.paymentMethod}</td>
                    <td className="border-b border-brand-gray px-3 py-4">
                      <span className="rounded bg-green-100 px-2 py-1 text-xs font-bold text-green-700">
                        {statusLabel[order.status] || order.status}
                      </span>
                    </td>
                    <td className="border-b border-brand-gray px-3 py-4">
                      {new Intl.DateTimeFormat("ar-EG", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(order.dateCreated))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
