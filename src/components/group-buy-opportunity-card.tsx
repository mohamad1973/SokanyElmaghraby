import { CampaignCountdown } from "@/components/campaign-countdown";
import type { GroupBuyOpportunity } from "@/lib/group-buy/opportunities";
import { Link } from "@/i18n/navigation";

export function GroupBuyOpportunityCard({ item }: { item: GroupBuyOpportunity }) {
  const discountPercent =
    item.suggestedRetailPrice &&
    item.suggestedGroupPrice &&
    item.suggestedRetailPrice > item.suggestedGroupPrice
      ? Math.round(
          ((item.suggestedRetailPrice - item.suggestedGroupPrice) / item.suggestedRetailPrice) * 100,
        )
      : null;

  return (
    <Link
      href={`/campaign/offer/${item.id}`}
      className="overflow-hidden rounded-[1.75rem] bg-white shadow-sm transition hover:-translate-y-0.5"
      dir="rtl"
    >
      <div className="relative aspect-square bg-zinc-100">
        {item.productImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.productImageUrl}
            alt={item.productName}
            className="h-full w-full object-cover"
          />
        ) : null}
        <div className="absolute start-3 top-3 flex flex-wrap gap-1">
          {item.isOutletLot ? (
            <span className="rounded-full bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-white">
              أوتليت
            </span>
          ) : (
            <span className="rounded-full bg-zinc-900/80 px-2.5 py-1 text-[11px] font-bold text-white">
              شراء جماعي
            </span>
          )}
          {discountPercent ? (
            <span className="rounded-full bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white">
              خصم {discountPercent}%
            </span>
          ) : null}
        </div>
      </div>
      <div className="space-y-2 p-4">
        <h3 className="line-clamp-2 text-sm font-bold text-zinc-950">{item.productName}</h3>
        {item.outletDefect ? (
          <p className="line-clamp-2 text-xs leading-5 text-amber-800">العيب: {item.outletDefect}</p>
        ) : (
          <p className="text-xs text-zinc-500">{item.vendorCompanyName}</p>
        )}
        {item.warrantyMonths ? (
          <p className="text-xs font-bold text-emerald-800">ضمان أوتليت {item.warrantyMonths} شهر</p>
        ) : null}
        <p className="text-base font-bold">{item.suggestedGroupPrice ?? "-"} ج.م</p>
        {item.suggestedRetailPrice ? (
          <p className="text-xs text-zinc-400 line-through">{item.suggestedRetailPrice} ج.م</p>
        ) : null}
        <div className="h-2 overflow-hidden rounded-full bg-zinc-100">
          <div className="h-full bg-brand-gold" style={{ width: `${item.progressPercent}%` }} />
        </div>
        <p className="text-xs text-zinc-500">
          {item.reservedQuantity}/{item.suggestedQuantity} ({item.progressPercent}%)
        </p>
        <CampaignCountdown endsAt={item.campaignEndsAt} className="text-xs font-bold text-zinc-700" />
      </div>
    </Link>
  );
}
