"use client";

import { signOut } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState, type ReactNode } from "react";

import { Link, usePathname } from "@/i18n/navigation";
import { LanguageSwitcher } from "@/components/language-switcher";

import { AdminNotificationsBell } from "./order-notification-bar";

const navItemKeys = [
  { href: "/admin", key: "dashboard" as const },
  { href: "/admin/theme", key: "theme" as const },
  { href: "/admin/header", key: "header" as const },
  { href: "/admin/footer", key: "footer" as const },
  { href: "/admin/social-media", key: "socialMedia" as const },
  { href: "/admin/banners", key: "banners" as const },
  { href: "/admin/reviews", key: "reviews" as const },
  { href: "/admin/navigation", key: "navigation" as const },
  { href: "/admin/products", key: "products" as const },
  { href: "/admin/categories", key: "categories" as const },
  { href: "/admin/orders", key: "orders" as const },
  { href: "/admin/reports", key: "reports" as const },
  { href: "/admin/group-buy", key: "groupBuy" as const },
  { href: "/admin/users", key: "users" as const },
  { href: "/admin/dispatch/setup", key: "dispatchSetup" as const },
  { href: "/admin/dispatch/board", key: "dispatchBoard" as const },
  { href: "/admin/dispatch/drivers", key: "drivers" as const },
  { href: "/admin/dispatch/zones", key: "zones" as const },
  { href: "/admin/dispatch/reports", key: "dispatchReports" as const },
];

const adminAccent = "var(--brand-gold)";
const adminPage = "var(--background)";
const adminPanel = "#14213D";
const adminMuted = "rgba(255,255,255,0.7)";
const adminInk = "#14213D";

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const locale = useLocale();
  const t = useTranslations("admin");
  const dir = locale === "ar" ? "rtl" : "ltr";
  const [navQuery, setNavQuery] = useState("");

  const filteredNav = useMemo(() => {
    const q = navQuery.trim().toLowerCase();
    if (!q) {
      return navItemKeys;
    }

    return navItemKeys.filter((item) => {
      const label = t(`nav.${item.key}`).toLowerCase();
      return label.includes(q) || item.href.toLowerCase().includes(q) || item.key.toLowerCase().includes(q);
    });
  }, [navQuery, t]);

  if (pathname === "/admin/login") {
    return children;
  }

  return (
    <div className="min-h-screen" style={{ backgroundColor: adminPage, color: adminInk }} dir="ltr">
      <aside
        className="fixed inset-y-0 left-0 z-40 hidden w-56 flex-col border-r border-white/10 lg:flex"
        style={{ backgroundColor: adminPanel }}
      >
        <div className="shrink-0 border-b border-white/10 px-4 py-4">
          <p className="text-lg font-bold" style={{ color: adminAccent }}>
            {t("brand")}
          </p>
          <p className="text-xs" style={{ color: adminMuted }}>
            {t("brandSub")}
          </p>
          <label className="mt-3 block">
            <span className="sr-only">{t("navSearch")}</span>
            <input
              type="search"
              value={navQuery}
              onChange={(event) => setNavQuery(event.target.value)}
              placeholder={t("navSearch")}
              className="w-full rounded-md border border-white/20 bg-black/30 px-3 py-2 text-xs outline-none placeholder:text-white/50"
              style={{ color: "#FFFFFF", ["--tw-ring-color" as string]: adminAccent }}
              onFocus={(event) => {
                event.currentTarget.style.borderColor = adminAccent;
              }}
              onBlur={(event) => {
                event.currentTarget.style.borderColor = "rgba(255,255,255,0.2)";
              }}
            />
          </label>
        </div>
        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3 text-sm">
          {filteredNav.length === 0 ? (
            <p className="px-3 py-2 text-xs" style={{ color: adminMuted }}>
              {t("navSearchEmpty")}
            </p>
          ) : (
            filteredNav.map((item) => {
              const isActive =
                pathname === item.href || (item.href !== "/admin" && pathname.startsWith(`${item.href}/`));

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`block rounded-md px-3 py-2 font-medium transition ${
                    isActive ? "text-black" : "text-white/90 hover:bg-white/15"
                  }`}
                  style={isActive ? { backgroundColor: adminAccent } : undefined}
                >
                  {t(`nav.${item.key}`)}
                </Link>
              );
            })
          )}
        </nav>
      </aside>

      <div className="lg:pl-56">
        <header
          className="sticky top-0 z-50 flex min-h-20 items-center justify-between overflow-visible border-b border-white/10 px-4 py-3 shadow-sm"
          style={{ backgroundColor: adminPanel }}
        >
          <div className="min-w-0">
            <p className="text-sm font-bold" style={{ color: "#FFFFFF" }}>
              {t("headerTitle")}
            </p>
            <p className="text-xs" style={{ color: adminMuted }}>
              {t("headerSub")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3 overflow-visible">
            <div className="shrink-0 overflow-visible">
              <AdminNotificationsBell />
            </div>
            <LanguageSwitcher />
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: locale === "en" ? "/en/admin/login" : "/admin/login" })}
              className="rounded-md border border-white/15 bg-black/50 px-3 py-2 text-xs font-bold text-white transition hover:bg-black/70"
            >
              {t("logout")}
            </button>
          </div>
        </header>

        <main
          className="p-4 lg:p-8"
          dir={dir}
          data-tooliano-content={/^\/admin\/(deposit|discount)-approvals/.test(pathname) ? undefined : ""}
          style={{ backgroundColor: adminPage, color: adminInk }}>
          {children}
        </main>
      </div>
    </div>
  );
}
