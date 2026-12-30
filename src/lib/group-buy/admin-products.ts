import "server-only";

import { randomBytes } from "crypto";
import type { GbProductSubmission } from "@prisma/client";
import bcrypt from "bcryptjs";

import { getPrismaClient } from "@/lib/db";
import { parseFakeReservedQuantity } from "@/lib/group-buy/campaign-qty";
import { publishCatalogListingOnTooliano } from "@/lib/group-buy/catalog-products";
import {
  GB_APPROVAL_STATUS,
  GB_CAMPAIGN_OUTCOME,
  GB_LISTING_KIND,
  GB_ROLES,
  TOOLIANO_HOUSE_VENDOR_ID,
} from "@/lib/group-buy/constants";
import { parseGradeWarranty, type GradeWarrantyInput } from "@/lib/group-buy/grade-warranty";
import {
  isCatalogListing,
  normalizeListingKind,
  parseListingCategory,
  type ListingCategoryInput,
} from "@/lib/group-buy/listing-kind";
import {
  normalizeContentImageUrl,
  parseProductContent,
  type ProductContentInput,
} from "@/lib/group-buy/product-content";
import { toAbsoluteMediaUrl } from "@/lib/vendor-image-upload";

export type AdminProductInput = ProductContentInput &
  GradeWarrantyInput &
  ListingCategoryInput & {
    productName?: string;
    productType?: string;
    productImageUrl?: string;
    suggestedQuantity?: number;
    suggestedRetailPrice?: number | null;
    suggestedGroupPrice?: number | null;
    fakeReservedQuantity?: number;
    dealDurationDays?: number;
    updateCore?: boolean;
  };

export class AdminProductError extends Error {}

function validate<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw new AdminProductError(error instanceof Error ? error.message : "بيانات الصنف غير صالحة.");
  }
}

function requirePrisma() {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error("تعذر الاتصال بقاعدة البيانات.");
  return prisma;
}

async function ensureHouseVendor() {
  const prisma = requirePrisma();
  const find = () =>
    prisma.gbUser.findUnique({ where: { id: TOOLIANO_HOUSE_VENDOR_ID }, select: { id: true } });
  const existing = await find();
  if (existing) return existing.id;

  const taken = await prisma.gbUser.findUnique({ where: { username: "tooliano" }, select: { id: true } });
  const username = taken ? `tooliano-store-${randomBytes(3).toString("hex")}` : "tooliano";
  const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 10);

  try {
    await prisma.gbUser.create({
      data: {
        id: TOOLIANO_HOUSE_VENDOR_ID,
        username,
        passwordHash,
        role: GB_ROLES.ADMIN,
        vendorProfile: {
          create: {
            companyName: "توليانو",
            contactName: "إدارة توليانو",
            phone: "",
            contactEmail: "",
            address: "",
            businessType: "أصناف توليانو",
            productTypesDescription: "أصناف ينشئها الأدمن",
            status: GB_APPROVAL_STATUS.APPROVED,
            reviewedAt: new Date(),
          },
        },
      },
      select: { id: true },
    });
  } catch (error) {
    if (!(await find())) throw error;
  }
  return TOOLIANO_HOUSE_VENDOR_ID;
}

function parseMainImage(value: unknown) {
  const url = normalizeContentImageUrl(value);
  const absolute = url ? toAbsoluteMediaUrl(url) : "";
  if (!absolute || absolute.length > 500) throw new Error("الصورة الرئيسية مطلوبة.");
  return absolute;
}

function parseCore(input: AdminProductInput, listingKind: string, houseOwned: boolean) {
  const listing = parseListingCategory({ ...input, listingKind });
  const catalog = listing.listingKind === GB_LISTING_KIND.CATALOG;
  const productName = String(input.productName || "").trim();
  const suggestedQuantity = Math.floor(Number(input.suggestedQuantity) || 0);
  const retail = Number(input.suggestedRetailPrice) || 0;
  const group = catalog ? retail : Number(input.suggestedGroupPrice) || 0;

  if (!productName) throw new Error("اسم الصنف مطلوب.");
  if (productName.length > 190) throw new Error("اسم الصنف طويل جداً.");
  if (suggestedQuantity < 1) throw new Error("الكمية يجب أن تكون 1 على الأقل.");
  if (group <= 0) throw new Error(catalog ? "سعر البيع مطلوب." : "السعر الجماعي مطلوب.");

  const productType = catalog
    ? listing.menuCategoryTitle || "منتج"
    : String(input.productType || "").trim() || "منتج";

  return {
    ...listing,
    productName,
    productType: productType.slice(0, 190),
    suggestedQuantity,
    suggestedRetailPrice: retail > 0 ? retail : null,
    suggestedGroupPrice: group,
    vendorSettlementUnitPrice: houseOwned ? null : Math.round(group * 0.86 * 100) / 100,
    fakeReservedQuantity: catalog
      ? 0
      : parseFakeReservedQuantity(input.fakeReservedQuantity, suggestedQuantity),
  };
}

/** الأسعار والكمية تتعدل للمنتج العادي، ولعرض الأدمن الجماعي قبل أول حجز. */
export function canAdminEditCore(
  submission: Pick<GbProductSubmission, "listingKind" | "vendorId" | "reservedQuantity" | "campaignOutcome">,
  orderCount: number,
) {
  if (isCatalogListing(submission.listingKind)) return true;
  return (
    submission.vendorId === TOOLIANO_HOUSE_VENDOR_ID &&
    orderCount === 0 &&
    submission.reservedQuantity === 0 &&
    submission.campaignOutcome === GB_CAMPAIGN_OUTCOME.ACTIVE
  );
}

export async function createAdminProduct(input: AdminProductInput) {
  const prisma = requirePrisma();
  const data = validate(() => {
    const listingKind = normalizeListingKind(input.listingKind);
    if (!listingKind) throw new Error("اختار نوع الصنف: منتج عادي أو شراء جماعي.");
    const core = parseCore(input, listingKind, true);
    const productImageUrl = parseMainImage(input.productImageUrl);
    return {
      ...core,
      productImageUrl,
      ...parseGradeWarranty(input),
      ...parseProductContent(input, { productName: core.productName, mainImage: productImageUrl }),
    };
  });

  const catalog = data.listingKind === GB_LISTING_KIND.CATALOG;
  const days = Math.min(365, Math.max(1, Math.floor(Number(input.dealDurationDays) || 7)));
  const vendorId = await ensureHouseVendor();

  const created = await prisma.gbProductSubmission.create({
    data: {
      ...data,
      vendorId,
      status: GB_APPROVAL_STATUS.APPROVED,
      reviewedAt: new Date(),
      publishedOnStore: !catalog,
      wooSyncStatus: "local",
      dealDurationDays: days,
      campaignEndsAt: catalog ? null : new Date(Date.now() + days * 24 * 60 * 60 * 1000),
      campaignOutcome: GB_CAMPAIGN_OUTCOME.ACTIVE,
    },
  });

  if (!catalog) {
    return { id: created.id, href: `/campaign/offer/${created.id}` };
  }
  try {
    const local = await publishCatalogListingOnTooliano(created.id);
    return { id: created.id, href: `/product/${encodeURIComponent(local.storeSlug)}` };
  } catch (error) {
    await prisma.gbProductSubmission.delete({ where: { id: created.id } }).catch(() => null);
    throw error;
  }
}

/** تعديل محلي فقط: لا يغيّر حالة الموافقة ولا يلمس ووكومرس. */
export async function updateAdminProduct(id: string, input: AdminProductInput) {
  const prisma = requirePrisma();
  const existing = await prisma.gbProductSubmission.findUnique({
    where: { id },
    include: { _count: { select: { groupBuyOrders: true } } },
  });
  if (!existing) return null;

  const data = validate(() => {
    let core: ReturnType<typeof parseCore> | null = null;
    if (input.updateCore) {
      if (!canAdminEditCore(existing, existing._count.groupBuyOrders)) {
        throw new Error("لا يمكن تعديل السعر والكمية لهذا العرض.");
      }
      core = parseCore(input, existing.listingKind, existing.vendorId === TOOLIANO_HOUSE_VENDOR_ID);
    }
    const unchangedImage =
      input.productImageUrl === undefined ||
      normalizeContentImageUrl(input.productImageUrl) === normalizeContentImageUrl(existing.productImageUrl);
    const productImageUrl = unchangedImage
      ? existing.productImageUrl
      : parseMainImage(input.productImageUrl);
    return {
      ...(core || {}),
      productImageUrl,
      ...parseProductContent(input, {
        productName: core?.productName || existing.productName,
        mainImage: productImageUrl,
      }),
    };
  });

  return prisma.gbProductSubmission.update({ where: { id }, data });
}
