import { CampaignCountdown } from "@/components/campaign-countdown";
import { CampaignQtyMeter } from "@/components/campaign-qty-meter";
import {
  defectNatureLabel,
  gradeLabel,
  warrantyPeriodLabel,
  warrantyTypeLabel,
} from "@/lib/group-buy/grade-warranty";
import type { GroupBuyOpportunity } from "@/lib/group-buy/opportunities";
import { Link } from "@/i18n/navigation";

function ShieldIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="currentColor"
      className="h-3.5 w-3.5 shrink-0"
      aria-hidden
    >
      <path
        fillRule="evenodd"
        d="M10 1.5l6.5 2.5v5.2c0 3.9-2.6 7.5-6.5 8.8-3.9-1.3-6.5-4.9-6.5-8.8V4L10 1.5zm0 2.2L5.5 5.3v3.9c0 2.9 1.9 5.6 4.5 6.7 2.6-1.1 4.5-3.8 4.5-6.7V5.3L10 3.7z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="currentColor"
      className="mt-0.5 h-3.5 w-3.5 shrink-0"
      aria-hidden
    >
      <path
        fillRule="evenodd"
        d="M10 18a8 8 0 100-16 8 8 0 000 16zm-.75-4.75a.75.75 0 011.5 0v.01a.75.75 0 01-1.5 0V13.25zM10 5.5a.75.75 0 00-.75.75v4a.75.75 0 001.5 0v-4A.75.75 0 0010 5.5z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function formatMoney(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toLocaleString("ar-EG", { maximumFractionDigits: 2 });
}

export function GroupBuyOpportunityCard({ item }: { item: GroupBuyOpportunity }) {
  const grade = gradeLabel(item);
  const warrantyPeriod = warrantyPeriodLabel(item);
  const warrantyType = warrantyTypeLabel(item.warrantyType);
  const defectNature = defectNatureLabel(item.defectNature);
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
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#EAEAEA] bg-white transition hover:shadow-md"
      dir="rtl"
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-[#F8F9FA]">
        {item.productImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.productImageUrl}
            alt={item.productName}
            className="absolute inset-0 h-full w-full object-contain p-2"
          />
        ) : (
          <div className="absolute inset-0" />
        )}
        <span className="absolute start-2 top-2 z-10 rounded-full bg-[#A3E635] px-2.5 py-1 text-[11px] font-extrabold text-[#1A2E05] shadow-sm">
          شراء جماعي
        </span>
        {discountPercent ? (
          <span className="absolute end-2 top-2 z-10 rounded-full bg-[#DC2626] px-2.5 py-1 text-[11px] font-extrabold text-white shadow-sm">
            خصم {discountPercent}%
          </span>
        ) : null}
        <span className="absolute start-2 bottom-2 z-10 rounded-full bg-zinc-950 px-2.5 py-1 text-[11px] font-extrabold text-brand-gold shadow-sm">
          {grade}
        </span>
        {item.isOutletLot ? (
          <span className="absolute end-2 bottom-2 z-10 rounded-full bg-[#F59E0B] px-2.5 py-1 text-[11px] font-extrabold text-[#1A2E05] shadow-sm">
            أوتليت
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <h3 className="min-h-[2.5rem] text-sm font-bold leading-5 text-[#111827] line-clamp-2">
          {item.productName}
        </h3>

        <div className="min-h-[3.75rem] space-y-1 text-xs leading-5 text-[#3F3F46]">
          <p className="font-bold">الفرز: {grade}</p>
          <p className={warrantyPeriod ? undefined : "invisible"}>
            فترة الضمان: {warrantyPeriod || "—"}
          </p>
          <p
            className={`inline-flex items-center gap-1 font-bold text-[#6B7280] ${
              warrantyType ? "" : "invisible"
            }`}
          >
            <ShieldIcon />
            نوع الضمان: {warrantyType || "—"}
          </p>
        </div>

        <div className="min-h-[3.25rem]">
          {item.isOutletLot || item.outletDefect ? (
            <div className="flex h-full gap-1.5 rounded-lg bg-[#FFFBEB] px-2.5 py-2 text-[11px] leading-5 text-[#B45309]">
              <InfoIcon />
              <p className="line-clamp-2 min-w-0">
                {defectNature || "فرز تاني"}
                {item.outletDefect ? ` — ${item.outletDefect}` : ""}
              </p>
            </div>
          ) : (
            <p className="line-clamp-2 text-xs leading-5 text-[#6B7280]">{item.vendorCompanyName}</p>
          )}
        </div>

        <CampaignQtyMeter
          reserved={item.displayReservedQuantity}
          target={item.suggestedQuantity}
          variant="progress"
        />

        <div className="flex flex-wrap items-baseline gap-2">
          <p className="text-lg font-extrabold text-[#111827]">
            {formatMoney(item.suggestedGroupPrice)} ج.م
          </p>
          {item.suggestedRetailPrice ? (
            <p className="text-sm text-[#9CA3AF] line-through">
              {formatMoney(item.suggestedRetailPrice)} ج.م
            </p>
          ) : null}
        </div>

        <CampaignCountdown endsAt={item.campaignEndsAt} variant="soft" />

        <span className="mt-auto inline-flex w-full items-center justify-center rounded-xl bg-[#A3E635] px-4 py-3 text-sm font-extrabold text-[#1A2E05]">
          انضم للشراء الجماعي
        </span>
      </div>
    </Link>
  );
}
