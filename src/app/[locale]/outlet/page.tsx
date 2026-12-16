import type { Metadata } from "next";

import { GroupBuyHomeSection } from "@/components/group-buy-home-section";
import { ProductCard } from "@/components/product-card";
import { SectionTitle } from "@/components/section-title";
import { VisualEditableText } from "@/components/visual-editable-text";
import { getProducts } from "@/lib/woocommerce";

export const metadata: Metadata = {
  title: "أوتليت توليانو",
  description: "لوطات أوتليت وشراء جماعي بأسعار مخفضة مع ذكر العيب والضمان المحدود.",
};

export default async function OutletPage() {
  const products = await getProducts(48, "outlet");

  return (
    <div className="py-12" dir="rtl">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionTitle
          eyebrow="Outlet"
          title={<VisualEditableText textKey="outlet.title">أوتليت توليانو</VisualEditableText>}
          description={
            <VisualEditableText textKey="outlet.description">
              لوطات فرز تاني وريفربش للأفراد فقط — العيب ظاهر، الضمان محدود، والبيع بالقطعة مع عداد كمية ووقت.
            </VisualEditableText>
          }
        />
      </div>

      <GroupBuyHomeSection
        id="outlet-lots"
        outletOnly
        limit={24}
        showViewAll
        viewAllHref="/Groupbuying"
        title="لوطات أوتليت النشطة"
        subtitle="كل لوط له كمية مستهدفة ومهلة زمنية. لما الأفراد يملوا الكمية تتم البيعة."
      />

      <div className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-8">
        <h2 className="mb-6 text-2xl font-bold text-zinc-950">منتجات أوتليت أخرى</h2>
        {products.length ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <p className="rounded-3xl border border-dashed border-black/15 bg-white px-6 py-10 text-center text-base font-bold text-zinc-600">
            مفيش منتجات أوتليت فردية دلوقتي. اللوطات الجماعية تظهر في القسم فوق.
          </p>
        )}
      </div>
    </div>
  );
}
