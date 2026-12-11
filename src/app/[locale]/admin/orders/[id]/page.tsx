import Link from "next/link";

import { getToolianoOrderById, toolianoOrderToAdminOrder } from "@/lib/tooliano-orders";

export const dynamic = "force-dynamic";

type OrderDetailPageProps = {
  params: Promise<{ id: string }>;
};

const statusLabel: Record<string, string> = {
  NEW: "جديد",
  CONFIRMED: "مؤكد",
  CANCELLED: "ملغى",
  POSTPONED: "مؤجل",
};

export default async function AdminOrderDetailPage({ params }: OrderDetailPageProps) {
  const { id } = await params;
  const native = await getToolianoOrderById(id);
  const order = native ? toolianoOrderToAdminOrder(native) : null;

  if (!order) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-6 text-red-700">الطلب غير موجود.</div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">طلب #{order.number}</h1>
          <p className="mt-2 text-sm text-zinc-600">طلب موقع توليانو — منفصل عن CS</p>
        </div>
        <Link href="/admin/orders" className="rounded-md border border-black/10 px-4 py-2 text-sm font-bold">
          رجوع للطلبات
        </Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-md border border-black/10 bg-white p-5">
          <h2 className="text-lg font-bold">بيانات العميل</h2>
          <dl className="mt-4 space-y-2 text-sm">
            <div>
              <dt className="font-bold">الاسم</dt>
              <dd>{order.customerName}</dd>
            </div>
            <div>
              <dt className="font-bold">الهاتف</dt>
              <dd dir="ltr">{order.phone}</dd>
            </div>
            <div>
              <dt className="font-bold">العنوان</dt>
              <dd>{order.address}</dd>
            </div>
            <div>
              <dt className="font-bold">المحافظة</dt>
              <dd>{order.governorate}</dd>
            </div>
            <div>
              <dt className="font-bold">المنطقة</dt>
              <dd>{order.area}</dd>
            </div>
            {native?.note ? (
              <div>
                <dt className="font-bold">ملاحظة</dt>
                <dd>{native.note}</dd>
              </div>
            ) : null}
          </dl>
        </section>

        <section className="rounded-md border border-black/10 bg-white p-5">
          <h2 className="text-lg font-bold">الدفع والحالة</h2>
          <dl className="mt-4 space-y-2 text-sm">
            <div>
              <dt className="font-bold">الإجمالي</dt>
              <dd>
                {order.total} {order.currency}
              </dd>
            </div>
            <div>
              <dt className="font-bold">طريقة الدفع</dt>
              <dd>{order.paymentMethod}</dd>
            </div>
            <div>
              <dt className="font-bold">حالة الطلب</dt>
              <dd>{statusLabel[order.status] || order.status}</dd>
            </div>
          </dl>
        </section>
      </div>

      <section className="rounded-md border border-black/10 bg-white p-5">
        <h2 className="text-lg font-bold">الأصناف</h2>
        <div className="mt-4 space-y-2">
          {order.items.map((item) => (
            <div key={item.id} className="rounded bg-zinc-50 p-3 text-sm">
              <p className="font-bold">{item.name}</p>
              <p className="text-xs text-zinc-500">
                SKU: {item.sku || "-"} | Qty: {item.quantity} | {item.total} {order.currency}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
