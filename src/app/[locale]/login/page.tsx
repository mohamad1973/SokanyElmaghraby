import type { Metadata } from "next";

import { Link } from "@/i18n/navigation";

export const metadata: Metadata = {
  title: "تسجيل الدخول",
};

const roles = [
  {
    href: "/account/login",
    title: "عميل",
    subtitle: "مشتري المتجر — الطلبات والحساب",
    cta: "دخول العميل",
  },
  {
    href: "/buyer/login",
    title: "مشتري توليانو",
    subtitle: "حجوزات الشراء الجماعي والوالت",
    cta: "دخول المشتري",
  },
  {
    href: "/vendor/login",
    title: "تاجر",
    subtitle: "فيندور الشراء الجماعي — لوحة العروض",
    cta: "دخول التاجر",
  },
  {
    href: "/admin/login",
    title: "أدمن",
    subtitle: "لوحة تحكم المتجر والإدارة",
    cta: "دخول الأدمن",
  },
] as const;

export default function LoginHubPage() {
  return (
    <div className="py-12" dir="rtl">
      <div className="mx-auto max-w-4xl space-y-8 px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <p className="text-sm font-bold text-brand-gold">Tooliano</p>
          <h1 className="mt-2 text-4xl font-bold text-zinc-950">تسجيل الدخول</h1>
          <p className="mt-3 text-base text-zinc-600">مشتري، تاجر، أو مدير النظام — اختر نوع الحساب.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {roles.map((role) => (
            <Link
              key={role.href}
              href={role.href}
              className="flex flex-col rounded-2xl border border-black/10 bg-white p-6 shadow-sm transition hover:border-brand-gold hover:shadow-md"
            >
              <h2 className="text-2xl font-bold text-zinc-950">{role.title}</h2>
              <p className="mt-3 flex-1 text-sm leading-7 text-zinc-600">{role.subtitle}</p>
              <span className="mt-6 inline-flex justify-center rounded-full bg-brand-gold px-4 py-3 text-sm font-bold text-black">
                {role.cta}
              </span>
            </Link>
          ))}
        </div>

        <p className="text-center text-sm text-zinc-500">
          تاجر جديد؟{" "}
          <Link href="/vendor/register" className="font-bold text-zinc-900 underline">
            سجّل كفيندور
          </Link>
        </p>
      </div>
    </div>
  );
}
