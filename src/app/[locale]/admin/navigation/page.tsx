import { getCategoriesWithMenuSelection } from "@/lib/category-menu-selection";
import { listCustomMenuItems } from "@/lib/custom-menu-items";
import { getWordPressCategoryTree } from "@/lib/menu";

import { WordpressMenuBuilder } from "./wordpress-menu-builder";

export default async function AdminNavigationPage() {
  const { flatCategories, status } = await getCategoriesWithMenuSelection(await getWordPressCategoryTree());
  const customItems = status.settingsAvailable ? await listCustomMenuItems().catch(() => []) : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1d2327]">القوائم</h1>
        <p className="mt-2 text-sm leading-7 text-[#646970]">
          أدر قائمة المتجر بنفس أسلوب ووردبريس: أضف تصنيفات أو روابط مخصصة من اليسار ثم رتّبها في هيكل القائمة.
        </p>
      </div>

      <WordpressMenuBuilder
        flatCategories={flatCategories}
        customItems={customItems}
        disabled={!status.settingsAvailable}
        statusError={status.settingsAvailable ? undefined : status.error}
      />
    </div>
  );
}
