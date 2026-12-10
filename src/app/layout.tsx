import type { Metadata } from "next";
import { Almarai, DM_Sans } from "next/font/google";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";

import "./globals.css";
import { getThemeCssVariables, getThemeSettings } from "@/lib/theme-settings";

const almarai = Almarai({
  variable: "--font-sans-ar",
  subsets: ["arabic"],
  weight: ["300", "400", "700", "800"],
});

const dmSans = DM_Sans({
  variable: "--font-sans-en",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  metadataBase: new URL("https://tooliano.com"),
  manifest: "/manifest.webmanifest",
  applicationName: "Tooliano",
  title: {
    default: "Tooliano",
    template: "%s | Tooliano",
  },
  description:
    "تسوق منتجات توليانو الأصلية في مصر مع ضمان عام، دفع فوري أو كاش عند الاستلام، وشحن داخل الجمهورية.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: ["/icon-192.png", "/favicon.ico"],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Tooliano",
  },
};

async function resolveLocale() {
  const headerList = await headers();
  if (headerList.get("x-locale") === "en") {
    return "en" as const;
  }

  const cookieStore = await cookies();
  if (cookieStore.get("NEXT_LOCALE")?.value === "en") {
    return "en" as const;
  }

  return "ar" as const;
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await resolveLocale();
  const dir = locale === "ar" ? "rtl" : "ltr";
  const settings = await getThemeSettings();

  return (
    <html
      lang={locale}
      dir={dir}
      className={`${almarai.variable} ${dmSans.variable} h-full antialiased`}
    >
      <body
        className={`flex min-h-full flex-col ${locale === "en" ? "font-en" : "font-ar"}`}
        style={getThemeCssVariables(settings)}
      >
        {children}
      </body>
    </html>
  );
}
