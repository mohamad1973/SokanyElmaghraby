"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type MouseEvent } from "react";

import { BostaPlaceSelect } from "@/components/cs/bosta-place-select";
import { cairoTodayYmd, formatCairoOrderDateTime } from "@/lib/cs/order-window";

type OutcomeFilter = "all" | "delivered" | "cancelled" | "refused" | "return" | "exchange";
type ValueBucket = "all" | "lt5000" | "5to10" | "gt10000";

type AnalyticsPayload = {
  message?: string;
  dateFrom?: string;
  dateTo?: string;
  truncated?: boolean;
  warning?: string;
  kpis?: { orderCount: number; totalValue: number; averageValue: number };
  byOutcome?: Array<{ outcome: string; label: string; count: number; value: number }>;
  byArea?: Array<{
    governorate: string;
    area: string;
    count: number;
    value: number;
    cancelled: number;
    refused: number;
    cancelRate: number;
    refuseRate: number;
  }>;
  byProduct?: Array<{ name: string; sku: string; quantity: number; value: number }>;
  sample?: Array<{
    confirmationId: number;
    wooOrderNumber: string;
    customerName: string;
    phone: string;
    governorate: string;
    area: string;
    outcomeLabel: string;
    amount: number;
    createdAt: string | null;
  }>;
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

function egp(value: number) {
  return `${Math.round(value * 100) / 100} ج.م`;
}

export function CustomerSalesAnalyticsClient() {
  const [dateFrom, setDateFrom] = useState(cairoTodayYmd());
  const [dateTo, setDateTo] = useState(cairoTodayYmd());
  const [outcome, setOutcome] = useState<OutcomeFilter>("all");
  const [valueBucket, setValueBucket] = useState<ValueBucket>("all");
  const [governorate, setGovernorate] = useState("");
  const [area, setArea] = useState("");
  const [cityId, setCityId] = useState("");
  const [districtId, setDistrictId] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [data, setData] = useState<AnalyticsPayload | null>(null);

  const load = useCallback(
    async (params: {
      from: string;
      to: string;
      outcome: OutcomeFilter;
      valueBucket: ValueBucket;
      governorate: string;
      area: string;
      cityId: string;
      districtId: string;
    }) => {
      setLoading(true);
      setMessage("");
      const qs = new URLSearchParams({
        from: params.from,
        to: params.to,
        outcome: params.outcome,
        valueBucket: params.valueBucket,
      });
      if (params.governorate) qs.set("governorate", params.governorate);
      if (params.area) qs.set("area", params.area);
      if (params.cityId) qs.set("cityId", params.cityId);
      if (params.districtId) qs.set("districtId", params.districtId);
      try {
        const res = await fetch(`/api/cs/customer-sales-analytics?${qs}`);
        const body = (await res.json()) as AnalyticsPayload;
        if (!res.ok) {
          setMessage(body.message || "تعذر التحميل.");
          setData(null);
          setLoading(false);
          return;
        }
        if (body.dateFrom) setDateFrom(body.dateFrom);
        if (body.dateTo) setDateTo(body.dateTo);
        setData(body);
      } catch {
        setMessage("تعذر التحميل.");
        setData(null);
      }
      setLoading(false);
    },
    [],
  );

  useEffect(() => {
    void load({
      from: cairoTodayYmd(),
      to: cairoTodayYmd(),
      outcome: "all",
      valueBucket: "all",
      governorate: "",
      area: "",
      cityId: "",
      districtId: "",
    });
  }, [load]);

  return (
    <div className="space-y-4" dir="rtl">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14213D]">تحليلات العملاء والمبيعات</h1>
        <p className="text-sm font-bold text-[#14213D]/70">
          عدد الأوردرات والإيراد حسب الحالة والقيمة والمحافظة/المنطقة (قائمة بوسطة)، مع أعلى المناطق والمنتجات.
        </p>
      </div>

      <div className="grid gap-2 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10">
        <div className="flex flex-wrap items-center gap-2">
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
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as OutcomeFilter)}
            className={SELECT_CONTROL}
            aria-label="الحالة"
          >
            <option value="all">كل الحالات</option>
            <option value="delivered">تم بنجاح</option>
            <option value="cancelled">إلغاء</option>
            <option value="refused">رفض استلام</option>
            <option value="return">استرجاع</option>
            <option value="exchange">استبدال</option>
          </select>
          <select
            value={valueBucket}
            onChange={(e) => setValueBucket(e.target.value as ValueBucket)}
            className={SELECT_CONTROL}
            aria-label="قيمة الفاتورة"
          >
            <option value="all">كل القيم</option>
            <option value="lt5000">أقل من 5000</option>
            <option value="5to10">5000 إلى 10000</option>
            <option value="gt10000">أكثر من 10000</option>
          </select>
          <button
            type="button"
            disabled={loading}
            onClick={() =>
              void load({
                from: dateFrom,
                to: dateTo,
                outcome,
                valueBucket,
                governorate,
                area,
                cityId,
                districtId,
              })
            }
            className="h-9 rounded-lg bg-[#14213D] px-3 text-xs font-extrabold text-white disabled:opacity-60"
          >
            {loading ? "جاري التحليل…" : "عرض"}
          </button>
          {(governorate || area || cityId || districtId) && (
            <button
              type="button"
              className="h-9 rounded-lg border border-[#E5E5E5] px-3 text-xs font-extrabold text-[#14213D]"
              onClick={() => {
                setGovernorate("");
                setArea("");
                setCityId("");
                setDistrictId("");
              }}
            >
              مسح المكان
            </button>
          )}
        </div>
        <div className="max-w-xl">
          <p className="mb-1 text-[11px] font-extrabold text-[#14213D]">المكان (قائمة بوسطة)</p>
          <BostaPlaceSelect
            governorate={governorate}
            area={area}
            cityId={cityId}
            districtId={districtId}
            selectClassName="h-9 w-full rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2 text-xs font-bold text-[#14213D]"
            onChange={(next) => {
              setGovernorate(next.governorate);
              setArea(next.area);
              setCityId(next.cityId);
              setDistrictId(next.districtId);
            }}
          />
        </div>
      </div>

      {message ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-800">{message}</p> : null}
      {data?.warning ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">{data.warning}</p>
      ) : null}
      {data?.truncated ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">
          تم قص جزء من شهر أو أكثر بسبب حد الصفوف — لو محتاجين دقة أعلى صغّري الفترة.
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
          <p className="text-xs font-bold text-[#14213D]/60">عدد الأوردرات</p>
          <p className="mt-1 text-2xl font-extrabold text-[#14213D]">{data?.kpis?.orderCount ?? 0}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
          <p className="text-xs font-bold text-[#14213D]/60">إجمالي القيمة</p>
          <p className="mt-1 text-2xl font-extrabold text-[#14213D]">{egp(data?.kpis?.totalValue || 0)}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
          <p className="text-xs font-bold text-[#14213D]/60">متوسط الفاتورة</p>
          <p className="mt-1 text-2xl font-extrabold text-[#14213D]">{egp(data?.kpis?.averageValue || 0)}</p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
          <div className="border-b border-black/5 px-3 py-2 text-sm font-extrabold text-[#14213D]">توزيع الحالات</div>
          <table className="w-full border-collapse text-right text-sm">
            <thead className="bg-[#F5F5F0] text-xs font-extrabold">
              <tr>
                <th className="border border-black/10 px-2 py-2">الحالة</th>
                <th className="border border-black/10 px-2 py-2">العدد</th>
                <th className="border border-black/10 px-2 py-2">القيمة</th>
              </tr>
            </thead>
            <tbody>
              {(data?.byOutcome || []).length ? (
                data!.byOutcome!.map((row) => (
                  <tr key={row.outcome}>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.label}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.count}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{egp(row.value)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={3} className="px-3 py-6 text-center text-xs font-bold text-[#14213D]/50">
                    {loading ? "…" : "مفيش بيانات."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        <section className="overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
          <div className="border-b border-black/5 px-3 py-2 text-sm font-extrabold text-[#14213D]">أعلى المنتجات</div>
          <table className="w-full border-collapse text-right text-sm">
            <thead className="bg-[#F5F5F0] text-xs font-extrabold">
              <tr>
                <th className="border border-black/10 px-2 py-2">المنتج</th>
                <th className="border border-black/10 px-2 py-2">الكمية</th>
                <th className="border border-black/10 px-2 py-2">القيمة</th>
              </tr>
            </thead>
            <tbody>
              {(data?.byProduct || []).length ? (
                data!.byProduct!.map((row) => (
                  <tr key={`${row.name}:${row.sku}`}>
                    <td className="border border-black/10 px-2 py-2 font-bold">
                      {row.name}
                      {row.sku ? (
                        <div className="text-[11px] text-[#14213D]/55" dir="ltr">
                          {row.sku}
                        </div>
                      ) : null}
                    </td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.quantity}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{egp(row.value)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={3} className="px-3 py-6 text-center text-xs font-bold text-[#14213D]/50">
                    {loading ? "…" : "مفيش منتجات."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>

      <section className="overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
        <div className="border-b border-black/5 px-3 py-2 text-sm font-extrabold text-[#14213D]">
          أعلى المناطق (محافظة / منطقة بوسطة)
        </div>
        <table className="min-w-[900px] w-full border-collapse text-right text-sm">
          <thead className="bg-[#F5F5F0] text-xs font-extrabold">
            <tr>
              <th className="border border-black/10 px-2 py-2">المحافظة</th>
              <th className="border border-black/10 px-2 py-2">المنطقة</th>
              <th className="border border-black/10 px-2 py-2">أوردرات</th>
              <th className="border border-black/10 px-2 py-2">القيمة</th>
              <th className="border border-black/10 px-2 py-2">إلغاء %</th>
              <th className="border border-black/10 px-2 py-2">رفض %</th>
            </tr>
          </thead>
          <tbody>
            {(data?.byArea || []).length ? (
              data!.byArea!.map((row) => (
                <tr key={`${row.governorate}:${row.area}`}>
                  <td className="border border-black/10 px-2 py-2 font-bold">{row.governorate}</td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{row.area}</td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{row.count}</td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{egp(row.value)}</td>
                  <td className="border border-black/10 px-2 py-2 font-bold">
                    {row.cancelRate}% ({row.cancelled})
                  </td>
                  <td className="border border-black/10 px-2 py-2 font-bold">
                    {row.refuseRate}% ({row.refused})
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-xs font-bold text-[#14213D]/50">
                  {loading ? "…" : "مفيش مناطق."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
        <div className="border-b border-black/5 px-3 py-2 text-sm font-extrabold text-[#14213D]">عيّنة أوردرات</div>
        <table className="min-w-[1100px] w-full border-collapse text-right text-sm">
          <thead className="bg-[#F5F5F0] text-xs font-extrabold">
            <tr>
              <th className="border border-black/10 px-2 py-2">أوردر</th>
              <th className="border border-black/10 px-2 py-2">العميل</th>
              <th className="border border-black/10 px-2 py-2">المكان</th>
              <th className="border border-black/10 px-2 py-2">الحالة</th>
              <th className="border border-black/10 px-2 py-2">القيمة</th>
              <th className="border border-black/10 px-2 py-2">التاريخ</th>
            </tr>
          </thead>
          <tbody>
            {(data?.sample || []).length ? (
              data!.sample!.map((row) => (
                <tr key={row.confirmationId}>
                  <td className="border border-black/10 px-2 py-2 font-extrabold">
                    <Link href={`/cs/orders/${row.confirmationId}`} className="text-[#0D9488] underline">
                      #{row.wooOrderNumber}
                    </Link>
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
                    {row.governorate}
                    {row.area ? ` · ${row.area}` : ""}
                  </td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{row.outcomeLabel}</td>
                  <td className="border border-black/10 px-2 py-2 font-bold">{egp(row.amount)}</td>
                  <td className="border border-black/10 px-2 py-2 text-xs font-bold">
                    {row.createdAt ? formatCairoOrderDateTime(row.createdAt).absolute : "—"}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-xs font-bold text-[#14213D]/50">
                  {loading ? "…" : "مفيش عيّنة."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
