"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  ORDER_SHIPPING_COMPANY_LABEL,
  type OrderShippingCompany,
} from "@/lib/cs/order-shipping-access";
import {
  TEMIMA_SHIPPING_COUNTS,
  temimaShippingCountOf,
  temimaShippingFeeAmount,
} from "@/lib/cs/temima-shipping-fee";

type ShippingRow = {
  confirmationId: number;
  wooOrderNumber: string;
  customerName: string;
  sheetDay: string;
  items: Array<{ name: string; quantity: number }>;
  orderValue: number;
  isLarge: boolean;
  shippingCount?: number;
  monthClosed?: boolean;
  fee: number;
  outcomeLabel?: string;
};

const COMPANIES: OrderShippingCompany[] = ["temima", "eid", "momen"];

const money = (n: number) =>
  new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 0 }).format(Math.round(n));

function cairoToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function openDateField(event: React.MouseEvent<HTMLDivElement>) {
  const input = event.currentTarget.querySelector("input[type='date']");
  if (!(input instanceof HTMLInputElement)) return;
  input.focus();
  try {
    input.showPicker();
  } catch {
    // ignore
  }
}

function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div
      className="cs-date-field flex h-10 min-w-[11rem] cursor-pointer items-center gap-1.5 rounded-xl border border-[#14213D]/15 bg-[#F5F5F0] px-2"
      onClick={openDateField}
    >
      <span className="pointer-events-none shrink-0 text-xs font-extrabold text-[#14213D]/60">{label}</span>
      <input
        type="date"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-full min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-sm font-bold text-[#14213D] outline-none"
      />
    </div>
  );
}

export function TemimaShippingClient({
  canMark,
  canPickCompany = false,
}: {
  canMark: boolean;
  canPickCompany?: boolean;
}) {
  const today = cairoToday();
  const [company, setCompany] = useState<OrderShippingCompany>("temima");
  const [fromDay, setFromDay] = useState(today);
  const [toDay, setToDay] = useState(today);
  const [rows, setRows] = useState<ShippingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [savingId, setSavingId] = useState<number | null>(null);
  const requestRef = useRef(0);
  const rangeRef = useRef({ from: fromDay, to: toDay, company });
  const activeCompany = canPickCompany ? company : "temima";
  const canEdit = activeCompany === "temima" ? canMark : canPickCompany;

  const load = useCallback(async (from: string, to: string, nextCompany: OrderShippingCompany) => {
    const request = ++requestRef.current;
    setLoading(true);
    setMessage("");
    const qs = new URLSearchParams();
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    qs.set("company", nextCompany);
    try {
      const res = await fetch(`/api/cs/settlement/temima-shipping?${qs}`, { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as
        | { rows?: ShippingRow[]; message?: string }
        | null;
      if (request !== requestRef.current) return;
      if (!res.ok) {
        setMessage(body?.message || "تعذر تحميل قيمة شحن الأوردرات.");
        setRows([]);
        return;
      }
      setRows(Array.isArray(body?.rows) ? body.rows : []);
    } catch {
      if (request !== requestRef.current) return;
      setMessage("تعذر تحميل قيمة شحن الأوردرات.");
      setRows([]);
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    rangeRef.current = { from: fromDay, to: toDay, company: activeCompany };
    void load(fromDay, toDay, activeCompany);
    return () => {
      requestRef.current += 1;
    };
  }, [fromDay, toDay, activeCompany, load]);

  async function saveShipping(
    confirmationId: number,
    change: { isLarge: boolean } | { shippingCount: number },
  ) {
    if (!canEdit) return;
    setSavingId(confirmationId);
    setMessage("");
    try {
      const res = await fetch("/api/cs/settlement/temima-shipping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmationId, company: activeCompany, ...change }),
      });
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      const current = rangeRef.current;
      const sameRange =
        current.from === fromDay && current.to === toDay && current.company === activeCompany;
      if (res.ok) await load(current.from, current.to, current.company);
      if (sameRange || !res.ok) {
        setMessage(body?.message || (res.ok ? "تم." : "تعذر حفظ قيمة الشحن."));
      }
    } catch {
      setMessage("تعذر حفظ قيمة الشحن.");
    } finally {
      setSavingId(null);
    }
  }

  const companyLabel = ORDER_SHIPPING_COMPANY_LABEL[activeCompany];

  return (
    <section className="grid gap-3" dir="rtl">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14213D]">قيمة شحن أوردرات</h1>
        <p className="mt-1 text-sm font-bold text-[#14213D]/70">
          {activeCompany === "temima"
            ? canEdit
              ? "الشحنة العادية 75، والكبير 100. لو الأوردر فيه أكثر من شحنة، اختار عدد الشحنات ويتحسب كل واحدة 75، وتظهر القيمة في شيت سيد تميمة ورصيد تميمة."
              : "تعديل الشحن للأدمن وحساب عيد ومنى. الشحنة العادية 75، والكبير 100، والشحنات المتعددة 75 لكل شحنة."
            : canEdit
              ? `شحن ${companyLabel}: العادي 75 والكبير 100. التعليم يظهر في حساب يوم ${companyLabel}.`
              : `شحن ${companyLabel}: العادي 75 والكبير 100.`}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 ring-1 ring-[#14213D]/10">
        {canPickCompany ? (
          <label className="flex h-10 items-center gap-1.5 rounded-xl border border-[#14213D]/15 bg-[#F5F5F0] px-2 text-xs font-extrabold text-[#14213D]">
            شركة الشحن
            <select
              aria-label="شركة الشحن"
              value={company}
              onChange={(event) => setCompany(event.target.value as OrderShippingCompany)}
              className="h-full border-0 bg-transparent text-sm font-bold text-[#14213D] outline-none"
            >
              {COMPANIES.map((id) => (
                <option key={id} value={id}>
                  {ORDER_SHIPPING_COMPANY_LABEL[id]}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <DateField label="من" value={fromDay} onChange={setFromDay} />
        <DateField label="إلى" value={toDay} onChange={setToDay} />
      </div>
      {message ? <p className="text-sm font-extrabold text-[#14213D]">{message}</p> : null}
      {loading ? <p className="text-sm font-bold text-[#14213D]/70">جاري التحميل...</p> : null}
      {!loading && !rows.length ? (
        <p className="text-sm font-bold text-[#14213D]/70">
          {activeCompany === "temima"
            ? "مفيش أوردرات تميمة مسلّمة في الفترة دي."
            : `مفيش أوردرات ${companyLabel} عليها شحن في الفترة دي.`}
        </p>
      ) : null}
      <div className="grid gap-2">
        {(loading ? [] : rows).map((order) => (
          <article key={order.confirmationId} className="grid gap-2 rounded-2xl bg-white p-3 ring-1 ring-[#14213D]/10">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-extrabold text-[#14213D]" dir="ltr">
                  #{order.wooOrderNumber}
                </p>
                <p className="text-xs font-bold text-[#14213D]/70">
                  {order.customerName} · {order.sheetDay || "—"}
                  {order.outcomeLabel ? ` · ${order.outcomeLabel}` : ""}
                </p>
              </div>
              <div className="text-left">
                <p className="text-xs font-bold text-[#14213D]/70">قيمة الأوردر</p>
                <p className="text-sm font-extrabold text-[#14213D]">{money(order.orderValue)} ج</p>
                <p className="mt-1 text-xs font-bold text-[#14213D]/70">
                  قيمة الشحن{" "}
                  {activeCompany === "temima"
                    ? temimaShippingCountOf(order.shippingCount) > 1
                      ? `75 × ${temimaShippingCountOf(order.shippingCount)} = ${temimaShippingFeeAmount(order.isLarge, order.shippingCount)} ج`
                      : temimaShippingFeeAmount(order.isLarge)
                    : order.fee}
                </p>
              </div>
            </div>
            <ul className="grid gap-1 text-xs font-bold text-[#14213D]">
              {order.items.length ? (
                order.items.map((item, index) => (
                  <li key={`${order.confirmationId}-${index}`}>
                    {item.name} × {item.quantity}
                  </li>
                ))
              ) : (
                <li className="text-[#14213D]/60">مفيش منتجات ظاهرة في الأوردر.</li>
              )}
            </ul>
            {canEdit ? (
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-xs font-extrabold text-[#14213D]">
                  <input
                    type="checkbox"
                    checked={
                      activeCompany === "temima"
                        ? temimaShippingCountOf(order.shippingCount) === 1 && order.isLarge
                        : order.isLarge
                    }
                    disabled={
                      savingId === order.confirmationId ||
                      (activeCompany === "temima" && temimaShippingCountOf(order.shippingCount) > 1)
                    }
                    onChange={(event) => void saveShipping(order.confirmationId, { isLarge: event.target.checked })}
                  />
                  كبير
                </label>
                {activeCompany === "temima" ? (
                  <label className="flex items-center gap-2 text-xs font-extrabold text-[#14213D]">
                    عدد الشحنات
                    <select
                      aria-label={`عدد الشحنات للأوردر ${order.wooOrderNumber}`}
                      value={temimaShippingCountOf(order.shippingCount)}
                      disabled={savingId === order.confirmationId || Boolean(order.monthClosed)}
                      onChange={(event) =>
                        void saveShipping(order.confirmationId, { shippingCount: Number(event.target.value) })
                      }
                      className="h-9 rounded-lg border border-[#14213D]/15 bg-white px-2 text-xs font-extrabold text-[#14213D] disabled:opacity-60"
                    >
                      {TEMIMA_SHIPPING_COUNTS.map((count) => (
                        <option key={count} value={count}>
                          {count === 1
                            ? `شحنة واحدة = ${
                                temimaShippingCountOf(order.shippingCount) === 1
                                  ? temimaShippingFeeAmount(order.isLarge)
                                  : temimaShippingFeeAmount(false)
                              } جنيه`
                            : `${count} شحنات = 75 × ${count} = ${temimaShippingFeeAmount(false, count)} جنيه`}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {order.monthClosed ? (
                  <span className="text-xs font-bold text-[#14213D]/70">الشهر مقفول</span>
                ) : null}
              </div>
            ) : (
              <p className="text-xs font-extrabold text-[#14213D]">
                {activeCompany === "temima"
                  ? `عدد الشحنات: ${temimaShippingCountOf(order.shippingCount)}`
                  : order.isLarge
                    ? "كبير"
                    : "عادي"}
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
