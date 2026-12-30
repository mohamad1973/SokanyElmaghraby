import type { Metadata } from "next";
import { Suspense } from "react";

import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "دخول لوحة التحكم",
};

export default function AdminLoginPage() {
  return (
    <div
      className="min-h-screen px-4 py-12"
      style={{ background: "linear-gradient(160deg, #000000 0%, #14213D 55%, #000000 120%)" }}
    >
      <div className="mx-auto max-w-md rounded-2xl border border-white/15 bg-brand-navy/80 p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-gold text-sm font-bold text-black">
            SK
          </span>
          <div>
            <h1 className="text-2xl font-bold text-white">Tooliano Admin</h1>
            <p className="text-sm text-white/70">لوحة تحكم الواجهة والطلبات</p>
          </div>
        </div>

        <Suspense fallback={<p className="mt-8 text-sm text-white/70">جاري تحميل نموذج الدخول...</p>}>
          <LoginForm />
        </Suspense>

        <p className="mt-6 rounded-xl bg-black/30 p-4 text-xs leading-6 text-white/70">
          بيانات التطوير الافتراضية تعمل فقط إذا لم يتم ضبط `ADMIN_EMAIL` و`ADMIN_PASSWORD`
          في ملف البيئة. يجب تغييرها قبل النشر.
        </p>
      </div>
    </div>
  );
}

