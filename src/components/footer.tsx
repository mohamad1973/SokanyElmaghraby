"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState, type CSSProperties } from "react";

import { Link } from "@/i18n/navigation";
import type { ThemeSettings } from "@/lib/theme-settings";

import { VisualEditableText } from "./visual-editable-text";

const DARK_TEXT_MAX = 56;

function recolorDarkLogoText(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx || canvas.width < 1 || canvas.height < 1) {
    throw new Error("تعذر تجهيز لوحة اللوجو.");
  }

  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    if (data[i] < DARK_TEXT_MAX && data[i + 1] < DARK_TEXT_MAX && data[i + 2] < DARK_TEXT_MAX) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
    }
  }

  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}

function FooterLogo({ src, alt }: { src: string; alt: string }) {
  const [displaySrc, setDisplaySrc] = useState(src);

  useEffect(() => {
    let cancelled = false;
    setDisplaySrc(src);

    const image = new window.Image();
    image.decoding = "async";
    image.onload = () => {
      if (cancelled) return;
      try {
        setDisplaySrc(recolorDarkLogoText(image));
      } catch {
        setDisplaySrc(src);
      }
    };
    image.onerror = () => {
      if (!cancelled) setDisplaySrc(src);
    };
    image.src = src;

    return () => {
      cancelled = true;
    };
  }, [src]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={displaySrc}
      alt={alt}
      className="absolute inset-0 h-full w-full object-contain object-right"
    />
  );
}

export function Footer({ settings }: { settings: ThemeSettings }) {
  const t = useTranslations("footer");
  const footerLogoUrl = settings.footer.logoUrl || settings.brand.logoUrl;
  const logoDesktopWidth = settings.footer.logoUrl
    ? settings.footer.logoDesktopWidth
    : settings.brand.logoDesktopWidth;
  const logoDesktopHeight = settings.footer.logoUrl
    ? settings.footer.logoDesktopHeight
    : settings.brand.logoDesktopHeight;
  const logoMobileWidth = settings.footer.logoUrl
    ? settings.footer.logoMobileWidth
    : settings.brand.logoMobileWidth;
  const logoMobileHeight = settings.footer.logoUrl
    ? settings.footer.logoMobileHeight
    : settings.brand.logoMobileHeight;

  const logoStyle = {
    "--logo-mobile-width": `${logoMobileWidth}px`,
    "--logo-mobile-height": `${logoMobileHeight}px`,
    "--logo-desktop-width": `${logoDesktopWidth}px`,
    "--logo-desktop-height": `${logoDesktopHeight}px`,
  } as CSSProperties;

  return (
    <footer className="border-t border-white/10 bg-brand-navy text-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:px-8">
        <div>
          <div className="mb-4 flex items-center gap-3">
            {footerLogoUrl ? (
              <span
                className="relative block h-[var(--logo-mobile-height)] w-[var(--logo-mobile-width)] sm:h-[var(--logo-desktop-height)] sm:w-[var(--logo-desktop-width)]"
                style={logoStyle}
              >
                <FooterLogo src={footerLogoUrl} alt={settings.brand.logoText} />
              </span>
            ) : (
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-gold text-sm font-bold text-black">
                {settings.brand.logoText.slice(0, 2)}
              </span>
            )}
            <div>
              <p className="text-xl font-bold">
                <VisualEditableText textKey="footer.logoText">{settings.brand.logoText}</VisualEditableText>
              </p>
              <p className="text-sm text-zinc-400">
                <VisualEditableText textKey="footer.tagline">{settings.brand.tagline}</VisualEditableText>
              </p>
            </div>
          </div>
          <p className="max-w-md text-sm leading-7 text-zinc-300">
            <VisualEditableText textKey="footer.description">{settings.footer.description}</VisualEditableText>
          </p>
        </div>

        <div>
          <h3 className="mb-4 text-sm font-bold text-brand-gold">
            <VisualEditableText textKey="footer.shopTitle">{t("shopTitle")}</VisualEditableText>
          </h3>
          <div className="space-y-3 text-sm text-zinc-300">
            <Link href="/shop" className="block hover:text-white">
              <VisualEditableText textKey="footer.shopAll">{t("shopAll")}</VisualEditableText>
            </Link>
            <Link href="/offers" className="block hover:text-white">
              <VisualEditableText textKey="footer.offers">{t("offers")}</VisualEditableText>
            </Link>
            <Link href="/cart" className="block hover:text-white">
              <VisualEditableText textKey="footer.cart">{t("cart")}</VisualEditableText>
            </Link>
          </div>
        </div>

        <div>
          <h3 className="mb-4 text-sm font-bold text-brand-gold">
            <VisualEditableText textKey="footer.customerServiceTitle">{t("helpTitle")}</VisualEditableText>
          </h3>
          <div className="space-y-3 text-sm text-zinc-300">
            <Link href="/warranty" className="block hover:text-white">
              <VisualEditableText textKey="footer.warranty">{t("warranty")}</VisualEditableText>
            </Link>
            <Link href="/contact" className="block hover:text-white">
              <VisualEditableText textKey="footer.contact">{t("contact")}</VisualEditableText>
            </Link>
            <Link href="/return-policy" className="block hover:text-white">
              <VisualEditableText textKey="footer.returnPolicy">{t("returnPolicy")}</VisualEditableText>
            </Link>
          </div>
        </div>

        <div>
          <h3 className="mb-4 text-sm font-bold text-brand-gold">
            <VisualEditableText textKey="footer.aboutTitle">{t("aboutTitle")}</VisualEditableText>
          </h3>
          <div className="space-y-3 text-sm text-zinc-300">
            <Link href="/about" className="block hover:text-white">
              <VisualEditableText textKey="footer.about">{t("about")}</VisualEditableText>
            </Link>
            <Link href="/account" className="block hover:text-white">
              <VisualEditableText textKey="footer.account">{t("account")}</VisualEditableText>
            </Link>
          </div>
        </div>
      </div>
      <div className="border-t border-white/10 bg-black/30 px-4 py-5 text-center text-xs text-zinc-300">
        © {new Date().getFullYear()}{" "}
        <VisualEditableText textKey="footer.copyright">{settings.footer.copyright}</VisualEditableText>
      </div>
    </footer>
  );
}
