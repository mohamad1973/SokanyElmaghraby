import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { GB_APPROVAL_STATUS, GB_CAMPAIGN_OUTCOME, GB_LISTING_KIND } from "@/lib/group-buy/constants";
import { ensureGbGradeWarrantyColumns } from "@/lib/group-buy/ensure-grade-warranty";
import { ensureGbListingColumns } from "@/lib/group-buy/ensure-listing-columns";
import { campaignQtySnapshot } from "@/lib/group-buy/campaign-qty";
import { outletLotFromSubmission } from "@/lib/group-buy/outlet-lot";

export type GroupBuyOpportunity = {
  id: string;
  productName: string;
  productType: string;
  productImageUrl: string | null;
  suggestedQuantity: number;
  reservedQuantity: number;
  fakeReservedQuantity: number;
  displayReservedQuantity: number;
  remainingQuantity: number;
  suggestedGroupPrice: number | null;
  suggestedRetailPrice: number | null;
  campaignEndsAt: string | null;
  vendorCompanyName: string;
  progressPercent: number;
  isOutletLot: boolean;
  outletDefect: string | null;
  outletKind: string | null;
  stampMethod: string | null;
  warrantyMonths: number | null;
  warrantyPeriod: string | null;
  warrantyType: string | null;
  defectNature: string | null;
  productCondition: string | null;
  maxQtyPerOrder: number;
};

export async function listActiveGroupBuyOpportunities(
  limit = 12,
  options?: { outletOnly?: boolean },
): Promise<GroupBuyOpportunity[]> {
  if (!isDatabaseConfigured()) {
    return [];
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return [];
  }

  try {
    await ensureGbGradeWarrantyColumns();
    await ensureGbListingColumns();
    const rows = await prisma.gbProductSubmission.findMany({
      where: {
        status: GB_APPROVAL_STATUS.APPROVED,
        publishedOnStore: true,
        adminHidden: false,
        listingKind: { not: GB_LISTING_KIND.CATALOG },
        campaignOutcome: {
          in: [GB_CAMPAIGN_OUTCOME.ACTIVE, GB_CAMPAIGN_OUTCOME.AWAITING_DECISION],
        },
        ...(options?.outletOnly ? { isOutletLot: true } : {}),
      },
      include: {
        vendor: { include: { vendorProfile: true } },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    return rows.map((row) => {
      const qty = campaignQtySnapshot(row);
      const target = Math.max(1, qty.target);
      const outlet = outletLotFromSubmission(row);
      return {
        id: row.id,
        productName: row.productName,
        productType: row.productType,
        productImageUrl: row.productImageUrl,
        suggestedQuantity: row.suggestedQuantity,
        reservedQuantity: row.reservedQuantity,
        fakeReservedQuantity: qty.fakeReserved,
        displayReservedQuantity: qty.displayReserved,
        remainingQuantity: qty.remaining,
        suggestedGroupPrice: row.suggestedGroupPrice,
        suggestedRetailPrice: row.suggestedRetailPrice,
        campaignEndsAt: row.campaignEndsAt?.toISOString() ?? null,
        vendorCompanyName:
          row.vendor.vendorProfile?.companyName ?? row.vendor.username,
        progressPercent: Math.min(100, Math.round((qty.displayReserved / target) * 100)),
        ...outlet,
      };
    });
  } catch (error) {
    // Missing outlet columns (P2022) or transient DB issues must not blank the whole storefront.
    console.error("[group-buy] listActiveGroupBuyOpportunities failed", error);
    return [];
  }
}
