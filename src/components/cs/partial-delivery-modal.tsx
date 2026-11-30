"use client";

import { useEffect, useState } from "react";

export type PartialDeliveryMark = {
  index: number;
  outcome: "delivered" | "refused";
};

type Line = {
  index: number;
  name: string;
  quantity: number;
  lineTotal: number;
  sku?: string;
  outcome?: "delivered" | "refused" | null;
};

type Props = {
  open: boolean;
  confirmationId: number;
  wooOrderNumber?: string;
  apiPath: "/api/cs/courier-dispatch" | "/api/cs/mona-couriers";
  onClose: () => void;
  onSaved: (message: string) => void;
};

export function PartialDeliveryModal({
  open,
  confirmationId,
  wooOrderNumber,
  apiPath,
  onClose,
  onSaved,
}: Props) {
  const [lines, setLines] = useState<Line[]>([]);
  const [marks, setMarks] = useState<Record<number, "delivered" | "refused">>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !confirmationId) return;
    setLoading(true);
    setError("");
    setMarks({});
    void fetch(apiPath, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "partial-lines", confirmationId }),
    })
      .then(async (res) => {
        const body = (await res.json()) as { message?: string; lines?: Line[]; wooOrderNumber?: string };
        if (!res.ok) {
          setError(body.message || "تعذر تحميل الأصناف.");
          setLines([]);
          return;
        }
        const next = body.lines || [];
        setLines(next);
        const initial: Record<number, "delivered" | "refused"> = {};
        for (const line of next) {
          if (line.outcome === "delivered" || line.outcome === "refused") {
            initial[line.index] = line.outcome;
          }
        }
        setMarks(initial);
      })
      .catch(() => {
        setError("تعذر تحميل الأصناف.");
        setLines([]);
      })
      .finally(() => setLoading(false));
  }, [open, confirmationId, apiPath]);

  if (!open) return null;

  const successTotal = lines
    .filter((line) => marks[line.index] === "delivered")
    .reduce((sum, line) => sum + (Number(line.lineTotal) || 0), 0);
  const refuseTotal = lines
    .filter((line) => marks[line.index] === "refused")
    .reduce((sum, line) => sum + (Number(line.lineTotal) || 0), 0);
  const allMarked = lines.length > 0 && lines.every((line) => marks[line.index]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      const payload: PartialDeliveryMark[] = lines.map((line) => ({
        index: line.index,
        outcome: marks[line.index],
      }));
      const res = await fetch(apiPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "partial-delivery",
          confirmationId,
          marks: payload,
          reason: "تسليم جزئي",
        }),
      });
      const body = (await res.json()) as { message?: string; ok?: boolean };
      if (!res.ok) {
        setError(body.message || "تعذر حفظ التسليم الجزئي.");
        setSaving(false);
        return;
      }
      onSaved(body.message || "اتسجل التسليم الجزئي.");
      onClose();
    } catch {
      setError("تعذر حفظ التسليم الجزئي.");
    }
    setSaving(false);
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" dir="rtl">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 shadow-xl">
        <p className="text-sm font-extrabold text-[#14213D]">تسليم جزئي{wooOrderNumber ? ` · #${wooOrderNumber}` : ""}</p>
        <p className="mt-1 text-xs font-bold text-[#14213D]/70">
          علِّم كل صنف: تم بنجاح أو رفض. التحصيل = قيمة النجاح فقط، والرفض يبقى أوردر منفصل.
        </p>
        {loading ? <p className="mt-3 text-sm font-bold text-[#14213D]/60">جارٍ التحميل…</p> : null}
        {error ? <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">{error}</p> : null}
        {!loading && lines.length ? (
          <ul className="mt-3 space-y-2">
            {lines.map((line) => (
              <li
                key={line.index}
                className="rounded-xl border border-black/10 bg-[#F5F5F0] px-3 py-2 text-sm font-bold text-[#14213D]"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-extrabold">{line.name}</p>
                    <p className="text-xs text-[#14213D]/65">
                      كمية {line.quantity}
                      {line.lineTotal ? ` · ${line.lineTotal} ج.م` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setMarks((prev) => ({ ...prev, [line.index]: "delivered" }))}
                      className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                        marks[line.index] === "delivered"
                          ? "bg-emerald-700 text-white"
                          : "bg-white text-emerald-800 ring-1 ring-emerald-200"
                      }`}
                    >
                      تم بنجاح
                    </button>
                    <button
                      type="button"
                      onClick={() => setMarks((prev) => ({ ...prev, [line.index]: "refused" }))}
                      className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                        marks[line.index] === "refused"
                          ? "bg-red-700 text-white"
                          : "bg-white text-red-800 ring-1 ring-red-200"
                      }`}
                    >
                      رفض
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {!loading && !lines.length && !error ? (
          <p className="mt-3 text-sm font-bold text-[#14213D]/50">مفيش أصناف على الأوردر.</p>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-3 text-xs font-extrabold text-[#14213D]">
          <span className="rounded-full bg-emerald-50 px-2 py-1 text-emerald-900">نجاح: {successTotal} ج.م</span>
          <span className="rounded-full bg-red-50 px-2 py-1 text-red-800">رفض: {refuseTotal} ج.م</span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={saving || loading || !allMarked}
            onClick={() => void save()}
            className="h-10 rounded-xl bg-[#FCA311] px-4 text-sm font-extrabold text-black disabled:opacity-50"
          >
            {saving ? "جارٍ الحفظ…" : "حفظ التسليم الجزئي"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-xl bg-[#E5E5E5] px-4 text-sm font-extrabold text-[#14213D]"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}
