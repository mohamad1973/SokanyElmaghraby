import "server-only";

import { shopSlugFromMenuNode } from "@/lib/group-buy/listing-kind";
import { getHeaderMenu } from "@/lib/menu";
import type { MenuNode } from "@/lib/types";

function normalizeShopSlug(slug?: string | null) {
  const raw = String(slug || "").trim();
  if (!raw) return "";
  try {
    return decodeURIComponent(raw).trim().toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

function collectNodeShopSlugs(node: MenuNode, into: string[]) {
  const slug = shopSlugFromMenuNode(node);
  if (slug) {
    into.push(slug);
  }
  for (const child of node.children || []) {
    collectNodeShopSlugs(child, into);
  }
}

/**
 * Parent menu slugs such as `mobails` expand to every child shop slug.
 * A leaf slug stays itself. Woo parents still expand descendants separately.
 */
export async function expandShopCategorySlugs(categorySlug?: string | null) {
  const requested = String(categorySlug || "").trim();
  if (!requested) {
    return [];
  }

  const slugs = new Set<string>([requested]);
  const wanted = normalizeShopSlug(requested);

  try {
    const menu = await getHeaderMenu();

    function walk(nodes: MenuNode[]) {
      for (const node of nodes) {
        const nodeSlug = shopSlugFromMenuNode(node);
        if (nodeSlug && normalizeShopSlug(nodeSlug) === wanted) {
          const collected: string[] = [];
          collectNodeShopSlugs(node, collected);
          for (const slug of collected) {
            slugs.add(slug);
          }
        }
        if (node.children?.length) {
          walk(node.children);
        }
      }
    }

    walk(menu);
  } catch {
    /* header menu is optional; the requested slug still filters the shop */
  }

  return Array.from(slugs);
}
