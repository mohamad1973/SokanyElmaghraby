"use client";

import { useEffect, useRef, useState } from "react";

import {
  NumberedNotesField,
  initialNumberedNotes,
} from "@/components/cs/numbered-notes-field";
import { ReturnTrackDrawer } from "@/components/cs/return-track-line";
import { originBadgeLabel } from "@/lib/cs/maintenance-origin";
import { cairoTodayYmd, formatCairoOrderDateTime } from "@/lib/cs/order-window";

export type Grade = "first" | "second" | "scrap";
export type TechUsage = "new" | "used";

export type PanelReview = {
  destination: string;
  grade: Grade | null;
  techNote: string;
  deliveredToMaintenanceAt: string | null;
  receivedFromMaintenanceAt: string | null;
  shelfAt: string | null;
  defects: string[];
  defectOther?: string;
  label: string;
  usage: TechUsage | null;
  priority?: boolean;
};

export type PanelTicketBadge = {
  id: number;
  statusLabel: string;
  wooOrderNumber: string;
};

export type PanelRow = {
  trackingNumber: string;
  productId?: number | null;
  productName?: string;
  productCode?: string;
  wooOrderNumber: string;
  customerName: string;
  phone: string;
  product: string;
  day: string;
  note: string;
  openedAt: string | null;
  statusLabel: string;
  origin?: "shipping_return" | "unsold_stock";
  deskTicket?: PanelTicketBadge | null;
  deskTickets?: PanelTicketBadge[];
  review: PanelReview | null;
  priority?: boolean;
};

function panelKey(row: PanelRow) {
  return row.productId != null ? `${row.trackingNumber}:${row.productId}` : row.trackingNumber;
}

export type VariancePayload = {
  delivered: number;
  graded: number;
  returned: number;
  missing: Array<{
    trackingNumber: string;
    wooOrderNumber: string;
    status: string;
    grade: Grade | null;
    deliveredAt: string | null;
    receivedAt: string | null;
  }>;
};

const GRADE_OPTIONS: Array<{ id: Grade; label: string }> = [
  { id: "first", label: "فرز أول" },
  { id: "second", label: "فرز ثاني" },
  { id: "scrap", label: "هالك" },
];

const GRADE_LABEL: Record<Grade, string> = {
  first: "فرز أول",
  second: "فرز ثاني",
  scrap: "هالك",
};

const USAGE_OPTIONS: Array<{ id: TechUsage; label: string }> = [
  { id: "new", label: "جديد" },
  { id: "used", label: "مستخدم" },
];

const USAGE_LABEL: Record<TechUsage, string> = {
  new: "جديد",
  used: "مستخدم",
};

const TECH_SELECT_CLASS =
  "rounded-xl border border-black/10 bg-white px-3 py-1.5 text-xs font-extrabold text-[#14213D]";

const DEFECT_AR: Record<string, string> = {
  break: "كسر",
  power: "فاصل بور",
  disassembled: "مفكك",
  dented: "مخبوط",
  manufacturing: "عيب صناعة",
  other: "أخرى",
};

export function defectsAr(defects: string[], defectOther = "") {
  const note = String(defectOther || "").trim();
  return defects
    .map((d) => {
      if (d === "other") return note ? `أخرى: ${note}` : DEFECT_AR.other;
      return DEFECT_AR[d] || d;
    })
    .filter(Boolean)
    .join("، ");
}

export function NoteModal({
  trackingNumber,
  initial,
  onClose,
  onSaved,
}: {
  trackingNumber: string;
  initial: string;
  onClose: () => void;
  onSaved: (note: string) => void;
}) {
  const [text, setText] = useState(() => initialNumberedNotes(initial));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/cs/maintenance/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "note", trackingNumber, note: text }),
      });
      const body = (await response.json()) as { message?: string; note?: string };
      if (!response.ok) {
        setError(body.message || "تعذر حفظ الملاحظة.");
        return;
      }
      onSaved(body.note || text);
      onClose();
    } catch {
      setError("تعذر حفظ الملاحظة.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4" dir="rtl">
      <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-xl">
        <h3 className="text-base font-extrabold text-[#14213D]">ملاحظة المرتجع</h3>
        <p className="text-xs font-bold text-[#14213D]/60">{trackingNumber}</p>
        <p className="text-[11px] font-bold text-[#14213D]/60">
          دبل كليك على الملاحظات يضيف سطر جديد بالرقم التالي.
        </p>
        <NumberedNotesField
          value={text}
          onChange={setText}
          showLabel={false}
          rows={5}
          className="min-h-28 w-full rounded-xl border border-black/10 px-3 py-2 text-sm font-bold text-[#14213D] outline-none focus:border-[#FCA311]"
        />
        {error ? <p className="text-sm font-bold text-red-700">{error}</p> : null}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="flex-1 rounded-xl bg-[#FCA311] px-3 py-2 text-sm font-extrabold text-black disabled:opacity-60"
          >
            {saving ? "جارٍ الحفظ…" : "حفظ"}
          </button>
          <button type="button" onClick={onClose} className="flex-1 rounded-xl bg-[#14213D] px-3 py-2 text-sm font-extrabold text-white">
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}

export function TechPanel({
  rows,
  onChanged,
  onOpenTicket,
}: {
  rows: PanelRow[];
  onChanged: () => void;
  onOpenTicket?: (tickets: PanelTicketBadge[]) => void;
}) {
  type OriginFilter = "all" | "shipping_return" | "unsold_stock";
  const [originFilter, setOriginFilter] = useState<OriginFilter>("all");
  // Keep every maintenance card in the day range — graded stays visible with badge + edit.
  const pending = rows.filter((row) => {
    if (row.review?.destination !== "maintenance") return false;
    if (originFilter === "unsold_stock") return row.origin === "unsold_stock";
    if (originFilter === "shipping_return") return row.origin !== "unsold_stock";
    return true;
  }).slice().sort((a, b) => Number(Boolean(b.review?.priority)) - Number(Boolean(a.review?.priority)));
  const [busy, setBusy] = useState<string>("");
  const [draft, setDraft] = useState<
    Record<string, { grade: Grade | ""; usage: TechUsage | ""; techNote: string }>
  >({});

  function stateFor(row: PanelRow) {
    const key = panelKey(row);
    return (
      draft[key] || {
        grade: (row.review?.grade || "") as Grade | "",
        usage: (row.review?.usage || "") as TechUsage | "",
        techNote: row.review?.techNote || "",
      }
    );
  }

  async function saveGrade(row: PanelRow) {
    const state = stateFor(row);
    const usage = row.origin === "unsold_stock" ? "new" : state.usage;
    if (!state.grade || !usage) return;
    const key = panelKey(row);
    setBusy(key);
    try {
      const productName = (row.productName || row.product || "").split(" · ")[0]?.trim() || "";
      const productCode = (row.productCode || "").trim();
      const response = await fetch("/api/cs/maintenance/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "grade",
          trackingNumber: row.trackingNumber,
          grade: state.grade,
          usage,
          techNote: state.techNote,
          ...(row.productId != null ? { productId: row.productId } : {}),
          ...(productName ? { productName } : {}),
          ...(productCode ? { productCode } : {}),
        }),
      });
      if (response.ok) {
        setDraft((cur) => {
          const next = { ...cur };
          delete next[key];
          return next;
        });
        onChanged();
      }
    } finally {
      setBusy("");
    }
  }

  async function clearGrade(row: PanelRow) {
    const key = panelKey(row);
    setBusy(key);
    try {
      const response = await fetch("/api/cs/maintenance/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "clear-grade",
          trackingNumber: row.trackingNumber,
          ...(row.productId != null ? { productId: row.productId } : {}),
        }),
      });
      if (response.ok) {
        setDraft((cur) => ({
          ...cur,
          [key]: {
            grade: "",
            usage: (row.review?.usage || "") as TechUsage | "",
            techNote: row.review?.techNote || "",
          },
        }));
        onChanged();
      }
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-3 p-4" dir="rtl">
      <p className="text-sm font-bold text-[#14213D]/70">
        المسلم للصيانة فقط — بعد الحفظ الكارت يفضل ظاهر ومحفوظ؛ تعديل يعيد الاختيار. كل منتج كارت لوحده.
      </p>
      <label className="inline-flex flex-col text-xs font-extrabold text-[#14213D]">
        أصل القطعة
        <select
          value={originFilter}
          onChange={(e) => setOriginFilter(e.target.value as OriginFilter)}
          className="mt-1 rounded-xl border border-black/10 bg-white px-3 py-2 text-sm font-bold"
        >
          <option value="all">الكل</option>
          <option value="shipping_return">مرتجع شحن</option>
          <option value="unsold_stock">مخزن أونلاين / معيب</option>
        </select>
      </label>
      {pending.length ? (
        <div className="space-y-3">
          {pending.map((row) => {
            const state = stateFor(row);
            const key = panelKey(row);
            const savedGrade = row.review?.grade;
            const received = Boolean(row.review?.receivedFromMaintenanceAt);
            const lockedSaved = Boolean(savedGrade) && !received;
            const readOnlySaved = Boolean(savedGrade) && received;
            const tickets =
              row.deskTickets && row.deskTickets.length
                ? row.deskTickets
                : row.deskTicket
                  ? [row.deskTicket]
                  : [];
            const title = row.productName || row.product || "—";
            const defectText = defectsAr(row.review?.defects || [], row.review?.defectOther || "");
            return (
              <article key={key} className="w-full rounded-2xl bg-[#F5F5F0] p-3 ring-1 ring-black/5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="break-words text-base font-extrabold text-[#14213D]">{title}</p>
                    {row.productCode ? (
                      <p className="text-xs font-bold text-[#14213D]/60" dir="ltr">
                        {row.productCode}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2">
                      {row.review?.priority ? (
                        <span className="rounded-full bg-red-700 px-2 py-0.5 text-[11px] font-extrabold text-white">
                          أولوية
                        </span>
                      ) : null}
                      {tickets.length ? (
                        <button
                          type="button"
                          title="فتح تكت الاستقبال"
                          onClick={() => onOpenTicket?.(tickets)}
                          className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-extrabold text-white"
                        >
                          تكت
                        </button>
                      ) : null}
                      <span className="text-sm font-extrabold text-[#14213D]">
                        #{row.wooOrderNumber || "—"}
                      </span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#14213D] ring-1 ring-black/10">
                        {row.statusLabel || "—"}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                          row.origin === "unsold_stock"
                            ? "bg-[#FCA311] text-black"
                            : "bg-white text-[#14213D] ring-1 ring-black/10"
                        }`}
                      >
                        {originBadgeLabel(
                          row.origin === "unsold_stock" ? "unsold_stock" : "shipping_return",
                          row.review?.usage || null,
                        )}
                      </span>
                      {savedGrade ? (
                        <>
                          <span className="rounded-full bg-[#E6B325] px-2 py-0.5 text-[11px] font-extrabold text-black">
                            محفوظ · {GRADE_LABEL[savedGrade]}
                            {row.review?.usage ? ` · ${USAGE_LABEL[row.review.usage]}` : ""}
                          </span>
                          {received ? (
                            <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#14213D]/70 ring-1 ring-black/10">
                              تم استلام العائد
                            </span>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                    {row.origin === "unsold_stock" ? (
                      <p className="text-sm font-bold text-[#14213D]/80">
                        مخزن أونلاين — بدون عميل (معيب قبل التغليف)
                      </p>
                    ) : (
                      <>
                        <p className="text-sm font-bold text-[#14213D]/80">{row.customerName || "—"}</p>
                        {row.phone ? (
                          <p className="text-sm font-extrabold text-[#14213D]" dir="ltr">
                            {row.phone}
                          </p>
                        ) : null}
                      </>
                    )}
                    {defectText || row.note ? (
                      <p className="text-xs font-bold text-[#14213D]/75">
                        {defectText ? `العيب: ${defectText}` : ""}
                        {defectText && row.note ? " · " : ""}
                        {row.note ? `ملاحظة: ${row.note}` : ""}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#14213D]/70">
                      <span dir="ltr">{row.trackingNumber}</span>
                      <ReturnTrackDrawer trackingNumber={row.trackingNumber} forceShow />
                      <span>
                        استلام: {formatCairoOrderDateTime(row.review?.deliveredToMaintenanceAt).absolute}
                      </span>
                    </div>
                  </div>
                </div>
                {lockedSaved || readOnlySaved ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {row.review?.techNote ? (
                      <p className="min-w-0 flex-1 text-xs font-bold text-[#14213D]/70">{row.review.techNote}</p>
                    ) : (
                      <span className="min-w-0 flex-1" />
                    )}
                    {lockedSaved ? (
                      <button
                        type="button"
                        disabled={busy === key}
                        onClick={() => void clearGrade(row)}
                        className="shrink-0 rounded-full bg-[#14213D] px-4 py-1.5 text-xs font-extrabold text-white disabled:opacity-40"
                      >
                        {busy === key ? "…" : "تعديل"}
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <>
                    <div className="mt-3 flex flex-wrap items-end gap-2">
                      <label className="text-[11px] font-extrabold text-[#14213D]">
                        الفرز
                        <select
                          aria-label="الفرز"
                          className={`mt-1 block ${TECH_SELECT_CLASS}`}
                          value={state.grade}
                          onChange={(e) =>
                            setDraft((cur) => ({
                              ...cur,
                              [key]: { ...state, grade: e.target.value as Grade | "" },
                            }))
                          }
                        >
                          <option value="">اختَر الفرز</option>
                          {GRADE_OPTIONS.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      {row.origin === "unsold_stock" ? (
                        <span className="rounded-full bg-[#FCA311]/30 px-3 py-1.5 text-[11px] font-extrabold text-[#14213D]">
                          الاستخدام: مخزن أونلاين (لم يُبع)
                        </span>
                      ) : (
                        <label className="text-[11px] font-extrabold text-[#14213D]">
                          الاستخدام
                          <select
                            aria-label="الاستخدام"
                            className={`mt-1 block ${TECH_SELECT_CLASS}`}
                            value={state.usage}
                            onChange={(e) =>
                              setDraft((cur) => ({
                                ...cur,
                                [key]: { ...state, usage: e.target.value as TechUsage | "" },
                              }))
                            }
                          >
                            <option value="">اختَر الاستخدام</option>
                            {USAGE_OPTIONS.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        value={state.techNote}
                        onChange={(e) =>
                          setDraft((cur) => ({
                            ...cur,
                            [key]: { ...state, techNote: e.target.value },
                          }))
                        }
                        className="min-w-0 flex-1 rounded-lg border border-black/10 bg-white px-2 py-1.5 text-xs font-bold"
                        placeholder="ملاحظة فني (اختياري)"
                      />
                      <button
                        type="button"
                        disabled={
                          !state.grade ||
                          (row.origin !== "unsold_stock" && !state.usage) ||
                          busy === key
                        }
                        onClick={() => void saveGrade(row)}
                        className="shrink-0 rounded-full bg-[#14213D] px-4 py-1.5 text-xs font-extrabold text-white disabled:opacity-40"
                      >
                        {busy === key ? "…" : "حفظ"}
                      </button>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <p className="rounded-2xl bg-[#F5F5F0] px-3 py-6 text-center text-sm font-bold text-[#14213D]/50">
          مفيش قطع مسلّمة للصيانة في المدى.
        </p>
      )}
    </div>
  );
}

export function ReceiveAndShelfPanel({
  rows,
  onChanged,
}: {
  rows: PanelRow[];
  onChanged: () => void;
}) {
  const ready = rows.filter(
    (row) =>
      row.review?.destination === "maintenance" &&
      row.review.grade &&
      !row.review.receivedFromMaintenanceAt,
  );
  const firstReturned = rows.filter(
    (row) =>
      row.review?.destination === "maintenance" &&
      row.review.grade === "first" &&
      row.review.receivedFromMaintenanceAt &&
      !row.review.shelfAt,
  );
  const recentlyReceived = rows
    .filter(
      (row) =>
        row.review?.destination === "maintenance" &&
        row.review.grade &&
        row.review.receivedFromMaintenanceAt,
    )
    .sort((a, b) =>
      String(b.review?.receivedFromMaintenanceAt || "").localeCompare(
        String(a.review?.receivedFromMaintenanceAt || ""),
      ),
    );
  const [busy, setBusy] = useState(false);
  const [busyTrack, setBusyTrack] = useState("");

  async function receiveAll() {
    if (!ready.length) return;
    setBusy(true);
    try {
      await fetch("/api/cs/maintenance/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "receive",
          items: ready.map((r) => ({
            trackingNumber: r.trackingNumber,
            productId: r.productId ?? null,
          })),
        }),
      });
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function receiveOne(row: PanelRow) {
    const key = panelKey(row);
    setBusyTrack(key);
    try {
      await fetch("/api/cs/maintenance/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "receive",
          items: [{ trackingNumber: row.trackingNumber, productId: row.productId ?? null }],
        }),
      });
      onChanged();
    } finally {
      setBusyTrack("");
    }
  }

  async function shelfOne(row: PanelRow) {
    setBusy(true);
    try {
      await fetch("/api/cs/maintenance/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "shelf",
          trackingNumber: row.trackingNumber,
          ...(row.productId != null ? { productId: row.productId } : {}),
        }),
      });
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 border-t border-black/10 p-4" dir="rtl">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-base font-extrabold text-[#14213D]">عائد من الصيانة — بانتظار الاستلام</p>
            <p className="text-xs font-bold text-[#14213D]/60">
              مصنَّف فرز أول / أوتليت / هالك ولسه ما استلمتوش من الفني: {ready.length}
            </p>
          </div>
          <button
            type="button"
            disabled={!ready.length || busy}
            onClick={() => void receiveAll()}
            className="rounded-full bg-[#14213D] px-4 py-2 text-xs font-extrabold text-white disabled:opacity-40"
          >
            استلام الكل
          </button>
        </div>
        {ready.length ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-right text-sm">
              <thead className="bg-[#F5F5F0] text-xs font-extrabold">
                <tr>
                  <th className="px-2 py-2">البوليصة</th>
                  <th className="px-2 py-2">المسار</th>
                  <th className="px-2 py-2">الأوردر</th>
                  <th className="px-2 py-2">المنتج</th>
                  <th className="px-2 py-2">التصنيف</th>
                  <th className="px-2 py-2">ملاحظة فني</th>
                  <th className="px-2 py-2">استلام</th>
                </tr>
              </thead>
              <tbody>
                {ready.map((row) => {
                  const key = panelKey(row);
                  return (
                    <tr key={key} className="border-t border-black/5">
                      <td className="px-2 py-2 font-bold" dir="ltr">
                        {row.trackingNumber}
                      </td>
                      <td className="px-2 py-2">
                        <ReturnTrackDrawer trackingNumber={row.trackingNumber} forceShow />
                      </td>
                      <td className="px-2 py-2">{row.wooOrderNumber || "—"}</td>
                      <td className="px-2 py-2">{row.product || "—"}</td>
                      <td className="px-2 py-2 font-extrabold">
                        {row.review?.grade ? GRADE_LABEL[row.review.grade] : "—"}
                      </td>
                      <td className="px-2 py-2 text-xs">{row.review?.techNote || "—"}</td>
                      <td className="px-2 py-2">
                        <button
                          type="button"
                          disabled={busy || busyTrack === key}
                          onClick={() => void receiveOne(row)}
                          className="rounded-full bg-[#E6B325] px-3 py-1 text-xs font-extrabold text-black disabled:opacity-40"
                        >
                          {busyTrack === key ? "…" : "استلام"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-xl bg-[#F5F5F0] px-3 py-4 text-center text-sm font-bold text-[#14213D]/50">
            مفيش مرتجعات مصنَّفة بانتظار الاستلام.
          </p>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-extrabold text-[#14213D]">فرز أول — ضع على الرف ({firstReturned.length})</p>
        {firstReturned.length ? (
          firstReturned.map((row) => (
            <div
              key={panelKey(row)}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F5F5F0] px-3 py-2"
            >
              <span className="text-sm font-bold">
                {row.trackingNumber} · {row.product || row.wooOrderNumber}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void shelfOne(row)}
                className="rounded-full bg-emerald-700 px-3 py-1 text-xs font-extrabold text-white"
              >
                على الرف
              </button>
            </div>
          ))
        ) : (
          <p className="text-xs font-bold text-[#14213D]/50">مفيش فرز أول جاهز للرف.</p>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-extrabold text-[#14213D]">تم الاستلام من الصيانة ({recentlyReceived.length})</p>
        <div className="overflow-x-auto">
          <table className="min-w-full text-right text-sm">
            <thead className="bg-[#F5F5F0] text-xs font-extrabold">
              <tr>
                <th className="px-2 py-2">البوليصة</th>
                <th className="px-2 py-2">التصنيف</th>
                <th className="px-2 py-2">وقت الاستلام</th>
                <th className="px-2 py-2">الوجهة التالية</th>
              </tr>
            </thead>
            <tbody>
              {recentlyReceived.length ? (
                recentlyReceived.map((row) => {
                  const grade = row.review?.grade;
                  const next =
                    grade === "first"
                      ? row.review?.shelfAt
                        ? "على الرف"
                        : "بانتظار الرف"
                      : grade === "second"
                        ? "أوتليت / حسابات"
                        : grade === "scrap"
                          ? "هالك / حسابات"
                          : "—";
                  return (
                    <tr key={`recv-${panelKey(row)}`} className="border-t border-black/5">
                      <td className="px-2 py-2 font-bold" dir="ltr">
                        {row.trackingNumber}
                        {row.product ? (
                          <span className="mt-0.5 block text-[11px] font-bold text-[#14213D]/60">{row.product}</span>
                        ) : null}
                      </td>
                      <td className="px-2 py-2">{grade ? GRADE_LABEL[grade] : "—"}</td>
                      <td className="px-2 py-2 text-xs">
                        {row.review?.receivedFromMaintenanceAt
                          ? formatCairoOrderDateTime(row.review.receivedFromMaintenanceAt).absolute
                          : "—"}
                      </td>
                      <td className="px-2 py-2 text-xs font-bold">{next}</td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={4} className="px-3 py-4 text-center font-bold text-[#14213D]/50">
                    لسه مفيش استلامات في المدى.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

type CashPayoutRow = {
  ticketId: number;
  productName: string;
  customerName: string;
  toPhone: string;
  toMethodLabel: string;
  instapayName: string;
  amount: number;
  shippingDeduct: number;
  net: number;
  status: string;
  statusLabel: string;
  note: string;
  wooOrderNumber: string;
  centerName: string;
  requestedAt: string | null;
  returnNumber?: string;
  customerCode?: string;
  orderValue?: number;
};

function escapeCashHtml(value: string) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function printOpenedWindow(win: Window) {
  const run = () => {
    win.focus();
    win.print();
  };
  if (win.document.readyState === "complete") {
    win.requestAnimationFrame(() => {
      win.setTimeout(run, 0);
    });
    return;
  }
  win.addEventListener("load", run, { once: true });
}

function printCashDay(day: string, rows: CashPayoutRow[]) {
  const win = window.open("", "_blank");
  if (!win) return false;
  const blocks = rows
    .map((row) => {
      const lines: string[] = [];
      lines.push(
        `<strong>تكت #${row.ticketId}</strong>${row.wooOrderNumber ? ` · أوردر #${escapeCashHtml(row.wooOrderNumber)}` : ""}`,
      );
      if (row.orderValue) lines.push(`قيمة الأوردر: ${row.orderValue} ج.م`);
      lines.push(`العميل: ${escapeCashHtml(row.customerName || "—")}`);
      lines.push(`قيمة المرتد: ${row.net || row.amount || 0} ج.م`);
      lines.push(
        `التحويل: <span dir="ltr">${escapeCashHtml(row.toPhone || "—")}</span> · ${escapeCashHtml(row.toMethodLabel || "—")}${
          row.instapayName ? ` · ${escapeCashHtml(row.instapayName)}` : ""
        }`,
      );
      if (row.returnNumber) lines.push(`رقم المرتد: ${escapeCashHtml(row.returnNumber)}`);
      if (row.customerCode) lines.push(`كود العميل: ${escapeCashHtml(row.customerCode)}`);
      lines.push(`الحالة: ${escapeCashHtml(row.statusLabel || row.status)}`);
      return `<div class="block">${lines.map((line) => `<div>${line}</div>`).join("")}</div>`;
    })
    .join("");
  win.document.write(`<!doctype html><html dir="rtl"><head><title>مرتد حسابات ${escapeCashHtml(day)}</title>
    <style>
      body{font-family:Tahoma,Arial,sans-serif;padding:16px}
      h1{font-size:18px;text-align:center}
      .block{border:1px solid #333;padding:10px;margin:0 0 10px;page-break-inside:avoid;font-size:13px;line-height:1.6}
    </style></head><body>
    <h1>مرتد نقدي — حسابات الشركة</h1>
    <p style="text-align:center">يوم ${escapeCashHtml(day)} · عدد: ${rows.length}</p>
    ${blocks || "<p style='text-align:center'>مفيش صفوف.</p>"}
    </body></html>`);
  win.document.close();
  printOpenedWindow(win);
  return true;
}

function CashPayoutAccountsSection() {
  const [status, setStatus] = useState<"pending" | "paid" | "all">("pending");
  const [printDay, setPrintDay] = useState(cairoTodayYmd());
  const [rows, setRows] = useState<CashPayoutRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [draftCodes, setDraftCodes] = useState<Record<number, { returnNumber: string; customerCode: string }>>({});
  const codeTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  async function load(nextStatus = status) {
    setLoading(true);
    setMessage("");
    try {
      const res = await fetch(`/api/cs/cash-payout-report?status=${nextStatus}`, { cache: "no-store" });
      const body = (await res.json()) as { message?: string; rows?: CashPayoutRow[] };
      if (!res.ok) {
        setMessage(body.message || "تعذر تحميل المرتدات.");
        setRows([]);
        return;
      }
      const nextRows = Array.isArray(body.rows) ? body.rows : [];
      setRows(nextRows);
      setDraftCodes(
        Object.fromEntries(
          nextRows.map((row) => [
            row.ticketId,
            { returnNumber: row.returnNumber || "", customerCode: row.customerCode || "" },
          ]),
        ),
      );
    } catch {
      setMessage("تعذر تحميل المرتدات.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  async function markPaid(ticketId: number) {
    setBusyId(ticketId);
    setMessage("");
    try {
      const res = await fetch("/api/cs/cash-payout-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark-paid", ticketId }),
      });
      const body = (await res.json()) as { message?: string };
      if (!res.ok) {
        setMessage(body.message || "تعذر تعليم المدفوع.");
        return;
      }
      setMessage("اتعلّم المرتد كمدفوع.");
      await load();
    } catch {
      setMessage("تعذر تعليم المدفوع.");
    } finally {
      setBusyId(null);
    }
  }

  async function persistCodes(ticketId: number, next: { returnNumber: string; customerCode: string }) {
    try {
      const res = await fetch("/api/cs/cash-payout-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save-codes",
          ticketId,
          returnNumber: next.returnNumber,
          customerCode: next.customerCode,
        }),
      });
      const body = (await res.json()) as {
        message?: string;
        returnNumber?: string;
        customerCode?: string;
      };
      if (!res.ok) {
        setMessage(body.message || "تعذر حفظ رقم المرتد/كود العميل.");
        return;
      }
      setRows((prev) =>
        prev.map((row) =>
          row.ticketId === ticketId
            ? {
                ...row,
                returnNumber: body.returnNumber || "",
                customerCode: body.customerCode || "",
              }
            : row,
        ),
      );
    } catch {
      setMessage("تعذر حفظ رقم المرتد/كود العميل.");
    }
  }

  function scheduleCodes(ticketId: number, next: { returnNumber: string; customerCode: string }) {
    setDraftCodes((prev) => ({ ...prev, [ticketId]: next }));
    if (codeTimers.current[ticketId]) clearTimeout(codeTimers.current[ticketId]);
    codeTimers.current[ticketId] = setTimeout(() => {
      void persistCodes(ticketId, next);
    }, 600);
  }

  async function runPrintDay() {
    setMessage("");
    const day = printDay || cairoTodayYmd();
    try {
      const qs = new URLSearchParams({ from: day, to: day, status: "all" });
      const res = await fetch(`/api/cs/cash-payout-report?${qs}`, { cache: "no-store" });
      const body = (await res.json()) as { message?: string; rows?: CashPayoutRow[] };
      if (!res.ok) {
        setMessage(body.message || "تعذر تحميل يوم الطباعة.");
        return;
      }
      const nextRows = body.rows || [];
      if (!nextRows.length) {
        setMessage(
          rows.length
            ? "اليوم المطلوب مالوش صفوف. القائمة الحالية لأيام تانية."
            : "مفيش صفوف للطباعة في اليوم ده.",
        );
        return;
      }
      if (!printCashDay(day, nextRows)) {
        setMessage("المتصفح منع نافذة الطباعة.");
      }
    } catch {
      setMessage("تعذر تحميل يوم الطباعة.");
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-[#0D9488]/30 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-[#14213D]">مرتد نقدي — مدفوعات للعملاء</h3>
          <p className="text-xs font-bold text-[#14213D]/65">
            تحويلات حسابات الشركة للعميل من تذاكر الاستقبال. علّم مدفوع بعد التحويل.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {([
            ["pending", "معلّق"],
            ["paid", "مدفوع"],
            ["all", "الكل"],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatus(id)}
              className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                status === id ? "bg-[#0D9488] text-white" : "bg-[#F5F5F0] text-[#14213D]"
              }`}
            >
              {label}
            </button>
          ))}
          <input
            type="date"
            value={printDay}
            onChange={(e) => setPrintDay(e.target.value)}
            className="h-8 rounded-full border border-[#E5E5E5] bg-[#F5F5F0] px-2 text-xs font-bold"
          />
          <button
            type="button"
            onClick={() => void runPrintDay()}
            className="rounded-full bg-[#FCA311] px-3 py-1 text-xs font-extrabold text-black"
          >
            طباعة اليوم
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-full bg-[#14213D] px-3 py-1 text-xs font-extrabold text-white"
          >
            تحديث
          </button>
        </div>
      </div>
      {message ? <p className="text-xs font-bold text-[#14213D]">{message}</p> : null}
      {loading ? <p className="text-xs font-bold text-[#14213D]/60">جارٍ التحميل…</p> : null}
      <ul className="space-y-2">
        {rows.map((row) => {
          const draft = draftCodes[row.ticketId] || {
            returnNumber: row.returnNumber || "",
            customerCode: row.customerCode || "",
          };
          return (
            <li
              key={row.ticketId}
              className="rounded-xl bg-[#F5F5F0] px-3 py-2 text-sm font-bold text-[#14213D]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-[16rem] flex-1 space-y-1">
                  <p className="font-extrabold">
                    تكت #{row.ticketId}
                    {row.wooOrderNumber ? ` · أوردر #${row.wooOrderNumber}` : ""}
                    {row.centerName ? ` · ${row.centerName}` : ""}
                  </p>
                  <p>
                    {row.customerName}
                    {row.toPhone ? (
                      <>
                        {" "}
                        · <span dir="ltr">{row.toPhone}</span>
                      </>
                    ) : null}
                    {row.toMethodLabel ? ` · ${row.toMethodLabel}` : ""}
                    {row.instapayName ? ` · ${row.instapayName}` : ""}
                  </p>
                  <p>
                    صافي {row.net} ج.م
                    {row.orderValue ? ` · قيمة أوردر ${row.orderValue}` : ""}
                    {row.statusLabel ? ` · ${row.statusLabel}` : ""}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      className="h-8 rounded-lg border border-[#E5E5E5] bg-white px-2 text-xs font-bold"
                      dir="ltr"
                      placeholder="رقم المرتد"
                      value={draft.returnNumber}
                      onChange={(e) =>
                        scheduleCodes(row.ticketId, {
                          returnNumber: e.target.value,
                          customerCode: draft.customerCode,
                        })
                      }
                      onBlur={() => {
                        if (codeTimers.current[row.ticketId]) clearTimeout(codeTimers.current[row.ticketId]);
                        void persistCodes(row.ticketId, draft);
                      }}
                    />
                    <input
                      className="h-8 rounded-lg border border-[#E5E5E5] bg-white px-2 text-xs font-bold"
                      dir="ltr"
                      placeholder="كود العميل"
                      value={draft.customerCode}
                      onChange={(e) =>
                        scheduleCodes(row.ticketId, {
                          returnNumber: draft.returnNumber,
                          customerCode: e.target.value,
                        })
                      }
                      onBlur={() => {
                        if (codeTimers.current[row.ticketId]) clearTimeout(codeTimers.current[row.ticketId]);
                        void persistCodes(row.ticketId, draft);
                      }}
                    />
                  </div>
                </div>
                {row.status === "pending" ? (
                  <button
                    type="button"
                    disabled={busyId === row.ticketId}
                    onClick={() => void markPaid(row.ticketId)}
                    className="rounded-full bg-emerald-700 px-3 py-1.5 text-xs font-extrabold text-white disabled:opacity-60"
                  >
                    {busyId === row.ticketId ? "…" : "مدفوع"}
                  </button>
                ) : (
                  <span className="rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-extrabold text-emerald-900">
                    استرد
                  </span>
                )}
              </div>
            </li>
          );
        })}
        {!loading && !rows.length ? (
          <li className="text-xs font-bold text-[#14213D]/50">مفيش مرتدات في الحالة دي.</li>
        ) : null}
      </ul>
    </section>
  );
}


export function AccountingPanel({ rows }: { rows: PanelRow[] }) {
  const second = rows.filter(
    (row) =>
      row.review?.destination === "maintenance" &&
      row.review.grade === "second" &&
      row.review.receivedFromMaintenanceAt,
  );
  const scrap = rows.filter(
    (row) =>
      row.review?.destination === "maintenance" &&
      row.review.grade === "scrap" &&
      row.review.receivedFromMaintenanceAt,
  );

  function printBlock(kind: "second" | "scrap") {
    const list = kind === "second" ? second : scrap;
    const title =
      kind === "second"
        ? "حسابات الصيانة — فرز ثاني → أوتليت (ERP)"
        : "حسابات الصيانة — هالك → مخزن صيانة هالك (ERP)";
    const win = window.open("", "_blank");
    if (!win) return;
    const rowsHtml = list
      .map(
        (row) =>
          `<tr>
            <td>${row.day}</td>
            <td>${row.trackingNumber}</td>
            <td>${row.wooOrderNumber || ""}</td>
            <td>${row.customerName || ""}</td>
            <td>${row.product || ""}</td>
            <td>${defectsAr(row.review?.defects || [], row.review?.defectOther || "")}</td>
            <td>${row.note || ""}</td>
            <td>${row.review?.techNote || ""}</td>
            <td>${row.review?.receivedFromMaintenanceAt ? formatCairoOrderDateTime(row.review.receivedFromMaintenanceAt).absolute : ""}</td>
          </tr>`,
      )
      .join("");
    win.document.write(`<!doctype html><html dir="rtl"><head><title>${title}</title>
      <style>
        body{font-family:Tahoma,Arial,sans-serif;padding:12px}
        table{width:100%;border-collapse:collapse;font-size:12px}
        th,td{border:1px solid #000;padding:4px;text-align:right}
        h1{font-size:18px;text-align:center}
      </style></head><body>
      <h1>${title}</h1>
      <p style="text-align:center">عدد الصفوف: ${list.length} — للترحيل على نظام ERP المستقل</p>
      <table><thead><tr>
        <th>اليوم</th><th>البوليصة</th><th>الأوردر</th><th>العميل</th><th>المنتج</th>
        <th>العيوب</th><th>ملاحظة استلام</th><th>ملاحظة فني</th><th>استلام من الصيانة</th>
      </tr></thead><tbody>${rowsHtml || `<tr><td colspan="9">لا بيانات</td></tr>`}</tbody></table>
      </body></html>`);
    win.document.close();
    win.focus();
    win.print();
  }

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <CashPayoutAccountsSection />
      <p className="text-sm font-bold text-[#14213D]/70">
        قوائم للترحيل على ERP المستقل (أوتليت وهالك) — بدون تحويل داخلي لمخزن العاشر.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => printBlock("second")}
          className="rounded-full bg-[#FCA311] px-4 py-2 text-xs font-extrabold text-black"
        >
          طباعة فرز ثاني ({second.length})
        </button>
        <button
          type="button"
          onClick={() => printBlock("scrap")}
          className="rounded-full bg-[#14213D] px-4 py-2 text-xs font-extrabold text-white"
        >
          طباعة هالك ({scrap.length})
        </button>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section>
          <h3 className="mb-2 text-sm font-extrabold">فرز ثاني — أوتليت ERP</h3>
          <ul className="space-y-1 text-sm">
            {second.map((row) => (
              <li key={row.trackingNumber} className="rounded-lg bg-[#F5F5F0] px-2 py-1 font-bold">
                {row.trackingNumber} · {row.product || row.wooOrderNumber}
              </li>
            ))}
            {!second.length ? <li className="text-[#14213D]/50">لا صفوف</li> : null}
          </ul>
        </section>
        <section>
          <h3 className="mb-2 text-sm font-extrabold">هالك — ERP</h3>
          <ul className="space-y-1 text-sm">
            {scrap.map((row) => (
              <li key={row.trackingNumber} className="rounded-lg bg-[#F5F5F0] px-2 py-1 font-bold">
                {row.trackingNumber} · {row.product || row.wooOrderNumber}
              </li>
            ))}
            {!scrap.length ? <li className="text-[#14213D]/50">لا صفوف</li> : null}
          </ul>
        </section>
      </div>
    </div>
  );
}

export function VariancePanel({ variance }: { variance: VariancePayload | null }) {
  if (!variance) return null;
  const statusAr: Record<string, string> = {
    pending_grade: "لسه متصنّفش",
    pending_return: "اتصنّف ومترجعش",
    returned: "راجع",
    ok: "تمام",
  };
  return (
    <div className="space-y-3 p-4" dir="rtl">
      <div className="flex flex-wrap gap-3 text-sm font-extrabold">
        <span className="rounded-full bg-[#F5F5F0] px-3 py-1">مسلّم: {variance.delivered}</span>
        <span className="rounded-full bg-[#F5F5F0] px-3 py-1">متصنّف: {variance.graded}</span>
        <span className="rounded-full bg-[#F5F5F0] px-3 py-1">راجع: {variance.returned}</span>
        <span className="rounded-full bg-red-50 px-3 py-1 text-red-800">فروقات: {variance.missing.length}</span>
      </div>
      <table className="min-w-full text-right text-sm">
        <thead className="bg-[#F5F5F0] text-xs font-extrabold">
          <tr>
            <th className="px-2 py-2">البوليصة</th>
            <th className="px-2 py-2">الأوردر</th>
            <th className="px-2 py-2">الحالة</th>
            <th className="px-2 py-2">التصنيف</th>
            <th className="px-2 py-2">تسليم</th>
          </tr>
        </thead>
        <tbody>
          {variance.missing.length ? (
            variance.missing.map((row) => (
              <tr key={row.trackingNumber} className="border-t border-black/5">
                <td className="px-2 py-2 font-bold">{row.trackingNumber}</td>
                <td className="px-2 py-2">{row.wooOrderNumber || "—"}</td>
                <td className="px-2 py-2">{statusAr[row.status] || row.status}</td>
                <td className="px-2 py-2">{row.grade ? GRADE_LABEL[row.grade] : "—"}</td>
                <td className="px-2 py-2 text-xs">{formatCairoOrderDateTime(row.deliveredAt).absolute}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={5} className="px-3 py-6 text-center font-bold text-emerald-800">
                مفيش فروقات في المدى.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

type TechReportApiRow = {
  trackingNumber: string;
  wooOrderNumber: string;
  productName: string;
  customerName: string;
  statusLabel: string;
  originLabel: string;
  usageLabel: string;
  hasTicket: boolean;
  receivedAt: string | null;
  gradedAt: string | null;
  first: boolean;
  second: boolean;
  scrap: boolean;
  unsold: boolean;
  priority: boolean;
};

const UNSOLD_DEFECT_OPTIONS: Array<{ id: string; label: string }> = [
  { id: "manufacturing", label: "عيب صناعة" },
  { id: "break", label: "كسر" },
  { id: "power", label: "فاصل بور" },
  { id: "disassembled", label: "مفكك" },
  { id: "dented", label: "مخبوط" },
  { id: "other", label: "أخرى" },
];

export function UnsoldStockPanel({
  onChanged,
  rows = [],
  from = "",
  to = "",
  canMarkPriority = false,
  onPriorityChange,
  priorityBusy = "",
}: {
  onChanged: () => void;
  rows?: PanelRow[];
  from?: string;
  to?: string;
  canMarkPriority?: boolean;
  onPriorityChange?: (trackingNumber: string, priority: boolean) => void;
  priorityBusy?: string;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Array<{ id: number; name: string; displayCode: string; sku: string }>>([]);
  const [picked, setPicked] = useState<{ id: number; name: string; code: string } | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [defect, setDefect] = useState("manufacturing");
  const [defectOther, setDefectOther] = useState("");
  const [note, setNote] = useState("");
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingTracking, setDeletingTracking] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function printSheet() {
    if (!rows.length) return;
    const win = window.open("", "_blank");
    if (!win) return;
    const origin = originBadgeLabel("unsold_stock");
    const rangeLabel = from && to ? `${from} — ${to}` : from || to || "—";
    const rowsHtml = rows
      .map((row, index) => {
        const defectText = defectsAr(row.review?.defects || [], row.review?.defectOther || "") || "—";
        return `<tr>
          <td style="text-align:center">${index + 1}</td>
          <td>${row.day || "—"}</td>
          <td dir="ltr">${row.trackingNumber || "—"}</td>
          <td>${row.productName || row.product || "—"}</td>
          <td dir="ltr">${row.productCode || "—"}</td>
          <td>${defectText}</td>
          <td>${row.note || "—"}</td>
          <td>${row.statusLabel || "—"}</td>
          <td>${origin}</td>
          <td style="text-align:center">${row.review?.priority ? "✓" : ""}</td>
        </tr>`;
      })
      .join("");
    win.document.write(`<!doctype html><html dir="rtl"><head><title>شيت مخزون معيب</title>
      <style>
        body{font-family:Tahoma,Arial,sans-serif;padding:12px;color:#000}
        table{width:100%;border-collapse:collapse;font-size:11px}
        th,td{border:1px solid #000;padding:5px;text-align:right;vertical-align:top}
        h1{font-size:18px;text-align:center;margin:0 0 6px}
        .meta{text-align:center;font-size:12px;font-weight:bold;margin:0 0 12px}
        .sign{margin-top:28px;font-size:13px;font-weight:bold;line-height:2}
        @page{size:A4 landscape;margin:8mm}
      </style></head><body>
      <h1>شيت مخزون معيب — مخزن أونلاين</h1>
      <p class="meta">${rangeLabel} · عدد القطع: ${rows.length}</p>
      <table><thead><tr>
        <th>مسلسل</th><th>اليوم</th><th>رقم التتبع</th><th>المنتج</th><th>الكود</th>
        <th>نوع العيب</th><th>ملاحظة</th><th>الحالة</th><th>المصدر</th><th>أولوية</th>
      </tr></thead><tbody>${rowsHtml}</tbody></table>
      <div class="sign">
        <div>مسئول المخزن: ........................ &nbsp;&nbsp; استلام الصيانة: ........................</div>
        <div>التاريخ: ..../..../........ &nbsp;&nbsp; التوقيع: ........................</div>
      </div>
      </body></html>`);
    win.document.close();
    win.focus();
    win.print();
  }

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2 || picked) {
      setHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      setSearching(true);
      void fetch(`/api/products/search?q=${encodeURIComponent(term)}`, { cache: "no-store" })
        .then(async (response) => {
          const body = (await response.json()) as {
            products?: Array<{ id: number; name: string; displayCode: string; sku: string }>;
          };
          setHits(Array.isArray(body.products) ? body.products : []);
        })
        .catch(() => setError("تعذر البحث عن المنتج."))
        .finally(() => setSearching(false));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query, picked]);

  const manualName = query.trim();
  const canSaveManual = !picked && manualName.length >= 2;
  const canSave = Boolean(picked) || canSaveManual;

  async function save() {
    const product =
      picked ||
      (canSaveManual ? { id: 0, name: manualName, code: "" } : null);
    if (!product) return;
    if (defect === "other" && !defectOther.trim() && !note.trim()) {
      setError("اكتب وصف العيب عند اختيار «أخرى».");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/cs/maintenance/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "unsold-stock",
          productId: product.id,
          productName: product.name,
          productCode: product.code,
          quantity,
          note,
          defect,
          defectOther: defect === "other" ? defectOther.trim() || note.trim() : "",
        }),
      });
      const body = (await response.json()) as { message?: string; count?: number };
      if (!response.ok) {
        setError(body.message || "تعذر تسجيل المخزون المعيب.");
        return;
      }
      setNotice(`اتسجل ${body.count || quantity} قطعة من مخزن أونلاين ودخلوا فني الصيانة.`);
      setPicked(null);
      setQuery("");
      setHits([]);
      setQuantity(1);
      setDefect("manufacturing");
      setDefectOther("");
      setNote("");
      onChanged();
    } catch {
      setError("تعذر تسجيل المخزون المعيب.");
    } finally {
      setSaving(false);
    }
  }

  async function removeLine(row: PanelRow) {
    const tracking = String(row.trackingNumber || "").trim();
    if (!tracking) return;
    if (row.review?.grade) {
      setError("ممنوع الحذف بعد تقييم الفني.");
      return;
    }
    if (!window.confirm(`تشيل القطعة ${tracking} من مخزون معيب؟`)) return;
    setDeletingTracking(tracking);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/cs/maintenance/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unsold-stock-delete", trackingNumber: tracking }),
      });
      const body = (await response.json()) as { message?: string };
      if (!response.ok) {
        setError(body.message || "تعذر حذف السطر.");
        return;
      }
      setNotice(body.message || "اتشال السطر.");
      onChanged();
    } catch {
      setError("تعذر حذف السطر.");
    } finally {
      setDeletingTracking("");
    }
  }

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <div className="space-y-1">
        <h2 className="text-lg font-extrabold text-[#14213D]">مخزون معيب — مخزن أونلاين</h2>
        <p className="text-sm font-bold text-[#14213D]/70">
          قطع على الرف / وارد بعيب (قبل التغليف) ولم تُبع. اختَر من كتالوج الموقع أو اكتب اسم المنتج يدويًا لو مش
          موجود؛ الكمية بدون شرط رصيد. منفصل عن مرتجعات شركات الشحن، والفني يشوف إنها من المخزن وليس من عميل.
        </p>
      </div>
      <div className="max-w-xl space-y-3 rounded-2xl bg-[#F5F5F0] p-4 ring-1 ring-black/5">
        <label className="block text-xs font-extrabold text-[#14213D]">
          بحث المنتج
          <input
            value={picked ? `${picked.name}${picked.code ? ` · ${picked.code}` : ""}` : query}
            onChange={(e) => {
              setPicked(null);
              setQuery(e.target.value);
            }}
            placeholder="اسم أو كود من الموقع — أو اكتب اسم يدوي"
            className="mt-1 w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-sm font-bold"
          />
        </label>
        {searching ? <p className="text-xs font-bold text-[#14213D]/60">جارٍ البحث…</p> : null}
        {!picked && hits.length ? (
          <ul className="max-h-48 space-y-1 overflow-y-auto rounded-xl bg-white p-2 ring-1 ring-black/10">
            {hits.map((hit) => (
              <li key={hit.id}>
                <button
                  type="button"
                  onClick={() => {
                    setPicked({ id: hit.id, name: hit.name, code: hit.displayCode || hit.sku || "" });
                    setQuery("");
                    setHits([]);
                  }}
                  className="w-full rounded-lg px-2 py-1.5 text-right text-sm font-bold text-[#14213D] hover:bg-[#F5F5F0]"
                >
                  {hit.name}
                  {hit.displayCode || hit.sku ? (
                    <span className="ms-2 text-xs text-[#14213D]/60" dir="ltr">
                      {hit.displayCode || hit.sku}
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {canSaveManual ? (
          <button
            type="button"
            onClick={() => {
              setPicked({ id: 0, name: manualName, code: "" });
              setHits([]);
            }}
            className="rounded-full bg-white px-3 py-1.5 text-xs font-extrabold text-[#14213D] ring-1 ring-[#14213D]/20"
          >
            استخدم الاسم المكتوب: {manualName}
          </button>
        ) : null}
        {picked && picked.id <= 0 ? (
          <p className="text-xs font-bold text-[#14213D]/70">تسجيل يدوي (مش من كتالوج الموقع)</p>
        ) : null}
        <label className="block text-xs font-extrabold text-[#14213D]">
          الكمية
          <input
            type="number"
            min={1}
            max={50}
            value={quantity}
            onChange={(e) => setQuantity(Math.min(50, Math.max(1, Number(e.target.value) || 1)))}
            className="mt-1 w-28 rounded-xl border border-black/10 bg-white px-3 py-2 text-sm font-bold"
          />
          <span className="mt-1 block text-[11px] font-bold text-[#14213D]/55">بدون شرط رصيد على الموقع (1–50)</span>
        </label>
        <label className="block text-xs font-extrabold text-[#14213D]">
          نوع المشكلة
          <select
            value={defect}
            onChange={(e) => setDefect(e.target.value)}
            className="mt-1 block w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-sm font-bold"
          >
            {UNSOLD_DEFECT_OPTIONS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        {defect === "other" ? (
          <label className="block text-xs font-extrabold text-[#14213D]">
            وصف العيب
            <input
              value={defectOther}
              onChange={(e) => setDefectOther(e.target.value)}
              className="mt-1 w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-sm font-bold"
              placeholder="اكتب نوع المشكلة"
            />
          </label>
        ) : null}
        <label className="block text-xs font-extrabold text-[#14213D]">
          ملاحظة (اختياري)
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            className="mt-1 w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-sm font-bold"
            placeholder="مثال: ظهر العيب عند الاختبار قبل التغليف"
          />
        </label>
        {error ? <p className="text-sm font-bold text-red-700">{error}</p> : null}
        {notice ? <p className="text-sm font-bold text-emerald-800">{notice}</p> : null}
        <button
          type="button"
          disabled={!canSave || saving}
          onClick={() => void save()}
          className="rounded-full bg-[#E6B325] px-5 py-2 text-sm font-extrabold text-black disabled:opacity-50"
        >
          {saving ? "جارٍ التسجيل…" : "تسجيل وإرسال للصيانة"}
        </button>
      </div>

      <section className="rounded-2xl border border-black/10 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/5 px-4 py-3">
          <p className="text-sm font-extrabold text-[#14213D]">شيت مخزون معيب في المدى ({rows.length})</p>
          <button
            type="button"
            disabled={!rows.length}
            onClick={printSheet}
            className="rounded-full bg-[#14213D] px-4 py-1.5 text-xs font-extrabold text-white disabled:opacity-50"
          >
            طباعة الشيت
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm font-bold text-[#14213D]/50">لا توجد قطع مسجّلة في المدى.</p>
        ) : (
          <div className="divide-y divide-black/5">
            {rows.map((row) => (
              <div
                key={`${row.trackingNumber}:${row.productId ?? ""}`}
                className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[1fr_auto]"
              >
                <div className="space-y-1">
                  <p className="font-extrabold text-[#14213D]">{row.productName || row.product || "—"}</p>
                  <p className="text-xs font-bold text-[#14213D]/70" dir="ltr">
                    {row.trackingNumber}
                    {row.productCode ? ` · ${row.productCode}` : ""}
                  </p>
                  <p className="text-xs font-bold text-[#14213D]/70">
                    العيب: {defectsAr(row.review?.defects || [], row.review?.defectOther || "") || "—"}
                    {row.note ? ` · ملاحظة: ${row.note}` : ""}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-2 text-xs font-extrabold text-[#14213D]">
                  {canMarkPriority ? (
                    <label className="inline-flex cursor-pointer items-center gap-1">
                      <input
                        type="checkbox"
                        checked={Boolean(row.priority || row.review?.priority)}
                        disabled={priorityBusy === row.trackingNumber}
                        onChange={(event) => onPriorityChange?.(row.trackingNumber, event.target.checked)}
                      />
                      أولوية
                    </label>
                  ) : row.priority || row.review?.priority ? (
                    <span className="rounded-full bg-red-700 px-2 py-0.5 text-white">أولوية</span>
                  ) : null}
                  <span className="rounded-full bg-[#FCA311] px-2 py-0.5 text-black">
                    {originBadgeLabel("unsold_stock")}
                  </span>
                  <p>{row.day || "—"}</p>
                  {row.review?.grade ? (
                    <span className="text-[11px] font-bold text-[#14213D]/55">بعد التقييم — مفيش حذف</span>
                  ) : (
                    <button
                      type="button"
                      disabled={deletingTracking === row.trackingNumber}
                      onClick={() => void removeLine(row)}
                      className="rounded-full border border-red-200 px-3 py-1 text-[11px] font-extrabold text-red-700 disabled:opacity-50"
                    >
                      {deletingTracking === row.trackingNumber ? "جارٍ الحذف…" : "حذف"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function TechReportPanel({ from, to }: { from: string; to: string }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reportFrom, setReportFrom] = useState(from);
  const [reportTo, setReportTo] = useState(to);
  const [summary, setSummary] = useState({
    receivedCount: 0,
    repairedCount: 0,
    firstCount: 0,
    secondCount: 0,
    scrapCount: 0,
  });
  const [rows, setRows] = useState<TechReportApiRow[]>([]);

  async function loadReport(event?: { preventDefault(): void }) {
    event?.preventDefault();
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ from: reportFrom, to: reportTo });
      const res = await fetch(`/api/cs/maintenance/tech-report?${qs}`);
      const data = (await res.json()) as {
        message?: string;
        summary?: typeof summary;
        rows?: TechReportApiRow[];
        from?: string;
        to?: string;
      };
      if (!res.ok) {
        setError(data.message || "تعذر تحميل التقرير.");
        return;
      }
      if (data.from) setReportFrom(data.from);
      if (data.to) setReportTo(data.to);
      setSummary(
        data.summary || {
          receivedCount: 0,
          repairedCount: 0,
          firstCount: 0,
          secondCount: 0,
          scrapCount: 0,
        },
      );
      setRows(data.rows || []);
    } catch {
      setError("تعذر تحميل التقرير.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <form onSubmit={(e) => void loadReport(e)} className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-extrabold text-[#14213D]">
            من
            <input
              type="date"
              value={reportFrom}
              onChange={(e) => setReportFrom(e.target.value)}
              className="mt-1 block rounded-xl border border-black/10 px-3 py-2 text-sm font-bold"
            />
          </label>
          <label className="text-xs font-extrabold text-[#14213D]">
            إلى
            <input
              type="date"
              value={reportTo}
              onChange={(e) => setReportTo(e.target.value)}
              className="mt-1 block rounded-xl border border-black/10 px-3 py-2 text-sm font-bold"
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="rounded-full bg-[#E6B325] px-4 py-2 text-sm font-extrabold text-black disabled:opacity-60"
          >
            {loading ? "جاري التحميل…" : "عرض التقرير"}
          </button>
        </form>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-full bg-[#14213D] px-4 py-2 text-sm font-extrabold text-white"
        >
          طباعة التقرير
        </button>
      </div>
      {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700 print:hidden">{error}</p> : null}
      <div className="tech-report-print space-y-3">
        <div className="space-y-2">
          <h2 className="text-lg font-extrabold text-[#14213D]">تقرير فني الصيانة</h2>
          <p className="text-sm font-bold text-[#14213D]/70" dir="ltr">
            {reportFrom} → {reportTo}
          </p>
          <div className="flex flex-wrap gap-2 text-sm font-extrabold">
            <span className="rounded-full bg-[#F5F5F0] px-3 py-1">استلم: {summary.receivedCount}</span>
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-900">
              تم إصلاح/فرز: {summary.repairedCount}
            </span>
            <span className="rounded-full bg-[#FFF3D6] px-3 py-1 text-[#8A5A00]">
              جديد لم يُبع: {rows.filter((row) => row.unsold).length}
            </span>
            <span className="rounded-full bg-[#F5F5F0] px-3 py-1">فرز أول: {summary.firstCount}</span>
            <span className="rounded-full bg-[#F5F5F0] px-3 py-1">فرز ثاني: {summary.secondCount}</span>
            <span className="rounded-full bg-red-50 px-3 py-1 text-red-800">هالك: {summary.scrapCount}</span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-[1040px] w-full border-collapse text-right text-sm">
            <thead className="bg-[#F5F5F0] text-xs font-extrabold">
              <tr>
                <th className="border border-black/20 px-2 py-2">الأوردر / المرجع</th>
                <th className="border border-black/20 px-2 py-2">العميل</th>
                <th className="border border-black/20 px-2 py-2">الأصل</th>
                <th className="border border-black/20 px-2 py-2">الاستخدام</th>
                <th className="border border-black/20 px-2 py-2">البوليصة / الصنف</th>
                <th className="border border-black/20 px-2 py-2">أولوية</th>
                <th className="border border-black/20 px-2 py-2">تاريخ الاستلام</th>
                <th className="border border-black/20 px-2 py-2">فرز أول</th>
                <th className="border border-black/20 px-2 py-2">فرز ثاني</th>
                <th className="border border-black/20 px-2 py-2">هالك</th>
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                rows.map((row) => (
                  <tr key={`${row.trackingNumber}-${row.productName}`}>
                    <td className="border border-black/20 px-2 py-2 font-extrabold">
                      <span className="inline-flex flex-wrap items-center gap-1">
                        {row.hasTicket ? (
                          <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                            تكت
                          </span>
                        ) : null}
                        {row.unsold ? (
                          <span className="rounded-full bg-[#FCA311] px-1.5 py-0.5 text-[10px] font-extrabold text-black">
                            جديد لم يُبع
                          </span>
                        ) : null}
                        <span>#{row.wooOrderNumber}</span>
                      </span>
                    </td>
                    <td className="border border-black/20 px-2 py-2 font-bold">
                      {row.unsold ? "—" : row.customerName || "—"}
                    </td>
                    <td className="border border-black/20 px-2 py-2 font-bold">{row.originLabel || "—"}</td>
                    <td className="border border-black/20 px-2 py-2 font-bold">{row.usageLabel || "—"}</td>
                    <td className="border border-black/20 px-2 py-2">
                      <div className="font-bold" dir="ltr">
                        {row.trackingNumber}
                      </div>
                      {row.productName ? <div className="text-xs text-[#14213D]/70">{row.productName}</div> : null}
                    </td>
                    <td className="border border-black/20 px-2 py-2 text-center font-extrabold">
                      {row.priority ? "✓" : ""}
                    </td>
                    <td className="border border-black/20 px-2 py-2 text-xs">
                      {row.receivedAt ? formatCairoOrderDateTime(row.receivedAt).absolute : "—"}
                    </td>
                    <td className="border border-black/20 px-2 py-2 text-center font-extrabold">{row.first ? "✓" : ""}</td>
                    <td className="border border-black/20 px-2 py-2 text-center font-extrabold">{row.second ? "✓" : ""}</td>
                    <td className="border border-black/20 px-2 py-2 text-center font-extrabold">{row.scrap ? "✓" : ""}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={10} className="border border-black/20 px-3 py-8 text-center font-bold text-[#14213D]/60">
                    {loading ? "جاري التحميل…" : "اضغط «عرض التقرير» أو مفيش أوردرات في الفترة."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
