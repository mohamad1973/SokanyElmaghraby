"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";

import { cairoTodayYmd, formatCairoOrderDateTime } from "@/lib/cs/order-window";

type ReportRow = {
  ticketId: number;
  productName: string;
  customerName: string;
  customerPhone: string;
  toPhone: string;
  toMethod: string;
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
  returnNumber: string;
  customerCode: string;
  orderValue: number;
  savedAt: string | null;
};

const DATE_CONTROL =
  "h-9 min-w-[11rem] rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311]";

const SELECT_CONTROL =
  "h-9 rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311]";

const FIELD =
  "h-8 w-full rounded-lg border border-[#E5E5E5] bg-white px-2 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311]";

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

function escapeHtml(value: string) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function printOpenedWindow(win: Window) {
  const run = () => {
    win.focus();
    win.print();
  };
  if (win.document.readyState === "complete") {
    win.requestAnimationFrame(() => {
      win.setTimeout(run, 0);
    });
    return;
  }
  win.addEventListener("load", run, { once: true });
}

function printCashPayoutDay(day: string, rows: ReportRow[]) {
  const win = window.open("", "_blank");
  if (!win) return false;
  const blocks = rows
    .map((row) => {
      const lines: string[] = [];
      lines.push(`<strong>تكت #${row.ticketId}</strong>${row.wooOrderNumber ? ` · أوردر #${escapeHtml(row.wooOrderNumber)}` : ""}`);
      if (row.orderValue > 0) lines.push(`قيمة الأوردر: ${row.orderValue} ج.م`);
      lines.push(`العميل: ${escapeHtml(row.customerName || "—")}`);
      lines.push(
        `قيمة المرتد: ${row.net || row.amount || 0} ج.م${
          row.shippingDeduct ? ` (مرتد ${row.amount} − شحن ${row.shippingDeduct})` : ""
        }`,
      );
      lines.push(
        `التحويل: <span dir="ltr">${escapeHtml(row.toPhone || "—")}</span> · ${escapeHtml(row.toMethodLabel || "—")}${
          row.instapayName ? ` · ${escapeHtml(row.instapayName)}` : ""
        }`,
      );
      if (row.returnNumber) lines.push(`رقم المرتد: ${escapeHtml(row.returnNumber)}`);
      if (row.customerCode) lines.push(`كود العميل: ${escapeHtml(row.customerCode)}`);
      lines.push(`الحالة: ${escapeHtml(row.statusLabel || row.status)}`);
      if (row.status === "paid") {
        lines.push(`<span class="paid-badge">استرد المبلغ</span>`);
      }
      return `<div class="block">${lines.map((line) => `<div>${line}</div>`).join("")}</div>`;
    })
    .join("");
  win.document.write(`<!doctype html><html dir="rtl"><head><title>مدفوعات للعملاء ${escapeHtml(day)}</title>
    <style>
      @page{size:A5 portrait;margin:6mm}
      *{box-sizing:border-box}
      body{font-family:Tahoma,Arial,sans-serif;padding:4mm;color:#111;margin:0}
      h1{font-size:14px;text-align:center;margin:0 0 4px}
      .meta{text-align:center;font-size:10px;margin:0 0 8px}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;align-items:stretch}
      .block{border:1px solid #333;padding:6px;margin:0;page-break-inside:avoid;break-inside:avoid;font-size:11px;line-height:1.35;min-width:0}
      .paid-badge{display:inline-block;margin-top:3px;padding:1px 6px;border-radius:999px;background:#556B2F;color:#fff;font-weight:700;font-size:10px}
    </style></head><body>
    <h1>مدفوعات للعملاء — حسابات الشركة</h1>
    <p class="meta">يوم ${escapeHtml(day)} · عدد: ${rows.length} (مدفوع + بانتظار)</p>
    ${blocks ? `<div class="grid">${blocks}</div>` : `<p class="meta">مفيش صفوف للطباعة.</p>`}
    </body></html>`);
  win.document.close();
  printOpenedWindow(win);
  return true;
}

export function CashPayoutReportClient() {
  const [dateFrom, setDateFrom] = useState(cairoTodayYmd());
  const [dateTo, setDateTo] = useState(cairoTodayYmd());
  const [printDay, setPrintDay] = useState(cairoTodayYmd());
  const [status, setStatus] = useState<"pending" | "paid" | "all">("all");
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [count, setCount] = useState(0);
  const [loadedFrom, setLoadedFrom] = useState("");
  const [loadedTo, setLoadedTo] = useState("");
  const [loadedStatus, setLoadedStatus] = useState<"pending" | "paid" | "all">("all");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [draftCodes, setDraftCodes] = useState<Record<number, { returnNumber: string; customerCode: string }>>({});
  const codeTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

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
      const nextFrom = data.from || from;
      const nextTo = data.to || to;
      const nextStatus = data.status || st;
      setDateFrom(nextFrom);
      setDateTo(nextTo);
      setStatus(nextStatus);
      setLoadedFrom(nextFrom);
      setLoadedTo(nextTo);
      setLoadedStatus(nextStatus);
      if (nextFrom && nextFrom === nextTo) setPrintDay(nextFrom);
      const nextRows = data.rows || [];
      setRows(nextRows);
      setCount(typeof data.count === "number" ? data.count : nextRows.length);
      setDraftCodes(
        Object.fromEntries(
          nextRows.map((row) => [
            row.ticketId,
            { returnNumber: row.returnNumber || "", customerCode: row.customerCode || "" },
          ]),
        ),
      );
    } catch {
      setMessage("تعذر التحميل.");
      setRows([]);
      setCount(0);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load(cairoTodayYmd(), cairoTodayYmd(), "all");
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

  async function persistCodes(ticketId: number, next: { returnNumber: string; customerCode: string }) {
    try {
      const res = await fetch("/api/cs/cash-payout-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save-codes",
          ticketId,
          returnNumber: next.returnNumber,
          customerCode: next.customerCode,
        }),
      });
      const data = (await res.json()) as {
        message?: string;
        returnNumber?: string;
        customerCode?: string;
      };
      if (!res.ok) {
        setMessage(data.message || "تعذر حفظ رقم المرتد/كود العميل.");
        return;
      }
      setRows((prev) =>
        prev.map((row) =>
          row.ticketId === ticketId
            ? {
                ...row,
                returnNumber: data.returnNumber || "",
                customerCode: data.customerCode || "",
              }
            : row,
        ),
      );
    } catch {
      setMessage("تعذر حفظ رقم المرتد/كود العميل.");
    }
  }

  function scheduleCodes(ticketId: number, next: { returnNumber: string; customerCode: string }) {
    setDraftCodes((prev) => ({ ...prev, [ticketId]: next }));
    if (codeTimers.current[ticketId]) clearTimeout(codeTimers.current[ticketId]);
    codeTimers.current[ticketId] = setTimeout(() => {
      void persistCodes(ticketId, next);
    }, 600);
  }

  function openPrintDay(day: string, nextRows: ReportRow[]) {
    if (!nextRows.length) {
      setMessage(
        rows.length
          ? "اليوم المطلوب مالوش صفوف. الجدول الحالي لأيام أو حالة تانية."
          : "مفيش صفوف للطباعة في اليوم ده.",
      );
      return;
    }
    if (!printCashPayoutDay(day, nextRows)) {
      setMessage("المتصفح منع نافذة الطباعة.");
    }
  }

  async function runPrintDay() {
    setMessage("");
    if (loading) {
      setMessage("استنى لحد ما الجدول يخلص تحميل.");
      return;
    }
    const day = printDay || cairoTodayYmd();
    const canPrintVisible =
      loadedFrom === day && loadedTo === day && loadedStatus === "all" && status === "all";
    if (canPrintVisible) {
      openPrintDay(day, rows);
      return;
    }
    try {
      const qs = new URLSearchParams({ from: day, to: day, status: "all" });
      const res = await fetch(`/api/cs/cash-payout-report?${qs}`, { cache: "no-store" });
      const data = (await res.json()) as { message?: string; rows?: ReportRow[] };
      if (!res.ok) {
        setMessage(data.message || "تعذر تحميل يوم الطباعة.");
        return;
      }
      openPrintDay(day, data.rows || []);
    } catch {
      setMessage("تعذر تحميل يوم الطباعة.");
    }
  }

  return (
    <div className="space-y-4" dir="rtl">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14213D]">مدفوعات للعملاء</h1>
        <p className="text-sm font-bold text-[#14213D]/70">
          مرتد نقدي من حساباتنا — المحاسبة تعلّم مدفوع بعد التحويل الفعلي. المدفوع يفضل ظاهر بشارة «استرد المبلغ». رقم المرتد وكود العميل يتحفظوا تلقائي.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10">
        <div className={`${DATE_CONTROL} cs-date-field flex cursor-pointer items-center gap-1.5`} onClick={openDateField}>
          <span className="pointer-events-none shrink-0 text-[#14213D]/60">من</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              const next = e.target.value;
              setDateFrom(next);
              if (next && next === dateTo) setPrintDay(next);
            }}
            className="h-full min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-[#14213D] outline-none"
          />
        </div>
        <div className={`${DATE_CONTROL} cs-date-field flex cursor-pointer items-center gap-1.5`} onClick={openDateField}>
          <span className="pointer-events-none shrink-0 text-[#14213D]/60">إلى</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              const next = e.target.value;
              setDateTo(next);
              if (next && dateFrom === next) setPrintDay(next);
            }}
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
        <div className={`${DATE_CONTROL} cs-date-field flex cursor-pointer items-center gap-1.5`} onClick={openDateField}>
          <span className="pointer-events-none shrink-0 text-[#14213D]/60">يوم طباعة</span>
          <input
            type="date"
            value={printDay}
            onChange={(e) => setPrintDay(e.target.value)}
            className="h-full min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-[#14213D] outline-none"
          />
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void runPrintDay()}
          className="h-9 rounded-lg bg-[#FCA311] px-3 text-xs font-extrabold text-black disabled:opacity-60"
        >
          طباعة اليوم
        </button>
      </div>

      {message ? <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800">{message}</p> : null}

      <div className="overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
        <table className="min-w-[1300px] w-full border-collapse text-right text-sm">
          <thead className="bg-[#F5F5F0] text-xs font-extrabold text-[#14213D]">
            <tr>
              <th className="border border-black/10 px-2 py-2">تكت</th>
              <th className="border border-black/10 px-2 py-2">العميل</th>
              <th className="border border-black/10 px-2 py-2">قيمة الأوردر</th>
              <th className="border border-black/10 px-2 py-2">موبايل التحويل</th>
              <th className="border border-black/10 px-2 py-2">طريقة</th>
              <th className="border border-black/10 px-2 py-2">صافي</th>
              <th className="border border-black/10 px-2 py-2">رقم المرتد</th>
              <th className="border border-black/10 px-2 py-2">كود العميل</th>
              <th className="border border-black/10 px-2 py-2">الحالة</th>
              <th className="border border-black/10 px-2 py-2">آخر حفظ</th>
              <th className="border border-black/10 px-2 py-2">إجراء</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((row) => {
                const draft = draftCodes[row.ticketId] || {
                  returnNumber: row.returnNumber || "",
                  customerCode: row.customerCode || "",
                };
                return (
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
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.orderValue || "—"}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold" dir="ltr">
                      {row.toPhone || "—"}
                    </td>
                    <td className="border border-black/10 px-2 py-2 font-bold">
                      {row.toMethodLabel || "—"}
                      {row.instapayName ? (
                        <div className="text-[11px] text-[#14213D]/65">{row.instapayName}</div>
                      ) : null}
                    </td>
                    <td className="border border-black/10 px-2 py-2 font-extrabold text-emerald-800">{row.net}</td>
                    <td className="border border-black/10 px-2 py-2">
                      <input
                        className={FIELD}
                        dir="ltr"
                        value={draft.returnNumber}
                        onChange={(e) =>
                          scheduleCodes(row.ticketId, {
                            returnNumber: e.target.value,
                            customerCode: draft.customerCode,
                          })
                        }
                        onBlur={() => {
                          if (codeTimers.current[row.ticketId]) clearTimeout(codeTimers.current[row.ticketId]);
                          void persistCodes(row.ticketId, draft);
                        }}
                      />
                    </td>
                    <td className="border border-black/10 px-2 py-2">
                      <input
                        className={FIELD}
                        dir="ltr"
                        value={draft.customerCode}
                        onChange={(e) =>
                          scheduleCodes(row.ticketId, {
                            returnNumber: draft.returnNumber,
                            customerCode: e.target.value,
                          })
                        }
                        onBlur={() => {
                          if (codeTimers.current[row.ticketId]) clearTimeout(codeTimers.current[row.ticketId]);
                          void persistCodes(row.ticketId, draft);
                        }}
                      />
                    </td>
                    <td className="border border-black/10 px-2 py-2 font-bold">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{row.statusLabel}</span>
                        {row.status === "paid" ? (
                          <span className="inline-flex rounded-full bg-[#556B2F] px-2 py-0.5 text-[10px] font-extrabold text-white">
                            استرد المبلغ
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="border border-black/10 px-2 py-2 text-xs font-bold">
                      {row.savedAt ? formatCairoOrderDateTime(row.savedAt).absolute : "—"}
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
                      ) : row.status === "paid" ? (
                        <span className="inline-flex rounded-full bg-[#556B2F] px-2.5 py-1 text-[11px] font-extrabold text-white">
                          استرد المبلغ
                        </span>
                      ) : (
                        <span className="text-xs font-bold text-emerald-800">مدفوع</span>
                      )}
                    </td>
                  </tr>
                );
              })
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
