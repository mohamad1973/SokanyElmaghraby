"use client";

import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useState } from "react";

type View = "login" | "forgot-phone" | "forgot-otp";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [view, setView] = useState<View>("login");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [recoveredUsername, setRecoveredUsername] = useState("");

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setInfo("");
    setIsLoading(true);

    const formData = new FormData(event.currentTarget);
    const result = await signIn("admin-credentials", {
      email: formData.get("username"),
      password: formData.get("password"),
      redirect: false,
      callbackUrl: searchParams.get("callbackUrl") || "/admin",
    });

    setIsLoading(false);

    if (result?.error) {
      setError("بيانات الدخول غير صحيحة.");
      return;
    }

    router.push(result?.url || "/admin");
    router.refresh();
  }

  async function handleForgotRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setInfo("");
    setIsLoading(true);

    const response = await fetch("/api/admin/forgot-password/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone }),
    });
    const result = (await response.json().catch(() => null)) as { message?: string } | null;
    setIsLoading(false);

    if (!response.ok) {
      setError(result?.message || "تعذر إرسال كود التحقق.");
      return;
    }

    setOtp("");
    setNewPassword("");
    setView("forgot-otp");
    setInfo(result?.message || "تم إرسال كود التحقق على واتساب.");
  }

  async function handleForgotConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setInfo("");
    setIsLoading(true);

    const response = await fetch("/api/admin/forgot-password/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, otp, password: newPassword }),
    });
    const result = (await response.json().catch(() => null)) as {
      message?: string;
      username?: string;
    } | null;
    setIsLoading(false);

    if (!response.ok) {
      setError(result?.message || "تعذر إعادة تعيين كلمة المرور.");
      return;
    }

    setRecoveredUsername(result?.username || "");
    setView("login");
    setInfo(
      result?.username
        ? `تم تغيير كلمة المرور. اليوزرنيم: ${result.username} — سجّل الدخول بالباسورد الجديدة.`
        : result?.message || "تم تغيير كلمة المرور. سجّل الدخول بالباسورد الجديدة.",
    );
    setOtp("");
    setNewPassword("");
  }

  if (view === "forgot-phone") {
    return (
      <form onSubmit={handleForgotRequest} className="mt-8 grid gap-5" dir="rtl">
        <p className="text-sm leading-6 text-white/75">
          أدخل رقم واتساب الاستعادة المسجّل. هنبعت كود تحقق عليه.
        </p>
        <label className="grid gap-2 text-sm font-bold text-white/90">
          رقم الموبايل
          <input
            type="tel"
            inputMode="numeric"
            required
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            className="rounded-xl border border-white/20 bg-black/40 px-4 py-3 text-white outline-none transition placeholder:text-white/40 focus:border-brand-gold focus:ring-2 focus:ring-brand-gold"
            placeholder="01xxxxxxxxx"
            dir="ltr"
          />
        </label>

        {error ? <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
        {info ? <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{info}</p> : null}

        <button
          type="submit"
          disabled={isLoading}
          className="rounded-xl bg-brand-gold px-5 py-3 text-sm font-bold text-black transition hover:bg-brand-gold-dark disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isLoading ? "جاري الإرسال..." : "إرسال كود واتساب"}
        </button>
        <button
          type="button"
          onClick={() => {
            setView("login");
            setError("");
            setInfo("");
          }}
          className="text-sm font-bold text-white/80 underline hover:text-brand-gold"
        >
          رجوع لتسجيل الدخول
        </button>
      </form>
    );
  }

  if (view === "forgot-otp") {
    return (
      <form onSubmit={handleForgotConfirm} className="mt-8 grid gap-5" dir="rtl">
        <p className="text-sm leading-6 text-white/75">
          أدخل كود واتساب وكلمة المرور الجديدة (8 حروف على الأقل).
        </p>
        <label className="grid gap-2 text-sm font-bold text-white/90">
          كود التحقق
          <input
            type="text"
            inputMode="numeric"
            required
            value={otp}
            onChange={(event) => setOtp(event.target.value)}
            className="rounded-xl border border-white/20 bg-black/40 px-4 py-3 text-white outline-none transition placeholder:text-white/40 focus:border-brand-gold focus:ring-2 focus:ring-brand-gold"
            placeholder="••••••"
            dir="ltr"
          />
        </label>
        <label className="grid gap-2 text-sm font-bold text-white/90">
          كلمة المرور الجديدة
          <input
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            className="rounded-xl border border-white/20 bg-black/40 px-4 py-3 text-white outline-none transition placeholder:text-white/40 focus:border-brand-gold focus:ring-2 focus:ring-brand-gold"
            placeholder="••••••••"
          />
        </label>

        {error ? <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
        {info ? <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{info}</p> : null}

        <button
          type="submit"
          disabled={isLoading}
          className="rounded-xl bg-brand-gold px-5 py-3 text-sm font-bold text-black transition hover:bg-brand-gold-dark disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isLoading ? "جاري الحفظ..." : "تأكيد وتعيين كلمة المرور"}
        </button>
        <button
          type="button"
          onClick={() => {
            setView("forgot-phone");
            setError("");
            setInfo("");
          }}
          className="text-sm font-bold text-white/80 underline hover:text-brand-gold"
        >
          إعادة إرسال الكود
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={handleLogin} className="mt-8 grid gap-5">
      {recoveredUsername ? (
        <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          اليوزرنيم: <span dir="ltr">{recoveredUsername}</span>
        </p>
      ) : null}
      {info ? <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{info}</p> : null}

      <label className="grid gap-2 text-sm font-bold text-white/90">
        اليوزرنيم
        <input
          name="username"
          type="text"
          required
          autoComplete="username"
          defaultValue={recoveredUsername || undefined}
          className="rounded-xl border border-white/20 bg-black/40 px-4 py-3 text-white outline-none transition placeholder:text-white/40 focus:border-brand-gold focus:ring-2 focus:ring-brand-gold"
          placeholder="mm"
          dir="ltr"
        />
      </label>

      <label className="grid gap-2 text-sm font-bold text-white/90">
        كلمة المرور
        <input
          name="password"
          type="password"
          required
          className="rounded-xl border border-white/20 bg-black/40 px-4 py-3 text-white outline-none transition placeholder:text-white/40 focus:border-brand-gold focus:ring-2 focus:ring-brand-gold"
          placeholder="••••••••"
        />
      </label>

      {error ? <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}

      <button
        type="submit"
        disabled={isLoading}
        className="rounded-xl bg-brand-gold px-5 py-3 text-sm font-bold text-black transition hover:bg-brand-gold-dark disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isLoading ? "جاري الدخول..." : "دخول لوحة التحكم"}
      </button>

      <button
        type="button"
        onClick={() => {
          setView("forgot-phone");
          setError("");
          setInfo("");
        }}
        className="text-sm font-bold text-white/80 underline hover:text-brand-gold"
      >
        نسيت كلمة المرور؟
      </button>
    </form>
  );
}
