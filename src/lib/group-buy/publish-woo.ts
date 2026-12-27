import "server-only";

import type { GbProductSubmission } from "@prisma/client";

import { getPrismaClient } from "@/lib/db";
import { GB_LISTING_KIND } from "@/lib/group-buy/constants";
import { campaignQtySnapshot } from "@/lib/group-buy/campaign-qty";
import { isCatalogListing } from "@/lib/group-buy/listing-kind";

const siteUrl = process.env.WOOCOMMERCE_STORE_URL || "https://sokany-eg.com";
const consumerKey = process.env.WOOCOMMERCE_CONSUMER_KEY;
const consumerSecret = process.env.WOOCOMMERCE_CONSUMER_SECRET;

type WooProduct = {
  id: number;
  permalink?: string;
};

function hasWooCredentials() {
  return Boolean(siteUrl && consumerKey && consumerSecret);
}

function catalogSpecsLine(submission: GbProductSubmission) {
  return [
    submission.outletKind ? `الفرز: ${submission.outletKind}` : null,
    submission.defectNature === "HIDDEN" ? "عيب خفي" : submission.defectNature === "VISIBLE" ? "عيب ظاهر" : null,
    submission.outletDefect ? `العيب: ${submission.outletDefect}` : null,
    submission.warrantyPeriod
      ? `فترة الضمان: ${submission.warrantyPeriod}`
      : submission.warrantyMonths
        ? `ضمان ${submission.warrantyMonths} شهر`
        : null,
    submission.warrantyType ? `نوع الضمان: ${submission.warrantyType}` : null,
  ]
    .filter(Boolean)
    .join(" — ");
}

function buildCatalogPayload(
  submission: GbProductSubmission,
  categoryId: number | null,
) {
  const retail = submission.suggestedRetailPrice ?? submission.suggestedGroupPrice ?? 0;
  const specs = catalogSpecsLine(submission);
  const description = submission.productDescription?.trim() || submission.productName;
  const payload: Record<string, unknown> = {
    name: submission.productName,
    type: "simple",
    status: "publish",
    catalog_visibility: "visible",
    description,
    short_description: specs || submission.productType || "",
    regular_price: String(retail > 0 ? retail : 0),
    manage_stock: true,
    stock_quantity: Math.max(0, submission.suggestedQuantity),
    stock_status: submission.suggestedQuantity > 0 ? "instock" : "outofstock",
    categories: categoryId
      ? [{ id: categoryId }]
      : [{ name: submission.menuCategoryTitle || submission.productType || "منتجات توليانو", slug: submission.menuCategorySlug || undefined }],
    images: submission.productImageUrl
      ? [{ src: submission.productImageUrl, alt: submission.productName }]
      : [],
    meta_data: [
      { key: "_sokany_gb_submission_id", value: submission.id },
      { key: "_sokany_listing_kind", value: GB_LISTING_KIND.CATALOG },
      { key: "_sokany_product_condition", value: submission.productCondition },
      { key: "_sokany_warranty_period", value: submission.warrantyPeriod || "" },
      { key: "_sokany_warranty_type", value: submission.warrantyType || "" },
      { key: "_sokany_defect_nature", value: submission.defectNature || "" },
      { key: "_sokany_outlet_defect", value: submission.outletDefect || "" },
    ],
  };
  return payload;
}

function buildPayload(submission: GbProductSubmission, categoryId?: number | null) {
  if (isCatalogListing(submission.listingKind)) {
    return buildCatalogPayload(submission, categoryId ?? null);
  }

  const retail = submission.suggestedRetailPrice ?? submission.suggestedGroupPrice ?? 0;
  const group = submission.suggestedGroupPrice ?? retail;
  const description =
    submission.productDescription?.trim() ||
    `فرصة شراء جماعي: ${submission.productName}`;

  const payload: Record<string, unknown> = {
    name: submission.productName,
    type: "simple",
    status: "publish",
    catalog_visibility: "visible",
    description,
    short_description: `شراء جماعي — الكمية المستهدفة ${submission.suggestedQuantity}`,
    regular_price: String(retail > 0 ? retail : group),
    manage_stock: true,
    stock_quantity: campaignQtySnapshot(submission).remaining,
    stock_status: "instock",
    categories: [{ name: submission.productType || "Group Buy" }],
    images: submission.productImageUrl
      ? [{ src: submission.productImageUrl, alt: submission.productName }]
      : [],
    meta_data: [
      { key: "_sokany_gb_submission_id", value: submission.id },
      { key: "_sokany_group_buy", value: "yes" },
      { key: "_sokany_product_condition", value: submission.productCondition },
      ...(submission.isOutletLot
        ? [
            { key: "_sokany_outlet_kind", value: submission.outletKind || "unit" },
            { key: "_sokany_outlet_defect", value: submission.outletDefect || "" },
            {
              key: "_sokany_outlet_warranty_months",
              value: String(submission.warrantyMonths || ""),
            },
            { key: "_sokany_warranty_period", value: submission.warrantyPeriod || "" },
            { key: "_sokany_warranty_type", value: submission.warrantyType || "" },
            { key: "_sokany_defect_nature", value: submission.defectNature || "" },
            { key: "_sokany_outlet_stamp", value: submission.stampMethod || "" },
          ]
        : []),
    ],
  };

  if (submission.isOutletLot) {
    payload.categories = [
      { name: submission.productType || "Outlet" },
      { name: "أوتليت", slug: "outlet" },
    ];
    payload.short_description = [
      "أوتليت — شراء جماعي للأفراد",
      submission.outletKind ? `الفرز: ${submission.outletKind}` : null,
      submission.defectNature === "HIDDEN" ? "عيب خفي" : submission.defectNature === "VISIBLE" ? "عيب ظاهر" : null,
      submission.outletDefect ? `العيب: ${submission.outletDefect}` : null,
      submission.warrantyPeriod
        ? `فترة الضمان: ${submission.warrantyPeriod}`
        : submission.warrantyMonths
          ? `ضمان ${submission.warrantyMonths} شهر`
          : null,
      submission.warrantyType ? `نوع الضمان: ${submission.warrantyType}` : null,
      `الكمية المستهدفة ${submission.suggestedQuantity}`,
    ]
      .filter(Boolean)
      .join(" — ");
  }

  if (group > 0 && retail > 0 && group < retail) {
    payload.sale_price = String(group);
  }

  return payload;
}

async function wooRequest<T>(
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  body?: Record<string, unknown>,
): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  if (!hasWooCredentials()) {
    return { ok: false, message: "بيانات WooCommerce غير مُعدّة على السيرفر." };
  }

  const url = new URL(`/wp-json/wc/v3/${path}`, siteUrl);
  const authToken = Buffer.from(`${consumerKey}:${consumerSecret}`).toString("base64");

  try {
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Basic ${authToken}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });

    const text = await response.text().catch(() => "");
    if (!response.ok) {
      let message = `WooCommerce ${response.status}`;
      try {
        const parsed = JSON.parse(text) as { message?: string };
        if (parsed.message) message = parsed.message;
      } catch {
        if (text) message = `${message}: ${text.slice(0, 220)}`;
      }
      return { ok: false, message };
    }

    return { ok: true, data: text ? (JSON.parse(text) as T) : ({} as T) };
  } catch {
    return { ok: false, message: "تعذر الاتصال بووكومرس." };
  }
}

async function wooWrite<T>(
  path: string,
  method: "POST" | "PUT",
  body: Record<string, unknown>,
): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  return wooRequest<T>(path, method, body);
}

async function ensureCatalogCategoryId(submission: GbProductSubmission) {
  if (!isCatalogListing(submission.listingKind)) {
    return null;
  }

  if (submission.menuCategoryId && submission.menuCategoryId > 0) {
    return submission.menuCategoryId;
  }

  const slug = String(submission.menuCategorySlug || "").trim();
  const name = String(submission.menuCategoryTitle || slug || "منتجات توليانو").trim();
  if (!slug) {
    return null;
  }

  const existing = await wooRequest<Array<{ id: number; slug: string }>>(
    `products/categories?slug=${encodeURIComponent(slug)}&per_page=100`,
    "GET",
  );
  if (existing.ok) {
    const match = existing.data.find(
      (category) => category.slug.trim().toLowerCase() === slug.toLowerCase(),
    );
    if (match?.id) {
      return match.id;
    }
  }

  const created = await wooWrite<{ id: number }>("products/categories", "POST", {
    name,
    slug,
  });
  if (created.ok && created.data.id) {
    return created.data.id;
  }

  const retry = await wooRequest<Array<{ id: number; slug: string }>>(
    `products/categories?slug=${encodeURIComponent(slug)}&per_page=100`,
    "GET",
  );
  if (retry.ok) {
    const match = retry.data.find(
      (category) => category.slug.trim().toLowerCase() === slug.toLowerCase(),
    );
    if (match?.id) {
      return match.id;
    }
  }

  return null;
}

export async function deleteWooProduct(wooProductId: number) {
  return wooRequest<{ id: number }>(`products/${wooProductId}?force=true`, "DELETE");
}

export type PublishWooResult =
  | { ok: true; wooProductId: number }
  | { ok: false; message: string };

/** إنشاء أو تحديث منتج الحملة على Woo (sokany-eg.com). */
export async function publishSubmissionToWoo(
  submission: GbProductSubmission,
): Promise<PublishWooResult> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, message: "قاعدة البيانات غير متصلة." };
  }

  const categoryId = await ensureCatalogCategoryId(submission);
  if (isCatalogListing(submission.listingKind) && !categoryId) {
    await prisma.gbProductSubmission.update({
      where: { id: submission.id },
      data: { wooSyncStatus: "failed" },
    });
    return { ok: false, message: "تعذر تجهيز تصنيف المنيو على ووكومرس." };
  }

  const payload = buildPayload(submission, categoryId);

  const result = submission.wooProductId
    ? await wooWrite<WooProduct>(`products/${submission.wooProductId}`, "PUT", payload)
    : await wooWrite<WooProduct>("products", "POST", payload);

  if (!result.ok) {
    await prisma.gbProductSubmission.update({
      where: { id: submission.id },
      data: { wooSyncStatus: "failed" },
    });
    return { ok: false, message: result.message };
  }

  const wooProductId = result.data.id;
  await prisma.gbProductSubmission.update({
    where: { id: submission.id },
    data: {
      wooProductId,
      wooSyncStatus: "synced",
      publishedOnStore: true,
    },
  });

  return { ok: true, wooProductId };
}
