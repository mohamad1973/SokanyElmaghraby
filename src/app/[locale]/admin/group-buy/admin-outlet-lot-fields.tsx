"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Props = {
  id: string;
  productCondition: string | null;
  outletKind: string | null;
  isOutletLot: boolean;
  warrantyPeriod: string | null;
  warrantyType: string | null;
  warrantyMonths: number | null;
  defectNature: string | null;
  outletDefect: string | null;
  maxQtyPerOrder: number;
};

function initialGrade(props: Props) {
  if (props.productCondition === "SECOND" || props.outletKind === "فرز تاني" || props.isOutletLot) {
    return "SECOND";
  }
  if (props.productCondition === "FIRST" || props.outletKind === "فرز أول") {
    return "FIRST";
  }
  return "";
}

export function AdminOutletLotFields(props: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [grade, setGrade] = useState(initialGrade(props));
  const [warrantyPeriod, setWarrantyPeriod] = useState(
    props.warrantyPeriod || (props.warrantyMonths ? `${props.warrantyMonths} شهر` : ""),
  );
  const [warrantyType, setWarrantyType] = useState(props.warrantyType || "");
  const [defectNature, setDefectNature] = useState(props.defectNature || "");
  const [outletDefect, setOutletDefect] = useState(props.outletDefect || "");
  const [maxQtyPerOrder, setMaxQtyPerOrder] = useState(String(props.maxQtyPerOrder || 3));

  async function save() {
    setLoading(true);
    setMessage(null);
    if (grade === "SECOND" && !defectNature) {
      setMessage("حدد طبيعة العيب: ظاهر أو خفي.");
      setLoading(false);
      return;
    }
    if (grade === "SECOND" && !outletDefect.trim()) {
      setMessage("اكتب وصف العيب.");
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(`/api/admin/group-buy/submissions/${props.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_outlet",
          grade,
          warrantyPeriod,
          warrantyType,
          defectNature,
          outletDefect,
          maxQtyPerOrder: Number(maxQtyPerOrder) || 3,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setMessage(data.message || "فشل الحفظ");
      } else {
        setMessage("تم حفظ الفرز والضمان");
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-3 w-full max-w-xl space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-right" dir="rtl">
      <p className="text-xs font-bold text-amber-950">الفرز والضمان</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <select
          value={grade}
          onChange={(e) => setGrade(e.target.value)}
          className="w-full rounded-md border border-black/10 px-2 py-1.5 text-xs"
        >
          <option value="">الفرز</option>
          <option value="FIRST">فرز أول</option>
          <option value="SECOND">فرز تاني</option>
        </select>
        <input
          value={warrantyPeriod}
          onChange={(e) => setWarrantyPeriod(e.target.value)}
          placeholder="فترة الضمان"
          className="w-full rounded-md border border-black/10 px-2 py-1.5 text-xs"
        />
        <input
          value={warrantyType}
          onChange={(e) => setWarrantyType(e.target.value)}
          placeholder="نوع الضمان"
          className="w-full rounded-md border border-black/10 px-2 py-1.5 text-xs sm:col-span-2"
        />
        {grade === "SECOND" ? (
          <>
            <select
              value={defectNature}
              onChange={(e) => setDefectNature(e.target.value)}
              required
              className="w-full rounded-md border border-black/10 px-2 py-1.5 text-xs"
            >
              <option value="">طبيعة العيب</option>
              <option value="VISIBLE">عيب ظاهر</option>
              <option value="HIDDEN">عيب خفي</option>
            </select>
            <textarea
              value={outletDefect}
              onChange={(e) => setOutletDefect(e.target.value)}
              required
              rows={2}
              placeholder="وصف العيب"
              className="w-full rounded-md border border-black/10 px-2 py-1.5 text-xs sm:col-span-2"
            />
          </>
        ) : null}
        <label className="space-y-1 sm:col-span-2">
          <span className="block text-xs font-bold text-amber-950">أقصى كمية للحجز للفرد</span>
          <input
            value={maxQtyPerOrder}
            onChange={(e) => setMaxQtyPerOrder(e.target.value)}
            type="number"
            min={1}
            placeholder="أقصى كمية للحجز للفرد"
            className="w-full rounded-md border border-black/10 px-2 py-1.5 text-xs"
          />
          <span className="block text-[11px] text-amber-900">
            الرقم ده مش نوع الضمان. هو أقصى عدد قطع يقدر الفرد الواحد يحجزها من العرض، والافتراضي 3.
          </span>
        </label>
      </div>
      <button
        type="button"
        disabled={loading}
        onClick={() => void save()}
        className="rounded-md bg-zinc-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
      >
        حفظ التعديل
      </button>
      {message ? <p className="text-xs text-amber-900">{message}</p> : null}
    </div>
  );
}
