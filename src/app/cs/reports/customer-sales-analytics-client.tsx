"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type MouseEvent } from "react";

import { BostaPlaceSelect } from "@/components/cs/bosta-place-select";
import { cairoTodayYmd, formatCairoOrderDateTime } from "@/lib/cs/order-window";

type OutcomeFilter = "all" | "delivered" | "cancelled" | "refused" | "return" | "exchange";
type ValueBucket = "all" | "lt5000" | "5to10" | "gt10000";
type ProductPanel = "top" | "least" | "stagnant" | "motion";

type AdSpendEntry = {
  id: number;
  dateFrom: string;
  dateTo: string;
  amountEgp: number;
  channel: string;
  note: string;
};

type MotionRow = {
  name: string;
  sku: string;
  stockQuantity: number;
  soldInPeriod: number;
  value: number;
  turnover: number;
  isStagnant: boolean;
};

type BostaPlatform = {
  dateFrom: string;
  dateTo: string;
  totalOrders: number;
  successfulOrders: number;
  unsuccessfulOrders: number;
  successRate: number;
  returns: number;
  lostAndDamaged: number;
  inProgress: number;
  cashCollected: number;
  bostaFees: number;
  reasons: Array<{ code: string; label: string; count: number; pct: number }>;
  cities: Array<{
    name: string;
    totalOrders: number;
    successfulOrders: number;
    unsuccessfulOrders: number;
    successRate: number;
  }>;
  attempts: Array<{ attempt: string; count: number }>;
};

type AnalyticsPayload = {
  message?: string;
  dateFrom?: string;
  dateTo?: string;
  truncated?: boolean;
  warning?: string;
  bostaNote?: string;
  bostaDeliveredMatched?: number;
  bostaPlatform?: BostaPlatform | null;
  bostaPlatformError?: string;
  kpis?: { orderCount: number; totalValue: number; averageValue: number };
  adSpend?: {
    total: number;
    soldPieces: number;
    deliveredRevenue: number;
    costPerPiece: number | null;
    spendToSalesPct: number | null;
    entries: AdSpendEntry[];
  };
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
  leastSold?: MotionRow[];
  stagnant?: MotionRow[];
  motion?: MotionRow[];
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
const INPUT_CONTROL =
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
  const [productPanel, setProductPanel] = useState<ProductPanel>("top");

  const [adFrom, setAdFrom] = useState(cairoTodayYmd());
  const [adTo, setAdTo] = useState(cairoTodayYmd());
  const [adAmount, setAdAmount] = useState("");
  const [adChannel, setAdChannel] = useState("facebook");
  const [adNote, setAdNote] = useState("");
  const [adBusy, setAdBusy] = useState(false);
  const [adMessage, setAdMessage] = useState("");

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

  const reloadCurrent = useCallback(() => {
    void load({
      from: dateFrom,
      to: dateTo,
      outcome,
      valueBucket,
      governorate,
      area,
      cityId,
      districtId,
    });
  }, [load, dateFrom, dateTo, outcome, valueBucket, governorate, area, cityId, districtId]);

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

  async function saveAdSpend() {
    setAdBusy(true);
    setAdMessage("");
    try {
      const res = await fetch("/api/cs/ad-spend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dateFrom: adFrom,
          dateTo: adTo,
          amountEgp: Number(adAmount),
          channel: adChannel,
          note: adNote,
        }),
      });
      const body = (await res.json()) as { message?: string };
      if (!res.ok) {
        setAdMessage(body.message || "تعذر الحفظ.");
        setAdBusy(false);
        return;
      }
      setAdAmount("");
      setAdNote("");
      setAdMessage("تم حفظ مصروف الدعاية.");
      reloadCurrent();
    } catch {
      setAdMessage("تعذر الحفظ.");
    }
    setAdBusy(false);
  }

  async function deleteAdSpend(id: number) {
    setAdBusy(true);
    setAdMessage("");
    try {
      const res = await fetch(`/api/cs/ad-spend?id=${id}`, { method: "DELETE" });
      const body = (await res.json()) as { message?: string };
      if (!res.ok) {
        setAdMessage(body.message || "تعذر الحذف.");
        setAdBusy(false);
        return;
      }
      reloadCurrent();
    } catch {
      setAdMessage("تعذر الحذف.");
    }
    setAdBusy(false);
  }

  const productRows: Array<{
    key: string;
    name: string;
    sku: string;
    qty: number;
    value: number;
    stock?: number;
    turnover?: number;
  }> =
    productPanel === "top"
      ? (data?.byProduct || []).map((row) => ({
          key: `t:${row.name}:${row.sku}`,
          name: row.name,
          sku: row.sku,
          qty: row.quantity,
          value: row.value,
        }))
      : productPanel === "least"
        ? (data?.leastSold || []).map((row) => ({
            key: `l:${row.name}:${row.sku}`,
            name: row.name,
            sku: row.sku,
            qty: row.soldInPeriod,
            value: row.value,
            stock: row.stockQuantity,
            turnover: row.turnover,
          }))
        : productPanel === "stagnant"
          ? (data?.stagnant || []).map((row) => ({
              key: `s:${row.name}:${row.sku}`,
              name: row.name,
              sku: row.sku,
              qty: row.soldInPeriod,
              value: row.value,
              stock: row.stockQuantity,
              turnover: row.turnover,
            }))
          : (data?.motion || []).map((row) => ({
              key: `m:${row.name}:${row.sku}`,
              name: row.name,
              sku: row.sku,
              qty: row.soldInPeriod,
              value: row.value,
              stock: row.stockQuantity,
              turnover: row.turnover,
            }));

  const showStockCols = productPanel !== "top";

  return (
    <div className="space-y-4" dir="rtl">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14213D]">تحليلات العملاء والمبيعات</h1>
        <p className="text-sm font-bold text-[#14213D]/70">
          عدد الأوردرات والإيراد حسب الحالة والقيمة والمكان، مع تسليم بوسطة خلال الفترة وتكلفة الدعاية وحركة المخزون.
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
      {data?.bostaNote ? (
        <p className="rounded-xl bg-teal-50 px-3 py-2 text-sm font-bold text-teal-900">
          {data.bostaNote}
          {typeof data.bostaDeliveredMatched === "number" ? ` · مطابقة CS: ${data.bostaDeliveredMatched}` : ""}
        </p>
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

      <section className="space-y-3 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10">
        <div>
          <h2 className="text-sm font-extrabold text-[#14213D]">إحصائيات بوسطة — نفس لوحة المنصة</h2>
          <p className="text-[11px] font-bold text-[#14213D]/60">
            شحن محلي حسب تاريخ استلام بوسطة للشحنة. الأرقام دي منفصلة عن أوردرات CS/تميمة/المندوب فوق.
          </p>
        </div>
        {data?.bostaPlatformError ? (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">{data.bostaPlatformError}</p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">إجمالي الأوردرات</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">{data?.bostaPlatform?.totalOrders ?? "—"}</p>
          </div>
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">الأوردرات الناجحة</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">{data?.bostaPlatform?.successfulOrders ?? "—"}</p>
          </div>
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">الأوردرات غير الناجحة</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">{data?.bostaPlatform?.unsuccessfulOrders ?? "—"}</p>
          </div>
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">نسبة نجاح التوصيل</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">
              {data?.bostaPlatform ? `${data.bostaPlatform.successRate}%` : "—"}
            </p>
          </div>
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">التحصيل النقدي (دورات الكاش)</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">
              {data?.bostaPlatform ? egp(data.bostaPlatform.cashCollected) : "—"}
            </p>
          </div>
        </div>
        {data?.bostaPlatform ? (
          <p className="text-[11px] font-bold text-[#14213D]/55">
            مرتجع {data.bostaPlatform.returns} · مفقود/تالف {data.bostaPlatform.lostAndDamaged} · قيد التنفيذ{" "}
            {data.bostaPlatform.inProgress} · رسوم بوسطة {egp(data.bostaPlatform.bostaFees)}
          </p>
        ) : null}
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="overflow-x-auto">
            <div className="mb-1 text-xs font-extrabold text-[#14213D]">أسباب عدم نجاح التوصيل</div>
            <table className="w-full border-collapse text-right text-sm">
              <thead className="bg-[#F5F5F0] text-xs font-extrabold">
                <tr>
                  <th className="border border-black/10 px-2 py-2">السبب</th>
                  <th className="border border-black/10 px-2 py-2">العدد</th>
                  <th className="border border-black/10 px-2 py-2">النسبة</th>
                </tr>
              </thead>
              <tbody>
                {(data?.bostaPlatform?.reasons || []).length ? (
                  data!.bostaPlatform!.reasons.map((row) => (
                    <tr key={row.code}>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.label}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.count}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.pct}%</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="px-3 py-4 text-center text-xs font-bold text-[#14213D]/50">
                      {loading ? "…" : "مفيش أسباب."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="overflow-x-auto">
            <div className="mb-1 text-xs font-extrabold text-[#14213D]">أعلى المحافظات على بوسطة</div>
            <table className="w-full border-collapse text-right text-sm">
              <thead className="bg-[#F5F5F0] text-xs font-extrabold">
                <tr>
                  <th className="border border-black/10 px-2 py-2">المحافظة</th>
                  <th className="border border-black/10 px-2 py-2">إجمالي</th>
                  <th className="border border-black/10 px-2 py-2">ناجح</th>
                  <th className="border border-black/10 px-2 py-2">نسبة</th>
                </tr>
              </thead>
              <tbody>
                {(data?.bostaPlatform?.cities || []).length ? (
                  data!.bostaPlatform!.cities.map((row) => (
                    <tr key={row.name}>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.name}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.totalOrders}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.successfulOrders}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.successRate}%</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="px-3 py-4 text-center text-xs font-bold text-[#14213D]/50">
                      {loading ? "…" : "مفيش محافظات."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
          <p className="text-xs font-bold text-[#14213D]/60">مصروف الدعاية (متداخل)</p>
          <p className="mt-1 text-2xl font-extrabold text-[#14213D]">{egp(data?.adSpend?.total || 0)}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
          <p className="text-xs font-bold text-[#14213D]/60">تكلفة القطعة (دعاية ÷ مُسلَّم)</p>
          <p className="mt-1 text-2xl font-extrabold text-[#14213D]">
            {data?.adSpend?.costPerPiece == null ? "—" : egp(data.adSpend.costPerPiece)}
          </p>
          <p className="mt-1 text-[11px] font-bold text-[#14213D]/55">
            قطع مُسلَّمة: {data?.adSpend?.soldPieces ?? 0}
          </p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
          <p className="text-xs font-bold text-[#14213D]/60">نسبة الدعاية من إيراد التسليم</p>
          <p className="mt-1 text-2xl font-extrabold text-[#14213D]">
            {data?.adSpend?.spendToSalesPct == null ? "—" : `${data.adSpend.spendToSalesPct}%`}
          </p>
        </div>
      </div>

      <section className="space-y-3 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10">
        <div className="text-sm font-extrabold text-[#14213D]">مصروف الدعاية / السوشيال</div>
        <div className="flex flex-wrap items-center gap-2">
          <div className={`${DATE_CONTROL} cs-date-field flex cursor-pointer items-center gap-1.5`} onClick={openDateField}>
            <span className="pointer-events-none shrink-0 text-[#14213D]/60">من</span>
            <input
              type="date"
              value={adFrom}
              onChange={(e) => setAdFrom(e.target.value)}
              className="h-full min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-[#14213D] outline-none"
            />
          </div>
          <div className={`${DATE_CONTROL} cs-date-field flex cursor-pointer items-center gap-1.5`} onClick={openDateField}>
            <span className="pointer-events-none shrink-0 text-[#14213D]/60">إلى</span>
            <input
              type="date"
              value={adTo}
              onChange={(e) => setAdTo(e.target.value)}
              className="h-full min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-[#14213D] outline-none"
            />
          </div>
          <input
            type="number"
            min={0}
            step="0.01"
            value={adAmount}
            onChange={(e) => setAdAmount(e.target.value)}
            placeholder="المبلغ ج.م"
            className={`${INPUT_CONTROL} w-32`}
          />
          <select value={adChannel} onChange={(e) => setAdChannel(e.target.value)} className={SELECT_CONTROL}>
            <option value="facebook">Facebook</option>
            <option value="instagram">Instagram</option>
            <option value="tiktok">TikTok</option>
            <option value="google">Google</option>
            <option value="other">أخرى</option>
          </select>
          <input
            value={adNote}
            onChange={(e) => setAdNote(e.target.value)}
            placeholder="ملاحظة"
            className={`${INPUT_CONTROL} min-w-[10rem] flex-1`}
          />
          <button
            type="button"
            disabled={adBusy || !adAmount}
            onClick={() => void saveAdSpend()}
            className="h-9 rounded-lg bg-[#0D9488] px-3 text-xs font-extrabold text-white disabled:opacity-60"
          >
            {adBusy ? "…" : "حفظ"}
          </button>
        </div>
        {adMessage ? <p className="text-xs font-bold text-[#14213D]/70">{adMessage}</p> : null}
        {(data?.adSpend?.entries || []).length ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-right text-sm">
              <thead className="bg-[#F5F5F0] text-xs font-extrabold">
                <tr>
                  <th className="border border-black/10 px-2 py-2">الفترة</th>
                  <th className="border border-black/10 px-2 py-2">القناة</th>
                  <th className="border border-black/10 px-2 py-2">المبلغ</th>
                  <th className="border border-black/10 px-2 py-2">ملاحظة</th>
                  <th className="border border-black/10 px-2 py-2"> </th>
                </tr>
              </thead>
              <tbody>
                {data!.adSpend!.entries.map((row) => (
                  <tr key={row.id}>
                    <td className="border border-black/10 px-2 py-2 font-bold">
                      {row.dateFrom} → {row.dateTo}
                    </td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.channel || "—"}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{egp(row.amountEgp)}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.note || "—"}</td>
                    <td className="border border-black/10 px-2 py-2">
                      <button
                        type="button"
                        disabled={adBusy}
                        onClick={() => void deleteAdSpend(row.id)}
                        className="text-xs font-extrabold text-red-700"
                      >
                        حذف
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs font-bold text-[#14213D]/50">مفيش قيود دعاية متداخلة مع الفترة دي.</p>
        )}
      </section>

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
          <p className="px-3 py-2 text-[11px] font-bold text-[#14213D]/55">
            «تم بنجاح» يشمل تسليم بوسطة خلال الفترة + تميمة/مندوب/علامات CS.
          </p>
        </section>

        <section className="overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
          <div className="flex flex-wrap items-center gap-2 border-b border-black/5 px-3 py-2">
            <span className="text-sm font-extrabold text-[#14213D]">المنتجات</span>
            {(
              [
                ["top", "الأعلى مبيعًا"],
                ["least", "الأقل مبيعًا"],
                ["stagnant", "رواكد"],
                ["motion", "دوران"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setProductPanel(id)}
                className={`h-8 rounded-lg px-2 text-[11px] font-extrabold ${
                  productPanel === id ? "bg-[#14213D] text-white" : "bg-[#F5F5F0] text-[#14213D]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <table className="w-full border-collapse text-right text-sm">
            <thead className="bg-[#F5F5F0] text-xs font-extrabold">
              <tr>
                <th className="border border-black/10 px-2 py-2">المنتج</th>
                {showStockCols ? <th className="border border-black/10 px-2 py-2">مخزون</th> : null}
                <th className="border border-black/10 px-2 py-2">
                  {productPanel === "top" ? "الكمية" : "مبيعات الفترة"}
                </th>
                {showStockCols ? <th className="border border-black/10 px-2 py-2">دوران</th> : null}
                <th className="border border-black/10 px-2 py-2">القيمة</th>
              </tr>
            </thead>
            <tbody>
              {productRows.length ? (
                productRows.map((row) => (
                  <tr key={row.key}>
                    <td className="border border-black/10 px-2 py-2 font-bold">
                      {row.name}
                      {row.sku ? (
                        <div className="text-[11px] text-[#14213D]/55" dir="ltr">
                          {row.sku}
                        </div>
                      ) : null}
                    </td>
                    {showStockCols ? (
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.stock ?? 0}</td>
                    ) : null}
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.qty}</td>
                    {showStockCols ? (
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.turnover ?? 0}</td>
                    ) : null}
                    <td className="border border-black/10 px-2 py-2 font-bold">{egp(row.value)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={showStockCols ? 5 : 3}
                    className="px-3 py-6 text-center text-xs font-bold text-[#14213D]/50"
                  >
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
