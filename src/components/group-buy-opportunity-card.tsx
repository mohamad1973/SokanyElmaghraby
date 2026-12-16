import { CampaignCountdown } from "@/components/campaign-countdown";
import { CampaignQtyMeter } from "@/components/campaign-qty-meter";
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
      className="grid grid-cols-2 overflow-hidden rounded-[1.75rem] bg-white shadow-sm transition hover:-translate-y-0.5"
      dir="rtl"
    >
      {/* Right (RTL start): image + name + defect */}
      <div className="flex min-w-0 flex-col">
        <div className="relative aspect-square bg-zinc-100">
          {item.productImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.productImageUrl}
              alt={item.productName}
              className="h-full w-full object-cover"
            />
          ) : null}
          <div className="absolute start-2 top-2 flex flex-wrap gap-1">
            {item.isOutletLot ? (
              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
                أوتليت
              </span>
            ) : (
              <span className="rounded-full bg-zinc-950 px-2 py-0.5 text-[10px] font-bold text-brand-gold">
                شراء جماعي
              </span>
            )}
            {discountPercent ? (
              <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                خصم {discountPercent}%
              </span>
            ) : null}
          </div>
        </div>
        <div className="space-y-1.5 p-3">
          <h3 className="line-clamp-2 text-sm font-bold text-zinc-950">{item.productName}</h3>
          {item.outletDefect ? (
            <p className="line-clamp-2 text-xs leading-5 text-amber-800">العيب: {item.outletDefect}</p>
          ) : (
            <p className="line-clamp-1 text-xs text-zinc-500">{item.vendorCompanyName}</p>
          )}
          {item.warrantyMonths ? (
            <p className="inline-flex rounded-md bg-zinc-950 px-2 py-0.5 text-[10px] font-bold text-brand-gold">
              ضمان أوتليت {item.warrantyMonths} شهر
            </p>
          ) : null}
        </div>
      </div>

      {/* Left: price + qty + countdown */}
      <div className="flex min-w-0 flex-col justify-center gap-2 border-s border-black/5 p-3">
        <div>
          <p className="text-base font-bold text-zinc-950">{item.suggestedGroupPrice ?? "-"} ج.م</p>
          {item.suggestedRetailPrice ? (
            <p className="text-xs text-zinc-400 line-through">{item.suggestedRetailPrice} ج.م</p>
          ) : null}
        </div>
        <CampaignQtyMeter
          reserved={item.reservedQuantity}
          target={item.suggestedQuantity}
          compact
        />
        <CampaignCountdown endsAt={item.campaignEndsAt} compact />
      </div>
    </Link>
  );
}
