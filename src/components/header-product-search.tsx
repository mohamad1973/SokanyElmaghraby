"use client";

import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { useEffect, useState } from "react";

import { productToListEntry } from "@/lib/product-lists";

import { ProductActionButtons } from "./product-action-buttons";
import { VisualEditableText } from "./visual-editable-text";

type SearchProduct = {
  id: number;
  name: string;
  slug: string;
  sku: string;
  displayCode: string;
  price: string;
  image: string;
  stockStatus: "instock" | "outofstock" | "onbackorder";
  stockQuantity?: number;
};

export function HeaderProductSearch({ className = "relative hidden min-w-72 max-w-md flex-1 lg:block" }: { className?: string }) {
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<SearchProduct[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const trimmedQuery = query.trim();

    if (trimmedQuery.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setIsLoading(true);

      try {
        const response = await fetch(`/api/products/search?q=${encodeURIComponent(trimmedQuery)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json().catch(() => null)) as { products?: SearchProduct[] } | null;

        setProducts(payload?.products || []);
      } catch {
        if (!controller.signal.aborted) {
          setProducts([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [query]);

  return (
    <div className={className} dir="rtl">
      <input
        value={query}
        onChange={(event) => {
          const nextQuery = event.target.value;
          setQuery(nextQuery);

          if (nextQuery.trim().length < 2) {
            setProducts([]);
          }
        }}
        placeholder="ابحث عن منتجك"
        className="w-full rounded-full border border-black/10 bg-zinc-50 px-4 py-2.5 text-sm font-bold text-zinc-950 outline-none transition focus:border-brand-gold focus:bg-white sm:px-5 sm:py-3"
      />
      {query.trim().length >= 2 ? (
        <div className="absolute left-0 right-0 top-full z-[70] mt-3 max-h-[70vh] overflow-y-auto rounded-3xl border border-black/10 bg-white shadow-2xl">
          {isLoading ? (
            <p className="px-5 py-4 text-sm font-bold text-zinc-500">
              <VisualEditableText textKey="header.search.loading">جاري البحث...</VisualEditableText>
            </p>
          ) : null}
          {!isLoading && products.length === 0 ? (
            <p className="px-5 py-4 text-sm font-bold text-zinc-500">
              <VisualEditableText textKey="header.search.empty">لا توجد منتجات مطابقة.</VisualEditableText>
            </p>
          ) : null}
          {products.map((product) => (
            <div
              key={product.id}
              className="flex items-center gap-2 border-b border-black/5 px-3 py-3 last:border-b-0 sm:gap-3 sm:px-4"
            >
              <Link
                href={`/product/${product.slug}`}
                onClick={() => setQuery("")}
                className="flex min-w-0 flex-1 items-center gap-2 transition hover:opacity-90 sm:gap-3"
              >
                <span className="relative h-14 w-14 overflow-hidden rounded-2xl bg-zinc-100">
                  <Image src={product.image} alt={product.name} fill sizes="56px" className="object-contain p-2" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-1 block text-sm font-bold text-zinc-950">{product.name}</span>
                  <span className="mt-1 block text-xs font-bold text-zinc-500">{product.displayCode || product.sku}</span>
                </span>
                <span className="whitespace-nowrap text-xs font-bold text-zinc-950 sm:text-sm">{product.price} ج.م</span>
              </Link>
              <ProductActionButtons
                entry={productToListEntry(product)}
                product={product}
                size="sm"
                className="shrink-0"
              />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
