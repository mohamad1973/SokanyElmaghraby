"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type MouseEvent } from "react";

import { cairoTodayYmd, formatCairoOrderDateTime } from "@/lib/cs/order-window";

import { escapeReportHtml, openReportPdfWindow } from "./report-print";

type ReportRow = {
  id: number;
  createdAt: string | null;
  createdDay: string;
  customerName: string;
  customerPhone: string;
  centerName: string;
  productName: string;
  productCode: string;
  defectsLabel: string;
  defectOther: string;
  complaintNote: string;
  customerRequestLabel: string;
  staffProposal: string;
  status: string;
  statusLabel: string;
  priority: boolean;
  wooOrderNumber: string;
  purchaseSourceLabel: string;
  confirmationId: number | null;
};

type ProductOption = {
  productName: string;
  productCode: string;
  count: number;
};

const DATE_CONTROL =
  "h-9 min-w-[11rem] rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311]";

const SELECT_CONTROL =
  "h-9 rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311]";

const SEARCH_CONTROL =
  "h-9 min-w-[14rem] flex-1 rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311]";

const STATUS_OPTIONS = [
  { id: "all", label: "كل الحالات" },
  { id: "intake", label: "استقبال جديد" },
  { id: "quoted", label: "عرض فني" },
  { id: "received", label: "مستلم للإصلاح" },
  { id: "declined", label: "رفض الإصلاح" },
  { id: "return_pending", label: "استرجاع بانتظار الموافقة" },
  { id: "exchange_pending", label: "استبدال بانتظار الموافقة" },
  { id: "return_approved", label: "استرجاع مقبول" },
  { id: "exchange_approved", label: "استبدال مقبول" },
  { id: "request_rejected", label: "طلب مرفوض" },
];

function openDateField(event: MouseEvent<HTMLElement>) {
  const input = event.currentTarget.querySelector("input[type='date']");
  if (!(input instanceof HTMLInputElement)) return;
  input.focus();
  try {
    input.showPicker();
  } catch {
    // ignore
  }
}

function productKey(name: string, code: string) {
  return `${name}\t${code}`;
}

function parseProductKey(value: string) {
  if (!value) return { productName: "", productCode: "" };
  const [productName, productCode = ""] = value.split("\t");
  return { productName, productCode };
}

function rowDefects(row: ReportRow) {
  return [row.defectsLabel !== "—" ? row.defectsLabel : "", row.defectOther].filter(Boolean).join(" · ");
}

export function ScIntakeReportClient() {
  const [dateFrom, setDateFrom] = useState(cairoTodayYmd());
  const [dateTo, setDateTo] = useState(cairoTodayYmd());
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const [product, setProduct] = useState("");
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  const load = useCallback(
    async (
      from: string,
      to: string,
      nextStatus: string,
      nextQ: string,
      nextProduct: string,
      allDates: boolean,
    ) => {
      setLoading(true);
      setMessage("");
      const selected = parseProductKey(nextProduct);
      const qs = new URLSearchParams({ from, to, status: nextStatus });
      if (nextQ.trim()) qs.set("q", nextQ.trim());
      if (selected.productName) {
        qs.set("productName", selected.productName);
        qs.set("productCode", selected.productCode);
        if (allDates) qs.set("allDates", "1");
      }
      try {
        const res = await fetch(`/api/cs/sc-intake-report?${qs}`);
        const data = (await res.json()) as {
          message?: string;
          dateFrom?: string;
          dateTo?: string;
          status?: string;
          count?: number;
          rows?: ReportRow[];
          products?: ProductOption[];
        };
        if (!res.ok) {
          setMessage(data.message || "تعذر التحميل.");
          setRows([]);
          setCount(0);
          setLoading(false);
          return;
        }
        if (data.status) setStatus(data.status);
        if (data.products) setProducts(data.products);
        const nextRows = data.rows || [];
        setRows(nextRows);
        setCount(typeof data.count === "number" ? data.count : nextRows.length);
        if (allDates && selected.productName) {
          const days = nextRows.map((row) => row.createdDay).filter(Boolean).sort();
          if (days.length) {
            setDateFrom(days[0]);
            setDateTo(days[days.length - 1]);
          } else {
            if (data.dateFrom) setDateFrom(data.dateFrom);
            if (data.dateTo) setDateTo(data.dateTo);
          }
        } else {
          if (data.dateFrom) setDateFrom(data.dateFrom);
          if (data.dateTo) setDateTo(data.dateTo);
        }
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
      void load(cairoTodayYmd(), cairoTodayYmd(), "all", "", "", false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const selectedProduct = parseProductKey(product);

  return (
    <div className="space-y-4" dir="rtl">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14213D]">تقرير تكت استقبال</h1>
        <p className="mt-1 text-sm font-bold text-[#14213D]/70">
          اختار المنتج تظهر كل تكتاته. التاريخ والحالة والبحث يضيّقوا النتيجة بعد كده.
        </p>
      </div>

      <form
        className="flex flex-wrap items-end gap-2 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10 print:hidden"
        onSubmit={(event) => {
          event.preventDefault();
          void load(dateFrom, dateTo, status, query, product, false);
        }}
      >
        <label className="grid gap-1 text-[11px] font-extrabold text-[#14213D]" onClick={openDateField}>
          من
          <input
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            className={DATE_CONTROL}
          />
        </label>
        <label className="grid gap-1 text-[11px] font-extrabold text-[#14213D]" onClick={openDateField}>
          إلى
          <input
            type="date"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            className={DATE_CONTROL}
          />
        </label>
        <label className="grid gap-1 text-[11px] font-extrabold text-[#14213D]">
          الحالة
          <select value={status} onChange={(event) => setStatus(event.target.value)} className={SELECT_CONTROL}>
            {STATUS_OPTIONS.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-[16rem] flex-1 gap-1 text-[11px] font-extrabold text-[#14213D]">
          المنتج
          <select
            value={product}
            onChange={(event) => {
              const next = event.target.value;
              setProduct(next);
              void load(dateFrom, dateTo, status, query, next, Boolean(next));
            }}
            className={SELECT_CONTROL}
            aria-label="فلتر المنتج"
          >
            <option value="">كل المنتجات</option>
            {products.map((row) => (
              <option key={productKey(row.productName, row.productCode)} value={productKey(row.productName, row.productCode)}>
                {row.productCode ? `${row.productName} · ${row.productCode}` : row.productName} ({row.count})
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-[14rem] flex-1 gap-1 text-[11px] font-extrabold text-[#14213D]">
          بحث
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="اسم / موبايل / منتج / رقم تكت / أوردر"
            className={SEARCH_CONTROL}
          />
        </label>
        <button
          type="submit"
          className="h-9 rounded-lg bg-[#14213D] px-4 text-xs font-extrabold text-white disabled:opacity-60"
          disabled={loading}
        >
          {loading ? "جاري التحميل…" : "عرض"}
        </button>
        <button
          type="button"
          disabled={loading || !rows.length}
          onClick={() => window.print()}
          className="h-9 rounded-lg bg-[#14213D] px-4 text-xs font-extrabold text-white disabled:opacity-60"
        >
          طباعة
        </button>
        <button
          type="button"
          disabled={loading || !rows.length}
          onClick={() => {
            const body = rows
              .map((row) => {
                const when = formatCairoOrderDateTime(row.createdAt).absolute;
                return `<tr>
                  <td>#${row.id}${row.priority ? " !" : ""}</td>
                  <td>${escapeReportHtml(when)}</td>
                  <td>${escapeReportHtml(row.customerName)}</td>
                  <td dir="ltr">${escapeReportHtml(row.customerPhone)}</td>
                  <td>${escapeReportHtml(row.centerName)}</td>
                  <td>${escapeReportHtml(row.productName)}${
                    row.productCode ? `<div dir="ltr">${escapeReportHtml(row.productCode)}</div>` : ""
                  }</td>
                  <td>${escapeReportHtml(rowDefects(row) || "—")}</td>
                  <td>${escapeReportHtml(row.complaintNote || "—")}</td>
                  <td>${escapeReportHtml(row.customerRequestLabel)}</td>
                  <td>${escapeReportHtml(row.staffProposal)}</td>
                  <td>${escapeReportHtml(row.statusLabel)}</td>
                  <td>${escapeReportHtml(row.wooOrderNumber || (row.confirmationId ? String(row.confirmationId) : "—"))}</td>
                </tr>`;
              })
              .join("");
            const productLabel = selectedProduct.productName
              ? selectedProduct.productCode
                ? `${selectedProduct.productName} · ${selectedProduct.productCode}`
                : selectedProduct.productName
              : "كل المنتجات";
            openReportPdfWindow(
              "تقرير تكت استقبال",
              `<h1>تقرير تكت استقبال</h1>
               <p>من ${escapeReportHtml(dateFrom)} إلى ${escapeReportHtml(dateTo)} · ${escapeReportHtml(productLabel)} · العدد ${rows.length}</p>
               <table>
                 <thead><tr>
                   <th>تكت</th><th>التاريخ</th><th>العميل</th><th>موبايل</th><th>المركز</th><th>المنتج</th>
                   <th>العيوب</th><th>الشكوى</th><th>طلب العميل</th><th>اقتراح الاستقبال</th><th>الحالة</th><th>أوردر</th>
                 </tr></thead>
                 <tbody>${body}</tbody>
               </table>`,
            );
          }}
          className="h-9 rounded-lg bg-[#FCA311] px-4 text-xs font-extrabold text-[#14213D] disabled:opacity-60"
        >
          تصدير PDF
        </button>
      </form>

      {message ? <p className="text-sm font-extrabold text-red-700 print:hidden">{message}</p> : null}
      <p className="text-xs font-bold text-[#14213D]/70 print:hidden">عدد التكتات: {count}</p>

      <div className="print-target overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
        <table className="min-w-full text-right text-xs">
          <thead className="bg-[#14213D] text-white">
            <tr>
              <th className="px-2 py-2 font-extrabold">تكت</th>
              <th className="px-2 py-2 font-extrabold">التاريخ</th>
              <th className="px-2 py-2 font-extrabold">العميل</th>
              <th className="px-2 py-2 font-extrabold">موبايل</th>
              <th className="px-2 py-2 font-extrabold">المركز</th>
              <th className="px-2 py-2 font-extrabold">المنتج</th>
              <th className="px-2 py-2 font-extrabold">العيوب</th>
              <th className="px-2 py-2 font-extrabold">الشكوى</th>
              <th className="px-2 py-2 font-extrabold">طلب العميل</th>
              <th className="px-2 py-2 font-extrabold">اقتراح الاستقبال</th>
              <th className="px-2 py-2 font-extrabold">الحالة</th>
              <th className="px-2 py-2 font-extrabold">أوردر</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !loading ? (
              <tr>
                <td colSpan={12} className="px-3 py-6 text-center font-bold text-[#14213D]/60">
                  مفيش تكتات في الفترة دي.
                </td>
              </tr>
            ) : null}
            {rows.map((row) => {
              const when = formatCairoOrderDateTime(row.createdAt);
              const defects = rowDefects(row);
              return (
                <tr key={row.id} className="border-t border-[#14213D]/10 odd:bg-[#F8F4EA]/40">
                  <td className="px-2 py-2 font-extrabold">
                    <Link href={`/cs/centers/desk?ticket=${row.id}`} className="underline">
                      #{row.id}
                      {row.priority ? <span className="mr-1 text-red-600">!</span> : null}
                    </Link>
                  </td>
                  <td className="px-2 py-2 font-bold whitespace-nowrap">{when.absolute}</td>
                  <td className="px-2 py-2 font-bold">{row.customerName}</td>
                  <td className="px-2 py-2 font-bold" dir="ltr">
                    {row.customerPhone}
                  </td>
                  <td className="px-2 py-2 font-bold">{row.centerName}</td>
                  <td className="px-2 py-2 font-bold">
                    <span className="block">{row.productName}</span>
                    {row.productCode ? (
                      <span className="block text-[10px] text-[#14213D]/55" dir="ltr">
                        {row.productCode}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-2 py-2 font-bold max-w-[12rem]">{defects || "—"}</td>
                  <td className="px-2 py-2 font-bold max-w-[14rem]">{row.complaintNote || "—"}</td>
                  <td className="px-2 py-2 font-bold">{row.customerRequestLabel}</td>
                  <td className="px-2 py-2 font-bold max-w-[12rem]">{row.staffProposal}</td>
                  <td className="px-2 py-2 font-bold whitespace-nowrap">{row.statusLabel}</td>
                  <td className="px-2 py-2 font-bold">
                    {row.confirmationId ? (
                      <Link href={`/cs/orders/${row.confirmationId}`} className="underline">
                        {row.wooOrderNumber || row.confirmationId}
                      </Link>
                    ) : row.wooOrderNumber ? (
                      row.wooOrderNumber
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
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
