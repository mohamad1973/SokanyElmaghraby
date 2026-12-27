import "server-only";

import { isProductionRuntime } from "@/lib/runtime-security";
import { searchProducts } from "@/lib/woocommerce";

const STORE_URL = (process.env.WOOCOMMERCE_STORE_URL || "https://sokany-eg.com").replace(/\/$/, "");

export function authorizeBotLookup(request: Request) {
  const secret = String(process.env.SOKANY_BOT_LOOKUP_SECRET || "").trim();
  if (!secret) {
    return !isProductionRuntime();
  }

  const bearer = request.headers.get("authorization");
  const headerSecret = request.headers.get("x-sokany-bot-secret");
  return bearer === `Bearer ${secret}` || headerSecret === secret;
}

export function extractProductQuery(raw: string) {
  const skuMatch = raw.toUpperCase().match(/SK[- ]?\d{3,6}[A-Z]?/);
  if (skuMatch) {
    return skuMatch[0].replace(/\s+/g, "-").replace(/SK(\d)/, "SK-$1");
  }

  const cleaned = raw
    .replace(/[؟?!.،,]/g, " ")
    .replace(/(سعر|بكام|كام|منتج|موديل|لو سمحت|من فضلك|عايز|عاوزه|عايزة|صورة|صوره|متوفر|موجود)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned.length >= 2 ? cleaned : raw.trim();
}

function productUrl(slug: string) {
  return `${STORE_URL}/product/${slug}/`;
}

function availabilityLabel(stockStatus: string, stockQuantity?: number) {
  if (stockStatus === "outofstock" || (typeof stockQuantity === "number" && stockQuantity <= 0)) {
    return "غير متوفر حالياً";
  }
  return "متوفر";
}

export async function lookupProductsForBot(rawQuery: string) {
  const query = extractProductQuery(rawQuery);
  if (query.length < 2) {
    return {
      ok: false as const,
      query,
      reply: "ابعت رقم الموديل زي SK-15034N أو اسم المنتج، وأنا أرجّع السعر والصورة والرابط من الموقع.",
      products: [],
    };
  }

  const products = await searchProducts(query, 3, { includeUnavailable: true });
  if (!products.length) {
    return {
      ok: false as const,
      query,
      reply: `ملقتش منتج مطابق لـ «${query}». ابعت رقم الموديل SK أو الاسم كما هو على ${STORE_URL}، أو حوّل المحادثة لموظف.`,
      products: [],
    };
  }

  const lines = products.map((product, index) => {
    const image =
      product.image && !product.image.includes("product-placeholder") ? product.image : "";
    const availability = availabilityLabel(product.stockStatus, product.stockQuantity);
    return [
      `${index + 1}) ${product.name}`,
      `السعر الرسمي: ${product.price} جنيه`,
      `الحالة: ${availability}`,
      `الرابط: ${productUrl(product.slug)}`,
      image ? `الصورة: ${image}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  });

  const reply = [
    products.length === 1 ? "لقيت المنتج ده على الموقع:" : "لقيت أكتر من منتج قريب من طلبك:",
    ...lines,
    "السعر اللي فوق هو السعر الرسمي على sokany-eg.com. للطلب أو التأكيد: 17355.",
  ].join("\n\n");

  return {
    ok: true as const,
    query,
    reply,
    products: products.map((product) => ({
      id: product.id,
      name: product.name,
      sku: product.sku,
      price: product.price,
      image: product.image,
      url: productUrl(product.slug),
      stockStatus: product.stockStatus,
    })),
  };
}
