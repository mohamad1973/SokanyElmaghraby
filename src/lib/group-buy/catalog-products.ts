import "server-only";

import { getPrismaClient } from "@/lib/db";
import { GB_APPROVAL_STATUS, GB_LISTING_KIND } from "@/lib/group-buy/constants";
import { ensureGbListingColumns } from "@/lib/group-buy/ensure-listing-columns";
import {
  readGallery,
  readSpecs,
  safeDescriptionHtml,
  specsToAttributes,
} from "@/lib/group-buy/product-content";
import type { Product } from "@/lib/types";

/** أرقام منتجات الفيندور على توليانو تبدأ من هنا حتى لا تتصادم مع ووكومرس. */
export const TOOLIANO_CATALOG_ID_BASE = 800_000_000;

type CatalogRow = {
  id: string;
  productName: string;
  productDescription: string;
  suggestedQuantity: number;
  suggestedRetailPrice: number | null;
  productImageUrl: string | null;
  menuCategorySlug: string | null;
  menuCategoryTitle: string | null;
  productType: string;
  toolianoProductId: number | null;
  storeSlug: string | null;
  galleryJson: string | null;
  descriptionHtml: string | null;
  specsJson: string | null;
};

const SHORT_DESCRIPTION_LENGTH = 180;

function shortPlainDescription(text: string) {
  const plain = text.replace(/\s+/g, " ").trim();
  if (plain.length <= SHORT_DESCRIPTION_LENGTH) return plain;
  const cut = plain.slice(0, SHORT_DESCRIPTION_LENGTH);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 100 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

export function isToolianoCatalogProductId(id: number) {
  return Number.isFinite(id) && id >= TOOLIANO_CATALOG_ID_BASE;
}

export function normalizeCatalogCategorySlug(slug?: string | null) {
  const raw = String(slug || "").trim();
  if (!raw) return "";
  try {
    return decodeURIComponent(raw).trim().toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

function storefrontImageUrl(url?: string | null) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  if (raw.startsWith("/api/media/")) return raw;
  try {
    const parsed = new URL(raw);
    if (parsed.pathname.startsWith("/api/media/")) {
      return parsed.pathname;
    }
  } catch {
    /* keep original */
  }
  return raw;
}

function catalogSlug(name: string, productId: number) {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\w\u0600-\u06ff-]+/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${base || "product"}-${productId}`;
}

function displayPrice(value?: number | null) {
  const numeric = Number(value || 0);
  if (!Number.isFinite(numeric) || numeric <= 0) return "0";
  return String(Math.round(numeric));
}

function mapCatalogProduct(row: CatalogRow): Product | null {
  const id = Number(row.toolianoProductId || 0);
  const slug = String(row.storeSlug || "").trim();
  const image = storefrontImageUrl(row.productImageUrl);
  if (!id || !slug || !image) return null;

  const quantity = Math.max(0, Number(row.suggestedQuantity) || 0);
  const price = displayPrice(row.suggestedRetailPrice);
  const description = String(row.productDescription || "").trim() || row.productName;
  const categorySlug = normalizeCatalogCategorySlug(row.menuCategorySlug) || undefined;
  const descriptionHtml = safeDescriptionHtml(row, row.productName);

  return {
    id,
    name: row.productName,
    slug,
    sku: `TL-${id}`,
    price,
    regularPrice: price,
    image,
    images: Array.from(new Set([image, ...readGallery(row.galleryJson)])),
    category: row.menuCategoryTitle || row.productType || "منتجات توليانو",
    categorySlug,
    shortDescription: shortPlainDescription(description),
    description,
    ...(descriptionHtml ? { descriptionHtml } : {}),
    stockStatus: quantity > 0 ? "instock" : "outofstock",
    stockQuantity: quantity,
    rating: "0",
    attributes: specsToAttributes(readSpecs(row.specsJson)),
  };
}

async function nextCatalogProductId() {
  const prisma = getPrismaClient();
  if (!prisma) return TOOLIANO_CATALOG_ID_BASE + 1;
  const rows = (await prisma.$queryRawUnsafe(
    "SELECT MAX(`toolianoProductId`) AS m FROM `GbProductSubmission`",
  )) as Array<{ m: number | null }>;
  const current = Number(rows?.[0]?.m || 0);
  return Math.max(TOOLIANO_CATALOG_ID_BASE, current) + 1;
}

export async function ensureCatalogStoreIdentity(submissionId: string) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  await ensureGbListingColumns();

  const rows = (await prisma.$queryRawUnsafe(
    `SELECT id, productName, toolianoProductId, storeSlug
     FROM GbProductSubmission WHERE id = ? LIMIT 1`,
    submissionId,
  )) as Array<{ id: string; productName: string; toolianoProductId: number | null; storeSlug: string | null }>;
  const row = rows[0];
  if (!row) return null;

  let productId = Number(row.toolianoProductId || 0);
  let slug = String(row.storeSlug || "").trim();
  if (productId >= TOOLIANO_CATALOG_ID_BASE && slug) {
    return { toolianoProductId: productId, storeSlug: slug };
  }

  if (productId < TOOLIANO_CATALOG_ID_BASE) {
    productId = await nextCatalogProductId();
  }
  if (!slug) {
    slug = catalogSlug(row.productName, productId);
  }

  await prisma.$executeRawUnsafe(
    "UPDATE `GbProductSubmission` SET `toolianoProductId` = ?, `storeSlug` = ? WHERE `id` = ?",
    productId,
    slug,
    submissionId,
  );

  return { toolianoProductId: productId, storeSlug: slug };
}

async function loadCatalogRows(whereSql: string, params: unknown[]) {
  const prisma = getPrismaClient();
  if (!prisma) return [] as CatalogRow[];
  await ensureGbListingColumns();
  return (await prisma.$queryRawUnsafe(
    `SELECT id, productName, productDescription, suggestedQuantity, suggestedRetailPrice, productImageUrl,
            menuCategorySlug, menuCategoryTitle, productType, toolianoProductId, storeSlug,
            galleryJson, descriptionHtml, specsJson
     FROM GbProductSubmission
     WHERE listingKind = ? AND status = ? AND publishedOnStore = 1 AND adminHidden = 0
       ${whereSql}
     ORDER BY reviewedAt DESC, createdAt DESC`,
    GB_LISTING_KIND.CATALOG,
    GB_APPROVAL_STATUS.APPROVED,
    ...params,
  )) as CatalogRow[];
}

async function hydrateCatalogRows(rows: CatalogRow[]) {
  const products: Product[] = [];
  for (const row of rows) {
    if (!row.toolianoProductId || !row.storeSlug) {
      const identity = await ensureCatalogStoreIdentity(row.id);
      if (identity) {
        row.toolianoProductId = identity.toolianoProductId;
        row.storeSlug = identity.storeSlug;
      }
    }
    const product = mapCatalogProduct(row);
    if (product) products.push(product);
  }
  return products;
}

export async function listPublishedCatalogProducts(categorySlug?: string | string[]) {
  const rows = await loadCatalogRows("", []);
  const products = await hydrateCatalogRows(rows);
  const wanted = (Array.isArray(categorySlug) ? categorySlug : [categorySlug])
    .map((slug) => normalizeCatalogCategorySlug(slug))
    .filter(Boolean);
  if (!wanted.length) return products;
  const wantedSet = new Set(wanted);
  return products.filter((product) => wantedSet.has(normalizeCatalogCategorySlug(product.categorySlug)));
}

function decodeCatalogSlug(slug: string) {
  const raw = String(slug || "").trim();
  if (!raw) return "";
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw;
  }
}

export async function getPublishedCatalogProductBySlug(slug: string) {
  const wanted = decodeCatalogSlug(slug);
  if (!wanted) return null;
  const products = await listPublishedCatalogProducts();
  return products.find((product) => product.slug === wanted) || null;
}

export async function getPublishedCatalogProductsByIds(ids: number[]) {
  const wanted = Array.from(new Set(ids.filter(isToolianoCatalogProductId)));
  if (!wanted.length) return [] as Product[];
  const placeholders = wanted.map(() => "?").join(",");
  const rows = await loadCatalogRows(`AND toolianoProductId IN (${placeholders})`, wanted);
  const products = await hydrateCatalogRows(rows);
  const byId = new Map(products.map((product) => [product.id, product]));
  return wanted.map((id) => byId.get(id)).filter((product): product is Product => Boolean(product));
}

export async function searchPublishedCatalogProducts(query: string, limit = 8) {
  const normalized = query.trim().toLowerCase();
  if (normalized.length < 2) return [] as Product[];
  const products = await listPublishedCatalogProducts();
  return products
    .filter((product) =>
      [product.name, product.sku, product.category, product.shortDescription, product.description].some((value) =>
        value.toLowerCase().includes(normalized),
      ),
    )
    .slice(0, limit);
}

export async function publishCatalogListingOnTooliano(submissionId: string) {
  const prisma = getPrismaClient();
  if (!prisma) {
    throw new Error("قاعدة البيانات غير متصلة.");
  }
  const identity = await ensureCatalogStoreIdentity(submissionId);
  if (!identity) {
    throw new Error("تعذر تجهيز منتج توليانو.");
  }
  await prisma.gbProductSubmission.update({
    where: { id: submissionId },
    data: {
      publishedOnStore: true,
      adminHidden: false,
      wooSyncStatus: "local",
    },
  });
  return identity;
}
