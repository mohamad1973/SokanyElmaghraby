import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CampaignCountdown } from "@/components/campaign-countdown";
import { CampaignQtyMeter } from "@/components/campaign-qty-meter";
import { GroupBuyReserveForm } from "@/components/group-buy-reserve-form";
import { CampaignLandingBlocks } from "@/components/landing/campaign-landing-blocks";
import { PriceComparison } from "@/components/landing/price-comparison";
import { StickyReserveBar } from "@/components/landing/sticky-reserve-bar";
import { ProductImageGallery } from "@/components/product-image-gallery";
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
import {
  normalizeContentImageUrl,
  readGallery,
  readSpecs,
  safeDescriptionHtml,
} from "@/lib/group-buy/product-content";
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
  const retailPrice = offer.suggestedRetailPrice || groupPrice;
  const outlet = outletLotFromSubmission(offer);
  const canReserve = remaining > 0;
  const extraImages = readGallery(offer.galleryJson);
  const galleryImages = extraImages.length
    ? Array.from(
        new Set([normalizeContentImageUrl(offer.productImageUrl) || offer.productImageUrl || "", ...extraImages]),
      ).filter(Boolean)
    : offer.productImageUrl
      ? [offer.productImageUrl]
      : [];
  const descriptionHtml = safeDescriptionHtml(offer, offer.productName);
  const specs = readSpecs(offer.specsJson);

  return (
    <div className="pb-28 lg:pb-0" dir="rtl">
      {canReserve ? <StickyReserveBar groupPriceLabel={`${groupPrice} ج.م`} /> : null}

      <section className="bg-brand-navy py-10 text-brand-white sm:py-14">
        <div className="mx-auto max-w-6xl px-4">
          <p className="text-center text-sm font-semibold text-landing-gold">فرصة شراء جماعي</p>
          <h1 className="mt-2 text-center text-3xl font-bold leading-tight sm:text-4xl">
            {offer.productName}
          </h1>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <span className="rounded-full bg-brand-white/15 px-3 py-1 text-xs text-brand-white/90">
              {gradeLabel(outlet)}
            </span>
            {offer.productType ? (
              <span className="rounded-full bg-brand-white/15 px-3 py-1 text-xs text-brand-white/90">
                {offer.productType}
              </span>
            ) : null}
          </div>
          <p className="mt-2 text-center text-base font-semibold text-landing-gold">{company}</p>
          <div className="mt-6 flex flex-col items-center gap-3">
            {canReserve ? (
              <a
                href="#reserve"
                className="rounded-xl bg-landing-gold px-8 py-3.5 text-base font-bold text-brand-navy transition hover:bg-landing-gold/90"
              >
                احجز قطعتك الآن
              </a>
            ) : (
              <p className="max-w-xl text-center text-sm text-brand-white/90">
                العرض غير متاح للحجز حالياً
              </p>
            )}
          </div>
        </div>
      </section>

      <section className="border-b border-brand-gray bg-brand-white py-8">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 lg:grid-cols-2">
          <div>
            <h3 className="mb-4 text-center text-sm font-bold text-brand-navy">الوقت المتبقي للعرض</h3>
            <CampaignCountdown
              endsAt={offer.campaignEndsAt?.toISOString() ?? null}
              variant="landing"
            />
          </div>
          <div>
            <h3 className="mb-4 text-center text-sm font-bold text-brand-navy">تقدم الحملة</h3>
            <CampaignQtyMeter
              reserved={qty.displayReserved}
              target={qty.target}
              variant="landing"
            />
          </div>
        </div>
      </section>

      <section className="py-10 sm:py-14">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 lg:grid-cols-2 lg:gap-12">
          {galleryImages.length ? (
            <ProductImageGallery
              images={galleryImages}
              productName={offer.productName}
              fitThumbnails={galleryImages.length > 1}
            />
          ) : (
            <div className="flex aspect-square items-center justify-center rounded-[2rem] bg-brand-gray/40 text-brand-navy/50">
              بدون صورة
            </div>
          )}
          <div className="flex flex-col gap-6" id="reserve">
            <PriceComparison
              retailPrice={retailPrice}
              groupPrice={groupPrice}
              targetQuantity={qty.target}
            />
            <GroupBuyReserveForm
              submissionId={offer.id}
              remaining={remaining}
              groupPrice={groupPrice}
              maxQtyPerOrder={outlet.maxQtyPerOrder}
            />
          </div>
        </div>
      </section>

      <section className="border-t border-brand-gray bg-brand-gray/30 py-10">
        <div className="mx-auto max-w-3xl px-4">
          <h2 className="mb-6 text-2xl font-bold text-brand-navy">تفاصيل المنتج</h2>
          <div className="space-y-2 rounded-2xl border border-brand-gray bg-brand-white p-5 text-sm leading-7 text-brand-navy">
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
          {specs.length ? (
            <div className="mt-6 overflow-hidden rounded-2xl border border-brand-gray bg-brand-white">
              <table className="w-full table-fixed border-collapse text-right text-sm leading-7 text-brand-navy">
                <caption className="bg-brand-navy px-5 py-3 text-right text-base font-bold text-landing-gold">
                  مواصفات المنتج
                </caption>
                <tbody>
                  {specs.map((spec, index) => (
                    <tr key={spec.label} className={index % 2 ? "bg-brand-gray/30" : undefined}>
                      <th scope="row" className="w-2/5 break-words px-5 py-3 align-top font-bold">
                        {spec.label}
                      </th>
                      <td className="break-words px-5 py-3 align-top">{spec.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {descriptionHtml ? (
            <div
              className="product-rich-description mt-6 break-words"
              dangerouslySetInnerHTML={{ __html: descriptionHtml }}
            />
          ) : offer.productDescription ? (
            <p className="mt-6 leading-8 text-brand-navy/80 whitespace-pre-wrap">
              {offer.productDescription}
            </p>
          ) : null}
        </div>
      </section>

      <CampaignLandingBlocks />

      <section className="bg-brand-gray/40 py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-center gap-4 px-4">
          <Link href="/" className="text-sm font-semibold text-brand-navy hover:text-landing-gold">
            الرئيسية
          </Link>
          <Link href="/outlet" className="text-sm font-semibold text-brand-navy underline decoration-landing-gold decoration-2 underline-offset-4">
            رجوع للأوتليت
          </Link>
        </div>
      </section>
    </div>
  );
}
