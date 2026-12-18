"use client";

import { FormEvent, useState } from "react";
import { Link, useRouter } from "@/i18n/navigation";

export default function BuyerLoginPage() {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [purpose, setPurpose] = useState<string | undefined>();
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function requestOtp(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/buyer/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = (await res.json()) as { message?: string; purpose?: string };
      if (!res.ok) throw new Error(data.message || "تعذر إرسال الكود");
      setPurpose(data.purpose);
      setStep("otp");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر إرسال الكود");
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/buyer/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, otp, purpose }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) throw new Error(data.message || "كود غير صحيح");
      router.push("/buyer");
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
          <h1 className="text-4xl font-bold text-zinc-950">دخول مشتري توليانو</h1>
          <p className="mt-4 text-sm leading-7 text-zinc-600">
            الدخول برقم الموبايل وكود واتساب. الحساب يظهر الحجوزات والوالت.
          </p>
          <Link href="/login" className="mt-4 text-sm font-bold text-zinc-700 underline">
            العودة لاختيار نوع الدخول
          </Link>
        </div>

        {step === "phone" ? (
          <form onSubmit={requestOtp} className="space-y-4 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/5">
            <label className="block space-y-2 text-sm font-bold">
              <span>موبايل واتساب</span>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-2xl border border-black/10 px-4 py-3"
                dir="ltr"
                inputMode="tel"
                required
              />
            </label>
            {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-full bg-brand-gold px-6 py-4 text-sm font-bold text-black disabled:opacity-60"
            >
              {busy ? "جاري الإرسال..." : "إرسال كود واتساب"}
            </button>
          </form>
        ) : (
          <form onSubmit={verifyOtp} className="space-y-4 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/5">
            <label className="block space-y-2 text-sm font-bold">
              <span>كود واتساب</span>
              <input
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                className="w-full rounded-2xl border border-black/10 px-4 py-3"
                dir="ltr"
                inputMode="numeric"
                required
              />
            </label>
            {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-full bg-brand-gold px-6 py-4 text-sm font-bold text-black disabled:opacity-60"
            >
              {busy ? "جاري التحقق..." : "تأكيد الدخول"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
