import { GB_LISTING_KIND, type GbListingKind } from "./constants";
import type { MenuNode } from "@/lib/types";

export type VendorMenuOption = {
  id: number;
  title: string;
  slug: string;
  depth: number;
  selectable: boolean;
};

export function normalizeListingKind(value?: string | null): GbListingKind | null {
  const raw = String(value || "")
    .trim()
    .toUpperCase();
  if (raw === GB_LISTING_KIND.CATALOG || raw === "REGULAR" || raw === "MENU") {
    return GB_LISTING_KIND.CATALOG;
  }
  if (raw === GB_LISTING_KIND.GROUP_BUY || raw === "GB") {
    return GB_LISTING_KIND.GROUP_BUY;
  }
  return null;
}

export function listingKindLabel(value?: string | null) {
  return normalizeListingKind(value) === GB_LISTING_KIND.CATALOG
    ? "منتج عادي في المنيو"
    : "شراء جماعي";
}

export function isCatalogListing(value?: string | null) {
  return normalizeListingKind(value) === GB_LISTING_KIND.CATALOG;
}

export function extractShopCategorySlug(href?: string | null) {
  const raw = String(href || "").trim();
  if (!raw) {
    return null;
  }

  try {
    const url = raw.startsWith("http://") || raw.startsWith("https://")
      ? new URL(raw)
      : new URL(raw, "https://tooliano.local");
    if (!url.pathname.includes("/shop")) {
      return null;
    }
    const slug = url.searchParams.get("category")?.trim();
    return slug || null;
  } catch {
    const match = raw.match(/[?&]category=([^&]+)/i);
    if (!match?.[1]) {
      return null;
    }
    try {
      return decodeURIComponent(match[1]).trim() || null;
    } catch {
      return match[1].trim() || null;
    }
  }
}

export function shopSlugFromMenuNode(node: Pick<MenuNode, "href" | "slug" | "object" | "type">) {
  const fromHref = extractShopCategorySlug(node.href);
  if (fromHref) {
    return fromHref;
  }
  if ((node.object === "product_cat" || node.type === "taxonomy") && node.slug) {
    return node.slug;
  }
  return null;
}

export function flattenVendorMenuOptions(nodes: MenuNode[], depth = 0): VendorMenuOption[] {
  const options: VendorMenuOption[] = [];

  for (const node of nodes) {
    const slug = shopSlugFromMenuNode(node) || "";
    options.push({
      id: node.id,
      title: node.title,
      slug,
      depth,
      selectable: Boolean(slug),
    });
    if (node.children?.length) {
      options.push(...flattenVendorMenuOptions(node.children, depth + 1));
    }
  }

  return options;
}

export type ListingCategoryInput = {
  listingKind?: string | null;
  menuCategoryId?: number | string | null;
  menuCategorySlug?: string | null;
  menuCategoryTitle?: string | null;
};

export type ListingCategoryFields = {
  listingKind: GbListingKind;
  menuCategoryId: number | null;
  menuCategorySlug: string | null;
  menuCategoryTitle: string | null;
};

export function parseListingCategory(input: ListingCategoryInput): ListingCategoryFields {
  const listingKind = normalizeListingKind(input.listingKind) || GB_LISTING_KIND.GROUP_BUY;
  if (listingKind === GB_LISTING_KIND.GROUP_BUY) {
    return {
      listingKind,
      menuCategoryId: null,
      menuCategorySlug: null,
      menuCategoryTitle: null,
    };
  }

  const menuCategorySlug = String(input.menuCategorySlug || "").trim();
  const menuCategoryTitle = String(input.menuCategoryTitle || "").trim();
  const menuCategoryId = Number(input.menuCategoryId);
  if (!menuCategorySlug) {
    throw new Error("اختار تصنيف المنيو للمنتج العادي.");
  }

  return {
    listingKind,
    menuCategoryId: Number.isFinite(menuCategoryId) ? menuCategoryId : null,
    menuCategorySlug,
    menuCategoryTitle: menuCategoryTitle || menuCategorySlug,
  };
}
