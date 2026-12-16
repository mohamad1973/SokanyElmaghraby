"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Props = {
  id: string;
  isOutletLot: boolean;
  outletDefect: string | null;
  outletKind: string | null;
  stampMethod: string | null;
  warrantyMonths: number | null;
  maxQtyPerOrder: number;
};

export function AdminOutletLotFields(props: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isOutletLot, setIsOutletLot] = useState(props.isOutletLot);
  const [outletDefect, setOutletDefect] = useState(props.outletDefect || "");
  const [outletKind, setOutletKind] = useState(props.outletKind || "فرز تاني");
  const [stampMethod, setStampMethod] = useState(props.stampMethod || "");
  const [warrantyMonths, setWarrantyMonths] = useState(String(props.warrantyMonths || 3));
  const [maxQtyPerOrder, setMaxQtyPerOrder] = useState(String(props.maxQtyPerOrder || 3));

  async function save() {
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/group-buy/submissions/${props.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_outlet",
          isOutletLot,
          outletDefect,
          outletKind,
          stampMethod,
          warrantyMonths: Number(warrantyMonths) || null,
          maxQtyPerOrder: Number(maxQtyPerOrder) || 3,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setMessage(data.message || "فشل الحفظ");
      } else {
        setMessage("تم حفظ حقول الأوتليت");
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-3 w-full max-w-md space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-right" dir="rtl">
      <label className="flex items-center justify-end gap-2 text-xs font-bold">
        <span>لوط أوتليت</span>
        <input type="checkbox" checked={isOutletLot} onChange={(e) => setIsOutletLot(e.target.checked)} />
      </label>
      <input
        value={outletKind}
        onChange={(e) => setOutletKind(e.target.value)}
        placeholder="النوع (فرز تاني / ريفربش / كرتونة…)"
        className="w-full rounded-md border border-black/10 px-2 py-1.5 text-xs"
      />
      <textarea
        value={outletDefect}
        onChange={(e) => setOutletDefect(e.target.value)}
        rows={2}
        placeholder="وصف العيب الظاهر للعميل والفاتورة"
        className="w-full rounded-md border border-black/10 px-2 py-1.5 text-xs"
      />
      <input
        value={stampMethod}
        onChange={(e) => setStampMethod(e.target.value)}
        placeholder="الختم (حراري بلاستيك / برشام صاج…)"
        className="w-full rounded-md border border-black/10 px-2 py-1.5 text-xs"
      />
      <div className="grid grid-cols-2 gap-2">
        <input
          value={warrantyMonths}
          onChange={(e) => setWarrantyMonths(e.target.value)}
          type="number"
          min={0}
          placeholder="شهور الضمان"
          className="w-full rounded-md border border-black/10 px-2 py-1.5 text-xs"
        />
        <input
          value={maxQtyPerOrder}
          onChange={(e) => setMaxQtyPerOrder(e.target.value)}
          type="number"
          min={1}
          placeholder="أقصى كمية/فرد"
          className="w-full rounded-md border border-black/10 px-2 py-1.5 text-xs"
        />
      </div>
      <button
        type="button"
        disabled={loading}
        onClick={() => void save()}
        className="rounded-md bg-zinc-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
      >
        حفظ أوتليت
      </button>
      {message ? <p className="text-xs text-amber-900">{message}</p> : null}
    </div>
  );
}
