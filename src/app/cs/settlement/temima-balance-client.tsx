"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { cairoTodayYmd } from "@/lib/cs/order-window";
import { temimaBalancePeriodStart } from "@/lib/cs/temima-balance-period";

type Week = {
  id: number;
  sundayYmd: string;
  saturdayYmd: string;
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
  status: "open" | "closed";
  note: string;
  closedAt: string | null;
};

type Issue = {
  id: number;
  confirmationId: number | null;
  wooOrderNumber: string;
  sheetDay: string;
  amount: number;
  depositAmount: number;
  cashDepositAmount?: number;
  approvedDiscountAmount?: number;
  netAmount: number;
  returnedAmount: number;
  openAmount: number;
  shippingLabel: string;
  shippingFee?: number;
  shippingCount?: number;
};

type CashMove = {
  id: number;
  amount: number;
  method: string;
  paidAt: string | null;
  refText: string;
  note: string;
  createdAt: string | null;
};

type ReturnMove = {
  id: number;
  amount: number;
  confirmationId: number | null;
  wooOrderNumber: string;
  note: string;
  createdAt: string | null;
  automatic?: boolean;
  receiptDay?: string;
};

type Cancellation = {
  confirmationId: number;
  wooOrderNumber: string;
  day: string;
  amount: number;
  received: boolean;
};

function egp(n: number) {
  return Number(n || 0).toLocaleString("ar-EG", { maximumFractionDigits: 2 });
}

function methodLabel(method: string) {
  if (method === "wallet") return "محفظة";
  if (method === "instapay") return "انستا";
  if (method === "cash") return "نقدي";
  return method || "—";
}

export function TemimaBalanceClient() {
  const [weekStart, setWeekStart] = useState(() => temimaBalancePeriodStart(cairoTodayYmd()));
  const [week, setWeek] = useState<Week | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [cashMoves, setCashMoves] = useState<CashMove[]>([]);
  const [returnMoves, setReturnMoves] = useState<ReturnMove[]>([]);
  const [cancellations, setCancellations] = useState<Cancellation[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [canClose, setCanClose] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [cashForm, setCashForm] = useState({
    amount: "",
    method: "cash" as "cash" | "wallet" | "instapay",
    refText: "",
    note: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    setMessage("");
    try {
      const res = await fetch(`/api/cs/settlement/temima-balance?week=${encodeURIComponent(weekStart)}`, {
        cache: "no-store",
      });
      const body = (await res.json()) as {
        message?: string;
        week?: Week;
        issues?: Issue[];
        cashMoves?: CashMove[];
        returnMoves?: ReturnMove[];
        cancellations?: Cancellation[] | null;
        canEdit?: boolean;
        canClose?: boolean;
        sync?: { created?: number; updated?: number };
      };
      if (!res.ok || !body.week) {
        setMessage(body.message || "تعذر تحميل رصيد تميمة.");
        // Keep previous on-screen data if we already have a week loaded.
        return;
      }
      setWeek(body.week);
      if (body.week.sundayYmd !== weekStart) setWeekStart(body.week.sundayYmd);
      setIssues(body.issues || []);
      setCashMoves(body.cashMoves || []);
      setReturnMoves(body.returnMoves || []);
      setCancellations(body.cancellations ?? null);
      setCanEdit(Boolean(body.canEdit));
      setCanClose(Boolean(body.canClose));
      if (body.sync && (body.sync.created || 0) > 0) {
        setMessage(`اتضاف ${body.sync.created} أوردر جديد من الشيت (القيم القديمة ثابتة).`);
      }
    } catch {
      setMessage("تعذر تحميل رصيد تميمة.");
    } finally {
      setLoading(false);
    }
  }, [weekStart]);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(body: Record<string, unknown>, okText: string) {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/cs/settlement/temima-balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, week: weekStart }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setMessage(data.message || "تعذر الحفظ.");
        return false;
      }
      setMessage(okText);
      await load();
      return true;
    } catch {
      setMessage("تعذر الحفظ.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const locked = week?.status === "closed";
  const canDelete = canEdit && !locked;

  async function removeMove(kind: "cash" | "return", id: number, amount: number) {
    const label = kind === "cash" ? "السداد" : "المرتجع";
    if (!window.confirm(`حذف ${label} بقيمة ${egp(amount)}؟`)) return;
    await post({ action: "delete", movementId: id }, `اتحذف ${label}.`);
  }

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#14213D]">رصيد تميمة</h1>
          <p className="mt-1 text-sm font-bold text-[#14213D]/70">
            حساب عميل أسبوعي موازٍ للتصفية: متبقي التحصيل = الصادر − ديبوزت/فوري − خصم معتمد، ثم − سداد − مرتجع = رصيد آخر المدة.
            {canEdit ? "" : " العرض للاطلاع فقط."}
          </p>
        </div>
        <Link href="/cs/settlement" className="text-sm font-extrabold text-[#14213D] underline">
          رجوع لتصفية تميمة
        </Link>
      </div>

      <form
        className="flex flex-wrap items-end gap-2 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10"
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <label className="text-xs font-extrabold text-[#14213D]">
          بداية الفترة
          <input
            type="date"
            value={weekStart}
            onChange={(e) => setWeekStart(temimaBalancePeriodStart(e.target.value || cairoTodayYmd()))}
            className="mt-1 block h-10 rounded-xl border border-[#E5E5E5] bg-[#F5F5F0] px-3 text-sm font-bold"
          />
        </label>
        <button
          type="submit"
          disabled={loading}
          className="h-10 rounded-xl bg-[#14213D] px-4 text-sm font-extrabold text-white disabled:opacity-60"
        >
          {loading ? "…" : "تحميل"}
        </button>
        {canEdit && !locked ? (
          <div className="grid gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void post(
                  { action: "sync" },
                  "اتضافت أوردرات الشيت الجديدة، واتصححت قيمة الصادر لأوردرات الخصم المعتمد. السداد ثابت، والمرتجعات تُسجَّل تلقائياً من استلام الصيانة.",
                )
              }
              className="h-10 rounded-xl bg-[#E5E5E5] px-4 text-sm font-extrabold text-[#14213D] disabled:opacity-60"
            >
              مزامنة الشيت
            </button>
            <p className="max-w-xs text-[10px] font-bold text-[#14213D]/55">
              يضيف أوردرات الشيت الجديدة، ويرفع صادر الخصم المعتمد لقيمة ما قبل الخصم. السداد ثابت، والمرتجعات تُسجَّل تلقائياً من استلام الصيانة.
            </p>
          </div>
        ) : null}
        {canClose && !locked ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (!window.confirm("إقفال الفترة؟ الرصيد يترحل للفترة التالية داخل الشهر، وأول فترة في الشهر الجديد تبدأ من صفر.")) return;
              void post({ action: "close" }, "اتقفل الأسبوع واترحّل الرصيد.");
            }}
            className="h-10 rounded-xl bg-[#FCA311] px-4 text-sm font-extrabold text-black disabled:opacity-60"
          >
            إقفال الأسبوع
          </button>
        ) : null}
      </form>

      {message ? (
        <p className="rounded-xl bg-[#14213D] px-3 py-2 text-sm font-bold text-white">{message}</p>
      ) : null}

      {week ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["رصيد أول المدة", week.openingBalance],
            ["صادر (قبل الخصم)", week.issuedTotal],
            ["ديبوزت / فوري", week.cashDepositTotal ?? Math.max(0, week.depositTotal - (week.approvedDiscountTotal || 0))],
            ["خصم معتمد", week.approvedDiscountTotal || 0],
            ["متبقي التحصيل", week.netIssuedTotal],
            ["مصروف الشحن", week.shippingFeeTotal],
            ["سداد نقدي", week.cashSettledTotal],
            ["مرتجع مستلم", week.returnedTotal],
            ["رصيد آخر المدة", week.closingBalance],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10">
              <p className="text-xs font-bold text-[#14213D]/60">{label}</p>
              <p className="mt-1 text-lg font-extrabold text-[#14213D] tabular-nums">{egp(Number(value))} ج.م</p>
            </div>
          ))}
        </div>
      ) : null}

      {week ? (
        <p className="text-sm font-extrabold text-[#14213D]">
          الفترة {week.sundayYmd} → {week.saturdayYmd}
          {" · "}
          {week.status === "closed" ? "مقفل" : "مفتوح"}
          {week.closedAt ? ` · أُقفل ${week.closedAt.slice(0, 10)}` : ""}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
          <h2 className="text-sm font-extrabold text-[#14213D]">{canEdit ? "تسجيل سداد" : "السداد"}</h2>
          <p className="mt-1 text-xs font-bold text-[#14213D]/60">نقدي / محفظة / انستا — ينقص من الرصيد.</p>
          {canEdit ? (
          <div className="mt-3 space-y-2">
            <input
              type="number"
              min={0}
              step="0.01"
              placeholder="المبلغ"
              value={cashForm.amount}
              disabled={!canEdit || locked || busy}
              onChange={(e) => setCashForm({ ...cashForm, amount: e.target.value })}
              className="h-10 w-full rounded-xl border border-[#E5E5E5] bg-[#F5F5F0] px-3 text-sm font-bold"
            />
            <div className="flex flex-wrap gap-2">
              {(["cash", "wallet", "instapay"] as const).map((method) => (
                <button
                  key={method}
                  type="button"
                  disabled={!canEdit || locked}
                  onClick={() => setCashForm({ ...cashForm, method })}
                  className={`rounded-full px-3 py-1.5 text-xs font-extrabold ${
                    cashForm.method === method ? "bg-[#0D9488] text-white" : "bg-[#F5F5F0] text-[#14213D]"
                  }`}
                >
                  {methodLabel(method)}
                </button>
              ))}
            </div>
            <input
              placeholder="مرجع / رقم عملية (اختياري)"
              value={cashForm.refText}
              disabled={!canEdit || locked}
              onChange={(e) => setCashForm({ ...cashForm, refText: e.target.value })}
              className="h-10 w-full rounded-xl border border-[#E5E5E5] bg-[#F5F5F0] px-3 text-sm font-bold"
            />
            <textarea
              placeholder="ملاحظة"
              value={cashForm.note}
              disabled={!canEdit || locked}
              onChange={(e) => setCashForm({ ...cashForm, note: e.target.value })}
              className="min-h-16 w-full rounded-xl border border-[#E5E5E5] bg-[#F5F5F0] px-3 py-2 text-sm font-bold"
            />
            <button
              type="button"
              disabled={!canEdit || locked || busy}
              onClick={async () => {
                const ok = await post(
                  {
                    action: "cash",
                    amount: Number(cashForm.amount),
                    method: cashForm.method,
                    refText: cashForm.refText,
                    note: cashForm.note,
                  },
                  "اتسجّل السداد.",
                );
                if (ok) setCashForm({ amount: "", method: "cash", refText: "", note: "" });
              }}
              className="h-10 rounded-xl bg-[#14213D] px-4 text-sm font-extrabold text-white disabled:opacity-60"
            >
              حفظ السداد
            </button>
          </div>
          ) : null}
          <ul className="mt-4 max-h-48 space-y-1 overflow-y-auto text-xs font-bold text-[#14213D]">
            {cashMoves.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#F5F5F0] px-2 py-1">
                <span>
                  {egp(row.amount)} · {methodLabel(row.method)}
                  {row.refText ? ` · ${row.refText}` : ""}
                  {row.paidAt ? ` · ${row.paidAt.slice(0, 10)}` : ""}
                </span>
                {canDelete ? (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label="حذف السداد"
                    onClick={() => void removeMove("cash", row.id, row.amount)}
                    className="h-6 w-6 shrink-0 rounded-md bg-white text-sm font-extrabold leading-none text-red-700 ring-1 ring-red-200 disabled:opacity-60"
                  >
                    ×
                  </button>
                ) : null}
              </li>
            ))}
            {!cashMoves.length ? <li className="text-[#14213D]/50">مفيش سدادات.</li> : null}
          </ul>
        </section>

        <section className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
          <h2 className="text-sm font-extrabold text-[#14213D]">{week && week.sundayYmd < "2026-12-01" && !returnMoves.some((row) => row.automatic) ? "مرتجعات مسجّلة سابقاً" : "مرتجعات استلمتها الصيانة"} ({returnMoves.length})</h2>
          <p className="mt-1 text-xs font-bold text-[#14213D]/60">
            {week && week.sundayYmd < "2026-12-01"
              ? "مرتجعات هذه الفترة، وتنقص من الرصيد. المرتجع المستلم في شهر لاحق يُخصم من يوم خروج الأوردر في شيت سيد."
              : "تُسجَّل تلقائياً عند استلام الصيانة، وتنقص من الرصيد. إذا استُلم المرتجع في شهر آخر، يُخصم من يوم خروج الأوردر في شيت سيد."}{" "}
            <Link href="/cs/maintenance" className="underline">فتح الصيانة</Link>
          </p>
          <ul className="mt-4 max-h-96 space-y-1 overflow-y-auto text-xs font-bold text-[#14213D]">
            {returnMoves.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#F5F5F0] px-2 py-1">
                <span>
                  {egp(row.amount)} ج.م
                  {row.wooOrderNumber ? (
                    row.confirmationId ? (
                      <> · <Link href={`/cs/orders/${row.confirmationId}`} className="underline">#{row.wooOrderNumber}</Link></>
                    ) : (
                      ` · #${row.wooOrderNumber}`
                    )
                  ) : null}
                  {row.note ? ` · ${row.note}` : ""}
                  {row.receiptDay ? (
                    <> · استلمته الصيانة يوم <bdi dir="ltr">{row.receiptDay}</bdi></>
                  ) : null}
                </span>
                {canDelete && !row.automatic ? (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label="حذف المرتجع"
                    onClick={() => void removeMove("return", row.id, row.amount)}
                    className="h-6 w-6 shrink-0 rounded-md bg-white text-sm font-extrabold leading-none text-red-700 ring-1 ring-red-200 disabled:opacity-60"
                  >
                    ×
                  </button>
                ) : null}
              </li>
            ))}
            {!returnMoves.length ? <li className="text-[#14213D]/50">مفيش مرتجعات مسجّلة.</li> : null}
          </ul>
        </section>
      </div>

      {week ? (
        <section className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
          <h2 className="text-sm font-extrabold text-[#14213D]">
            إلغاءات سيد {cancellations ? `(${cancellations.length})` : ""}
          </h2>
          <p className="mt-1 text-xs font-bold text-[#14213D]/60">
            للعرض فقط — الإلغاء لا ينقص من الرصيد حتى تستلم الصيانة الأوردر.
          </p>
          {cancellations ? (
            <>
              <div className="mt-3 grid gap-2 text-xs font-bold text-[#14213D] sm:grid-cols-3">
                <p className="rounded-lg bg-[#F5F5F0] p-2">
                  إجمالي الإلغاءات: {cancellations.length} · {egp(cancellations.reduce((sum, row) => sum + row.amount, 0))} ج.م
                </p>
                <p className="rounded-lg bg-[#F5F5F0] p-2">
                  استلمتها الصيانة بالكامل: {cancellations.filter((row) => row.received).length}
                </p>
                <p className="rounded-lg bg-[#F5F5F0] p-2">
                  لم يكتمل استلامها: {cancellations.filter((row) => !row.received).length} ·{" "}
                  {egp(cancellations.filter((row) => !row.received).reduce((sum, row) => sum + row.amount, 0))} ج.م
                </p>
              </div>
              {cancellations.length ? (
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs font-extrabold text-[#14213D]">عرض تفاصيل الإلغاءات</summary>
                  <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto text-xs font-bold text-[#14213D]">
                    {cancellations.map((row) => (
                      <li key={row.confirmationId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F5F5F0] px-2 py-1">
                        <span>
                          <Link href={`/cs/orders/${row.confirmationId}`} className="underline">#{row.wooOrderNumber}</Link>
                          {" · "}{row.day}{" · "}{egp(row.amount)} ج.م
                        </span>
                        <span>{row.received ? "استلمته الصيانة" : "لم يكتمل استلام الصيانة"}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </>
          ) : (
            <p className="mt-2 text-xs font-bold text-red-700">تعذر تحميل إلغاءات سيد.</p>
          )}
        </section>
      ) : null}

      <section className="overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
        <div className="border-b border-[#14213D]/10 px-4 py-3">
          <h2 className="text-sm font-extrabold text-[#14213D]">بضاعة مصدَّرة من شيت سيد ({issues.length})</h2>
          <p className="mt-1 text-xs font-bold text-[#14213D]/60">
            متبقي التحصيل = الصادر − الديبوزت/فوري − الخصم المعتمد (نفس أرقام الدفتر؛ العرض مفصول للتوضيح).
          </p>
        </div>
        <table className="min-w-full text-sm">
          <thead className="bg-[#F5F5F0] text-xs font-extrabold text-[#14213D]">
            <tr>
              <th className="px-3 py-2 text-right">يوم الشيت</th>
              <th className="px-3 py-2 text-right">أوردر</th>
              <th className="px-3 py-2 text-right">صادر</th>
              <th className="px-3 py-2 text-right">ديبوزت</th>
              <th className="px-3 py-2 text-right">خصم معتمد</th>
              <th className="px-3 py-2 text-right">صافي</th>
              <th className="px-3 py-2 text-right">نوع الشحن</th>
              <th className="px-3 py-2 text-right">مرتجع مربوط</th>
              <th className="px-3 py-2 text-right">متبقي</th>
            </tr>
          </thead>
          <tbody>
            {issues.map((row) => (
              <tr key={row.id} className="border-t border-[#14213D]/5 font-bold text-[#14213D]">
                <td className="px-3 py-2 tabular-nums">{row.sheetDay || "—"}</td>
                <td className="px-3 py-2">
                  {row.confirmationId ? (
                    <Link href={`/cs/orders/${row.confirmationId}`} className="underline">
                      #{row.wooOrderNumber}
                    </Link>
                  ) : (
                    `#${row.wooOrderNumber || "—"}`
                  )}
                </td>
                <td className="px-3 py-2 tabular-nums">{egp(row.amount)}</td>
                <td className="px-3 py-2 tabular-nums">{egp(row.cashDepositAmount ?? 0)}</td>
                <td className="px-3 py-2 tabular-nums">{egp(row.approvedDiscountAmount ?? 0)}</td>
                <td className="px-3 py-2 tabular-nums">{egp(row.netAmount)}</td>
                <td className="px-3 py-2">
                  {row.shippingFee && row.shippingFee > 0
                    ? row.shippingCount && row.shippingCount > 1
                      ? `75 × ${row.shippingCount} = ${row.shippingFee} ج`
                      : `${row.shippingLabel || "شحن عادي"} — ${row.shippingFee} ج`
                    : row.shippingLabel || "شحن عادي"}
                </td>
                <td className="px-3 py-2 tabular-nums">{egp(row.returnedAmount)}</td>
                <td className="px-3 py-2 tabular-nums">{egp(row.openAmount)}</td>
              </tr>
            ))}
            {!issues.length ? (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-[#14213D]/50">
                  مفيش بضاعة مصدَّرة في الأسبوع — جرّب مزامنة الشيت.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </div>
  );
}
