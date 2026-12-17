import { getToken } from "next-auth/jwt";
import createMiddleware from "next-intl/middleware";
import { NextRequest, NextResponse } from "next/server";

import { getLocaleFromPathname, stripLocalePrefix, withLocalePrefix } from "./src/i18n/path";
import { routing, type AppLocale } from "./src/i18n/routing";

const secret =
  process.env.NEXTAUTH_SECRET ||
  (process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production"
    ? ""
    : "sokany-local-dev-secret-change-before-production");
const intlMiddleware = createMiddleware(routing);
const LOCALE_COOKIE = "NEXT_LOCALE";
const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const LOCALE_MODE_COOKIE = "sokany-locale-mode";
const LOCALE_MODE_MAX_AGE = 60;

type SiteLocaleMode = "bilingual" | "ar-only";

function isDriverPath(pathname: string) {
  return pathname.startsWith("/driver") || pathname.startsWith("/api/driver");
}

function isCsPath(pathname: string) {
  return pathname.startsWith("/cs") || pathname.startsWith("/api/cs");
}

function isCstPath(pathname: string) {
  return pathname.startsWith("/cst") || pathname.startsWith("/api/cst");
}

function isCsAppHost(hostname: string) {
  const host = hostname.toLowerCase().split(":")[0];
  return host === "cs.tooliano.com" || host === "cs.localhost" || host.startsWith("cs.");
}

function isCsAllowedOnSubdomain(pathname: string) {
  return (
    isCsPath(pathname) ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/media/") ||
    pathname === "/cs-manifest.webmanifest" ||
    pathname === "/cs-sw.js" ||
    pathname === "/sw.js" ||
    pathname === "/icon-192.png" ||
    pathname === "/icon-512.png" ||
    pathname === "/apple-touch-icon.png" ||
    pathname === "/sokany-logo.png"
  );
}

function isAdminApiPath(pathname: string) {
  return pathname.startsWith("/api/admin");
}

function isPublicAdminForgotPasswordPath(pathname: string) {
  return (
    pathname === "/api/admin/forgot-password/request" ||
    pathname === "/api/admin/forgot-password/confirm" ||
    pathname.startsWith("/api/admin/forgot-password/request/") ||
    pathname.startsWith("/api/admin/forgot-password/confirm/")
  );
}

function applyLocaleCookie(response: NextResponse, locale: AppLocale) {
  response.cookies.set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE,
    sameSite: "lax",
  });
  response.headers.set("x-locale", locale);
  return response;
}

function nextWithLocale(req: NextRequest, locale: AppLocale) {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-locale", locale);
  return applyLocaleCookie(NextResponse.next({ request: { headers: requestHeaders } }), locale);
}

function readLocaleModeCookie(req: NextRequest): SiteLocaleMode | null {
  const value = req.cookies.get(LOCALE_MODE_COOKIE)?.value;
  return value === "ar-only" || value === "bilingual" ? value : null;
}

function rememberLocaleMode(response: NextResponse, mode: SiteLocaleMode) {
  response.cookies.set(LOCALE_MODE_COOKIE, mode, {
    path: "/",
    maxAge: LOCALE_MODE_MAX_AGE,
    sameSite: "lax",
  });
  return response;
}

async function getSiteLocaleMode(req: NextRequest): Promise<{ mode: SiteLocaleMode; remember: boolean }> {
  const cached = readLocaleModeCookie(req);
  if (cached) return { mode: cached, remember: false };
  try {
    const url = new URL("/api/public/locale-mode", req.nextUrl.origin);
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(800),
    });

    if (!response.ok) {
      return { mode: "bilingual", remember: false };
    }

    const data = (await response.json()) as { mode?: string };
    return { mode: data.mode === "ar-only" ? "ar-only" : "bilingual", remember: true };
  } catch {
    return { mode: "bilingual", remember: false };
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hostname = req.headers.get("host") || req.nextUrl.hostname;

  // Dedicated CS PWA host: always land on /cs (separate install from store PWA)
  if (isCsAppHost(hostname) && !isCsAllowedOnSubdomain(pathname)) {
    const url = req.nextUrl.clone();
    url.pathname = "/cs";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // FIRST: bare storefront paths must become /ar/... (fixes tooliano.com/ 404).
  // Skip CS/driver/API and already-localized paths.
  const isBareStorefrontPath =
    !pathname.startsWith("/api") &&
    !pathname.startsWith("/cs") &&
    !pathname.startsWith("/cst") &&
    !pathname.startsWith("/driver") &&
    pathname !== "/en" &&
    !pathname.startsWith("/en/") &&
    pathname !== "/ar" &&
    !pathname.startsWith("/ar/");
  if (isBareStorefrontPath) {
    const url = req.nextUrl.clone();
    url.pathname = pathname === "/" ? "/ar" : `/ar${pathname}`;
    return applyLocaleCookie(NextResponse.redirect(url), "ar");
  }

  if (
    pathname.startsWith("/api/") &&
    !isAdminApiPath(pathname) &&
    !pathname.startsWith("/api/driver") &&
    !pathname.startsWith("/api/cs") &&
    !pathname.startsWith("/api/cst")
  ) {
    return nextWithLocale(req, "ar");
  }

  if (isCstPath(pathname)) {
    const token = await getToken({ req, secret });
    const role = token?.role as "admin" | "driver" | "cs" | undefined;

    if (!token || role !== "admin") {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
      }
      const login = new URL("/admin/login", req.url);
      login.searchParams.set("next", pathname);
      return NextResponse.redirect(login);
    }

    return nextWithLocale(req, "ar");
  }

  if (isCsPath(pathname)) {
    if (pathname === "/cs/login" || pathname === "/api/cs/register") {
      return nextWithLocale(req, "ar");
    }

    const token = await getToken({ req, secret });
    const role = token?.role as "admin" | "driver" | "cs" | undefined;

    if (!token || role !== "cs") {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
      }

      return NextResponse.redirect(new URL("/cs/login", req.url));
    }

    return nextWithLocale(req, "ar");
  }

  if (isDriverPath(pathname)) {
    if (pathname === "/driver/login") {
      return nextWithLocale(req, "ar");
    }

    const token = await getToken({ req, secret });
    const role = token?.role as "admin" | "driver" | "cs" | undefined;

    if (!token || role !== "driver") {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
      }

      return NextResponse.redirect(new URL("/driver/login", req.url));
    }

    return nextWithLocale(req, "ar");
  }

  if (isAdminApiPath(pathname)) {
    if (isPublicAdminForgotPasswordPath(pathname)) {
      return nextWithLocale(req, "ar");
    }

    const token = await getToken({ req, secret });
    const role = token?.role as "admin" | "driver" | "cs" | undefined;

    if (!token || role !== "admin") {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    return nextWithLocale(req, "ar");
  }

  const pathWithoutLocale = stripLocalePrefix(pathname);
  req.headers.set("x-pathname", pathWithoutLocale);
  const urlLocale = getLocaleFromPathname(pathname);
  const cookieLocale = req.cookies.get(LOCALE_COOKIE)?.value as AppLocale | undefined;
  const preferredLocale =
    cookieLocale && (routing.locales as readonly string[]).includes(cookieLocale)
      ? cookieLocale
      : routing.defaultLocale;
  const isStorefrontPath = !pathWithoutLocale.startsWith("/admin");

  // Storefront Arabic-only mode: strip /en and ignore EN cookie preference.
  let rememberLocaleModeOnResponse = false;
  let resolvedLocaleMode: SiteLocaleMode = "bilingual";
  if (isStorefrontPath && (urlLocale === "en" || preferredLocale === "en")) {
    const localeMode = await getSiteLocaleMode(req);
    rememberLocaleModeOnResponse = localeMode.remember;
    resolvedLocaleMode = localeMode.mode;

    if (localeMode.mode === "ar-only") {
      if (urlLocale === "en") {
        const url = req.nextUrl.clone();
        url.pathname = withLocalePrefix(pathWithoutLocale, "ar");
        const redirect = applyLocaleCookie(NextResponse.redirect(url), "ar");
        return rememberLocaleModeOnResponse ? rememberLocaleMode(redirect, resolvedLocaleMode) : redirect;
      }
      // Prefer EN cookie on an Arabic URL: stay Arabic and clear EN below.
    } else if (
      preferredLocale === "en" &&
      urlLocale === routing.defaultLocale &&
      !pathWithoutLocale.startsWith("/api")
    ) {
      const url = req.nextUrl.clone();
      url.pathname = withLocalePrefix(pathWithoutLocale, "en");
      const redirect = applyLocaleCookie(NextResponse.redirect(url), "en");
      return rememberLocaleModeOnResponse ? rememberLocaleMode(redirect, resolvedLocaleMode) : redirect;
    }
  } else if (
    preferredLocale === "en" &&
    urlLocale === routing.defaultLocale &&
    !pathWithoutLocale.startsWith("/api")
  ) {
    // Admin (and any non-storefront) keeps bilingual cookie preference.
    const url = req.nextUrl.clone();
    url.pathname = withLocalePrefix(pathWithoutLocale, "en");
    return applyLocaleCookie(NextResponse.redirect(url), "en");
  }

  if (pathWithoutLocale === "/admin/login" || pathWithoutLocale.startsWith("/admin/login/")) {
    return applyLocaleCookie(intlMiddleware(req), urlLocale);
  }

  if (pathWithoutLocale.startsWith("/admin")) {
    const token = await getToken({ req, secret });
    const role = token?.role as "admin" | "driver" | "cs" | undefined;
    const loginPath = withLocalePrefix("/admin/login", urlLocale);

    if (!token || role !== "admin") {
      if (token && role === "driver") {
        return NextResponse.redirect(new URL("/driver/today", req.url));
      }
      if (token && role === "cs") {
        return NextResponse.redirect(new URL("/cs", req.url));
      }
      return applyLocaleCookie(NextResponse.redirect(new URL(loginPath, req.url)), urlLocale);
    }
  }

  // When storefront is ar-only and cookie was en but path is already ar, force ar cookie.
  const responseLocale =
    isStorefrontPath && preferredLocale === "en" && urlLocale === "ar" ? "ar" : urlLocale;

  // localePrefix "as-needed" is broken for this app on Vercel: unprefixed paths
  // hit [locale] with invalid values (shop/outlet) or /_not-found for "/".
  // Redirect unprefixed storefront/admin paths to explicit /ar/... which already works.
  const hasExplicitLocalePrefix =
    pathname === "/en" ||
    pathname.startsWith("/en/") ||
    pathname === "/ar" ||
    pathname.startsWith("/ar/");
  if (!hasExplicitLocalePrefix && !pathWithoutLocale.startsWith("/api")) {
    const target = req.nextUrl.clone();
    target.pathname = pathname === "/" ? "/ar" : `/ar${pathname}`;
    const redirect = applyLocaleCookie(NextResponse.redirect(target), "ar");
    return rememberLocaleModeOnResponse ? rememberLocaleMode(redirect, resolvedLocaleMode) : redirect;
  }

  // Prefixed locales: pass the original request into next-intl (do not rebuild NextRequest).
  req.headers.set("x-locale", responseLocale);
  const response = applyLocaleCookie(intlMiddleware(req), responseLocale);
  return rememberLocaleModeOnResponse ? rememberLocaleMode(response, resolvedLocaleMode) : response;
}

export const config = {
  matcher: ["/((?!_next|_vercel|.*\\..*).*)"],
};
