"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";

import { BostaPlaceSelect } from "@/components/cs/bosta-place-select";
import { cairoTodayYmd, formatCairoOrderDateTime } from "@/lib/cs/order-window";

type OutcomeFilter = "all" | "delivered" | "cancelled" | "refused" | "return" | "exchange";
type ValueBucket = "all" | "lt5000" | "5to10" | "gt10000";
type CarrierFilter = "all" | "bosta" | "temima" | "couriers" | "eid" | "momen";
type PaymentFilter = "all" | "cod" | "fawry" | "card" | "prepaid" | "deposit";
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
  bostaMatchStatus?: "pending" | "complete" | "failed";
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
  returns?: {
    deliveredCount: number;
    deliveredRate: number;
    refusedCount: number;
    refusedValue: number;
    refusedCountRate: number;
    refusedValueRate: number;
    cancelledCount: number;
    cancelledValue: number;
    cancelledCountRate: number;
    returnCount: number;
    returnValue: number;
    returnCountRate: number;
    exchangeCount: number;
    exchangeValue: number;
    exchangeCountRate: number;
    temimaUnmarkedCount: number;
    byCarrier: Array<{
      key: string;
      label: string;
      shipped: number;
      delivered: number;
      refused: number;
      cancelled: number;
      returned: number;
      exchanged: number;
      refuseRate: number;
      value: number;
      marked: number;
      confirmed: number;
      invoiced: number;
      handed: number;
      notLeft: number;
      succeeded: number;
      shippingOther: number;
      shippingGap: number;
      statusBreakdown: Array<{ label: string; count: number }>;
    }>;
    byArea: Array<{
      governorate: string;
      area: string;
      count: number;
      refused: number;
      returned: number;
      refuseRate: number;
      returnRate: number;
    }>;
    byReason: Array<{ carrier: string; reason: string; count: number; pct: number }>;
    byProduct: Array<{
      name: string;
      sku: string;
      refused: number;
      returned: number;
      sold: number;
      refuseRate: number;
    }>;
    depositCompare: {
      withDeposit: { count: number; refused: number; refuseRate: number };
      withoutDeposit: { count: number; refused: number; refuseRate: number };
    };
    paymentCompare: {
      cod: { count: number; refused: number; refuseRate: number };
      prepaid: { count: number; refused: number; refuseRate: number };
    };
  };
  payments?: {
    prepaidFullCount: number;
    prepaidFullValue: number;
    fawryPaidCount: number;
    fawryAttemptedCount: number;
    fawryFailedCount: number;
    cardCount: number;
    cardValue: number;
    cardNote: string;
    depositOrderCount: number;
    depositApprovedCount: number;
    depositRejectedCount: number;
    depositPendingCount: number;
    depositTotal: number;
    depositRemaining: number;
    byMethod: Array<{
      key: string;
      label: string;
      count: number;
      value: number;
      average: number;
      countRate: number;
      valueRate: number;
      refused: number;
      cancelled: number;
      refuseRate: number;
    }>;
    byGovernorate: Array<{
      governorate: string;
      count: number;
      cod: number;
      fawry: number;
      prepaid: number;
      deposit: number;
      card: number;
    }>;
  };
  recommendations?: string[];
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

const OUTCOME_LABEL: Record<OutcomeFilter, string> = {
  all: "كل الحالات",
  delivered: "تم بنجاح",
  cancelled: "إلغاء",
  refused: "رفض استلام",
  return: "استرجاع",
  exchange: "استبدال",
};
const VALUE_LABEL: Record<ValueBucket, string> = {
  all: "كل القيم",
  lt5000: "أقل من 5000",
  "5to10": "5000 إلى 10000",
  gt10000: "أكثر من 10000",
};
const CARRIER_LABEL: Record<CarrierFilter, string> = {
  all: "كل شركات الشحن",
  bosta: "بوسطة",
  temima: "سيد تميمة",
  couriers: "المناديب",
  eid: "عيد",
  momen: "مؤمن",
};
const PAYMENT_LABEL: Record<PaymentFilter, string> = {
  all: "كل طرق الدفع",
  cod: "دفع عند الاستلام",
  fawry: "فوري",
  prepaid: "مدفوع بالكامل",
  deposit: "عليه ديبوزت",
  card: "فيزا / بطاقة",
};

type AppliedFilters = {
  from: string;
  to: string;
  outcome: OutcomeFilter;
  valueBucket: ValueBucket;
  governorate: string;
  area: string;
  carrier: CarrierFilter;
  payment: PaymentFilter;
};

function productRowsFor(
  panel: ProductPanel,
  data: AnalyticsPayload | null,
): Array<{
  key: string;
  name: string;
  sku: string;
  qty: number;
  value: number;
  stock?: number;
  turnover?: number;
}> {
  if (panel === "top") {
    return (data?.byProduct || []).map((row) => ({
      key: `t:${row.name}:${row.sku}`,
      name: row.name,
      sku: row.sku,
      qty: row.quantity,
      value: row.value,
    }));
  }
  if (panel === "least") {
    return (data?.leastSold || []).map((row) => ({
      key: `l:${row.name}:${row.sku}`,
      name: row.name,
      sku: row.sku,
      qty: row.soldInPeriod,
      value: row.value,
      stock: row.stockQuantity,
      turnover: row.turnover,
    }));
  }
  if (panel === "stagnant") {
    return (data?.stagnant || []).map((row) => ({
      key: `s:${row.name}:${row.sku}`,
      name: row.name,
      sku: row.sku,
      qty: row.soldInPeriod,
      value: row.value,
      stock: row.stockQuantity,
      turnover: row.turnover,
    }));
  }
  return (data?.motion || []).map((row) => ({
    key: `m:${row.name}:${row.sku}`,
    name: row.name,
    sku: row.sku,
    qty: row.soldInPeriod,
    value: row.value,
    stock: row.stockQuantity,
    turnover: row.turnover,
  }));
}

function ProductPanelTable({
  panel,
  data,
  loading,
}: {
  panel: ProductPanel;
  data: AnalyticsPayload | null;
  loading: boolean;
}) {
  const rows = productRowsFor(panel, data);
  const showStockCols = panel !== "top";
  return (
    <table className="w-full border-collapse text-right text-sm">
      <thead className="bg-[#F5F5F0] text-xs font-extrabold">
        <tr>
          <th className="border border-black/10 px-2 py-2">المنتج</th>
          {showStockCols ? <th className="border border-black/10 px-2 py-2">مخزون</th> : null}
          <th className="border border-black/10 px-2 py-2">{panel === "top" ? "الكمية" : "مبيعات الفترة"}</th>
          {showStockCols ? <th className="border border-black/10 px-2 py-2">دوران</th> : null}
          <th className="border border-black/10 px-2 py-2">القيمة</th>
        </tr>
      </thead>
      <tbody>
        {rows.length ? (
          rows.map((row) => (
            <tr key={row.key}>
              <td className="border border-black/10 px-2 py-2 font-bold">
                {row.name}
                {row.sku ? (
                  <div className="text-[11px] text-[#14213D]/55" dir="ltr">
                    {row.sku}
                  </div>
                ) : null}
              </td>
              {showStockCols ? <td className="border border-black/10 px-2 py-2 font-bold">{row.stock ?? 0}</td> : null}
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
  );
}

export function CustomerSalesAnalyticsClient({ mode = "detail" }: { mode?: "summary" | "detail" }) {
  const [dateFrom, setDateFrom] = useState(cairoTodayYmd());
  const [dateTo, setDateTo] = useState(cairoTodayYmd());
  const [outcome, setOutcome] = useState<OutcomeFilter>("all");
  const [valueBucket, setValueBucket] = useState<ValueBucket>("all");
  const [governorate, setGovernorate] = useState("");
  const [area, setArea] = useState("");
  const [cityId, setCityId] = useState("");
  const [districtId, setDistrictId] = useState("");
  const [carrier, setCarrier] = useState<CarrierFilter>("all");
  const [payment, setPayment] = useState<PaymentFilter>("all");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [applied, setApplied] = useState<AppliedFilters>({
    from: cairoTodayYmd(),
    to: cairoTodayYmd(),
    outcome: "all",
    valueBucket: "all",
    governorate: "",
    area: "",
    carrier: "all",
    payment: "all",
  });
  const loadSeq = useRef(0);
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
      carrier: CarrierFilter;
      payment: PaymentFilter;
    }) => {
      const seq = loadSeq.current + 1;
      loadSeq.current = seq;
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
      if (params.carrier !== "all") qs.set("carrier", params.carrier);
      if (params.payment !== "all") qs.set("payment", params.payment);
      const readReport = async (part: "local" | "full") => {
        const next = new URLSearchParams(qs);
        next.set("part", part);
        const res = await fetch(`/api/cs/customer-sales-analytics?${next}`);
        const body = (await res.json()) as AnalyticsPayload;
        return { res, body };
      };
      try {
        const local = await readReport("local");
        if (loadSeq.current !== seq) return;
        if (!local.res.ok) {
          setMessage(local.body.message || "تعذر التحميل.");
          setData(null);
          setLoading(false);
          return;
        }
        if (local.body.dateFrom) setDateFrom(local.body.dateFrom);
        if (local.body.dateTo) setDateTo(local.body.dateTo);
        setApplied({
          from: local.body.dateFrom || params.from,
          to: local.body.dateTo || params.to,
          outcome: params.outcome,
          valueBucket: params.valueBucket,
          governorate: params.governorate,
          area: params.area,
          carrier: params.carrier,
          payment: params.payment,
        });
        setData(local.body);

        const full = await readReport("full");
        if (loadSeq.current !== seq) return;
        if (!full.res.ok) {
          setMessage(full.body.message || "تعذر إكمال مطابقة بوسطة. الأرقام الظاهرة من إشارات CS المحلية فقط.");
          setData({
            ...local.body,
            bostaMatchStatus: "failed",
            bostaNote: "تعذر إكمال مطابقة بوسطة. الأرقام المطبوعة من إشارات CS المحلية فقط.",
          });
          setLoading(false);
          return;
        }
        if (full.body.dateFrom) setDateFrom(full.body.dateFrom);
        if (full.body.dateTo) setDateTo(full.body.dateTo);
        setApplied({
          from: full.body.dateFrom || params.from,
          to: full.body.dateTo || params.to,
          outcome: params.outcome,
          valueBucket: params.valueBucket,
          governorate: params.governorate,
          area: params.area,
          carrier: params.carrier,
          payment: params.payment,
        });
        setData(full.body);
      } catch {
        if (loadSeq.current !== seq) return;
        setMessage("تعذر إكمال التحميل. لو ظهرت أرقام، فهي من إشارات CS المحلية فقط.");
        setData((prev) =>
          prev
            ? {
                ...prev,
                bostaMatchStatus: "failed",
                bostaNote: "تعذر إكمال مطابقة بوسطة. الأرقام المطبوعة من إشارات CS المحلية فقط.",
              }
            : prev,
        );
      }
      if (loadSeq.current === seq) setLoading(false);
    },
    [loadSeq],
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
      carrier,
      payment,
    });
  }, [load, dateFrom, dateTo, outcome, valueBucket, governorate, area, cityId, districtId, carrier, payment]);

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
      carrier: "all",
      payment: "all",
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

  const printReady = Boolean(data) && !loading && data?.bostaMatchStatus !== "pending";
  const singleDay = Boolean(data?.dateFrom && data.dateFrom === data.dateTo);
  const deliveredRow = data?.byOutcome?.find((row) => row.outcome === "delivered");
  const cancelledRow = data?.byOutcome?.find((row) => row.outcome === "cancelled");
  const refusedRow = data?.byOutcome?.find((row) => row.outcome === "refused");
  const returnRow = data?.byOutcome?.find((row) => row.outcome === "return");
  const exchangeRow = data?.byOutcome?.find((row) => row.outcome === "exchange");
  const requestedValue = data?.kpis?.totalValue || 0;
  const deliveredValue = deliveredRow?.value || data?.adSpend?.deliveredRevenue || 0;
  const lostValue =
    (cancelledRow?.value || data?.returns?.cancelledValue || 0) +
    (refusedRow?.value || data?.returns?.refusedValue || 0) +
    (returnRow?.value || data?.returns?.returnValue || 0) +
    (exchangeRow?.value || data?.returns?.exchangeValue || 0);
  const lostRate = requestedValue ? Math.round((lostValue / requestedValue) * 1000) / 10 : 0;
  const deliveredRate = data?.kpis?.orderCount
    ? Math.round(((deliveredRow?.count || data?.returns?.deliveredCount || 0) / data.kpis.orderCount) * 1000) / 10
    : 0;
  const adTotal = data?.adSpend?.total || 0;
  const roas = adTotal > 0 ? Math.round((deliveredValue / adTotal) * 10) / 10 : null;
  const prepaidRow = data?.payments?.byMethod?.find((row) => row.key === "prepaid");
  const codRow = data?.payments?.byMethod?.find((row) => row.key === "cod");

  return (
    <div className={`space-y-4 sales-analytics-print ${mode === "summary" ? "sales-summary-print" : ""}`} dir="rtl">
      <div className="sales-print-hide">
        <h1 className="text-2xl font-extrabold text-[#14213D]">
          {mode === "summary" ? "تحليلات المبيعات — إجمالي" : "تحليلات العملاء والمبيعات — تفصيلي"}
        </h1>
        <p className="text-sm font-bold text-[#14213D]/70">
          {mode === "summary"
            ? "إجماليات الفترة من الطلب إلى المسلَّم والفاقد والدعاية. الأرقام من أوردرات الفترة الفعلية، والعائد على ما اتسلّم مش على قيمة الطلب."
            : "عدد الأوردرات والإيراد حسب الحالة والقيمة والمكان، مع نسب المرتجع لكل شركة ومنطقة وسبب، وتحليلات الدفع والديبوزت، وتسليم بوسطة وتكلفة الدعاية وحركة المخزون."}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link
            href="/cs/reports?tab=customer-sales&view=summary"
            className={`h-9 rounded-lg px-3 text-xs font-extrabold leading-9 ${
              mode === "summary" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
            }`}
          >
            إجمالي
          </Link>
          <Link
            href="/cs/reports?tab=customer-sales&view=detail"
            className={`h-9 rounded-lg px-3 text-xs font-extrabold leading-9 ${
              mode === "detail" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
            }`}
          >
            تفصيلي
          </Link>
          <Link
            href="/cs/reports?tab=customer-sales"
            className="h-9 rounded-lg bg-[#F5F5F0] px-3 text-xs font-extrabold leading-9 text-[#14213D]"
          >
            اختيار التقرير
          </Link>
        </div>
      </div>

      <div className="sales-print-hide grid gap-2 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10">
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
          <select
            value={carrier}
            onChange={(e) => setCarrier(e.target.value as CarrierFilter)}
            className={SELECT_CONTROL}
            aria-label="شركة الشحن"
          >
            <option value="all">كل شركات الشحن</option>
            <option value="bosta">بوسطة</option>
            <option value="temima">سيد تميمة</option>
            <option value="couriers">المناديب</option>
            <option value="eid">عيد</option>
            <option value="momen">مؤمن</option>
          </select>
          <select
            value={payment}
            onChange={(e) => setPayment(e.target.value as PaymentFilter)}
            className={SELECT_CONTROL}
            aria-label="طريقة الدفع"
          >
            <option value="all">كل طرق الدفع</option>
            <option value="cod">دفع عند الاستلام</option>
            <option value="fawry">فوري</option>
            <option value="prepaid">مدفوع بالكامل</option>
            <option value="deposit">عليه ديبوزت</option>
            <option value="card">فيزا / بطاقة</option>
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
                carrier,
                payment,
              })
            }
            className="h-9 rounded-lg bg-[#14213D] px-3 text-xs font-extrabold text-white disabled:opacity-60"
          >
            {loading ? "جاري التحليل…" : "عرض"}
          </button>
          <button
            type="button"
            disabled={!printReady}
            onClick={() => window.print()}
            className="h-9 rounded-lg bg-[#0D9488] px-3 text-xs font-extrabold text-white disabled:opacity-60"
          >
            {printReady ? "طباعة" : "استنى اكتمال الأرقام"}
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

      <div className="sales-print-target space-y-4">
      {mode === "detail" ? (
      <div className="sales-print-only hidden">
        <h1 className="text-xl font-extrabold">تحليلات العملاء والمبيعات</h1>
        <p className="text-sm font-bold">
          من {applied.from} إلى {applied.to}
        </p>
        <p className="text-xs font-bold">
          الحالة: {OUTCOME_LABEL[applied.outcome]} · القيمة: {VALUE_LABEL[applied.valueBucket]} · الشحن:{" "}
          {CARRIER_LABEL[applied.carrier]} · الدفع: {PAYMENT_LABEL[applied.payment]}
          {applied.governorate || applied.area
            ? ` · المكان: ${[applied.governorate, applied.area].filter(Boolean).join(" / ")}`
            : " · المكان: كل المناطق"}
        </p>
      </div>
      ) : null}

      {message ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-800">{message}</p> : null}
      {data?.warning ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">{data.warning}</p>
      ) : null}
      {data?.bostaNote ? (
        <p
          className={`rounded-xl px-3 py-2 text-sm font-bold ${
            data.bostaMatchStatus === "failed"
              ? "bg-amber-50 text-amber-900"
              : data.bostaMatchStatus === "pending"
                ? "bg-sky-50 text-sky-950"
                : "bg-teal-50 text-teal-900"
          }`}
        >
          {data.bostaNote}
          {data.bostaMatchStatus === "complete" && typeof data.bostaDeliveredMatched === "number"
            ? ` · مطابقة CS: ${data.bostaDeliveredMatched}`
            : ""}
        </p>
      ) : null}
      {data?.truncated ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">
          تم قص جزء من شهر أو أكثر بسبب حد الصفوف — لو محتاجين دقة أعلى صغّري الفترة.
        </p>
      ) : null}

      {mode === "summary" ? (
        <div className="space-y-3">
          <div className="sales-print-only hidden">
            <h1 className="text-xl font-extrabold">تحليلات المبيعات — إجمالي</h1>
            <p className="text-sm font-bold">
              من {applied.from} إلى {applied.to}
            </p>
            <p className="text-xs font-bold">
              الأرقام على أوردرات الفترة. العائد محسوب على قيمة المسلَّم بعد اكتمال المطابقة.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
              <p className="text-xs font-bold text-[#14213D]/60">قيمة الطلبات</p>
              <p className="mt-1 text-2xl font-extrabold text-[#14213D]">{egp(requestedValue)}</p>
              <p className="text-[11px] font-bold text-[#14213D]/55">
                {data?.kpis?.orderCount ?? 0} أوردر · متوسط {egp(data?.kpis?.averageValue || 0)}
              </p>
            </div>
            <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
              <p className="text-xs font-bold text-[#14213D]/60">صافي المسلَّم</p>
              <p className="mt-1 text-2xl font-extrabold text-[#14213D]">{egp(deliveredValue)}</p>
              <p className="text-[11px] font-bold text-[#14213D]/55">
                {deliveredRow?.count ?? data?.returns?.deliveredCount ?? 0} أوردر · {deliveredRate}% من الطلبات
              </p>
            </div>
            <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
              <p className="text-xs font-bold text-[#14213D]/60">الفاقد</p>
              <p className="mt-1 text-2xl font-extrabold text-[#14213D]">{egp(lostValue)}</p>
              <p className="text-[11px] font-bold text-[#14213D]/55">{lostRate}% من قيمة الطلبات</p>
            </div>
            <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
              <p className="text-xs font-bold text-[#14213D]/60">العائد على صرف الدعاية</p>
              <p className="mt-1 text-2xl font-extrabold text-[#14213D]">{roas == null ? "—" : `×${roas}`}</p>
              <p className="text-[11px] font-bold text-[#14213D]/55">
                صرف {egp(adTotal)} · مسلَّم {egp(deliveredValue)}
              </p>
            </div>
          </div>
          <section className="overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
            <div className="border-b border-black/5 px-3 py-2 text-sm font-extrabold text-[#14213D]">من الطلب إلى المسلَّم</div>
            <table className="w-full border-collapse text-right text-sm">
              <thead className="bg-[#F5F5F0] text-xs font-extrabold">
                <tr>
                  <th className="border border-black/10 px-2 py-2">البند</th>
                  <th className="border border-black/10 px-2 py-2">العدد</th>
                  <th className="border border-black/10 px-2 py-2">القيمة</th>
                  <th className="border border-black/10 px-2 py-2">من الطلبات</th>
                </tr>
              </thead>
              <tbody>
                {[
                  {
                    label: "قيمة الطلبات",
                    count: data?.kpis?.orderCount ?? 0,
                    value: requestedValue,
                    rate: 100,
                  },
                  {
                    label: "تم بنجاح / مسلَّم",
                    count: deliveredRow?.count ?? 0,
                    value: deliveredValue,
                    rate: deliveredRate,
                  },
                  {
                    label: "إلغاء",
                    count: cancelledRow?.count ?? data?.returns?.cancelledCount ?? 0,
                    value: cancelledRow?.value ?? data?.returns?.cancelledValue ?? 0,
                    rate: data?.returns?.cancelledCountRate ?? 0,
                  },
                  {
                    label: "رفض استلام",
                    count: refusedRow?.count ?? data?.returns?.refusedCount ?? 0,
                    value: refusedRow?.value ?? data?.returns?.refusedValue ?? 0,
                    rate: data?.returns?.refusedCountRate ?? 0,
                  },
                  {
                    label: "استرجاع",
                    count: returnRow?.count ?? data?.returns?.returnCount ?? 0,
                    value: returnRow?.value ?? data?.returns?.returnValue ?? 0,
                    rate: data?.returns?.returnCountRate ?? 0,
                  },
                  {
                    label: "استبدال",
                    count: exchangeRow?.count ?? data?.returns?.exchangeCount ?? 0,
                    value: exchangeRow?.value ?? data?.returns?.exchangeValue ?? 0,
                    rate: data?.returns?.exchangeCountRate ?? 0,
                  },
                ].map((row) => (
                  <tr key={row.label}>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.label}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.count}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{egp(row.value)}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.rate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <div className="grid gap-3 sm:grid-cols-2">
            <section className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
              <p className="text-sm font-extrabold text-[#14213D]">الدفع</p>
              <p className="mt-2 text-sm font-bold text-[#14213D]">
                عند الاستلام: {codRow?.count ?? 0} · {egp(codRow?.value || 0)} · متوسط {egp(codRow?.average || 0)}
              </p>
              <p className="text-sm font-bold text-[#14213D]">
                مدفوع بالكامل: {data?.payments?.prepaidFullCount ?? prepaidRow?.count ?? 0} ·{" "}
                {egp(data?.payments?.prepaidFullValue || prepaidRow?.value || 0)}
              </p>
              <p className="text-sm font-bold text-[#14213D]">
                فوري مدفوع / حاول / فشل: {data?.payments?.fawryPaidCount ?? 0} / {data?.payments?.fawryAttemptedCount ?? 0} /{" "}
                {data?.payments?.fawryFailedCount ?? 0}
              </p>
            </section>
            <section className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
              <p className="text-sm font-extrabold text-[#14213D]">الدعاية على المسلَّم</p>
              <p className="mt-2 text-sm font-bold text-[#14213D]">صرف الفترة: {egp(adTotal)}</p>
              <p className="text-sm font-bold text-[#14213D]">
                قطع مسلَّمة: {data?.adSpend?.soldPieces ?? 0} · تكلفة القطعة:{" "}
                {data?.adSpend?.costPerPiece == null ? "—" : egp(data.adSpend.costPerPiece)}
              </p>
              <p className="text-sm font-bold text-[#14213D]">
                نسبة الدعاية من إيراد التسليم: {data?.adSpend?.spendToSalesPct == null ? "—" : `${data.adSpend.spendToSalesPct}%`}
              </p>
            </section>
          </div>
          {!printReady ? (
            <p className="sales-print-hide rounded-xl bg-sky-50 px-3 py-2 text-sm font-bold text-sky-950">
              جاري اكتمال الأرقام. الطباعة تستنى النتيجة النهائية للفترة.
            </p>
          ) : null}
        </div>
      ) : null}

      {mode === "detail" ? (
      <>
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
          <h2 className="text-sm font-extrabold text-[#14213D]">تحليلات المرتجعات</h2>
          <p className="text-[11px] font-bold text-[#14213D]/60">
            النسب على أوردرات الفترة نفسها. رفض الاستلام منفصل عن الإلغاء والاسترجاع والاستبدال. لم يُسجَّل تميمة بند تشغيلي ومش داخل نسبة مرتجع الشحن.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">تم بنجاح</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">
              {data?.returns?.deliveredCount ?? 0} · {data?.returns?.deliveredRate ?? 0}%
            </p>
          </div>
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">رفض استلام / مرتجع شحن</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">
              {data?.returns?.refusedCount ?? 0} · {data?.returns?.refusedCountRate ?? 0}%
            </p>
            <p className="text-[11px] font-bold text-[#14213D]/55">
              {egp(data?.returns?.refusedValue || 0)} · {data?.returns?.refusedValueRate ?? 0}% من القيمة
            </p>
          </div>
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">إلغاء</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">
              {data?.returns?.cancelledCount ?? 0} · {data?.returns?.cancelledCountRate ?? 0}%
            </p>
          </div>
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">استرجاع / استبدال</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">
              {data?.returns?.returnCount ?? 0} / {data?.returns?.exchangeCount ?? 0}
            </p>
            <p className="text-[11px] font-bold text-[#14213D]/55">
              استرجاع {data?.returns?.returnCountRate ?? 0}% · استبدال {data?.returns?.exchangeCountRate ?? 0}%
            </p>
          </div>
        </div>
        <p className="text-[11px] font-bold text-[#14213D]/60">
          لم يُسجَّل على شيت تميمة: {data?.returns?.temimaUnmarkedCount ?? 0}
        </p>
        <div className="overflow-x-auto">
            <div className="mb-1 text-xs font-extrabold text-[#14213D]">شركات الشحن</div>
            <p className="mb-2 text-[11px] font-bold text-[#14213D]/60">
              معلم = أوردرات الفترة المعلَّمة للشركة. مؤكد ومسجل فاتورة من نفس الأوردرات. مسلم: بوسطة بعد الاستلام الفعلي، تميمة بعد نزول الشيت، والمندوب بعد الحفظ والفاتورة والتعيين. لم يخرج = معلم − مسلم. تم بنجاح وحالة الشحن بالحالة الحالية لنفس الأوردرات، مش بتاريخ يوم الفلتر. فرق = مسلم − تم بنجاح − الحالات المعروفة.
            </p>
            <table className="min-w-[980px] w-full border-collapse text-right text-sm">
              <thead className="bg-[#F5F5F0] text-xs font-extrabold">
                <tr>
                  <th className="border border-black/10 px-2 py-2">الشركة</th>
                  <th className="border border-black/10 px-2 py-2">معلم</th>
                  <th className="border border-black/10 px-2 py-2">مؤكد</th>
                  <th className="border border-black/10 px-2 py-2">مسجل فاتورة</th>
                  <th className="border border-black/10 px-2 py-2">مسلم</th>
                  <th className="border border-black/10 px-2 py-2">لم يخرج</th>
                  <th className="border border-black/10 px-2 py-2">تم بنجاح</th>
                  <th className="border border-black/10 px-2 py-2">حالة الشحن</th>
                  <th className="border border-black/10 px-2 py-2">فرق</th>
                </tr>
              </thead>
              <tbody>
                {(data?.returns?.byCarrier || []).length ? (
                  data!.returns!.byCarrier.map((row) => (
                    <tr key={row.key}>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.label}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.marked ?? 0}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.confirmed ?? 0}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.invoiced ?? 0}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.handed ?? 0}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.notLeft ?? 0}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.succeeded ?? 0}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">
                        {row.shippingOther ?? 0}
                        {row.statusBreakdown?.length ? (
                          <div className="mt-1 text-[11px] font-bold text-[#14213D]/60">
                            {row.statusBreakdown.map((item) => `${item.label} ${item.count}`).join(" · ")}
                          </div>
                        ) : null}
                      </td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.shippingGap ?? 0}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={9} className="px-3 py-4 text-center text-xs font-bold text-[#14213D]/50">
                      {loading ? "…" : "مفيش شركات."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="overflow-x-auto">
            <div className="mb-1 text-xs font-extrabold text-[#14213D]">أسباب الارتجاع</div>
            <table className="w-full border-collapse text-right text-sm">
              <thead className="bg-[#F5F5F0] text-xs font-extrabold">
                <tr>
                  <th className="border border-black/10 px-2 py-2">الشركة</th>
                  <th className="border border-black/10 px-2 py-2">السبب</th>
                  <th className="border border-black/10 px-2 py-2">العدد</th>
                  <th className="border border-black/10 px-2 py-2">النسبة</th>
                </tr>
              </thead>
              <tbody>
                {(data?.returns?.byReason || []).length ? (
                  data!.returns!.byReason.map((row) => (
                    <tr key={`${row.carrier}:${row.reason}`}>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.carrier}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.reason}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.count}</td>
                      <td className="border border-black/10 px-2 py-2 font-bold">{row.pct}%</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="px-3 py-4 text-center text-xs font-bold text-[#14213D]/50">
                      {loading ? "…" : "مفيش أسباب."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="mb-1 text-xs font-extrabold text-[#14213D]">المناطق الأعلى مرتجعًا</div>
          <table className="min-w-[720px] w-full border-collapse text-right text-sm">
            <thead className="bg-[#F5F5F0] text-xs font-extrabold">
              <tr>
                <th className="border border-black/10 px-2 py-2">المحافظة</th>
                <th className="border border-black/10 px-2 py-2">المنطقة</th>
                <th className="border border-black/10 px-2 py-2">أوردرات</th>
                <th className="border border-black/10 px-2 py-2">رفض شحن</th>
                <th className="border border-black/10 px-2 py-2">استرجاع</th>
              </tr>
            </thead>
            <tbody>
              {(data?.returns?.byArea || []).length ? (
                data!.returns!.byArea.map((row) => (
                  <tr key={`${row.governorate}:${row.area}`}>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.governorate}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.area}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.count}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">
                      {row.refuseRate}% ({row.refused})
                    </td>
                    <td className="border border-black/10 px-2 py-2 font-bold">
                      {row.returnRate}% ({row.returned})
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-center text-xs font-bold text-[#14213D]/50">
                    {loading ? "…" : "مفيش مناطق."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="overflow-x-auto">
          <div className="mb-1 text-xs font-extrabold text-[#14213D]">منتجات عليها رفض أو استرجاع</div>
          <table className="w-full border-collapse text-right text-sm">
            <thead className="bg-[#F5F5F0] text-xs font-extrabold">
              <tr>
                <th className="border border-black/10 px-2 py-2">المنتج</th>
                <th className="border border-black/10 px-2 py-2">مباع</th>
                <th className="border border-black/10 px-2 py-2">رفض</th>
                <th className="border border-black/10 px-2 py-2">استرجاع</th>
                <th className="border border-black/10 px-2 py-2">نسبة الرفض</th>
              </tr>
            </thead>
            <tbody>
              {(data?.returns?.byProduct || []).length ? (
                data!.returns!.byProduct.map((row) => (
                  <tr key={`${row.name}:${row.sku}`}>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.name}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.sold}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.refused}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.returned}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.refuseRate}%</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-center text-xs font-bold text-[#14213D]/50">
                    {loading ? "…" : "مفيش منتجات مرتجعة."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-xs font-extrabold text-[#14213D]">رفض الديبوزت مقابل من غير ديبوزت</p>
            <p className="mt-1 text-sm font-bold text-[#14213D]">
              ديبوزت معتمد {data?.returns?.depositCompare.withDeposit.refuseRate ?? 0}% (
              {data?.returns?.depositCompare.withDeposit.refused ?? 0}/
              {data?.returns?.depositCompare.withDeposit.count ?? 0})
            </p>
            <p className="text-sm font-bold text-[#14213D]">
              من غير ديبوزت {data?.returns?.depositCompare.withoutDeposit.refuseRate ?? 0}% (
              {data?.returns?.depositCompare.withoutDeposit.refused ?? 0}/
              {data?.returns?.depositCompare.withoutDeposit.count ?? 0})
            </p>
          </div>
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-xs font-extrabold text-[#14213D]">رفض الدفع عند الاستلام مقابل المدفوع بالكامل</p>
            <p className="mt-1 text-sm font-bold text-[#14213D]">
              عند الاستلام {data?.returns?.paymentCompare.cod.refuseRate ?? 0}% (
              {data?.returns?.paymentCompare.cod.refused ?? 0}/{data?.returns?.paymentCompare.cod.count ?? 0})
            </p>
            <p className="text-sm font-bold text-[#14213D]">
              مدفوع بالكامل {data?.returns?.paymentCompare.prepaid.refuseRate ?? 0}% (
              {data?.returns?.paymentCompare.prepaid.refused ?? 0}/
              {data?.returns?.paymentCompare.prepaid.count ?? 0})
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10">
        <div>
          <h2 className="text-sm font-extrabold text-[#14213D]">تحليلات الدفع</h2>
          <p className="text-[11px] font-bold text-[#14213D]/60">
            المدفوع بالكامل = فوري أو دفع إلكتروني وحالة ووكومرس completed.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">مدفوع بالكامل على الموقع</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">{data?.payments?.prepaidFullCount ?? 0}</p>
            <p className="text-[11px] font-bold text-[#14213D]/55">{egp(data?.payments?.prepaidFullValue || 0)}</p>
          </div>
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">فوري مدفوع / حاول / فشل</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">
              {data?.payments?.fawryPaidCount ?? 0} / {data?.payments?.fawryAttemptedCount ?? 0} /{" "}
              {data?.payments?.fawryFailedCount ?? 0}
            </p>
          </div>
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">فيزا / بطاقة</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">{data?.payments?.cardCount ?? 0}</p>
            <p className="text-[11px] font-bold text-[#14213D]/55">{egp(data?.payments?.cardValue || 0)}</p>
          </div>
          <div className="rounded-xl bg-[#F5F5F0] p-3">
            <p className="text-[11px] font-bold text-[#14213D]/60">أوردرات عليها ديبوزت</p>
            <p className="mt-1 text-xl font-extrabold text-[#14213D]">{data?.payments?.depositOrderCount ?? 0}</p>
            <p className="text-[11px] font-bold text-[#14213D]/55">
              معتمد {data?.payments?.depositApprovedCount ?? 0} · مرفوض {data?.payments?.depositRejectedCount ?? 0} ·
              انتظار {data?.payments?.depositPendingCount ?? 0}
            </p>
          </div>
        </div>
        {data?.payments?.cardNote ? (
          <p className="text-[11px] font-bold text-[#14213D]/60">{data.payments.cardNote}</p>
        ) : null}
        <p className="text-[11px] font-bold text-[#14213D]/60">
          مجموع الديبوزت {egp(data?.payments?.depositTotal || 0)} · المتبقي للتحصيل {egp(data?.payments?.depositRemaining || 0)}
        </p>
        <div className="overflow-x-auto">
          <table className="min-w-[820px] w-full border-collapse text-right text-sm">
            <thead className="bg-[#F5F5F0] text-xs font-extrabold">
              <tr>
                <th className="border border-black/10 px-2 py-2">طريقة الدفع</th>
                <th className="border border-black/10 px-2 py-2">العدد</th>
                <th className="border border-black/10 px-2 py-2">القيمة</th>
                <th className="border border-black/10 px-2 py-2">المتوسط</th>
                <th className="border border-black/10 px-2 py-2">من الأوردرات</th>
                <th className="border border-black/10 px-2 py-2">من المبيعات</th>
                <th className="border border-black/10 px-2 py-2">رفض</th>
                <th className="border border-black/10 px-2 py-2">إلغاء</th>
              </tr>
            </thead>
            <tbody>
              {(data?.payments?.byMethod || []).length ? (
                data!.payments!.byMethod.map((row) => (
                  <tr key={row.key}>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.label}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.count}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{egp(row.value)}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{egp(row.average)}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.countRate}%</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.valueRate}%</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">
                      {row.refuseRate}% ({row.refused})
                    </td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.cancelled}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="px-3 py-4 text-center text-xs font-bold text-[#14213D]/50">
                    {loading ? "…" : "مفيش دفع."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="overflow-x-auto">
          <div className="mb-1 text-xs font-extrabold text-[#14213D]">الدفع حسب المحافظة</div>
          <table className="min-w-[720px] w-full border-collapse text-right text-sm">
            <thead className="bg-[#F5F5F0] text-xs font-extrabold">
              <tr>
                <th className="border border-black/10 px-2 py-2">المحافظة</th>
                <th className="border border-black/10 px-2 py-2">أوردرات</th>
                <th className="border border-black/10 px-2 py-2">استلام</th>
                <th className="border border-black/10 px-2 py-2">فوري</th>
                <th className="border border-black/10 px-2 py-2">مدفوع بالكامل</th>
                <th className="border border-black/10 px-2 py-2">ديبوزت</th>
                <th className="border border-black/10 px-2 py-2">بطاقة</th>
              </tr>
            </thead>
            <tbody>
              {(data?.payments?.byGovernorate || []).length ? (
                data!.payments!.byGovernorate.map((row) => (
                  <tr key={row.governorate}>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.governorate}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.count}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.cod}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.fawry}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.prepaid}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.deposit}</td>
                    <td className="border border-black/10 px-2 py-2 font-bold">{row.card}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-3 py-4 text-center text-xs font-bold text-[#14213D]/50">
                    {loading ? "…" : "مفيش محافظات."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/10">
        <h2 className="text-sm font-extrabold text-[#14213D]">اقتراحات تقليل المرتجعات</h2>
        {(data?.recommendations || []).length ? (
          <ul className="list-disc space-y-1 pr-5 text-sm font-bold text-[#14213D]">
            {data!.recommendations!.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : (
          <p className="text-xs font-bold text-[#14213D]/50">{loading ? "…" : "مفيش توصيات للفترة دي."}</p>
        )}
      </section>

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
        <div className="sales-print-hide flex flex-wrap items-center gap-2">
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
        {adMessage ? <p className="sales-print-hide text-xs font-bold text-[#14213D]/70">{adMessage}</p> : null}
        {(data?.adSpend?.entries || []).length ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-right text-sm">
              <thead className="bg-[#F5F5F0] text-xs font-extrabold">
                <tr>
                  <th className="border border-black/10 px-2 py-2">الفترة</th>
                  <th className="border border-black/10 px-2 py-2">القناة</th>
                  <th className="border border-black/10 px-2 py-2">المبلغ</th>
                  <th className="border border-black/10 px-2 py-2">ملاحظة</th>
                  <th className="sales-print-hide border border-black/10 px-2 py-2"> </th>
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
                    <td className="sales-print-hide border border-black/10 px-2 py-2">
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
            «تم بنجاح» يشمل مطابقة تسليم بوسطة لأوردرات الفترة + تميمة/مندوب/علامات CS. أوردرات تاريخ إنشائها برة الفلتر مش داخلة الجداول دي.
          </p>
        </section>

        <section className="overflow-x-auto rounded-2xl bg-white shadow ring-1 ring-[#14213D]/10">
          <div className="sales-print-hide flex flex-wrap items-center gap-2 border-b border-black/5 px-3 py-2">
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
          <div className="sales-print-hide">
            <ProductPanelTable panel={productPanel} data={data} loading={loading} />
          </div>
          <div className="sales-print-only hidden space-y-3 p-2">
            {(
              [
                ["top", "الأعلى مبيعًا"],
                ["least", "الأقل مبيعًا"],
                ["stagnant", "رواكد — مخزون اللحظة ومبيعات الفترة"],
                ["motion", "دوران — مخزون اللحظة ومبيعات الفترة"],
              ] as const
            ).map(([id, label]) => (
              <div key={id}>
                <div className="mb-1 text-sm font-extrabold">{label}</div>
                <ProductPanelTable panel={id} data={data} loading={loading} />
              </div>
            ))}
          </div>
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
        <div className="border-b border-black/5 px-3 py-2 text-sm font-extrabold text-[#14213D]">
          {singleDay ? "أوردرات اليوم" : "عيّنة أوردرات"}
        </div>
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
      </>
      ) : null}
      </div>

      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          .sales-print-target,
          .sales-print-target * {
            visibility: visible !important;
          }
          .sales-print-target {
            position: absolute;
            inset: 0;
            padding: 6mm;
            background: white;
            color: black;
          }
          .sales-print-hide {
            display: none !important;
          }
          .sales-print-only {
            display: block !important;
          }
          .sales-print-target table {
            width: 100%;
            border-collapse: collapse;
          }
          .sales-print-target th,
          .sales-print-target td {
            border: 1px solid #14213d !important;
            padding: 4px 6px;
          }
          .sales-print-target thead {
            display: table-header-group;
          }
          .sales-print-target tr {
            break-inside: avoid;
          }
          @page {
            size: A4 landscape;
            margin: 8mm;
          }
          .sales-summary-print @page {
            size: A4 portrait;
            margin: 10mm;
          }
        }
      `}</style>
    </div>
  );
}
