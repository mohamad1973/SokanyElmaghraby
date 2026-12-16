import type { Product } from "@/lib/types";

type OutletDefectBlockProps = {
  product: Pick<Product, "outletDefect" | "outletDiscountPercent">;
  compact?: boolean;
};

export function OutletDefectBlock({ product, compact = false }: OutletDefectBlockProps) {
  if (!product.outletDefect) return null;

  return (
    <div
      className={
        compact
          ? "mt-2 space-y-1 text-center"
          : "mt-4 rounded-2xl border border-amber-300/70 bg-amber-50 px-4 py-3"
      }
      dir="rtl"
    >
      <div className={`flex flex-wrap items-center gap-2 ${compact ? "justify-center" : ""}`}>
        <span className="inline-flex rounded-full bg-amber-500 px-2.5 py-1 text-[11px] font-extrabold text-black sm:text-xs">
          أوتليت
        </span>
        {typeof product.outletDiscountPercent === "number" && product.outletDiscountPercent > 0 ? (
          <span className="inline-flex rounded-full bg-black px-2.5 py-1 text-[11px] font-extrabold text-brand-gold sm:text-xs">
            خصم {product.outletDiscountPercent}%
          </span>
        ) : null}
      </div>
      <p
        className={
          compact
            ? "line-clamp-2 text-xs font-bold leading-5 text-amber-900/90"
            : "mt-2 text-sm font-bold leading-6 text-amber-950"
        }
      >
        العيب: {product.outletDefect}
      </p>
    </div>
  );
}
