"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cairoTodayYmd } from "@/lib/cs/order-window";

type ReturnDetail = {
  confirmationId: number | null;
  wooOrderNumber: string;
  amount: number;
  note: string;
  receiptDay?: string;
};

type DayRow = {
  receivedReturns?: ReturnDetail[];
  ymd: string;
  weekday: string;
  issued: number;
  deposit: number;
  cashDeposit?: number;
  approvedDiscount?: number;
  net: number;
  cash: number;
  returned: number;
  shippingFee: number;
  issueCount: number;
  cashCount: number;
  returnCount: number;
  sheetCount: number;
  delivered: number;
  refused: number;
  pending: number;
};

type Period = {
  index: number;
  from: string;
  to: string;
  openingBalance: number;
  issuedTotal: number;
  depositTotal: number;
  cashDepositTotal?: number;
  approvedDiscountTotal?: number;
  netIssuedTotal: number;
  shippingFeeTotal: number;
  cashSettledTotal: number;
  returnedTotal: number;
  closingBalance: number;
  status: "open" | "closed" | "missing";
  days: DayRow[];
};

type DelayRow = {
  confirmationId: number;
  wooOrderNumber: string;
  sheetDay: string;
  successDay: string;
  delayDays: number;
};

type Statement = {
  month: string;
  from: string;
  to: string;
  printedAt: string;
  summary: {
    openingBalance: number;
    issuedTotal: number;
    depositTotal: number;
    cashDepositTotal?: number;
    approvedDiscountTotal?: number;
    netIssuedTotal: number;
    shippingFeeTotal: number;
    cashSettledTotal: number;
    returnedTotal: number;
    closingBalance: number;
    periodCount: number;
    sheetCount: number;
    deliveredCount: number;
    refusedCount: number;
    pendingCount: number;
    refuseRate: number;
    returnRate: number;
    deskReturnCount: number;
    deskReturnValue: number;
  };
  delivery: {
    deliveredCount: number;
    datedCount: number;
    sameDayCount: number;
    delayedCount: number;
    missingDateCount: number;
    averageDays: number | null;
    longestDays: number | null;
    distribution: Array<{ days: number; label: string; count: number }>;
    delayed: DelayRow[];
  };
  returns: {
    refusedCount: number;
    refusedValue: number;
    ledgerReturnCount: number;
    ledgerReturnValue: number;
    deskReturnCount: number;
    deskExchangeCount: number;
    deskReturnValue: number;
    reasons?: Array<{ key: string; label: string; count: number }>;
  };
  daily: DayRow[];
  periods: Period[];
};

function egp(n: number) {
  return Number(n || 0).toLocaleString("ar-EG", { maximumFractionDigits: 2 });
}

function statusLabel(status: Period["status"]) {
  if (status === "closed") return "مقفلة";
  if (status === "missing") return "بدون حركة مسجّلة";
  return "مفتوحة";
}

function BarChart({ days }: { days: DayRow[] }) {
  const max = Math.max(1, ...days.map((day) => Math.max(day.issued, day.cash, day.returned)));
  return (
    <div className="overflow-x-auto rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10 print:shadow-none">
      <div className="mb-2 flex flex-wrap gap-3 text-[11px] font-extrabold text-[#14213D]">
        <span>الصادر</span>
        <span className="text-[#0D9488]">السداد</span>
        <span className="text-[#B45309]">المرتجع</span>
      </div>
      <div className="flex min-w-[640px] items-end gap-1">
        {days.map((day) => (
          <div key={day.ymd} className="flex flex-1 flex-col items-center gap-1">
            <div className="flex h-28 w-full items-end justify-center gap-0.5">
              <div className="w-1.5 rounded-t bg-[#14213D]" style={{ height: `${(day.issued / max) * 100}%` }} />
              <div className="w-1.5 rounded-t bg-[#0D9488]" style={{ height: `${(day.cash / max) * 100}%` }} />
              <div className="w-1.5 rounded-t bg-[#B45309]" style={{ height: `${(day.returned / max) * 100}%` }} />
            </div>
            <span className="text-[10px] font-bold text-[#14213D]/70">{day.ymd.slice(8)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ReceivedReturnsDialog({ day, onClose }: { day: DayRow; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const details = day.receivedReturns || [];
  const total = details.reduce((sum, detail) => sum + Number(detail.amount || 0), 0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  return createPortal(
    <dialog
      ref={dialogRef}
      dir="rtl"
      aria-labelledby="received-returns-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 m-0 hidden h-full max-h-none w-full max-w-none items-center justify-center bg-transparent p-4 text-[#14213D] backdrop:bg-black/50 open:flex print:hidden"
    >
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl bg-white p-4 shadow-xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h3 id="received-returns-title" className="text-lg font-extrabold">
              مرتجعات سيد — {day.weekday} <bdi dir="ltr">{day.ymd}</bdi>
            </h3>
            <p className="mt-1 text-xs font-bold text-[#14213D]/70">
              عدد المرتجعات: {egp(details.length)} · حسب يوم تسجيل المرتجع
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#F5F5F0] px-3 py-1.5 text-sm font-extrabold"
          >
            إغلاق
          </button>
        </div>
        <div className="overflow-auto">
          <table className="w-full border-collapse text-sm font-bold">
            <thead>
              <tr className="bg-[#F5F5F0]">
                <th className="border border-black/10 px-3 py-2 text-right">رقم الأوردر</th>
                <th className="border border-black/10 px-3 py-2 text-right">قيمة المرتجع</th>
              </tr>
            </thead>
            <tbody>
              {details.map((detail, index) => (
                <tr key={`${detail.confirmationId || "manual"}-${index}`}>
                  <td className="border border-black/10 px-3 py-2">
                    {detail.wooOrderNumber ? (
                      <span dir="ltr">#{detail.wooOrderNumber}</span>
                    ) : (
                      <span>{detail.confirmationId ? "رقم الأوردر غير متاح" : "مرتجع يدوي بدون رقم أوردر"}</span>
                    )}
                    {detail.note.includes("جزئي") ? (
                      <span className="mr-2 text-xs text-[#B45309]">مرتجع جزئي</span>
                    ) : null}
                    {detail.receiptDay ? (
                      <span className="mt-1 block text-xs text-[#14213D]/70">
                        استلمته الصيانة يوم <bdi dir="ltr">{detail.receiptDay}</bdi>
                      </span>
                    ) : null}
                  </td>
                  <td className="border border-black/10 px-3 py-2">{egp(detail.amount)} ج.م</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-[#F5F5F0]">
                <th className="border border-black/10 px-3 py-2 text-right">الإجمالي</th>
                <td className="border border-black/10 px-3 py-2">{egp(total)} ج.م</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

export function TemimaBalanceMonthClient() {
  const [month, setMonth] = useState(() => cairoTodayYmd().slice(0, 7));
  const [data, setData] = useState<Statement | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [selectedReturnDay, setSelectedReturnDay] = useState<DayRow | null>(null);

  const load = useCallback(async (nextMonth: string) => {
    setSelectedReturnDay(null);
    setLoading(true);
    setMessage("");
    try {
      const res = await fetch(`/api/cs/settlement/temima-balance/month?month=${encodeURIComponent(nextMonth)}`, {
        cache: "no-store",
      });
      const body = (await res.json()) as Statement & { message?: string };
      if (!res.ok || !body.month) {
        setMessage(body.message || "تعذر تحميل كشف الحساب.");
        setData(null);
        return;
      }
      setData(body);
      if (body.month !== nextMonth) setMonth(body.month);
    } catch {
      setMessage("تعذر تحميل كشف الحساب.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(month);
  }, [load, month]);

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <label className="text-xs font-extrabold text-[#14213D]">
          الشهر
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value || cairoTodayYmd().slice(0, 7))}
            className="mt-1 block h-10 rounded-xl border border-[#E5E5E5] bg-[#F5F5F0] px-3 text-sm font-bold"
          />
        </label>
        <button
          type="button"
          onClick={() => window.print()}
          disabled={!data || loading}
          className="h-10 rounded-xl bg-[#14213D] px-4 text-sm font-extrabold text-white disabled:opacity-60"
        >
          طباعة الكشف
        </button>
      </div>

      {message ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-800 print:hidden">{message}</p> : null}
      {loading ? <p className="text-sm font-bold text-[#14213D]/70 print:hidden">جاري تحميل كشف الشهر…</p> : null}

      {data ? (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#14213D] p-4 text-white print:bg-white print:text-[#14213D] print:ring-1 print:ring-black/10">
            <p className="text-xs font-bold opacity-80">كشف حساب سيد تميمة</p>
            <h2 className="mt-1 text-2xl font-extrabold">شهر {data.month}</h2>
            <p className="mt-1 text-sm font-bold">
              من {data.from} إلى {data.to} · تاريخ الكشف {data.printedAt}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["رصيد أول المدة", data.summary.openingBalance],
              ["صادر (قبل الخصم)", data.summary.issuedTotal],
              ["ديبوزت / فوري", data.summary.cashDepositTotal ?? 0],
              ["خصم معتمد", data.summary.approvedDiscountTotal ?? 0],
              ["متبقي التحصيل", data.summary.netIssuedTotal],
              ["سداد", data.summary.cashSettledTotal],
              ["مرتجع مستلم", data.summary.returnedTotal],
              ["رصيد آخر المدة", data.summary.closingBalance],
              ["مصروف الشحن", data.summary.shippingFeeTotal],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10 print:shadow-none">
                <p className="text-xs font-bold text-[#14213D]/60">{label}</p>
                <p className="mt-1 text-lg font-extrabold text-[#14213D]">{egp(Number(value))} ج.م</p>
              </div>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10 print:shadow-none">
              <p className="text-xs font-bold text-[#14213D]/60">نسبة إلغاءات سيد</p>
              <p className="mt-1 text-lg font-extrabold text-[#14213D]">{data.summary.refuseRate}%</p>
              <p className="text-[11px] font-bold text-[#14213D]/60">
                {data.summary.refusedCount} من {data.summary.sheetCount} أوردر شيت
              </p>
            </div>
            <div className="rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10 print:shadow-none">
              <p className="text-xs font-bold text-[#14213D]/60">نسبة المرتجعات للمبيعات</p>
              <p className="mt-1 text-lg font-extrabold text-[#14213D]">{data.summary.returnRate}%</p>
              <p className="text-[11px] font-bold text-[#14213D]/60">قيمة المرتجع المستلم ÷ الصادر</p>
            </div>
            <div className="rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10 print:shadow-none">
              <p className="text-xs font-bold text-[#14213D]/60">متوسط مدة التسليم</p>
              <p className="mt-1 text-lg font-extrabold text-[#14213D]">
                {data.delivery.averageDays == null ? "—" : `${data.delivery.averageDays} يوم`}
              </p>
              <p className="text-[11px] font-bold text-[#14213D]/60">من يوم الشيت إلى يوم تم بنجاح</p>
            </div>
          </div>

          <section className="space-y-2">
            <h3 className="text-base font-extrabold text-[#14213D]">حركة الأيام خلال الشهر</h3>
            <BarChart days={data.daily} />
          </section>

          {data.periods.map((period) => (
            <section key={period.from} className="space-y-2 break-inside-avoid rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10 print:shadow-none">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <h3 className="text-base font-extrabold text-[#14213D]">
                  الفترة {period.index}: {period.from} → {period.to}
                </h3>
                <p className="text-xs font-bold text-[#14213D]/70">{statusLabel(period.status)}</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-4">
                {[
                  ["أول المدة", period.openingBalance],
                  ["صادر (قبل الخصم)", period.issuedTotal],
                  ["ديبوزت / فوري", period.cashDepositTotal ?? 0],
                  ["خصم معتمد", period.approvedDiscountTotal ?? 0],
                  ["متبقي التحصيل", period.netIssuedTotal],
                  ["السداد", period.cashSettledTotal],
                  ["المرتجع", period.returnedTotal],
                  ["آخر المدة", period.closingBalance],
                  ["مصروف الشحن", period.shippingFeeTotal],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-xl bg-[#F5F5F0] p-2">
                    <p className="text-[11px] font-bold text-[#14213D]/60">{label}</p>
                    <p className="text-sm font-extrabold text-[#14213D]">{egp(Number(value))}</p>
                  </div>
                ))}
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full border-collapse text-xs font-bold text-[#14213D]">
                  <thead>
                    <tr className="bg-[#F5F5F0]">
                      {["اليوم", "صادر", "ديبوزت", "خصم معتمد", "صافي", "سداد", "مرتجع", "شيت", "تم بنجاح", "إلغاءات سيد", "مرتجعات سيد", "لم يحسم"].map((head) => (
                        <th key={head} className="border border-black/10 px-2 py-2 text-right">
                          {head}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {period.days.map((day) => (
                      <tr key={day.ymd}>
                        <td className="border border-black/10 px-2 py-1.5">
                          {day.weekday} {day.ymd}
                        </td>
                        <td className="border border-black/10 px-2 py-1.5">{egp(day.issued)}</td>
                        <td className="border border-black/10 px-2 py-1.5">{egp(day.cashDeposit ?? 0)}</td>
                        <td className="border border-black/10 px-2 py-1.5">{egp(day.approvedDiscount ?? 0)}</td>
                        <td className="border border-black/10 px-2 py-1.5">{egp(day.net)}</td>
                        <td className="border border-black/10 px-2 py-1.5">{egp(day.cash)}</td>
                        <td className="border border-black/10 px-2 py-1.5">{egp(day.returned)}</td>
                        <td className="border border-black/10 px-2 py-1.5">{day.sheetCount}</td>
                        <td className="border border-black/10 px-2 py-1.5">{day.delivered}</td>
                        <td className="border border-black/10 px-2 py-1.5">{day.refused}</td>
                        <td className="border border-black/10 px-2 py-1.5">
                          {(day.receivedReturns?.length || 0) > 0 ? (
                            <button
                              type="button"
                              onClick={() => setSelectedReturnDay(day)}
                              aria-haspopup="dialog"
                              aria-label={`عرض مرتجعات سيد يوم ${day.ymd}: ${day.receivedReturns!.length}`}
                              className="cursor-pointer font-extrabold text-[#0D9488] underline underline-offset-2 print:text-[#14213D] print:no-underline"
                            >
                              {day.receivedReturns!.length}
                            </button>
                          ) : (
                            0
                          )}
                        </td>
                        <td className="border border-black/10 px-2 py-1.5">{day.pending}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-[11px] font-bold text-[#14213D]/60">
                  صافي = صادر − ديبوزت − خصم معتمد · قيمة شيت اليوم = مجموع الصافي (مش مجموع الصادر).
                  {" "}· مرتجعات سيد = مرتجعات أوردرات شيت هذا الشهر. تُعرض في يوم الاستلام إذا كان في نفس الشهر، وإلا في يوم خروج الأوردر. اضغط على العدد لعرض الأوردرات.
                </p>
              </div>
            </section>
          ))}

          <section className="space-y-2 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10 print:shadow-none">
            <h3 className="text-base font-extrabold text-[#14213D]">تحليل مواعيد التسليم</h3>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              {[
                ["تم بنجاح", data.delivery.deliveredCount],
                ["لها تاريخ", data.delivery.datedCount],
                ["نفس اليوم", data.delivery.sameDayCount],
                ["متأخر", data.delivery.delayedCount],
                ["بلا تاريخ", data.delivery.missingDateCount],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-xl bg-[#F5F5F0] p-2">
                  <p className="text-[11px] font-bold text-[#14213D]/60">{label}</p>
                  <p className="text-sm font-extrabold text-[#14213D]">{value}</p>
                </div>
              ))}
            </div>
            <p className="text-xs font-bold text-[#14213D]/70">
              أطول مدة: {data.delivery.longestDays == null ? "—" : `${data.delivery.longestDays} يوم`}
            </p>
            <div className="flex flex-wrap gap-2">
              {data.delivery.distribution.map((bucket) => (
                <span key={bucket.days} className="rounded-lg bg-[#F5F5F0] px-2 py-1 text-xs font-extrabold text-[#14213D]">
                  {bucket.label}: {bucket.count}
                </span>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full border-collapse text-xs font-bold text-[#14213D]">
                <thead>
                  <tr className="bg-[#F5F5F0]">
                    {["الأوردر", "يوم الشيت", "يوم النجاح", "أيام التأخير"].map((head) => (
                      <th key={head} className="border border-black/10 px-2 py-2 text-right">
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.delivery.delayed.length ? (
                    data.delivery.delayed.map((row) => (
                      <tr key={row.confirmationId}>
                        <td className="border border-black/10 px-2 py-1.5">{row.wooOrderNumber}</td>
                        <td className="border border-black/10 px-2 py-1.5">{row.sheetDay}</td>
                        <td className="border border-black/10 px-2 py-1.5">{row.successDay}</td>
                        <td className="border border-black/10 px-2 py-1.5">{row.delayDays}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td className="border border-black/10 px-2 py-2" colSpan={4}>
                        لا توجد تسليمات متأخرة بتاريخ نجاح داخل هذا الكشف.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-2 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10 print:shadow-none">
            <h3 className="text-base font-extrabold text-[#14213D]">تحليل إلغاءات سيد والمرتجعات</h3>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl bg-[#F5F5F0] p-2">
                <p className="text-[11px] font-bold text-[#14213D]/60">إلغاءات سيد (لا تُخصم)</p>
                <p className="text-sm font-extrabold text-[#14213D]">
                  {data.returns.refusedCount} · {data.summary.refuseRate}%
                </p>
              </div>
              <div className="rounded-xl bg-[#F5F5F0] p-2">
                <p className="text-[11px] font-bold text-[#14213D]/60">مرتجع مستلم (يُخصم من الرصيد)</p>
                <p className="text-sm font-extrabold text-[#14213D]">
                  {data.returns.ledgerReturnCount} · {egp(data.returns.ledgerReturnValue)} ج.م
                </p>
              </div>
              <div className="rounded-xl bg-[#F5F5F0] p-2">
                <p className="text-[11px] font-bold text-[#14213D]/60">استرجاع استقبال</p>
                <p className="text-sm font-extrabold text-[#14213D]">{data.returns.deskReturnCount}</p>
              </div>
              <div className="rounded-xl bg-[#F5F5F0] p-2">
                <p className="text-[11px] font-bold text-[#14213D]/60">استبدال استقبال</p>
                <p className="text-sm font-extrabold text-[#14213D]">
                  {data.returns.deskExchangeCount} · {egp(data.returns.deskReturnValue)} ج.م
                </p>
              </div>
            </div>
            {data.returns.reasons?.length ? (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {data.returns.reasons.map((reason) => (
                  <div key={reason.key} className="rounded-xl bg-[#F5F5F0] p-2">
                    <p className="text-[11px] font-bold text-[#14213D]/60">{reason.label}</p>
                    <p className="text-sm font-extrabold text-[#14213D]">{reason.count}</p>
                  </div>
                ))}
              </div>
            ) : null}
            <p className="text-xs font-bold text-[#14213D]/70">
              لم يُحسم بعد من شيت الشهر: {data.summary.pendingCount}. تُخصم المرتجعات تلقائياً عند استلام الصيانة من شهر خروج الأوردر في شيت سيد. مرتجعات الاستقبال بند منفصل.
            </p>
          </section>
        </div>
      ) : null}
      {selectedReturnDay ? (
        <ReceivedReturnsDialog day={selectedReturnDay} onClose={() => setSelectedReturnDay(null)} />
      ) : null}
    </div>
  );
}
