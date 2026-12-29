import "server-only";

import { categories as fallbackCategories, products as fallbackProducts } from "./demo-data";
import type { Category, Product, ProductReview } from "./types";

const siteUrl = process.env.WOOCOMMERCE_STORE_URL || "https://sokany-eg.com";
const consumerKey = process.env.WOOCOMMERCE_CONSUMER_KEY;
const consumerSecret = process.env.WOOCOMMERCE_CONSUMER_SECRET;

type WooImage = {
  src?: string;
};

type WooCategory = {
  id: number;
  name: string;
  slug: string;
  parent?: number;
  image?: WooImage | null;
};

type WooAttribute = {
  name: string;
  options?: string[];
};

type WooProduct = {
  id: number;
  name: string;
  slug: string;
  sku?: string;
  price?: string;
  regular_price?: string;
  sale_price?: string;
  images?: WooImage[];
  categories?: WooCategory[];
  short_description?: string;
  description?: string;
  stock_status?: Product["stockStatus"];
  manage_stock?: boolean;
  stock_quantity?: number | null;
  average_rating?: string;
  attributes?: WooAttribute[];
};

type WooReview = {
  id: number;
  reviewer?: string;
  rating?: number;
  review?: string;
  date_created?: string;
};

type StoreApiImage = {
  src?: string;
  thumbnail?: string;
  alt?: string;
};

type StoreApiProduct = {
  id: number;
  name: string;
  slug: string;
  sku?: string;
  short_description?: string;
  description?: string;
  average_rating?: string;
  is_in_stock?: boolean;
  is_on_backorder?: boolean;
  on_sale?: boolean;
  prices?: {
    price?: string;
    regular_price?: string;
    sale_price?: string;
    currency_minor_unit?: number;
  };
  images?: StoreApiImage[];
  categories?: WooCategory[];
  attributes?: Array<{
    name: string;
    terms?: string[];
  }>;
};

type StoreApiCategory = {
  id: number;
  name: string;
  slug: string;
  description?: string;
  count?: number;
  parent?: number;
  image?: StoreApiImage | null;
};

function stripHtml(value = "") {
  return value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

function hasWooCredentials() {
  return Boolean(siteUrl && consumerKey && consumerSecret);
}

async function wooFetch<T>(path: string): Promise<T | null> {
  if (!hasWooCredentials()) {
    return null;
  }

  const url = new URL(`/wp-json/wc/v3/${path}`, siteUrl);
  const authToken = Buffer.from(`${consumerKey}:${consumerSecret}`).toString("base64");

  try {
    const response = await fetch(url, {
      headers: {
        Authorization: `Basic ${authToken}`,
      },
      next: { revalidate: 300 },
    });

    if (!response.ok) {
      return null;
    }

    return (await response.json()) as T;
  } catch {
    return null;
  }
}

async function storeFetch<T>(path: string): Promise<T | null> {
  const url = new URL(`/wp-json/wc/store/v1/${path}`, siteUrl);

  try {
    const response = await fetch(url, {
      next: { revalidate: 300 },
    });

    if (!response.ok) {
      return null;
    }

    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function mapStockQuantity(product: Pick<WooProduct, "manage_stock" | "stock_quantity">): number | undefined {
  if (!product.manage_stock) {
    return undefined;
  }

  const qty = Number(product.stock_quantity);
  return Number.isFinite(qty) ? Math.max(0, qty) : undefined;
}

function displayPrice(value?: string | null) {
  if (!value) return "";
  const numeric = Number(String(value).replace(/,/g, ""));
  if (!Number.isFinite(numeric)) return "0";
  return String(Math.round(numeric));
}

function mapProduct(product: WooProduct): Product {
  const images = product.images?.map((image) => image.src).filter((src): src is string => Boolean(src)) || [];

  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    sku: product.sku || `TOOLIANO-${product.id}`,
    price: displayPrice(product.price || product.sale_price || product.regular_price) || "0",
    regularPrice: product.regular_price ? displayPrice(product.regular_price) : undefined,
    salePrice: product.sale_price ? displayPrice(product.sale_price) : undefined,
    image: images[0] || "/product-placeholder.svg",
    images,
    category: product.categories?.[0]?.name || "منتجات توليانو",
    categorySlug: product.categories?.[0]?.slug,
    shortDescription:
      stripHtml(product.short_description) || "منتج أصلي من توليانو بضمان رسمي.",
    shortDescriptionHtml: product.short_description || "",
    description:
      stripHtml(product.description) || "تفاصيل المنتج يتم تحديثها من لوحة WooCommerce.",
    descriptionHtml: product.description || "",
    stockStatus: product.stock_status || "instock",
    stockQuantity: mapStockQuantity(product),
    rating: product.average_rating || "0",
    attributes:
      product.attributes?.reduce<Record<string, string>>((acc, attribute) => {
        acc[attribute.name] = attribute.options?.join("، ") || "";
        return acc;
      }, {}) || {},
  };
}

function formatStorePrice(value?: string, minorUnit = 0) {
  if (!value) {
    return "0";
  }

  const numericValue = Number(value) / 10 ** minorUnit;

  if (Number.isNaN(numericValue)) {
    return "0";
  }

  return String(Math.round(numericValue));
}

function mapStoreProduct(product: StoreApiProduct): Product {
  const price = formatStorePrice(product.prices?.price, product.prices?.currency_minor_unit);
  const regularPrice = formatStorePrice(
    product.prices?.regular_price,
    product.prices?.currency_minor_unit,
  );
  const salePrice = formatStorePrice(product.prices?.sale_price, product.prices?.currency_minor_unit);
  const images = product.images
    ?.map((image) => image.src || image.thumbnail)
    .filter((src): src is string => Boolean(src)) || [];

  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    sku: product.sku || `TOOLIANO-${product.id}`,
    price,
    regularPrice,
    salePrice: product.on_sale ? salePrice : undefined,
    image: images[0] || "/product-placeholder.svg",
    images,
    category: product.categories?.[0]?.name || "منتجات توليانو",
    categorySlug: product.categories?.[0]?.slug,
    shortDescription:
      stripHtml(product.short_description) || "منتج أصلي من توليانو بضمان رسمي.",
    shortDescriptionHtml: product.short_description || "",
    description:
      stripHtml(product.description) || "تفاصيل المنتج يتم تحديثها من لوحة WooCommerce.",
    descriptionHtml: product.description || "",
    stockStatus: product.is_on_backorder
      ? "onbackorder"
      : product.is_in_stock
        ? "instock"
        : "outofstock",
    rating: product.average_rating || "0",
    attributes:
      product.attributes?.reduce<Record<string, string>>((acc, attribute) => {
        acc[attribute.name] = attribute.terms?.join("، ") || "";
        return acc;
      }, {}) || {},
  };
}

function hasRealProductImage(product: Product) {
  return Boolean(product.images?.length && product.image && !product.image.includes("product-placeholder"));
}

/** Hide out-of-stock / zero-qty products from the customer storefront. */
export function isPurchasableOnStorefront(product: Product): boolean {
  if (product.stockStatus === "outofstock") {
    return false;
  }

  if (typeof product.stockQuantity === "number" && product.stockQuantity <= 0) {
    return false;
  }

  return true;
}

export type ProductQueryOptions = {
  /** When true, include out-of-stock items (admin / imports). Default false. */
  includeUnavailable?: boolean;
};

function visibleForStorefront(product: Product, options?: ProductQueryOptions) {
  return hasRealProductImage(product) && (options?.includeUnavailable || isPurchasableOnStorefront(product));
}

function normalizeCategorySlug(slug?: string | null) {
  const raw = String(slug || "").trim();
  if (!raw) {
    return "";
  }

  try {
    return decodeURIComponent(raw).trim().toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

function categorySlugsMatch(left?: string | null, right?: string | null) {
  const a = normalizeCategorySlug(left);
  const b = normalizeCategorySlug(right);
  return Boolean(a && b && a === b);
}

function rawProductBelongsToCategories(
  categories: Array<{ id?: number; slug?: string }> | undefined,
  categoryIds: number[],
) {
  if (!categoryIds.length) {
    return true;
  }

  const idSet = new Set(categoryIds);
  return Boolean(categories?.some((category) => category.id && idSet.has(category.id)));
}

async function getCategoryIdBySlug(slug?: string) {
  if (!slug) {
    return null;
  }

  const storeData = await storeFetch<StoreApiCategory[]>(
    `products/categories?slug=${encodeURIComponent(slug)}&per_page=100`,
  );
  const storeMatch = storeData?.find((category) => categorySlugsMatch(category.slug, slug));
  if (storeMatch?.id) {
    return storeMatch.id;
  }

  const wooData = await wooFetch<WooCategory[]>(
    `products/categories?slug=${encodeURIComponent(slug)}`,
  );
  const wooMatch = wooData?.find((category) => categorySlugsMatch(category.slug, slug));

  return wooMatch?.id || null;
}

type CategoryTreeNode = {
  id: number;
  slug: string;
  parent?: number;
};

async function getAllCategoryNodes(): Promise<CategoryTreeNode[]> {
  const nodes: CategoryTreeNode[] = [];

  for (let page = 1; page <= 10; page += 1) {
    const batch = await wooFetch<WooCategory[]>(
      `products/categories?per_page=100&page=${page}&hide_empty=false`,
    );

    if (!batch?.length) {
      break;
    }

    nodes.push(
      ...batch.map((category) => ({
        id: category.id,
        slug: category.slug,
        parent: category.parent || 0,
      })),
    );

    if (batch.length < 100) {
      break;
    }
  }

  if (nodes.length) {
    return nodes;
  }

  for (let page = 1; page <= 10; page += 1) {
    const storeCategories = await storeFetch<StoreApiCategory[]>(
      `products/categories?per_page=100&page=${page}`,
    );

    if (!storeCategories?.length) {
      break;
    }

    nodes.push(
      ...storeCategories.map((category) => ({
        id: category.id,
        slug: category.slug,
        parent: category.parent || 0,
      })),
    );

    if (storeCategories.length < 100) {
      break;
    }
  }

  return nodes;
}

function expandCategoryDescendants(categories: CategoryTreeNode[], rootId: number) {
  const descendantIds = new Set<number>([rootId]);
  let foundChild = true;

  while (foundChild) {
    foundChild = false;

    categories.forEach((category) => {
      if (category.parent && descendantIds.has(category.parent) && !descendantIds.has(category.id)) {
        descendantIds.add(category.id);
        foundChild = true;
      }
    });
  }

  return Array.from(descendantIds);
}

async function getCategoryIdsBySlug(slug?: string) {
  if (!slug) {
    return [];
  }

  const categories = await getAllCategoryNodes();
  const selectedCategory = categories.find((category) => categorySlugsMatch(category.slug, slug));

  if (selectedCategory) {
    return expandCategoryDescendants(categories, selectedCategory.id);
  }

  const categoryId = await getCategoryIdBySlug(slug);

  return categoryId ? [categoryId] : [];
}

function dedupeProducts(products: Product[]) {
  const productsById = new Map<number, Product>();

  products.forEach((product) => {
    productsById.set(product.id, product);
  });

  return Array.from(productsById.values());
}

function uniqueProducts(products: Product[], limit: number) {
  return dedupeProducts(products).slice(0, limit);
}

function categoryQueryParam(categoryIds: number[]) {
  if (!categoryIds.length) {
    return "";
  }

  return `&category=${categoryIds.join(",")}`;
}

/** Request more than `limit` so image/stock filters can still fill the section. */
function getProductFetchPageSize(limit: number) {
  return Math.min(100, Math.max(limit * 4, limit + 20));
}

async function collectVisibleProducts(
  limit: number,
  categoryIds: number[],
  options: ProductQueryOptions | undefined,
  source: "woo" | "store",
) {
  const pageSize = getProductFetchPageSize(limit);
  const categoryQuery = categoryQueryParam(categoryIds);
  /** Woo REST returns newest first; without this, a page of OOS items can starve the section. */
  const stockQuery = options?.includeUnavailable ? "" : "&stock_status=instock";
  const collected: Product[] = [];

  for (let page = 1; page <= 5 && collected.length < limit; page += 1) {
    const raw =
      source === "woo"
        ? await wooFetch<WooProduct[]>(
            `products?per_page=${pageSize}&page=${page}&status=publish${stockQuery}${categoryQuery}`,
          )
        : await storeFetch<StoreApiProduct[]>(
            `products?per_page=${pageSize}&page=${page}${categoryQuery}`,
          );

    if (!raw?.length) {
      break;
    }

    const inCategory = (raw as Array<WooProduct | StoreApiProduct>).filter((product) =>
      rawProductBelongsToCategories(product.categories, categoryIds),
    );
    const mapped =
      source === "woo"
        ? (inCategory as WooProduct[]).map(mapProduct)
        : (inCategory as StoreApiProduct[]).map(mapStoreProduct);

    collected.push(...mapped.filter((product) => visibleForStorefront(product, options)));

    if (raw.length < pageSize) {
      break;
    }
  }

  return uniqueProducts(collected, limit);
}

async function loadCatalogProducts(categorySlug?: string | string[]) {
  try {
    const { listPublishedCatalogProducts } = await import("@/lib/group-buy/catalog-products");
    return (await listPublishedCatalogProducts(categorySlug)).filter((product) =>
      visibleForStorefront(product),
    );
  } catch {
    return [];
  }
}

async function getCategoryIdsForSlugs(slugs: string[]) {
  const ids = new Set<number>();
  for (const slug of slugs) {
    for (const id of await getCategoryIdsBySlug(slug)) {
      ids.add(id);
    }
  }
  return Array.from(ids);
}

export async function getProducts(
  limit = 12,
  categorySlug?: string,
  options?: ProductQueryOptions,
): Promise<Product[]> {
  let shopSlugs: string[] = [];
  if (categorySlug) {
    try {
      const { expandShopCategorySlugs } = await import("@/lib/shop-category-slugs");
      shopSlugs = await expandShopCategorySlugs(categorySlug);
    } catch {
      shopSlugs = [categorySlug];
    }
  }

  const catalogProducts = options?.includeUnavailable
    ? []
    : await loadCatalogProducts(categorySlug ? shopSlugs : undefined);
  const categoryIds = shopSlugs.length ? await getCategoryIdsForSlugs(shopSlugs) : [];

  let wooList: Product[] = [];
  if (!categorySlug || categoryIds.length) {
    const wooProducts = await collectVisibleProducts(limit, categoryIds, options, "woo");
    const storeProducts =
      wooProducts.length >= limit ? [] : await collectVisibleProducts(limit, categoryIds, options, "store");
    wooList = uniqueProducts([...wooProducts, ...storeProducts], limit);
  }

  const merged = uniqueProducts([...catalogProducts, ...wooList], limit);
  if (merged.length) {
    return merged;
  }

  if (categorySlug) {
    return [];
  }

  return fallbackProducts.filter((product) => visibleForStorefront(product, options)).slice(0, limit);
}

export async function getFeaturedProducts(limit = 8, minimumCount = 4): Promise<Product[]> {
  const data = await wooFetch<WooProduct[]>(
    `products?featured=true&per_page=${limit}&status=publish&stock_status=instock`,
  );

  if (data?.length) {
    const featuredProducts = data.map(mapProduct).filter((product) => visibleForStorefront(product));

    if (featuredProducts.length >= minimumCount) {
      return featuredProducts.slice(0, limit);
    }

    const supplementalData = await wooFetch<WooProduct[]>(
      `products?per_page=${limit}&status=publish&stock_status=instock&orderby=popularity`,
    );

    return uniqueProducts(
      [
        ...featuredProducts,
        ...(supplementalData?.map(mapProduct).filter((product) => visibleForStorefront(product)) || []),
      ],
      limit,
    );
  }

  const storeData = await storeFetch<StoreApiProduct[]>(`products?per_page=${limit}&orderby=popularity`);

  if (storeData?.length) {
    return storeData.map(mapStoreProduct).filter((product) => visibleForStorefront(product)).slice(0, limit);
  }

  const featuredFallbackProducts = fallbackProducts.filter(
    (product) => product.featured && visibleForStorefront(product),
  );

  if (featuredFallbackProducts.length >= minimumCount) {
    return featuredFallbackProducts.slice(0, limit);
  }

  return uniqueProducts(
    [
      ...featuredFallbackProducts,
      ...fallbackProducts.filter((product) => visibleForStorefront(product)),
    ],
    limit,
  );
}

export async function searchProducts(
  query: string,
  limit = 8,
  options?: ProductQueryOptions,
): Promise<Product[]> {
  const trimmedQuery = query.trim();

  if (trimmedQuery.length < 2) {
    return [];
  }

  const [data, bySku] = await Promise.all([
    wooFetch<WooProduct[]>(
      `products?per_page=${limit}&status=publish&search=${encodeURIComponent(trimmedQuery)}`,
    ),
    wooFetch<WooProduct[]>(
      `products?per_page=${limit}&status=publish&sku=${encodeURIComponent(trimmedQuery)}`,
    ),
  ]);
  const merged = uniqueProducts([...(data || []), ...(bySku || [])].map(mapProduct), limit).filter((product) =>
    visibleForStorefront(product, options),
  );

  let catalogMatches: Product[] = [];
  try {
    const { searchPublishedCatalogProducts } = await import("@/lib/group-buy/catalog-products");
    catalogMatches = (await searchPublishedCatalogProducts(trimmedQuery, limit)).filter((product) =>
      visibleForStorefront(product, options),
    );
  } catch {
    catalogMatches = [];
  }

  const withCatalog = uniqueProducts([...catalogMatches, ...merged], limit);
  if (withCatalog.length) {
    return withCatalog;
  }

  const storeData = await storeFetch<StoreApiProduct[]>(
    `products?per_page=${limit}&search=${encodeURIComponent(trimmedQuery)}`,
  );

  if (storeData?.length) {
    return storeData.map(mapStoreProduct).filter((product) => visibleForStorefront(product, options));
  }

  const normalizedQuery = trimmedQuery.toLowerCase();

  return fallbackProducts
    .filter((product) =>
      visibleForStorefront(product, options) &&
      [product.name, product.sku, product.category, product.shortDescription].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      ),
    )
    .slice(0, limit);
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  try {
    const { getPublishedCatalogProductBySlug } = await import("@/lib/group-buy/catalog-products");
    const catalogProduct = await getPublishedCatalogProductBySlug(slug);
    if (catalogProduct && visibleForStorefront(catalogProduct)) {
      return catalogProduct;
    }
  } catch {
    /* Woo remains the fallback for Sokany catalog products. */
  }

  const data = await wooFetch<WooProduct[]>(`products?slug=${slug}&status=publish`);

  if (data?.length) {
    const product = mapProduct(data[0]);
    return isPurchasableOnStorefront(product) ? product : null;
  }

  const storeData = await storeFetch<StoreApiProduct[]>(`products?slug=${slug}`);

  if (storeData?.length) {
    const product = mapStoreProduct(storeData[0]);
    return isPurchasableOnStorefront(product) ? product : null;
  }

  const fallback = fallbackProducts.find((product) => product.slug === slug) || null;
  return fallback && isPurchasableOnStorefront(fallback) ? fallback : null;
}

export async function getProductReviews(productId: number, limit = 20): Promise<ProductReview[]> {
  if (!Number.isFinite(productId) || productId < 1 || productId >= 800_000_000) {
    return [];
  }

  const data = await wooFetch<WooReview[]>(
    `products/reviews?product=${productId}&per_page=${limit}&status=approved`,
  );

  if (!data?.length) {
    return [];
  }

  return data.map((review) => ({
    id: review.id,
    reviewer: review.reviewer || "عميل",
    rating: Number(review.rating) || 0,
    review: stripHtml(review.review || ""),
    dateCreated: review.date_created || "",
  }));
}

export async function getRelatedProducts(product: Product, limit = 4): Promise<Product[]> {
  const categoryProducts = product.categorySlug
    ? await getProducts(limit + 1, product.categorySlug)
    : await getProducts(limit + 1);

  const related = categoryProducts.filter((item) => item.id !== product.id).slice(0, limit);

  if (related.length >= limit || !product.categorySlug) {
    return related;
  }

  const supplemental = (await getProducts(limit + 1))
    .filter((item) => item.id !== product.id && !related.some((existing) => existing.id === item.id))
    .slice(0, limit - related.length);

  return [...related, ...supplemental];
}

export async function getProductsByIds(ids: number[]): Promise<Product[]> {
  const uniqueIds = Array.from(new Set(ids.filter((id) => Number.isFinite(id) && id > 0))).slice(0, 4);

  if (!uniqueIds.length) {
    return [];
  }

  let catalogProducts: Product[] = [];
  try {
    const { getPublishedCatalogProductsByIds, isToolianoCatalogProductId } = await import(
      "@/lib/group-buy/catalog-products"
    );
    const catalogIds = uniqueIds.filter((id) => isToolianoCatalogProductId(id));
    if (catalogIds.length) {
      catalogProducts = (await getPublishedCatalogProductsByIds(catalogIds)).filter((product) =>
        isPurchasableOnStorefront(product),
      );
      const wooIds = uniqueIds.filter((id) => !isToolianoCatalogProductId(id));
      if (!wooIds.length) {
        return catalogProducts;
      }
      const wooProducts = await getProductsByIds(wooIds);
      const byId = new Map([...catalogProducts, ...wooProducts].map((product) => [product.id, product]));
      return uniqueIds.map((id) => byId.get(id)).filter((product): product is Product => Boolean(product));
    }
  } catch {
    catalogProducts = [];
  }

  const data = await wooFetch<WooProduct[]>(
    `products?include=${uniqueIds.join(",")}&per_page=${uniqueIds.length}&status=publish`,
  );

  if (data?.length) {
    const productsById = new Map(data.map((item) => [item.id, mapProduct(item)]));

    return uniqueIds
      .map((id) => productsById.get(id))
      .filter((product): product is Product => Boolean(product && isPurchasableOnStorefront(product)));
  }

  const storeData = await storeFetch<StoreApiProduct[]>(
    `products?include=${uniqueIds.join(",")}&per_page=${uniqueIds.length}`,
  );

  if (storeData?.length) {
    const productsById = new Map(storeData.map((item) => [item.id, mapStoreProduct(item)]));

    return uniqueIds
      .map((id) => productsById.get(id))
      .filter((product): product is Product => Boolean(product && isPurchasableOnStorefront(product)));
  }

  const fallbackById = new Map(fallbackProducts.map((product) => [product.id, product]));

  return uniqueIds
    .map((id) => fallbackById.get(id))
    .filter((product): product is Product => Boolean(product && isPurchasableOnStorefront(product)));
}

export async function getCategories(): Promise<Category[]> {
  const data = await wooFetch<Array<WooCategory & { count?: number; description?: string }>>(
    "products/categories?per_page=20&hide_empty=true",
  );

  if (data?.length) {
    const categories = data.map((category) => ({
      id: category.id,
      name: category.name,
      slug: category.slug,
      description: stripHtml(category.description) || "مجموعة مختارة من منتجات توليانو الأصلية.",
      productCount: category.count || 0,
      parent: category.parent || 0,
      image: category.image?.src,
    }));

    const { filterSelectedCategoryList } = await import("./category-menu-selection");

    return filterSelectedCategoryList(categories);
  }

  const storeData = await storeFetch<StoreApiCategory[]>("products/categories?per_page=30");

  if (storeData?.length) {
    const categories = storeData
      .filter((category) => category.count !== 0)
      .map((category) => ({
        id: category.id,
        name: category.name,
        slug: category.slug,
        description: stripHtml(category.description) || "مجموعة مختارة من منتجات توليانو الأصلية.",
        productCount: category.count || 0,
        parent: category.parent || 0,
        image: category.image?.thumbnail || category.image?.src,
      }));

    const { filterSelectedCategoryList } = await import("./category-menu-selection");

    return filterSelectedCategoryList(categories);
  }

  return fallbackCategories;
}

