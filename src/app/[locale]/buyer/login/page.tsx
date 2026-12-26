import { redirect } from "next/navigation";

import { withLocalePrefix } from "@/i18n/path";
import type { AppLocale } from "@/i18n/routing";

export default async function BuyerLoginPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const resolvedLocale = (locale === "en" ? "en" : "ar") as AppLocale;
  redirect(withLocalePrefix("/account/login", resolvedLocale));
}
