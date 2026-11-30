"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type MouseEvent } from "react";

import { cairoTodayYmd, formatCairoOrderDateTime } from "@/lib/cs/order-window";

type ReportRow = {
  ticketId: number;
  productName: string;
  customerName: string;
  customerPhone: string;
  toPhone: string;
  toMethodLabel: string;
  instapayName: string;
  amount: number;
  shippingDeduct: number;
  net: number;
  status: string;
  statusLabel: string;
  note: string;
  wooOrderNumber: string;
  centerName: string;
  requestedAt: string | null;
  paidAt: string | null;
  paidByName: string;
};

const DATE_CONTROL =
  "h-9 min-w-[11rem] rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311]";

const SELECT_CONTROL =
  "h-9 rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311]";

function openDateField(event: MouseEvent<HTMLDivElement>) {
  const input = event.currentTarget.querySelector("input[type='date']");
  if (!(input instanceof HTMLInputElement)) return;
  input.focus();
  try {
    input.showPicker();
  } catch {
    // ignore
  }
}

export function CashPayoutReportClient() {
  const [dateFrom, setDateFrom] = useState(cairoTodayYmd());
  const [dateTo, setDateTo] = useState(cairoTodayYmd());
  const [status, setStatus] = useState<"pending" | "paid" | "all">("pending");
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  const load = useCallback(async (from: string, to: string, st: "pending" | "paid" | "all") => {
    setLoading(true);
    setMessage("");
    const qs = new URLSearchParams({ from, to, status: st });
    try {
      const res = await fetch(`/api/cs/cash-payout-report?${qs}`);
      const data = (await res.json()) as {
        message?: string;
        from?: string;
        to?: string;
        status?: "pending" | "paid" | "all";
        count?: number;
        rows?: ReportRow[];
      };
      if (!res.ok) {
        setMessage(data.message || "تعذر التحميل.");
        setRows([]);
        setCount(0);
        setLoading(false);
        return;
      }
      if (data.from) setDateFrom(data.from);
      if (data.to) setDateTo(data.to);
      if (data.status) setStatus(data.status);
      setRows(data.rows || []);
      setCount(typeof data.count === "number" ? data.count : (data.rows || []).length);
    } catch {
      setMessage("تعذر التحميل.");
      setRows([]);
      setCount(0);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load(cairoTodayYmd(), cairoTodayYmd(), "pending");
  }, [load]);

  async function markPaid(ticketId: number) {
    setBusyId(ticketId);
    setMessage("");
    try {
      const res = await fetch("/api/cs/cash-payout-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark-paid", ticketId }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setMessage(data.message || "تعذر تعليم المدفوع.");
        setBusyId(null);
        return;
      }
      setMessage("اتعلّم مدفوع.");
      await load(dateFrom, dateTo, status);
    } catch {
      setMessage("تعذر تعليم المدفوع.");
    }
    setBusyId(null);
  }

  return (
    <div className="space-y-4" dir="rtl">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14213D]">مطلوب ندفعلهم</h1>
        <p className="text-sm font-bold text-[#14213D]/70">
          مرتد نقدي من حساباتنا — المحاسبة تعلّم مدفوع بعد التحويل الفعلي.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10">
        <div className={`${DATE_CONTROL} cs-date-field flex cursor-pointer items-center gap-1.5`} onClick={openDateField}>
          <span className="pointer-events-none shrink-0 text-[#14213D]/60">من</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="h-full min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-[#14213D] outline-none"
          />
        </div>
        <div className={`${DATE_CONTROL} cs-date-field flex cursor-pointer items-center gap-1.5`} onClick={openDateField}>
          <span className="pointer-events-none shrink-0 text-[#14213D]/60">إلى</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="h-full min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-[#14213D] outline-none"
          />
        </div>
        <select
          className={SELECT_CONTROL}
          value={status}
          onChange={(e) => setStatus(e.target.value as "pending" | "paid" | "all")}
        >
          <option value="pending">مطلوب الدفع</option>
          <option value="paid">مدفوع</option>
          <option value="all">الكل</option>
        </select>
        <button
          type="button"
          disabled={loading}
          onClick={() => void load(dateFrom, dateTo, status)}
          className="h-9 rounded-lg bg-[#14213D] px-3 text-xs font-extrabold text-white disabled:opacity-60"
        >
          {loading ? "جاري التحميل…" : "عرض"}
        </button>
        <span className="text-xs font-extrabold text-[#14213D]">عدد: {count}</span>
      </div>

      {message ? <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800">{message}</p> : null}

      <div className="overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
        <table className="min-w-[1100px] w-full border-collapse text-right text-sm">
          <thead className="bg-[#F5F5F0] text-xs font-extrabold text-[#14213D]">
            <tr>
              <th className="border border-black/10 px-2 py-2">تكت</th>
              <th className="border border-black/10 px-2 py-2">العميل</th>
              <th className="border border-black/10 px-2 py-2">موبايل التحويل</th>
              <th className="border border-black/10 px-2 py-2">طريقة</th>
              <th className="border border-black/10 px-2 py-2">الحساب</th>
              <th className="border border-black/10 px-2 py-2">مبلغ</th>
              <th className="border border-black/10 px-2 py-2">خصم شحن</th>
              <th className="border border-black/10 px-2 py-2">صافي</th>
              <th className="border border-black/10 px-2 py-2">الحالة</th>
              <th className="border border-black/10 px-2 py-2">طلب</th>
              <th className="border border-black/10 px-2 py-2">إجراء</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((row) => (
                <tr key={row.ticketId} className="border-t border-black/5">
                  <td className="border border-black/10 px-2 py-2 font-extrabold">
                    <Link href={`/cs/centers/desk?ticket=${row.ticketId}`} className="text-[#0D9488] underline">
                      #{row.ticketId}
                    </Link>
                    <div className="text-[11px] font-bold text-[#14213D]/65">{row.productName}</div>
                    {row.wooOrderNumber ? (
                      <div className="text-[11px] font-bold text-[#14213D]/65">أوردر #{row.wooOrderNumber}</div>
                    ) : null}
                  </td>
                  <td className="border border-black/10 px-2 py-2 font-bold">
                    {row.customerName}
                    <div className="text-[11px]" dir="ltr">
                      {row.customerPhone}
                    </div>
                  </td>
                  <td className="border border-black/10 px-2 py-2 font-bold" dir="ltr">
                    {row.toPhone || "—"}
                  </td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{row.toMethodLabel || "—"}</td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{row.instapayName || "—"}</td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{row.amount}</td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{row.shippingDeduct || "—"}</td>
                  <td className="border border-black/10 px-2 py-2 font-extrabold text-emerald-800">{row.net}</td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{row.statusLabel}</td>
                  <td className="border border-black/10 px-2 py-2 text-xs font-bold">
                    {row.requestedAt ? formatCairoOrderDateTime(row.requestedAt).absolute : "—"}
                    {row.paidAt ? (
                      <div className="text-[#14213D]/65">
                        دُفع {formatCairoOrderDateTime(row.paidAt).absolute}
                        {row.paidByName ? ` · ${row.paidByName}` : ""}
                      </div>
                    ) : null}
                  </td>
                  <td className="border border-black/10 px-2 py-2">
                    {row.status === "pending" ? (
                      <button
                        type="button"
                        disabled={busyId === row.ticketId}
                        onClick={() => void markPaid(row.ticketId)}
                        className="rounded-full bg-[#FCA311] px-3 py-1 text-xs font-extrabold text-black disabled:opacity-60"
                      >
                        {busyId === row.ticketId ? "…" : "تم التحويل"}
                      </button>
                    ) : (
                      <span className="text-xs font-bold text-emerald-800">مدفوع</span>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={11} className="px-3 py-8 text-center text-sm font-bold text-[#14213D]/50">
                  {loading ? "جاري التحميل…" : "مفيش صفوف في المدى."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
