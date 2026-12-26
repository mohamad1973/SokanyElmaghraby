import type { Metadata } from "next";

import { Link } from "@/i18n/navigation";

export const metadata: Metadata = {
  title: "حسابي",
};

const roles = [
  {
    title: "عميل",
    subtitle: "حساب واحد للشراء من المتجر والشراء الجماعي، ومعاه المحفظة والطلبات.",
    loginHref: "/account/login",
    registerHref: "/account/register",
    loginLabel: "دخول العميل",
    registerLabel: "تسجيل عميل",
  },
  {
    title: "تاجر",
    subtitle: "فيندور الشراء الجماعي — لوحة العروض والمنتجات.",
    loginHref: "/vendor/login",
    registerHref: "/vendor/register",
    loginLabel: "دخول التاجر",
    registerLabel: "تسجيل تاجر",
  },
] as const;

export default function LoginHubPage() {
  return (
    <div className="py-12" dir="rtl">
      <div className="mx-auto max-w-4xl space-y-8 px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <p className="text-sm font-bold text-brand-gold">Tooliano</p>
          <h1 className="mt-2 text-4xl font-bold text-zinc-950">حسابي</h1>
          <p className="mt-3 text-base text-zinc-600">اختار عميل أو تاجر، وبعدين ادخل أو سجّل حساب جديد.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {roles.map((role) => (
            <article
              key={role.title}
              className="flex flex-col rounded-2xl border border-black/10 bg-white p-6 shadow-sm"
            >
              <h2 className="text-2xl font-bold text-zinc-950">{role.title}</h2>
              <p className="mt-3 flex-1 text-sm leading-7 text-zinc-600">{role.subtitle}</p>
              <div className="mt-6 grid gap-2">
                <Link
                  href={role.loginHref}
                  className="inline-flex justify-center rounded-full bg-brand-gold px-4 py-3 text-sm font-bold text-black"
                >
                  {role.loginLabel}
                </Link>
                <Link
                  href={role.registerHref}
                  className="inline-flex justify-center rounded-full border border-black/10 px-4 py-3 text-sm font-bold text-zinc-950"
                >
                  {role.registerLabel}
                </Link>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
