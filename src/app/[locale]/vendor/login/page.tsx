"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Link } from "@/i18n/navigation";

type View = "login" | "forgot-phone" | "forgot-otp" | "forgot-choice" | "forgot-password";

export default function VendorLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>("login");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [purpose, setPurpose] = useState<string | undefined>();
  const [newPassword, setNewPassword] = useState("");

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setInfo("");
    try {
      if (view === "login") {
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
        return;
      }

      if (view === "forgot-phone") {
        const res = await fetch("/api/vendor/otp/request", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone }),
        });
        const data = (await res.json()) as { message?: string; purpose?: string };
        if (!res.ok) throw new Error(data.message || "تعذر إرسال الكود");
        setPurpose(data.purpose);
        setView("forgot-otp");
        setInfo("تم إرسال الكود على واتساب.");
        return;
      }

      if (view === "forgot-otp") {
        setView("forgot-choice");
        setInfo("الكود اتكتب. اختار تفتح الحساب، أو تعيّن كلمة مرور جديدة.");
        return;
      }

      const res = await fetch("/api/vendor/otp/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone,
          otp,
          purpose,
          password: view === "forgot-password" ? newPassword : undefined,
        }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) throw new Error(data.message || "تعذر فتح الحساب");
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
            <Link href="/vendor/register" className="text-brand-navy underline">
              سجّل الآن
            </Link>
          </p>
          <Link href="/login" className="mt-4 text-sm font-bold text-zinc-700 underline">
            العودة لاختيار نوع الحساب
          </Link>
        </div>

        <form onSubmit={onSubmit} className="space-y-4 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/5">
          {view === "login" ? (
            <>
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
              <button
                type="button"
                onClick={() => {
                  setView("forgot-phone");
                  setError("");
                  setInfo("");
                }}
                className="text-sm font-bold text-zinc-700 underline"
              >
                نسيت كلمة المرور؟
              </button>
            </>
          ) : null}

          {view === "forgot-phone" ? (
            <label className="block space-y-2 text-sm font-bold">
              <span>موبايل تسجيل التاجر</span>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 11))}
                className="w-full rounded-2xl border border-black/10 px-4 py-3"
                dir="ltr"
                inputMode="tel"
                required
              />
            </label>
          ) : null}

          {view === "forgot-otp" || view === "forgot-choice" || view === "forgot-password" ? (
            <label className="block space-y-2 text-sm font-bold">
              <span>كود واتساب</span>
              <input
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="w-full rounded-2xl border border-black/10 px-4 py-3"
                dir="ltr"
                inputMode="numeric"
                required
              />
            </label>
          ) : null}

          {view === "forgot-choice" ? (
            <button
              type="button"
              onClick={() => setView("forgot-password")}
              className="w-full rounded-full border border-black/10 px-6 py-3 text-sm font-bold"
            >
              تعيين كلمة مرور جديدة
            </button>
          ) : null}

          {view === "forgot-password" ? (
            <label className="block space-y-2 text-sm font-bold">
              <span>كلمة المرور الجديدة</span>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-2xl border border-black/10 px-4 py-3"
                minLength={8}
                required
              />
            </label>
          ) : null}

          {info ? <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{info}</p> : null}
          {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-full bg-brand-gold px-6 py-4 text-sm font-bold text-black disabled:opacity-60"
          >
            {busy
              ? "جاري التنفيذ..."
              : view === "login"
                ? "تسجيل الدخول"
                : view === "forgot-phone"
                  ? "إرسال الكود"
                  : view === "forgot-otp"
                    ? "متابعة"
                    : view === "forgot-choice"
                      ? "فتح الحساب"
                      : "حفظ كلمة المرور وفتح الحساب"}
          </button>
          {view !== "login" ? (
            <button
              type="button"
              onClick={() => {
                setView("login");
                setError("");
                setInfo("");
              }}
              className="w-full text-sm font-bold text-zinc-700 underline"
            >
              العودة لتسجيل الدخول
            </button>
          ) : null}
        </form>
      </div>
    </div>
  );
}
