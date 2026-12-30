import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProductStickyCartBar } from "@/components/landing/product-sticky-cart-bar";
import { ProductImageGallery } from "@/components/product-image-gallery";
import { ProductCard } from "@/components/product-card";
import { ProductDetailTabs } from "@/components/product-detail-tabs";
import { ProductPageActions } from "@/components/product-page-actions";
import { ProductQuantityAddToCart } from "@/components/product-quantity-cart";
import { ProductRichDescription } from "@/components/product-rich-description";
import { ProductShareButtons } from "@/components/product-share-buttons";
import { VisualEditableText } from "@/components/visual-editable-text";
import { isToolianoCatalogProductId } from "@/lib/group-buy/catalog-products";
import { getProductCodeLabel, getProductDisplayCode } from "@/lib/product-display-code";
import { productToListEntry } from "@/lib/product-lists";
import { getThemeSettings } from "@/lib/theme-settings";
import { getProductBySlug, getProductReviews, getRelatedProducts } from "@/lib/woocommerce";

type ProductPageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProductBySlug(slug);

  if (!product) {
    return {
      title: "منتج غير موجود",
    };
  }

  return {
    title: product.name,
    description: product.shortDescription,
    openGraph: {
      title: product.name,
      description: product.shortDescription,
      images: [product.image],
    },
  };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { slug } = await params;
  const product = await getProductBySlug(slug);

  if (!product) {
    notFound();
  }

  const [relatedProducts, settings, reviews] = await Promise.all([
    getRelatedProducts(product),
    getThemeSettings(),
    getProductReviews(product.id),
  ]);

  const codeMode = settings.productCard.codeMode;
  const displayCode = getProductDisplayCode(product, codeMode);
  const codeLabel = getProductCodeLabel(codeMode);
  const listEntry = productToListEntry(product);

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    sku: product.sku,
    brand: {
      "@type": "Brand",
      name: "Tooliano",
    },
    image: product.image,
    description: product.shortDescription,
    aggregateRating: {
      "@type": "AggregateRating",
      ratingValue: product.rating,
      reviewCount: String(Math.max(reviews.length, Number(product.rating) > 0 ? 1 : 0)),
    },
    offers: {
      "@type": "Offer",
      priceCurrency: "EGP",
      price: product.price.replace(/,/g, ""),
      availability:
        product.stockStatus === "instock"
          ? "https://schema.org/InStock"
          : "https://schema.org/PreOrder",
      url: `https://sokany-eg.com/product/${product.slug}`,
    },
  };
  const galleryImages = Array.from(new Set([product.image, ...(product.images || [])])).filter(Boolean);

  return (
    <div className="pb-28 lg:pb-0" dir="rtl">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <ProductStickyCartBar product={product} />

      <section className="bg-brand-navy py-10 text-brand-white sm:py-14">
        <div className="mx-auto max-w-6xl px-4">
          <p className="text-center text-sm font-semibold text-landing-gold">{product.category}</p>
          <h1 className="mt-2 text-center text-3xl font-bold leading-tight sm:text-4xl">{product.name}</h1>
          {product.shortDescription ? (
            <p className="mx-auto mt-3 max-w-2xl text-center text-sm leading-7 text-brand-white/80">
              {product.shortDescription}
            </p>
          ) : null}
          <div className="mt-6 flex flex-col items-center gap-3">
            <a
              href="#buy"
              className="rounded-xl bg-landing-gold px-8 py-3.5 text-base font-bold text-brand-navy transition hover:bg-landing-gold/90"
            >
              اشتري الآن
            </a>
          </div>
        </div>
      </section>

      <section className="py-10 sm:py-14" id="buy">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 lg:grid-cols-2 lg:gap-12">
          <ProductImageGallery
            images={galleryImages}
            productName={product.name}
            fitThumbnails={isToolianoCatalogProductId(product.id) && galleryImages.length > 1}
          />
          <div className="flex flex-col">
            <p className="inline-flex w-fit rounded-full bg-brand-navy px-4 py-2 text-sm font-bold text-landing-gold">
              {product.category}
            </p>
            <h2 className="mt-4 text-2xl font-bold leading-tight text-brand-navy sm:text-3xl">{product.name}</h2>
            <ProductPageActions entry={listEntry} product={product} />

            <div className="mt-6 flex flex-wrap items-center gap-4">
              <span className="text-4xl font-bold text-brand-navy">{product.price} ج.م</span>
              {product.regularPrice && product.salePrice ? (
                <span className="text-lg font-bold text-brand-navy/40 line-through">
                  {product.regularPrice} ج.م
                </span>
              ) : null}
              <span className="rounded-full border border-landing-gold/40 bg-landing-gold/15 px-4 py-2 text-sm font-bold text-brand-navy">
                {product.stockStatus === "instock" ? (
                  <VisualEditableText textKey="product.stock.instock">متوفر</VisualEditableText>
                ) : product.stockStatus === "outofstock" ? (
                  <span>غير متوفر</span>
                ) : (
                  <VisualEditableText textKey="product.stock.backorder">متاح بالحجز</VisualEditableText>
                )}
              </span>
            </div>

            <ProductQuantityAddToCart product={product} variant="landing" />
            <ProductShareButtons productName={product.name} productSlug={product.slug} />

            <ProductDetailTabs
              attributes={product.attributes}
              codeLabel={codeLabel}
              displayCode={displayCode}
              rating={product.rating}
              reviews={reviews}
            />
          </div>
        </div>
      </section>

      <section className="border-t border-brand-gray bg-brand-gray/30 py-10">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <h2 className="mb-6 text-2xl font-bold text-brand-navy">تفاصيل المنتج</h2>
          <ProductRichDescription html={product.descriptionHtml} fallbackText={product.description} />
        </div>
      </section>

      <section className="py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <h2 className="mb-6 text-2xl font-bold text-brand-navy">
            <VisualEditableText textKey="product.relatedProducts">منتجات مشابهة</VisualEditableText>
          </h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {relatedProducts.map((related) => (
              <ProductCard key={related.id} product={related} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
