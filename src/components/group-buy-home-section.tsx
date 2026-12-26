import { GroupBuyOpportunityCard } from "@/components/group-buy-opportunity-card";
import { listActiveGroupBuyOpportunities } from "@/lib/group-buy/opportunities";
import { Link } from "@/i18n/navigation";

type Props = {
  limit?: number;
  showViewAll?: boolean;
  title?: string;
  subtitle?: string;
  id?: string;
  outletOnly?: boolean;
  viewAllHref?: "/Groupbuying" | "/outlet";
};

export async function GroupBuyHomeSection({
  limit = 8,
  showViewAll = true,
  title = "شراء جماعي وأوتليت",
  subtitle = "احجز بالقطعة بسعر مخفّض — الكمية والوقت ظاهرين. لوطات الأوتليت للأفراد فقط مع ذكر العيب والضمان.",
  id,
  outletOnly = false,
  viewAllHref = "/Groupbuying",
}: Props = {}) {
  const items = await listActiveGroupBuyOpportunities(limit, { outletOnly });

  return (
    <section id={id} className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8" dir="rtl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="inline-flex rounded-md bg-zinc-950 px-2.5 py-1 text-sm font-bold text-brand-gold">
            شراء جماعي
          </p>
          <h2 className="mt-2 text-3xl font-bold text-zinc-950">{title}</h2>
          <p className="mt-2 max-w-2xl text-sm leading-7 text-zinc-600">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {showViewAll ? (
            <Link href={viewAllHref} className="text-sm font-bold underline">
              عرض كل الفرص
            </Link>
          ) : null}
          <Link href="/outlet" className="text-sm font-bold underline">
            أوتليت
          </Link>
          <Link href="/vendor/register" className="text-sm font-bold underline">
            سجّل كفيندور
          </Link>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="mt-8 rounded-[1.75rem] border border-dashed border-black/15 bg-white px-6 py-10 text-center">
          <p className="text-sm font-bold text-zinc-800">لا توجد حملات نشطة حالياً</p>
          <p className="mt-2 text-sm text-zinc-500">
            لما يتوافق عرض شراء جماعي أو لوط أوتليت هيظهر هنا على الرئيسية.
          </p>
          <Link
            href="/outlet"
            className="mt-5 inline-flex rounded-full bg-brand-gold px-5 py-3 text-sm font-bold text-black transition hover:bg-brand-gold-dark"
          >
            تصفح الأوتليت
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((item) => (
            <GroupBuyOpportunityCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </section>
  );
}
