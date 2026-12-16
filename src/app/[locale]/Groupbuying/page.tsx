import type { Metadata } from "next";

import { GroupBuyHomeSection } from "@/components/group-buy-home-section";
import { VendorRegisterForm } from "@/components/vendor-register-form";
import { Link } from "@/i18n/navigation";

export const metadata: Metadata = {
  title: "الشراء الجماعي | Tooliano",
  description: "فرص الشراء الجماعي من الفيندور — احجز بسعر جماعي أو سجّل عرضك.",
};

export default function GroupbuyingPage() {
  return (
    <div className="pb-16">
      <div className="border-b border-black/5 bg-gradient-to-b from-zinc-50 to-white">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
          <p className="text-sm font-bold text-brand-gold">Tooliano</p>
          <h1 className="mt-2 text-4xl font-bold text-zinc-950 sm:text-5xl">الشراء الجماعي</h1>
          <p className="mt-4 max-w-2xl text-base leading-8 text-zinc-600">
            تصفّح الحملات النشطة، افتح تفاصيل أي فرصة للحجز، أو سجّل كفيندور لعرض منتجك بعد موافقة
            الإدارة.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a
              href="#offers"
              className="inline-flex rounded-full bg-brand-gold px-5 py-3 text-sm font-bold text-black transition hover:bg-brand-gold-dark"
            >
              الفرص الحالية
            </a>
            <a
              href="#vendor"
              className="inline-flex rounded-full border border-black/15 bg-white px-5 py-3 text-sm font-bold text-zinc-900 transition hover:bg-zinc-50"
            >
              سجّل كفيندور
            </a>
            <Link href="/" className="inline-flex items-center text-sm font-bold text-zinc-700 underline">
              العودة للرئيسية
            </Link>
          </div>
        </div>
      </div>

      <GroupBuyHomeSection
        id="offers"
        limit={48}
        showViewAll={false}
        title="كل الفرص النشطة"
        subtitle="اضغط على أي فرصة لفتح صفحة التفاصيل الكاملة والحجز بالكمية والسعر الجماعي."
      />

      <section id="vendor" className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div>
          <p className="text-sm font-bold text-brand-gold">للموردين</p>
          <h2 className="mt-2 text-3xl font-bold text-zinc-950">كن فيندور</h2>
          <p className="mt-3 text-base leading-8 text-zinc-600">
            اعرض منتجك للشراء الجماعي على واجهة توليانو. بعد الموافقة تظهر فرصتك في القائمة أعلاه
            ويمكن للعملاء فتح التفاصيل والحجز.
          </p>
          <Link href="/vendor/register" className="mt-3 inline-block text-sm font-bold underline">
            أو افتح صفحة التسجيل المنفصلة
          </Link>
        </div>
        <VendorRegisterForm />
      </section>
    </div>
  );
}
