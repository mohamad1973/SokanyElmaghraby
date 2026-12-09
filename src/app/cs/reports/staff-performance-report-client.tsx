"use client";

import { useCallback, useEffect, useState } from "react";

type DailyRow = {
  agentId: number;
  agentName: string;
  department: string | null;
  hasReport: boolean;
  reportId: number | null;
  dayOrderCount?: number;
  loadBand?: string;
  loadLabel?: string;
  effortUnits?: number;
  effortSharePct: number | null;
  peerCount?: number;
  effortScore: number | null;
  completionPct: number | null;
  qualityScore: number | null;
  qualityNote: string | null;
  doneToday: string;
  blockers: string;
};

type MonthlyRow = {
  agentId: number;
  agentName: string;
  department: string | null;
  periodYm: string;
  daysReported: number;
  peakDays?: number;
  avgCompletionPct: number | null;
  avgQuality: number | null;
  suggestedAmountEgp: number;
  bandLabel: string;
  status: string;
  approvedAmountEgp: number | null;
  note: string | null;
};

function todayYmd() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function currentYm() {
  return todayYmd().slice(0, 7);
}

function PerformanceHelpPanel() {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3 rounded-xl border border-[#14213D]/15 bg-[#F5F5F0]/80">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-right text-xs font-extrabold text-[#14213D]"
      >
        <span>ازاي بيتحسب التقييم والحوافز؟ (شرح كامل)</span>
        <span aria-hidden>{open ? "−" : "+"}</span>
      </button>
      {open ? (
        <div className="space-y-3 border-t border-[#14213D]/10 px-3 py-3 text-[11px] font-bold leading-relaxed text-[#14213D]/85">
          <p>
            التقييم مش بالدقائق ولا أوزان المصفوفة. مربوط بـ <strong>حمل الأوردرات اليومي</strong> +{" "}
            <strong>نصيب الموظف من شغل زملاء نفس الدور</strong> + <strong>جودة المشرف</strong>.
          </p>

          <div>
            <p className="font-extrabold text-[#14213D]">سطر حمل اليوم</p>
            <ul className="mt-1 list-disc space-y-0.5 pr-4">
              <li>
                <strong>عدد الأوردرات:</strong> تأكيدات اتعملت في يوم القاهرة المختار.
              </li>
              <li>
                <strong>هادئ</strong> (&lt;150) · <strong>عادي</strong> (150–299) · <strong>ضغط</strong> (300–499) ·{" "}
                <strong>ذروة</strong> (≥500).
              </li>
              <li>
                <strong>مجتهدون:</strong> درجة ≥ 70 · <strong>ضعاف:</strong> تقرير ودرجة &lt; 50 ·{" "}
                <strong>بدون تقرير:</strong> مفيش تقرير يومي.
              </li>
            </ul>
          </div>

          <div>
            <p className="font-extrabold text-[#14213D]">بطاقة الموظف (يومي)</p>
            <ul className="mt-1 list-disc space-y-0.5 pr-4">
              <li>
                <strong>درجة:</strong> نتيجة اليوم بعد قواعد الحمل والجودة.
              </li>
              <li>
                <strong>نصيب % من N:</strong> نصيبه من وحدات الجهد داخل مجموعة N زملاء (نفس المهام الأساسية أو القسم).
              </li>
              <li>
                قائمة تم/جزئي/لم ينجز من التقرير اليومي للمشرف — مش هي نفسها معادلة الدرجة.
              </li>
              <li>
                <strong>حفظ التقييم:</strong> جودة 1–5 + ملاحظة على التقرير المحفوظ فقط.
              </li>
            </ul>
          </div>

          <div>
            <p className="font-extrabold text-[#14213D]">حساب الدرجة</p>
            <ul className="mt-1 list-disc space-y-0.5 pr-4">
              <li>
                <strong>هادئ/عادي + تقرير:</strong> درجة = 75 + (جودة − 3) × 5. بدون جودة أو جودة 3 → 75. النصيب يظهر
                للعرض ومش بيدخل الحساب.
              </li>
              <li>
                <strong>هادئ بدون تقرير:</strong> 70 · <strong>عادي بدون تقرير:</strong> 55.
              </li>
              <li>
                <strong>ضغط/ذروة + تقرير:</strong> الحصة العادلة = 100÷عدد الزملاء؛ الأساس = min(100, round((نصيبي÷العادلة)×70))؛
                لو فيه جودة: 70% أساس + 30% (جودة÷5×100).
              </li>
              <li>
                <strong>ضغط/ذروة بدون تقرير:</strong> 25 (عقاب واضح ويسحب المتوسط الشهري).
              </li>
            </ul>
          </div>

          <div>
            <p className="font-extrabold text-[#14213D]">وحدات الجهد → النصيب</p>
            <ul className="mt-1 list-disc space-y-0.5 pr-4">
              <li>جمع KPI الموجب من المهام الأساسية في التقرير.</li>
              <li>مهام التأكيد تضيف عدد الأوردرات المسندة للموظف من النظام.</li>
              <li>لو مفيش أرقام: done=1 و partial=0.5 من حالات المهام.</li>
              <li>نصيب % = وحداتي ÷ مجموع وحدات الزملاء × 100.</li>
            </ul>
          </div>

          <div>
            <p className="font-extrabold text-[#14213D]">حوافز شهرية</p>
            <ul className="mt-1 list-disc space-y-0.5 pr-4">
              <li>متوسط موزون: أيام الذروة×2 · ضغط×1.5 · عادي×1 · هادئ×0.5.</li>
              <li>يوم ضغط/ذروة بدون تقرير يدخل بدرجة 25×وزنه. أيام هادئة/عادية بدون تقرير مش بتتحقن بنفس الطريقة.</li>
              <li>ممتاز ≥85 وجودة≥4 → +500ج · جيد ≥70 وجودة≥3 → +200ج · مقبول ≥50 → 0 · ضعيف (&lt;50 أو جودة≤2) → −200ج.</li>
              <li>توليد مقترحات للمشرف؛ اعتماد/تعديل/رفض للأدمن.</li>
            </ul>
          </div>

          <p>
            <strong>للمشرف:</strong> شوف الحمل أولًا. في الهدوء ركّز على التقرير والجودة. في الضغط/الذروة النصيب وغياب
            التقرير هما اللي بيفرقوا، وبيأثروا على الحافز الشهري.
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function StaffPerformanceReportClient({ isAdmin }: { isAdmin: boolean }) {
  const [tab, setTab] = useState<"daily" | "monthly">("daily");
  const [date, setDate] = useState(todayYmd());
  const [periodYm, setPeriodYm] = useState(currentYm());
  const [dailyRows, setDailyRows] = useState<DailyRow[]>([]);
  const [dayOrderCount, setDayOrderCount] = useState(0);
  const [loadLabel, setLoadLabel] = useState("");
  const [monthlyRows, setMonthlyRows] = useState<MonthlyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [scores, setScores] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [amounts, setAmounts] = useState<Record<number, string>>({});

  const loadDaily = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/cs/staff-performance?scope=daily&date=${encodeURIComponent(date)}`);
      const data = (await res.json()) as {
        rows?: DailyRow[];
        dayOrderCount?: number;
        loadLabel?: string;
        message?: string;
      };
      if (!res.ok) throw new Error(data.message || "تعذر التحميل");
      const rows = data.rows || [];
      setDailyRows(rows);
      setDayOrderCount(Number(data.dayOrderCount) || 0);
      setLoadLabel(data.loadLabel || "");
      const nextScores: Record<number, string> = {};
      const nextNotes: Record<number, string> = {};
      for (const row of rows) {
        if (row.reportId) {
          nextScores[row.reportId] = row.qualityScore == null ? "" : String(row.qualityScore);
          nextNotes[row.reportId] = row.qualityNote || "";
        }
      }
      setScores(nextScores);
      setNotes(nextNotes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر التحميل");
    } finally {
      setLoading(false);
    }
  }, [date]);

  const loadMonthly = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        `/api/cs/staff-performance?scope=monthly&period=${encodeURIComponent(periodYm)}`,
      );
      const data = (await res.json()) as { rows?: MonthlyRow[]; message?: string };
      if (!res.ok) throw new Error(data.message || "تعذر التحميل");
      const rows = data.rows || [];
      setMonthlyRows(rows);
      const nextAmounts: Record<number, string> = {};
      for (const row of rows) {
        nextAmounts[row.agentId] = String(
          row.approvedAmountEgp != null ? row.approvedAmountEgp : row.suggestedAmountEgp,
        );
      }
      setAmounts(nextAmounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر التحميل");
    } finally {
      setLoading(false);
    }
  }, [periodYm]);

  useEffect(() => {
    if (tab === "daily") void loadDaily();
    else void loadMonthly();
  }, [tab, loadDaily, loadMonthly]);

  async function saveReview(reportId: number) {
    setMessage("");
    setError("");
    try {
      const res = await fetch("/api/cs/staff-performance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "review",
          reportId,
          qualityScore: Number(scores[reportId]),
          qualityNote: notes[reportId] || "",
        }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) throw new Error(data.message || "تعذر الحفظ");
      setMessage("تم حفظ درجة الجودة.");
      await loadDaily();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر الحفظ");
    }
  }

  async function proposeAll() {
    setMessage("");
    setError("");
    try {
      for (const row of monthlyRows) {
        const res = await fetch("/api/cs/staff-performance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "propose",
            agentId: row.agentId,
            periodYm,
            completionPct: row.avgCompletionPct,
            avgQuality: row.avgQuality,
            suggestedAmountEgp: row.suggestedAmountEgp,
            note: row.bandLabel,
          }),
        });
        if (!res.ok) {
          const data = (await res.json()) as { message?: string };
          throw new Error(data.message || "تعذر حفظ المقترحات");
        }
      }
      setMessage("تم توليد مقترحات الشهر.");
      await loadMonthly();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر الحفظ");
    }
  }

  async function decide(agentId: number, status: "approved" | "rejected" | "adjusted") {
    setMessage("");
    setError("");
    try {
      const res = await fetch("/api/cs/staff-performance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "decide",
          agentId,
          periodYm,
          status,
          approvedAmountEgp: status === "rejected" ? null : Number(amounts[agentId] || 0),
        }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) throw new Error(data.message || "تعذر الاعتماد");
      setMessage(status === "rejected" ? "تم الرفض." : "تم الاعتماد.");
      await loadMonthly();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر الاعتماد");
    }
  }

  const strongCount = dailyRows.filter((r) => (r.effortScore ?? r.completionPct ?? 0) >= 70).length;
  const weakCount = dailyRows.filter(
    (r) => r.hasReport && (r.effortScore ?? r.completionPct ?? 0) < 50,
  ).length;
  const missingCount = dailyRows.filter((r) => !r.hasReport).length;

  return (
    <div className="space-y-3" dir="rtl">
      <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-black/10">
        <h2 className="text-lg font-extrabold text-[#14213D]">تقييم مربوط بحمل الأوردرات</h2>
        <p className="mt-1 text-xs font-bold text-[#14213D]/70">
          نصيب الموظف من شغل الفريق في نفس الدور + جودة المشرف. الأيام الهادئة مش بتعاقب على قلة الأرقام؛ الذروة بتفرّق المجتهد عن المتواني.
        </p>
        <PerformanceHelpPanel />
        <div className="mt-3 grid grid-cols-2 gap-2 rounded-2xl bg-[#F5F5F0] p-1">
          <button
            type="button"
            onClick={() => setTab("daily")}
            className={`rounded-xl px-3 py-2 text-sm font-extrabold ${
              tab === "daily" ? "bg-[#deba83] text-black" : "text-[#14213D]/70"
            }`}
          >
            يومي
          </button>
          <button
            type="button"
            onClick={() => setTab("monthly")}
            className={`rounded-xl px-3 py-2 text-sm font-extrabold ${
              tab === "monthly" ? "bg-[#deba83] text-black" : "text-[#14213D]/70"
            }`}
          >
            حوافز شهرية
          </button>
        </div>
      </div>

      {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">{error}</p> : null}
      {message ? <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800">{message}</p> : null}
      {loading ? <p className="text-sm font-bold text-[#14213D]/60">جاري التحميل...</p> : null}

      {tab === "daily" ? (
        <>
          <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
            <label className="grid gap-1 text-xs font-extrabold text-[#14213D]">
              التاريخ
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-lg border border-black/10 bg-[#F5F5F0] px-2 py-1.5 font-bold"
              />
            </label>
            <button
              type="button"
              onClick={() => void loadDaily()}
              className="rounded-xl bg-[#deba83] px-3 py-1.5 text-xs font-extrabold text-black"
            >
              تحديث
            </button>
            <p className="text-xs font-bold text-[#14213D]/70">
              حمل اليوم: {dayOrderCount} أوردر · {loadLabel || "—"} · مجتهدون {strongCount} · ضعاف{" "}
              {weakCount} · بدون تقرير {missingCount}
            </p>
          </div>
          <div className="space-y-2">
            {dailyRows.map((row) => {
              const score = row.effortScore ?? row.completionPct;
              return (
                <article key={row.agentId} className="rounded-2xl border border-black/10 bg-white p-3 shadow-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-[#14213D]">{row.agentName}</h3>
                    <p className="text-xs font-bold text-[#14213D]/60">
                      {row.hasReport ? `درجة ${score ?? "—"}` : "بدون تقرير"}
                      {row.effortSharePct != null ? ` · نصيب ${row.effortSharePct}%` : ""}
                      {row.peerCount ? ` من ${row.peerCount}` : ""}
                      {row.department ? ` · ${row.department}` : ""}
                    </p>
                  </div>
                  {row.hasReport ? (
                    <div className="mt-2 space-y-2">
                      <p className="whitespace-pre-wrap text-xs font-bold text-[#14213D]/80">{row.doneToday}</p>
                      {row.reportId ? (
                        <div className="grid gap-2 sm:grid-cols-[100px_1fr_auto]">
                          <label className="grid gap-1 text-[11px] font-extrabold text-[#14213D]">
                            جودة 1–5
                            <input
                              type="number"
                              min={1}
                              max={5}
                              value={scores[row.reportId] ?? ""}
                              onChange={(e) =>
                                setScores((prev) => ({ ...prev, [row.reportId!]: e.target.value }))
                              }
                              className="rounded-lg border border-black/10 bg-[#F5F5F0] px-2 py-1 font-bold"
                            />
                          </label>
                          <label className="grid gap-1 text-[11px] font-extrabold text-[#14213D]">
                            ملاحظة المشرف
                            <input
                              value={notes[row.reportId] ?? ""}
                              onChange={(e) =>
                                setNotes((prev) => ({ ...prev, [row.reportId!]: e.target.value }))
                              }
                              className="rounded-lg border border-black/10 bg-[#F5F5F0] px-2 py-1 font-bold"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => void saveReview(row.reportId!)}
                            className="self-end rounded-xl bg-[#14213D] px-3 py-1.5 text-xs font-extrabold text-white"
                          >
                            حفظ التقييم
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <p className="mt-1 text-xs font-bold text-amber-800">
                      لم يسجّل تقريرًا لهذا اليوم
                      {loadLabel === "ذروة" || loadLabel === "ضغط" ? " — مهم في أيام الضغط." : "."}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
            <label className="grid gap-1 text-xs font-extrabold text-[#14213D]">
              الشهر
              <input
                type="month"
                value={periodYm}
                onChange={(e) => setPeriodYm(e.target.value)}
                className="rounded-lg border border-black/10 bg-[#F5F5F0] px-2 py-1.5 font-bold"
              />
            </label>
            <button
              type="button"
              onClick={() => void loadMonthly()}
              className="rounded-xl bg-[#deba83] px-3 py-1.5 text-xs font-extrabold text-black"
            >
              تحديث
            </button>
            <button
              type="button"
              onClick={() => void proposeAll()}
              className="rounded-xl bg-[#14213D] px-3 py-1.5 text-xs font-extrabold text-white"
            >
              توليد مقترحات الشهر
            </button>
          </div>
          <div className="space-y-2">
            {monthlyRows.map((row) => (
              <article key={row.agentId} className="rounded-2xl border border-black/10 bg-white p-3 shadow-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-[#14213D]">{row.agentName}</h3>
                  <p className="text-xs font-bold text-[#14213D]/60">
                    {row.daysReported} يوم تقرير
                    {row.peakDays != null ? ` · ضغط/ذروة ${row.peakDays}` : ""} · درجة{" "}
                    {row.avgCompletionPct ?? "—"} · جودة {row.avgQuality ?? "—"} · {row.bandLabel}
                  </p>
                </div>
                <p className="mt-1 text-xs font-bold text-[#14213D]">
                  مقترح: {row.suggestedAmountEgp} ج · الحالة: {row.status}
                  {row.approvedAmountEgp != null ? ` · معتمد: ${row.approvedAmountEgp} ج` : ""}
                </p>
                {isAdmin ? (
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <label className="grid gap-1 text-[11px] font-extrabold text-[#14213D]">
                      المبلغ (ج)
                      <input
                        type="number"
                        value={amounts[row.agentId] ?? ""}
                        onChange={(e) =>
                          setAmounts((prev) => ({ ...prev, [row.agentId]: e.target.value }))
                        }
                        className="w-28 rounded-lg border border-black/10 bg-[#F5F5F0] px-2 py-1 font-bold"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void decide(row.agentId, "approved")}
                      className="rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-extrabold text-white"
                    >
                      اعتماد
                    </button>
                    <button
                      type="button"
                      onClick={() => void decide(row.agentId, "adjusted")}
                      className="rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-extrabold text-white"
                    >
                      تعديل واعتماد
                    </button>
                    <button
                      type="button"
                      onClick={() => void decide(row.agentId, "rejected")}
                      className="rounded-xl bg-red-700 px-3 py-1.5 text-xs font-extrabold text-white"
                    >
                      رفض
                    </button>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
