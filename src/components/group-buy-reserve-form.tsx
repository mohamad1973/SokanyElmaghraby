"use client";

import { FormEvent, useEffect, useState } from "react";

import { Link } from "@/i18n/navigation";

type Props = {
  submissionId: string;
  remaining: number;
  groupPrice: number;
  maxQtyPerOrder?: number;
};

type PaySuccess = {
  orderId: string;
  depositAmount: number;
  codAmount: number;
  orderNote: string | null;
  instapayUrl: string | null;
  vodafoneUrl: string | null;
  message: string;
  walletAvailable?: number;
};

type OtpPending = {
  orderId: string;
  phone: string;
  purpose?: string;
  message: string;
};

type CityOption = { id: string; nameAr: string; nameEn: string };
type DistrictOption = { id: string; nameAr: string; nameEn: string; cityId: string };

const inputClass = "mt-1 w-full rounded-2xl border border-black/10 bg-white px-4 py-3";

export function GroupBuyReserveForm({
  submissionId,
  remaining,
  groupPrice,
  maxQtyPerOrder = 3,
}: Props) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [pay, setPay] = useState<PaySuccess | null>(null);
  const [otpPending, setOtpPending] = useState<OtpPending | null>(null);
  const [otp, setOtp] = useState("");
  const [walletPaid, setWalletPaid] = useState<string | null>(null);
  const [cityId, setCityId] = useState("");
  const [governorate, setGovernorate] = useState("");
  const [area, setArea] = useState("");
  const [cities, setCities] = useState<CityOption[]>([]);
  const [districts, setDistricts] = useState<DistrictOption[]>([]);
  const [citiesLoading, setCitiesLoading] = useState(true);
  const [districtsLoading, setDistrictsLoading] = useState(false);
  const [accountReady, setAccountReady] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [accountName, setAccountName] = useState("");
  const [accountPhone, setAccountPhone] = useState("");
  const maxQty = Math.max(1, Math.min(remaining, maxQtyPerOrder));

  useEffect(() => {
    let cancelled = false;
    fetch("/api/account/me", { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as {
          customer?: { name?: string; phone?: string } | null;
        } | null;
        if (cancelled) return;
        if (response.ok && data?.customer) {
          setLoggedIn(true);
          setAccountName(data.customer.name || "");
          setAccountPhone(data.customer.phone || "");
        } else {
          setLoggedIn(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoggedIn(false);
      })
      .finally(() => {
        if (!cancelled) setAccountReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setCitiesLoading(true);
    fetch("/api/shipping/bosta/cities", { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as { cities?: CityOption[] } | null;
        if (!cancelled) {
          setCities(data?.cities || []);
        }
      })
      .catch(() => {
        if (!cancelled) setCities([]);
      })
      .finally(() => {
        if (!cancelled) setCitiesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!cityId) {
      setDistricts([]);
      setArea("");
      return;
    }
    let cancelled = false;
    setDistrictsLoading(true);
    setArea("");
    fetch(`/api/shipping/bosta/districts?cityId=${encodeURIComponent(cityId)}`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as { districts?: DistrictOption[] } | null;
        if (!cancelled) {
          setDistricts(data?.districts || []);
        }
      })
      .catch(() => {
        if (!cancelled) setDistricts([]);
      })
      .finally(() => {
        if (!cancelled) setDistrictsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cityId]);

  function applyPayment(data: Partial<PaySuccess> & { walletAvailable?: number }) {
    setPay({
      orderId: String(data.orderId || ""),
      depositAmount: Number(data.depositAmount || 0),
      codAmount: Number(data.codAmount || 0),
      orderNote: data.orderNote ?? null,
      instapayUrl: data.instapayUrl ?? null,
      vodafoneUrl: data.vodafoneUrl ?? null,
      message: data.message || "تم تسجيل الحجز.",
      walletAvailable: Number(data.walletAvailable || 0),
    });
    setOtpPending(null);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setPay(null);
    setOtpPending(null);
    setWalletPaid(null);
    const form = new FormData(event.currentTarget);

    try {
      const response = await fetch("/api/group-buy/reserve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submissionId,
          quantity: Number(form.get("quantity") || 1),
          buyerPhone: String(form.get("buyerPhone") || ""),
          buyerName: String(form.get("buyerName") || ""),
          governorate,
          area,
          address: String(form.get("address") || ""),
          customerNote: String(form.get("customerNote") || ""),
        }),
      });
      const data = (await response.json()) as Partial<PaySuccess> &
        Partial<OtpPending> & { message?: string; needsOtp?: boolean };
      if (response.status === 401) {
        setError(data.message || "سجّل دخول حساب العميل قبل الحجز.");
        return;
      }
      if (!response.ok && !data.needsOtp) {
        setError(data.message || "تعذر الحجز.");
        return;
      }
      if (data.needsOtp) {
        setOtpPending({
          orderId: String(data.orderId || ""),
          phone: String(data.phone || ""),
          purpose: data.purpose,
          message: data.message || "أدخل كود واتساب قبل الدفع.",
        });
        if (!response.ok) setError(data.message || "تعذر إرسال كود واتساب.");
        return;
      }
      applyPayment(data);
    } catch {
      setError("خطأ في الاتصال.");
    } finally {
      setLoading(false);
    }
  }

  async function verifyOtp(event: FormEvent) {
    event.preventDefault();
    if (!otpPending) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/group-buy/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: otpPending.phone,
          otp,
          orderId: otpPending.orderId,
          purpose: otpPending.purpose,
        }),
      });
      const data = (await response.json()) as {
        message?: string;
        payment?: Partial<PaySuccess>;
        walletAvailable?: number;
      };
      if (!response.ok || !data.payment) {
        setError(data.message || "كود التحقق غير صحيح.");
        return;
      }
      applyPayment({ ...data.payment, walletAvailable: data.walletAvailable });
    } catch {
      setError("خطأ في الاتصال.");
    } finally {
      setLoading(false);
    }
  }

  async function resendOtp() {
    if (!otpPending) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/group-buy/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: otpPending.phone, orderId: otpPending.orderId }),
      });
      const data = (await response.json()) as { message?: string; purpose?: string };
      if (!response.ok) {
        setError(data.message || "تعذر إعادة إرسال الكود.");
        return;
      }
      setOtpPending({ ...otpPending, purpose: data.purpose || otpPending.purpose });
    } catch {
      setError("خطأ في الاتصال.");
    } finally {
      setLoading(false);
    }
  }

  async function payFromWallet() {
    if (!pay) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/group-buy/pay-wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: pay.orderId }),
      });
      const data = (await response.json()) as { message?: string };
      if (!response.ok) {
        setError(data.message || "تعذر الدفع من الوالت.");
        return;
      }
      setWalletPaid(data.message || "تم دفع العربون من الوالت.");
    } catch {
      setError("خطأ في الاتصال.");
    } finally {
      setLoading(false);
    }
  }

  if (walletPaid) {
    return (
      <div className="mt-8 space-y-4 rounded-[2rem] bg-brand-cream p-6" dir="rtl">
        <h2 className="inline-flex rounded-lg bg-zinc-950 px-3 py-1.5 text-xl font-bold text-brand-gold">
          تم تأكيد الحجز
        </h2>
        <p className="text-sm leading-7 text-zinc-700">{walletPaid}</p>
        <Link href="/account" className="inline-flex rounded-full bg-brand-gold px-5 py-3 text-sm font-bold text-black">
          فتح حسابي والوالت
        </Link>
      </div>
    );
  }

  if (pay) {
    const canPayWallet = Number(pay.walletAvailable || 0) + 0.001 >= pay.depositAmount;
    return (
      <div className="mt-8 space-y-4 rounded-[2rem] bg-brand-cream p-6" dir="rtl">
        <h2 className="inline-flex rounded-lg bg-zinc-950 px-3 py-1.5 text-xl font-bold text-brand-gold">
          ادفع العربون الآن
        </h2>
        <p className="text-sm leading-7 text-zinc-700">{pay.message}</p>
        <div className="rounded-2xl bg-white p-4 text-sm shadow-sm">
          <p className="font-bold">مبلغ العربون: {pay.depositAmount.toLocaleString("ar-EG")} ج.م</p>
          <p className="mt-1 text-zinc-600">المتبقي عند الاستلام: {pay.codAmount.toLocaleString("ar-EG")} ج.م</p>
          <p className="mt-1 text-xs text-zinc-500" dir="ltr">
            رقم الحجز: {pay.orderId}
          </p>
          {pay.orderNote ? (
            <p className="mt-3 text-xs leading-6 text-amber-900">ملاحظة الطلب: {pay.orderNote}</p>
          ) : null}
        </div>

        {canPayWallet ? (
          <button
            type="button"
            disabled={loading}
            onClick={() => void payFromWallet()}
            className="w-full rounded-full bg-zinc-950 px-5 py-3 text-sm font-bold text-brand-gold disabled:opacity-50"
          >
            ادفع العربون من الوالت ({Number(pay.walletAvailable || 0).toLocaleString("ar-EG")} ج.م متاح)
          </button>
        ) : (
          <p className="text-xs text-zinc-600">
            الرصيد المتاح في الوالت: {Number(pay.walletAvailable || 0).toLocaleString("ar-EG")} ج.م
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {pay.instapayUrl ? (
            <a
              href={pay.instapayUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center rounded-full bg-[#6C2BD9] px-5 py-3 text-sm font-bold text-white"
            >
              دفع إنستا باي
            </a>
          ) : null}
          {pay.vodafoneUrl ? (
            <a
              href={pay.vodafoneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center rounded-full bg-[#E60000] px-5 py-3 text-sm font-bold text-white"
            >
              فودافون كاش
            </a>
          ) : null}
        </div>

        {pay.vodafoneUrl ? (
          <div className="rounded-2xl bg-white p-4 text-center shadow-sm">
            <p className="text-sm font-bold text-zinc-800">أو امسح QR فودافون كاش</p>
            <p className="mt-1 text-xs text-zinc-500">محمد محمود عبدالعليم عزب</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/payments/vodafone-cash-qr.png"
              alt="رمز فودافون كاش"
              className="mx-auto mt-3 h-auto w-full max-w-[240px]"
            />
          </div>
        ) : null}

        <p className="text-xs leading-6 text-zinc-600">
          بعد التحويل انتظر تأكيد الإدارة — الكمية تُخصم بعد الموافقة. اكتب رقم الموبايل أو رقم الحجز في ملاحظة
          التحويل إن أمكن.
        </p>
        <Link href="/account" className="inline-flex text-sm font-bold text-zinc-900 underline">
          حسابي والوالت
        </Link>
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
      </div>
    );
  }

  if (otpPending) {
    return (
      <form onSubmit={verifyOtp} className="mt-8 space-y-4 rounded-[2rem] bg-brand-cream p-6" dir="rtl">
        <h2 className="text-xl font-bold">تأكيد رقم الواتساب</h2>
        <p className="text-sm leading-7 text-zinc-700">{otpPending.message}</p>
        <p className="text-sm font-bold" dir="ltr">
          {otpPending.phone}
        </p>
        <label className="block text-sm font-bold">
          كود واتساب
          <input
            value={otp}
            onChange={(event) => setOtp(event.target.value)}
            inputMode="numeric"
            required
            className={inputClass}
            dir="ltr"
          />
        </label>
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <button
          type="submit"
          disabled={loading}
          className="rounded-full bg-brand-gold px-6 py-3 text-sm font-bold text-black disabled:opacity-50"
        >
          {loading ? "جاري التحقق..." : "تأكيد الكود وإظهار الدفع"}
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={() => void resendOtp()}
          className="block text-sm font-bold text-zinc-700 underline disabled:opacity-50"
        >
          إعادة إرسال الكود
        </button>
      </form>
    );
  }

  if (!accountReady) {
    return (
      <div className="mt-8 rounded-[2rem] bg-brand-cream p-6 text-sm font-bold text-zinc-700" dir="rtl">
        جاري التحقق من حساب العميل...
      </div>
    );
  }

  if (!loggedIn) {
    return (
      <div className="mt-8 space-y-4 rounded-[2rem] bg-brand-cream p-6" dir="rtl">
        <h2 className="text-xl font-bold">احجز الآن</h2>
        <p className="text-sm leading-7 text-zinc-700">
          الحجز والمحفظة على حساب العميل. سجّل الدخول أو أنشئ حساب عميل قبل الحجز.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/account/login" className="rounded-full bg-brand-gold px-5 py-3 text-sm font-bold text-black">
            دخول العميل
          </Link>
          <Link href="/account/register" className="rounded-full border border-black/10 px-5 py-3 text-sm font-bold">
            تسجيل عميل
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mt-8 space-y-4 rounded-[2rem] bg-brand-cream p-6" dir="rtl">
      <h2 className="text-xl font-bold">احجز الآن</h2>
      <p className="text-sm text-zinc-600">
        السعر {groupPrice} ج.م — المتبقي {remaining} قطعة. الدفع يظهر بعد تأكيد رقم الواتساب.
      </p>
      <label className="block text-sm font-bold">
        الكمية
        <input
          name="quantity"
          type="number"
          min={1}
          max={maxQty}
          defaultValue={1}
          required
          className={inputClass}
        />
      </label>
      <label className="block text-sm font-bold">
        الاسم
        <input name="buyerName" required defaultValue={accountName} className={inputClass} />
      </label>
      <label className="block text-sm font-bold">
        موبايل واتساب
        <input name="buyerPhone" required inputMode="tel" defaultValue={accountPhone} className={inputClass} />
      </label>
      <label className="block text-sm font-bold">
        المحافظة
        <select
          required
          value={cityId}
          disabled={citiesLoading || !cities.length}
          onChange={(event) => {
            const nextId = event.target.value;
            const selected = cities.find((city) => city.id === nextId);
            setCityId(nextId);
            setGovernorate(selected?.nameAr || "");
          }}
          className={`${inputClass} disabled:opacity-60`}
        >
          <option value="">{citiesLoading ? "جاري التحميل..." : "اختر المحافظة"}</option>
          {cities.map((city) => (
            <option key={city.id} value={city.id}>
              {city.nameAr}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-bold">
        المنطقة
        <select
          required
          value={area}
          disabled={!cityId || districtsLoading || !districts.length}
          onChange={(event) => setArea(event.target.value)}
          className={`${inputClass} disabled:opacity-60`}
        >
          <option value="">
            {!cityId ? "اختر المحافظة أولاً" : districtsLoading ? "جاري التحميل..." : "اختر المنطقة"}
          </option>
          {districts.map((district) => (
            <option key={district.id} value={district.nameAr}>
              {district.nameAr}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-bold">
        العنوان التفصيلي
        <input name="address" required className={inputClass} placeholder="شارع / علامة مميزة" />
      </label>
      <label className="block text-sm font-bold">
        ملاحظة للتسليم (اختياري)
        <input name="customerNote" className={inputClass} />
      </label>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <button
        type="submit"
        disabled={loading || remaining < 1}
        className="rounded-full bg-brand-gold px-6 py-3 text-sm font-bold text-black disabled:opacity-50"
      >
        {loading ? "جاري الحجز..." : "حفظ البيانات وتأكيد الواتساب"}
      </button>
    </form>
  );
}
