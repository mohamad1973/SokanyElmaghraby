"use client";

import { useState } from "react";

import {
  TEMIMA_SHIPPING_COUNTS,
  temimaShippingCalculation,
  temimaShippingCountOf,
  temimaShippingFeeAmount,
} from "@/lib/cs/temima-shipping-fee";

export type TemimaOrderShippingValue = {
  temimaShippingFee?: number | null;
  temimaShippingCount?: number;
  temimaShippingLarge?: boolean;
  temimaShippingEditable?: boolean;
  temimaShippingMonthClosed?: boolean;
};

export function TemimaOrderShipping({
  id,
  orderNumber,
  value,
  canEdit,
  onSaved,
}: {
  id: number;
  orderNumber: string;
  value: TemimaOrderShippingValue;
  canEdit: boolean;
  onSaved: (value: TemimaOrderShippingValue) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const count = temimaShippingCountOf(value.temimaShippingCount || 1);
  const fee = value.temimaShippingFee ?? 75;

  async function save(change: { shippingCount: number } | { isLarge: boolean }) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/cs/settlement/temima-shipping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmationId: id, ...change }),
      });
      const body = (await res.json().catch(() => null)) as {
        message?: string;
        fee?: number;
        shippingCount?: number;
        isLarge?: boolean;
      } | null;
      if (!res.ok || !body || typeof body.fee !== "number") {
        setError(body?.message || "تعذر حفظ قيمة الشحن.");
        return;
      }
      onSaved({
        ...value,
        temimaShippingFee: body.fee,
        temimaShippingCount: body.shippingCount || 1,
        temimaShippingLarge: Boolean(body.isLarge),
      });
    } catch {
      setError("تعذر حفظ قيمة الشحن.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex w-fit max-w-full flex-col gap-1">
      <span className="w-fit rounded bg-[#14213D] px-2 py-1 text-xs font-extrabold text-[#FCA311]">
        قيمة الشحن: {temimaShippingCalculation(fee, count)}
      </span>
      {canEdit && value.temimaShippingEditable ? (
        <div className="no-print flex flex-wrap items-center gap-2 text-xs font-extrabold">
          <label className="flex flex-wrap items-center gap-1">
            عدد الشحنات
            <select
              aria-label={`عدد الشحنات للأوردر ${orderNumber}`}
              value={count}
              disabled={saving || Boolean(value.temimaShippingMonthClosed)}
              onChange={(event) => void save({ shippingCount: Number(event.target.value) })}
              className="max-w-full rounded border border-[#14213D]/30 bg-white px-1.5 py-1 text-xs font-bold text-[#14213D] disabled:opacity-60"
            >
              {TEMIMA_SHIPPING_COUNTS.map((option) => (
                <option key={option} value={option}>
                  {option === 1
                    ? `شحنة واحدة = ${temimaShippingFeeAmount(count === 1 && Boolean(value.temimaShippingLarge))} جنيه`
                    : `${option} شحنات = 75 × ${option} = ${75 * option} جنيه`}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={count === 1 && Boolean(value.temimaShippingLarge)}
              disabled={saving || count > 1}
              onChange={(event) => void save({ isLarge: event.target.checked })}
            />
            كبير
          </label>
          {saving ? <span>جاري الحفظ...</span> : null}
          {value.temimaShippingMonthClosed ? <span>الشهر مقفول</span> : null}
        </div>
      ) : null}
      {error ? <span className="text-xs font-bold text-red-700">{error}</span> : null}
    </div>
  );
}
