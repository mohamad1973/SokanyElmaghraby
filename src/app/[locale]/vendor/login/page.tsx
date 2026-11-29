"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Link } from "@/i18n/navigation";

export default function VendorLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/vendor/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        throw new Error(data.message || "تعذر تسجيل الدخول");
      }
      router.push("/vendor");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر تسجيل الدخول");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="py-12" dir="rtl">
      <div className="mx-auto grid max-w-5xl gap-8 px-4 sm:px-6 lg:grid-cols-[0.9fr_1fr] lg:px-8">
        <div className="flex flex-col justify-center">
          <h1 className="text-4xl font-bold text-zinc-950">دخول التاجر</h1>
          <p className="mt-5 text-sm font-bold text-zinc-600">
            ليس لديك حساب فيندور؟{" "}
            <Link href="/vendor/register" className="text-black underline">
              سجّل الآن
            </Link>
          </p>
          <Link href="/login" className="mt-4 text-sm font-bold text-zinc-700 underline">
            العودة لاختيار نوع الدخول
          </Link>
        </div>

        <form onSubmit={onSubmit} className="space-y-4 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/5">
          <label className="block space-y-2 text-sm font-bold">
            <span>اسم المستخدم</span>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-2xl border border-black/10 px-4 py-3"
              dir="ltr"
              autoComplete="username"
              required
            />
          </label>
          <label className="block space-y-2 text-sm font-bold">
            <span>كلمة المرور</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-2xl border border-black/10 px-4 py-3"
              dir="ltr"
              autoComplete="current-password"
              required
            />
          </label>
          {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-full bg-brand-gold px-6 py-4 text-sm font-bold text-black disabled:opacity-60"
          >
            {busy ? "جاري الدخول..." : "تسجيل الدخول"}
          </button>
        </form>
      </div>
    </div>
  );
}
