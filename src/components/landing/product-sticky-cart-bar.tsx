"use client";

import { getMaxOrderQuantity } from "@/lib/cart";
import type { Product } from "@/lib/types";

import { useCart } from "../cart-provider";

type Props = {
  product: Product;
};

export function ProductStickyCartBar({ product }: Props) {
  const { addItem } = useCart();
  const outOfStock = getMaxOrderQuantity(product) < 1;

  return (
    <div className="fixed inset-x-0 bottom-[4.25rem] z-40 border-t border-brand-gray bg-brand-white/95 p-3 shadow-[0_-4px_24px_rgba(20,33,61,0.12)] backdrop-blur lg:hidden">
      {outOfStock ? (
        <p className="rounded-xl bg-brand-gray/40 py-3 text-center text-sm font-bold text-brand-navy">
          غير متوفر حالياً
        </p>
      ) : (
        <button
          type="button"
          onClick={() =>
            addItem(
              {
                id: product.id,
                slug: product.slug,
                name: product.name,
                price: product.price,
                image: product.image,
                stockStatus: product.stockStatus,
                stockQuantity: product.stockQuantity,
              },
              { notify: true },
            )
          }
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-landing-gold py-3 text-sm font-bold text-brand-navy"
        >
          أضف للسلة — {product.price} ج.م
        </button>
      )}
    </div>
  );
}
