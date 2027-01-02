"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type MouseEvent } from "react";

import { cairoTodayYmd, formatCairoOrderDateTime } from "@/lib/cs/order-window";

import { escapeReportHtml, openReportPdfWindow } from "./report-print";

type ReportKind = "all" | "return" | "exchange";
type ReportSource = "desk" | "bosta";

type ReportRow = {
  confirmationId: number;
  wooOrderNumber: string;
  parentWooOrderNumber: string;
  parentConfirmationId: number | null;
  customerName: string;
  phone: string;
  kind: "return" | "exchange";
  kindLabel: string;
  shippingLabel: string;
  sourceLabel: string;
  productNames: string;
  productSkus: string;
  trackingNumber: string;
  trackStage: string;
  trackStageLabel: string;
  createdAt: string | null;
  createdDay: string;
  amount: number | null;
  cashRefundStatus: string;
  cashRefundStatusLabel: string;
  cashRefundNet: number | null;
  ticketId: number | null;
};

const DATE_CONTROL =
  "h-9 min-w-[11rem] rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311]";

const SELECT_CONTROL =
  "h-9 rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311]";

const SEARCH_CONTROL =
  "h-9 min-w-[14rem] flex-1 rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311]";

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

function rowKey(row: ReportRow) {
  if (row.confirmationId > 0) return `c-${row.confirmationId}`;
  return `t-${row.trackingNumber || row.wooOrderNumber}-${row.kind}`;
}

export function CustomerReturnsReportClient() {
  const [dateFrom, setDateFrom] = useState(cairoTodayYmd());
  const [dateTo, setDateTo] = useState(cairoTodayYmd());
  const [kind, setKind] = useState<ReportKind>("all");
  const [source, setSource] = useState<ReportSource>("desk");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  const load = useCallback(
    async (from: string, to: string, nextKind: ReportKind, nextSource: ReportSource, nextQ: string) => {
      setLoading(true);
      setMessage("");
      const qs = new URLSearchParams({ from, to, kind: nextKind, source: nextSource });
      if (nextQ.trim()) qs.set("q", nextQ.trim());
      try {
        const res = await fetch(`/api/cs/customer-returns-report?${qs}`);
        const data = (await res.json()) as {
          message?: string;
          dateFrom?: string;
          dateTo?: string;
          kind?: ReportKind;
          source?: ReportSource;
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
        if (data.dateFrom) setDateFrom(data.dateFrom);
        if (data.dateTo) setDateTo(data.dateTo);
        if (data.kind === "return" || data.kind === "exchange" || data.kind === "all") setKind(data.kind);
        if (data.source === "desk" || data.source === "bosta") setSource(data.source);
        const nextRows = data.rows || [];
        setRows(nextRows);
        setCount(typeof data.count === "number" ? data.count : nextRows.length);
      } catch {
        setMessage("تعذر التحميل.");
        setRows([]);
        setCount(0);
      }
      setLoading(false);
    },
    [],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load(cairoTodayYmd(), cairoTodayYmd(), "all", "desk", "");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return (
    <div className="space-y-4" dir="rtl">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14213D]">استرجاع واستبدال العملاء</h1>
        <p className="text-sm font-bold text-[#14213D]/70">
          فلتر استرجاع/استبدال وبحث بالموديل. مصدر «منصة بوسطة مباشرة» يجيب من سيستم بوسطة مش من تكت الاستقبال.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10 print:hidden">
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
          value={kind}
          onChange={(e) => setKind(e.target.value as ReportKind)}
          className={SELECT_CONTROL}
          aria-label="النوع"
        >
          <option value="all">الكل</option>
          <option value="return">استرجاع</option>
          <option value="exchange">استبدال</option>
        </select>
        <select
          value={source}
          onChange={(e) => setSource(e.target.value as ReportSource)}
          className={SELECT_CONTROL}
          aria-label="المصدر"
        >
          <option value="desk">أوردرات الاستقبال</option>
          <option value="bosta">منصة بوسطة مباشرة</option>
        </select>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void load(dateFrom, dateTo, kind, source, query);
          }}
          placeholder="بحث: اسم/موديل/SKU/أوردر"
          className={SEARCH_CONTROL}
          aria-label="بحث الموديل"
        />
        <button
          type="button"
          disabled={loading}
          onClick={() => void load(dateFrom, dateTo, kind, source, query)}
          className="h-9 rounded-lg bg-[#14213D] px-3 text-xs font-extrabold text-white disabled:opacity-60"
        >
          {loading ? "جاري التحميل…" : "عرض"}
        </button>
        <button
          type="button"
          disabled={loading || !rows.length}
          onClick={() => window.print()}
          className="h-9 rounded-lg bg-[#14213D] px-3 text-xs font-extrabold text-white disabled:opacity-60"
        >
          طباعة
        </button>
        <button
          type="button"
          disabled={loading || !rows.length}
          onClick={() => {
            const body = rows
              .map((row) => {
                const cash =
                  row.cashRefundStatus && row.cashRefundStatus !== "none"
                    ? `${row.cashRefundStatusLabel || row.cashRefundStatus}${
                        row.cashRefundNet != null ? ` · ${row.cashRefundNet} ج.م` : ""
                      }`
                    : "—";
                return `<tr>
                  <td>#${escapeReportHtml(row.wooOrderNumber || "—")}${
                    row.parentWooOrderNumber ? `<div>أب #${escapeReportHtml(row.parentWooOrderNumber)}</div>` : ""
                  }</td>
                  <td>${escapeReportHtml(row.customerName)}${
                    row.phone ? `<div dir="ltr">${escapeReportHtml(row.phone)}</div>` : ""
                  }</td>
                  <td>${escapeReportHtml(row.productNames || "—")}${
                    row.productSkus ? `<div dir="ltr">${escapeReportHtml(row.productSkus)}</div>` : ""
                  }</td>
                  <td>${escapeReportHtml(row.kindLabel)}</td>
                  <td>${escapeReportHtml(row.sourceLabel)}</td>
                  <td>${escapeReportHtml(row.shippingLabel)}</td>
                  <td dir="ltr">${escapeReportHtml(row.trackingNumber || "—")}</td>
                  <td>${escapeReportHtml(row.trackStageLabel)}</td>
                  <td>${escapeReportHtml(row.createdAt ? formatCairoOrderDateTime(row.createdAt).absolute : "—")}</td>
                  <td>${row.amount != null ? `${row.amount} ج.م` : "—"}</td>
                  <td>${escapeReportHtml(cash)}</td>
                </tr>`;
              })
              .join("");
            openReportPdfWindow(
              "استرجاع واستبدال العملاء",
              `<h1>استرجاع واستبدال العملاء</h1>
               <p>من ${escapeReportHtml(dateFrom)} إلى ${escapeReportHtml(dateTo)} · العدد ${rows.length}</p>
               <table>
                 <thead><tr>
                   <th>الأب / الفرع</th><th>العميل</th><th>المنتج / الموديل</th><th>النوع</th>
                   <th>المصدر</th><th>الشركة</th><th>التتبع</th><th>حالة المسار</th>
                   <th>تاريخ الإنشاء</th><th>المبلغ</th><th>المرتد النقدي</th>
                 </tr></thead>
                 <tbody>${body}</tbody>
               </table>`,
            );
          }}
          className="h-9 rounded-lg bg-[#FCA311] px-3 text-xs font-extrabold text-[#14213D] disabled:opacity-60"
        >
          تصدير PDF
        </button>
        <span className="text-xs font-extrabold text-[#14213D]">عدد: {count}</span>
      </div>

      {message ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-800 print:hidden">{message}</p> : null}

      <div className="print-target overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
        <table className="min-w-[1400px] w-full border-collapse text-right text-sm">
          <thead className="bg-[#F5F5F0] text-xs font-extrabold text-[#14213D]">
            <tr>
              <th className="border border-black/10 px-2 py-2">الأب / الفرع</th>
              <th className="border border-black/10 px-2 py-2">العميل</th>
              <th className="border border-black/10 px-2 py-2">المنتج / الموديل</th>
              <th className="border border-black/10 px-2 py-2">النوع</th>
              <th className="border border-black/10 px-2 py-2">المصدر</th>
              <th className="border border-black/10 px-2 py-2">الشركة</th>
              <th className="border border-black/10 px-2 py-2">التتبع</th>
              <th className="border border-black/10 px-2 py-2">حالة المسار</th>
              <th className="border border-black/10 px-2 py-2">تاريخ الإنشاء</th>
              <th className="border border-black/10 px-2 py-2">المبلغ</th>
              <th className="border border-black/10 px-2 py-2">المرتد النقدي</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((row) => (
                <tr key={rowKey(row)} className="border-t border-black/5">
                  <td className="border border-black/10 px-2 py-2 font-extrabold">
                    {row.confirmationId > 0 ? (
                      <Link href={`/cs/orders/${row.confirmationId}`} className="text-[#0D9488] underline">
                        #{row.wooOrderNumber}
                      </Link>
                    ) : (
                      <span>#{row.wooOrderNumber || "—"}</span>
                    )}
                    {row.parentWooOrderNumber ? (
                      <div className="text-[11px] font-bold text-[#14213D]/65">
                        أب #{row.parentWooOrderNumber}
                        {row.parentConfirmationId ? (
                          <>
                            {" · "}
                            <Link
                              href={`/cs/orders/${row.parentConfirmationId}`}
                              className="text-[#0D9488] underline"
                            >
                              فتح
                            </Link>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </td>
                  <td className="border border-black/10 px-2 py-2 font-bold">
                    {row.customerName}
                    {row.phone ? (
                      <div className="text-[11px]" dir="ltr">
                        {row.phone}
                      </div>
                    ) : null}
                  </td>
                  <td className="border border-black/10 px-2 py-2 font-bold">
                    {row.productNames || "—"}
                    {row.productSkus ? (
                      <div className="text-[11px] font-bold text-[#14213D]/60" dir="ltr">
                        {row.productSkus}
                      </div>
                    ) : null}
                  </td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{row.kindLabel}</td>
                  <td className="border border-black/10 px-2 py-2 font-bold">
                    <span
                      className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                        source === "bosta" || row.sourceLabel?.includes("بوسطة")
                          ? "bg-[#0D9488]/15 text-[#0F766E]"
                          : "bg-[#14213D]/10 text-[#14213D]"
                      }`}
                    >
                      {row.sourceLabel || (source === "bosta" ? "منصة بوسطة مباشرة" : "أوردرات الاستقبال")}
                    </span>
                  </td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{row.shippingLabel}</td>
                  <td className="border border-black/10 px-2 py-2 font-bold" dir="ltr">
                    {row.trackingNumber || "—"}
                  </td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{row.trackStageLabel}</td>
                  <td className="border border-black/10 px-2 py-2 text-xs font-bold">
                    {row.createdAt ? formatCairoOrderDateTime(row.createdAt).absolute : "—"}
                  </td>
                  <td className="border border-black/10 px-2 py-2 font-bold">
                    {row.amount != null ? `${row.amount} ج.م` : "—"}
                  </td>
                  <td className="border border-black/10 px-2 py-2 font-bold">
                    {row.cashRefundStatus && row.cashRefundStatus !== "none" ? (
                      <>
                        {row.cashRefundStatusLabel || row.cashRefundStatus}
                        {row.cashRefundNet != null ? (
                          <div className="text-[11px] text-[#14213D]/65">{row.cashRefundNet} ج.م</div>
                        ) : null}
                        {row.ticketId ? (
                          <div>
                            <Link
                              href={`/cs/centers/desk?ticket=${row.ticketId}`}
                              className="text-[11px] text-[#0D9488] underline"
                            >
                              تكت #{row.ticketId}
                            </Link>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      "—"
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

      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          .print-target,
          .print-target * {
            visibility: visible !important;
          }
          .print-target {
            position: absolute;
            inset: 0;
            padding: 8mm;
            background: white;
            color: black;
          }
          @page {
            size: A4 landscape;
            margin: 8mm;
          }
        }
      `}</style>
    </div>
  );
}
