import { defineRouting } from "next-intl/routing";

export const locales = ["ar", "en"] as const;
export type AppLocale = (typeof locales)[number];

export const routing = defineRouting({
  locales,
  defaultLocale: "ar",
  // Always prefix (/ar, /en). Unprefixed paths 404'd on Vercel when as-needed
  // rewrite failed; proxy also redirects bare paths → /ar/...
  localePrefix: "always",
  localeDetection: false,
});
