import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CampaignCountdown } from "@/components/campaign-countdown";
import { CampaignQtyMeter } from "@/components/campaign-qty-meter";
import { GroupBuyReserveForm } from "@/components/group-buy-reserve-form";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { campaignQtySnapshot } from "@/lib/group-buy/campaign-qty";
import { GB_APPROVAL_STATUS } from "@/lib/group-buy/constants";
import { ensureGbGradeWarrantyColumns } from "@/lib/group-buy/ensure-grade-warranty";
import { ensureGbListingColumns } from "@/lib/group-buy/ensure-listing-columns";
import {
  defectNatureLabel,
  gradeLabel,
  warrantyPeriodLabel,
  warrantyTypeLabel,
} from "@/lib/group-buy/grade-warranty";
import { outletLotFromSubmission } from "@/lib/group-buy/outlet-lot";
import { Link } from "@/i18n/navigation";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: `حملة شراء جماعي ${id.slice(0, 6)}` };
}

export default async function GroupBuyOfferPage({ params }: Props) {
  const { id } = await params;

  if (!isDatabaseConfigured()) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16" dir="rtl">
        <p className="rounded-2xl bg-amber-50 p-6 text-sm leading-7 text-amber-900">
          فعّل DATABASE_URL ثم استورد final/database/group-buy-schema.sql لتشغيل الحملات.
        </p>
      </div>
    );
  }

  const prisma = getPrismaClient();
  if (!prisma) notFound();

  try {
    await ensureGbGradeWarrantyColumns();
    await ensureGbListingColumns();
  } catch {
    // columns may already exist
  }

  const offer = await prisma.gbProductSubmission.findUnique({
    where: { id },
    include: { vendor: { include: { vendorProfile: true } } },
  });

  if (
    !offer ||
    offer.status !== GB_APPROVAL_STATUS.APPROVED ||
    offer.adminHidden ||
    !offer.publishedOnStore ||
    offer.listingKind === "CATALOG"
  ) {
    notFound();
  }

  const qty = campaignQtySnapshot(offer);
  const remaining = qty.remaining;
  const company = offer.vendor.vendorProfile?.companyName ?? offer.vendor.username;
  const groupPrice = offer.suggestedGroupPrice || 0;
  const outlet = outletLotFromSubmission(offer);

  return (
    <div className="py-12" dir="rtl">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
        <div className="relative aspect-square w-full overflow-hidden rounded-[2.5rem] bg-zinc-100">
          {offer.productImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={offer.productImageUrl}
              alt={offer.productName}
              className="absolute inset-0 h-full w-full object-contain p-4"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-zinc-400">بدون صورة</div>
          )}
        </div>

        <div>
          <p className="inline-flex rounded-md bg-zinc-950 px-2.5 py-1 text-sm font-bold text-brand-gold">
            {gradeLabel(outlet)} — شراء جماعي
          </p>
          <h1 className="mt-2 text-4xl font-bold text-zinc-950">{offer.productName}</h1>
          <p className="mt-2 text-sm text-zinc-500">فيندور: {company}</p>
          <p className="mt-5 text-3xl font-bold text-zinc-950">{groupPrice} ج.م</p>
          {offer.suggestedRetailPrice ? (
            <p className="text-sm text-zinc-500 line-through">{offer.suggestedRetailPrice} ج.م</p>
          ) : null}

          <div className="mt-5 space-y-2 rounded-[1.5rem] bg-amber-50 p-5 text-sm leading-7 text-amber-950">
            <p className="font-bold">الفرز: {gradeLabel(outlet)}</p>
            {warrantyPeriodLabel(outlet) ? <p>فترة الضمان: {warrantyPeriodLabel(outlet)}</p> : null}
            {warrantyTypeLabel(outlet.warrantyType) ? (
              <p className="font-bold">نوع الضمان: {warrantyTypeLabel(outlet.warrantyType)}</p>
            ) : null}
            {outlet.isOutletLot || outlet.outletDefect ? (
              <>
                {defectNatureLabel(outlet.defectNature) ? (
                  <p>طبيعة العيب: {defectNatureLabel(outlet.defectNature)}</p>
                ) : null}
                {outlet.outletDefect ? <p className="font-bold">العيب: {outlet.outletDefect}</p> : null}
              </>
            ) : null}
            {outlet.stampMethod ? <p>الختم: {outlet.stampMethod}</p> : null}
          </div>

          <p className="mt-4 leading-8 text-zinc-600 whitespace-pre-wrap">{offer.productDescription}</p>

          <div className="mt-5 space-y-4 rounded-[1.5rem] border border-black/5 bg-brand-cream/40 p-4">
            <CampaignQtyMeter reserved={qty.displayReserved} target={qty.target} />
            <CampaignCountdown endsAt={offer.campaignEndsAt?.toISOString() ?? null} />
          </div>

          <GroupBuyReserveForm
            submissionId={offer.id}
            remaining={remaining}
            groupPrice={groupPrice}
            maxQtyPerOrder={outlet.maxQtyPerOrder}
          />

          <Link href="/outlet" className="mt-6 inline-block text-sm font-bold underline">
            رجوع للأوتليت
          </Link>
        </div>
      </div>
    </div>
  );
}
