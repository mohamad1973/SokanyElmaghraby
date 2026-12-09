"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

type TaskStatusValue = "done" | "partial" | "skipped";

type DailyReport = {
  id: number;
  agentId: number;
  agentName: string;
  reportDate: string;
  doneToday: string;
  planTomorrow: string;
  blockers: string;
  department: string | null;
  workLocation: string | null;
  kpiJson?: string | null;
  taskStatusJson?: string | null;
  qualityScore?: number | null;
  qualityNote?: string | null;
  updatedAt: string;
};

type AssignedTask = {
  key: string;
  stageId: number;
  name: string;
  kpiKey: string;
  kpiLabel: string;
  role: "primary" | "backup";
  expectedMinutes?: number;
  weight?: number;
};

const DEPARTMENTS = [
  "خدمة عملاء",
  "مودريشن",
  "إدخال فواتير ومراجعة طلبات",
  "تغليف",
  "شحن وتسليمات",
  "مخازن",
  "مساندة",
  "أخرى",
];

const LOCATIONS = ["المصنع", "المخازن", "المنزل"];

const STATUS_LABELS: Record<TaskStatusValue, string> = {
  done: "تم",
  partial: "جزئي",
  skipped: "لم يتم",
};

const noteClass =
  "min-h-[96px] w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-sm font-bold text-[#14213D] outline-none focus:ring-2 focus:ring-[#deba83]";

function parseStatuses(raw: string | null | undefined) {
  if (!raw) return {} as Record<string, { status: TaskStatusValue; note?: string }>;
  try {
    const parsed = JSON.parse(raw) as Record<string, { status?: string; note?: string }>;
    const out: Record<string, { status: TaskStatusValue; note?: string }> = {};
    for (const [key, value] of Object.entries(parsed || {})) {
      if (value?.status === "done" || value?.status === "partial" || value?.status === "skipped") {
        out[key] = { status: value.status, note: value.note };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function DailyReportClient({
  canSeeTeam,
  agentName,
}: {
  canSeeTeam: boolean;
  agentName: string;
}) {
  const [tab, setTab] = useState<"mine" | "team">("mine");
  const [today, setToday] = useState("");
  const [doneToday, setDoneToday] = useState("");
  const [planTomorrow, setPlanTomorrow] = useState("");
  const [blockers, setBlockers] = useState("");
  const [department, setDepartment] = useState("");
  const [workLocation, setWorkLocation] = useState("");
  const [savedAt, setSavedAt] = useState("");
  const [teamDate, setTeamDate] = useState("");
  const [teamRows, setTeamRows] = useState<DailyReport[]>([]);
  const [assignedTasks, setAssignedTasks] = useState<AssignedTask[]>([]);
  const [kpiValues, setKpiValues] = useState<Record<string, string>>({});
  const [taskStatuses, setTaskStatuses] = useState<
    Record<string, { status: TaskStatusValue | ""; note: string }>
  >({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadMine = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/cs/daily-reports?scope=mine");
      const data = (await res.json()) as {
        today?: string;
        report?: DailyReport | null;
        profile?: { department?: string | null; workLocation?: string | null };
        assignedTasks?: AssignedTask[];
        kpiValues?: Record<string, number>;
        taskStatuses?: Record<string, { status?: TaskStatusValue; note?: string }>;
        message?: string;
      };
      if (!res.ok) throw new Error(data.message || "تعذر التحميل");
      setToday(data.today || "");
      setTeamDate(data.today || "");
      const tasks = data.assignedTasks || [];
      setAssignedTasks(tasks);
      const incomingKpi = data.kpiValues || {};
      const nextKpi: Record<string, string> = {};
      for (const task of tasks) {
        const val = incomingKpi[task.kpiKey];
        nextKpi[task.kpiKey] = val == null ? "" : String(val);
      }
      setKpiValues(nextKpi);
      const incomingStatuses = data.taskStatuses || {};
      const nextStatuses: Record<string, { status: TaskStatusValue | ""; note: string }> = {};
      for (const task of tasks) {
        const row = incomingStatuses[task.key];
        nextStatuses[task.key] = {
          status: row?.status || "",
          note: row?.note || "",
        };
      }
      setTaskStatuses(nextStatuses);
      if (data.report) {
        setDoneToday(data.report.doneToday || "");
        setPlanTomorrow(data.report.planTomorrow || "");
        setBlockers(data.report.blockers === "لا يوجد" ? "" : data.report.blockers || "");
        setDepartment(data.report.department || data.profile?.department || "");
        setWorkLocation(data.report.workLocation || data.profile?.workLocation || "");
        setSavedAt(data.report.updatedAt || "");
      } else {
        setDepartment(data.profile?.department || "");
        setWorkLocation(data.profile?.workLocation || "");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر التحميل");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTeam = useCallback(
    async (date: string) => {
      if (!canSeeTeam) return;
      setLoading(true);
      setError("");
      try {
        const qs = new URLSearchParams({ scope: "team", date: date || "" });
        const res = await fetch(`/api/cs/daily-reports?${qs}`);
        const data = (await res.json()) as { reports?: DailyReport[]; today?: string; message?: string };
        if (!res.ok) throw new Error(data.message || "تعذر تحميل تقارير الفريق");
        setTeamRows(data.reports || []);
        if (data.today) setToday(data.today);
      } catch (err) {
        setError(err instanceof Error ? err.message : "تعذر تحميل تقارير الفريق");
      } finally {
        setLoading(false);
      }
    },
    [canSeeTeam],
  );

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  useEffect(() => {
    if (tab === "team" && canSeeTeam) {
      void loadTeam(teamDate || today);
    }
  }, [tab, canSeeTeam, teamDate, today, loadTeam]);

  async function onSave(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const kpiPayload: Record<string, number> = {};
      for (const [key, raw] of Object.entries(kpiValues)) {
        const text = String(raw || "").trim();
        if (!text) continue;
        const n = Number(text);
        if (!Number.isFinite(n) || n < 0) continue;
        kpiPayload[key] = Math.round(n);
      }
      const statusPayload: Record<string, { status: TaskStatusValue; note?: string }> = {};
      for (const task of assignedTasks) {
        const row = taskStatuses[task.key];
        if (!row?.status) continue;
        statusPayload[task.key] = {
          status: row.status,
          note: row.note.trim() || undefined,
        };
      }
      const res = await fetch("/api/cs/daily-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doneToday,
          planTomorrow,
          blockers: blockers.trim() || "لا يوجد",
          department,
          workLocation,
          kpiValues: kpiPayload,
          taskStatuses: statusPayload,
        }),
      });
      const data = (await res.json()) as { report?: DailyReport; message?: string };
      if (!res.ok) throw new Error(data.message || "تعذر الحفظ");
      setMessage("تم حفظ التقرير.");
      if (data.report?.updatedAt) setSavedAt(data.report.updatedAt);
      if (data.report?.doneToday) setDoneToday(data.report.doneToday);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر الحفظ");
    } finally {
      setSaving(false);
    }
  }

  const missingTeamHint = useMemo(() => {
    if (tab !== "team") return "";
    if (loading) return "";
    if (!teamRows.length) return "لا توجد تقارير محفوظة لهذا اليوم بعد.";
    return "";
  }, [tab, loading, teamRows.length]);

  const primaryTasks = assignedTasks.filter((task) => task.role === "primary");
  const backupTasks = assignedTasks.filter((task) => task.role === "backup");

  function renderTaskStatusBlock(tasks: AssignedTask[], title: string, required: boolean) {
    if (!tasks.length) return null;
    return (
      <div className="space-y-2 rounded-2xl border border-black/10 bg-[#F5F5F0] p-3">
        <p className="text-sm font-extrabold text-[#14213D]">
          {title}
          {required ? <span className="mr-1 text-red-700">· مطلوب</span> : <span className="mr-1 text-[#826544]">· اختياري</span>}
        </p>
        <div className="space-y-2">
          {tasks.map((task) => (
            <div key={task.key} className="rounded-xl bg-white px-3 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-xs font-extrabold text-[#14213D]">
                  {task.name}
                  <span className="mr-1 text-[#826544]">
                    · {task.role === "primary" ? "P" : "B"}
                    {task.expectedMinutes ? ` · ${task.expectedMinutes}د` : ""}
                  </span>
                </p>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {(["done", "partial", "skipped"] as TaskStatusValue[]).map((status) => (
                  <button
                    key={status}
                    type="button"
                    disabled={loading || saving}
                    onClick={() =>
                      setTaskStatuses((prev) => ({
                        ...prev,
                        [task.key]: { status, note: prev[task.key]?.note || "" },
                      }))
                    }
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                      taskStatuses[task.key]?.status === status
                        ? status === "done"
                          ? "bg-emerald-700 text-white"
                          : status === "partial"
                            ? "bg-amber-600 text-white"
                            : "bg-[#14213D] text-white"
                        : "bg-[#E5E5E5] text-[#14213D]"
                    }`}
                  >
                    {STATUS_LABELS[status]}
                  </button>
                ))}
              </div>
              <input
                value={taskStatuses[task.key]?.note || ""}
                onChange={(e) =>
                  setTaskStatuses((prev) => ({
                    ...prev,
                    [task.key]: {
                      status: prev[task.key]?.status || "",
                      note: e.target.value,
                    },
                  }))
                }
                className="mt-2 w-full rounded-lg border border-black/10 bg-[#F5F5F0] px-2 py-1.5 text-xs font-bold"
                placeholder="ملاحظة اختيارية"
                disabled={loading || saving}
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-black/10 bg-white p-4 shadow-sm sm:p-6">
        <p className="text-sm font-bold text-[#826544]">التقرير اليومي</p>
        <h1 className="mt-1 text-2xl font-extrabold text-[#14213D]">مرحباً، {agentName}</h1>
        <p className="mt-2 text-sm font-bold text-[#14213D]/70">
          حدّد حالة مهامك من المصفوفة، ثم خطة بكرة والمعوقات.
          {today ? ` · تاريخ اليوم: ${today}` : null}
        </p>

        {canSeeTeam ? (
          <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl bg-[#F5F5F0] p-1">
            <button
              type="button"
              onClick={() => setTab("mine")}
              className={`rounded-xl px-3 py-2 text-sm font-extrabold ${
                tab === "mine" ? "bg-[#deba83] text-black" : "text-[#14213D]/70"
              }`}
            >
              تقريري
            </button>
            <button
              type="button"
              onClick={() => setTab("team")}
              className={`rounded-xl px-3 py-2 text-sm font-extrabold ${
                tab === "team" ? "bg-[#deba83] text-black" : "text-[#14213D]/70"
              }`}
            >
              تقارير الفريق
            </button>
          </div>
        ) : null}
      </div>

      {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">{error}</p> : null}
      {message ? <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800">{message}</p> : null}

      {tab === "mine" ? (
        <form onSubmit={onSave} className="space-y-4 rounded-3xl border border-black/10 bg-white p-4 shadow-sm sm:p-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-extrabold text-[#14213D]">
              القسم
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="rounded-xl border border-black/10 bg-[#F5F5F0] px-3 py-2 font-bold"
              >
                <option value="">اختر القسم</option>
                {DEPARTMENTS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-extrabold text-[#14213D]">
              مكان العمل
              <select
                value={workLocation}
                onChange={(e) => setWorkLocation(e.target.value)}
                className="rounded-xl border border-black/10 bg-[#F5F5F0] px-3 py-2 font-bold"
              >
                <option value="">اختر المكان</option>
                {LOCATIONS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {assignedTasks.length ? (
            <>
              {renderTaskStatusBlock(primaryTasks, "المهام الأساسية (P)", true)}
              {renderTaskStatusBlock(backupTasks, "المهام الفرعية (B)", false)}
              <div className="space-y-2 rounded-2xl border border-black/10 bg-[#F5F5F0] p-3">
                <p className="text-sm font-extrabold text-[#14213D]">KPI لمهامك المعيّنة</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {assignedTasks.map((task) => (
                    <label
                      key={task.key}
                      className="grid gap-1 rounded-xl bg-white px-3 py-2 text-xs font-extrabold text-[#14213D]"
                    >
                      <span>
                        {task.name}
                        <span className="mr-1 text-[#826544]">
                          · {task.role === "primary" ? "P" : "B"} · {task.kpiLabel}
                        </span>
                      </span>
                      <input
                        type="number"
                        min={0}
                        inputMode="numeric"
                        value={kpiValues[task.kpiKey] ?? ""}
                        onChange={(e) =>
                          setKpiValues((prev) => ({ ...prev, [task.kpiKey]: e.target.value }))
                        }
                        className="rounded-lg border border-black/10 bg-[#F5F5F0] px-2 py-1.5 font-bold"
                        disabled={loading || saving}
                        placeholder="0"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
              لسه مفيش مهام متعيّنة لك من مصفوفة التوزيع. اكتب التقرير نصيًا كالمعتاد.
            </p>
          )}

          {assignedTasks.length && primaryTasks.length ? (
            <p className="rounded-xl bg-[#F5F5F0] px-3 py-2 text-xs font-bold text-[#14213D]/70">
              ملخص «اللي اتعمل» يتولّد تلقائيًا من حالات المهام عند الحفظ.
            </p>
          ) : (
            <label className="grid gap-1 text-sm font-extrabold text-[#14213D]">
              اللي اتعمل النهاردة
              <textarea
                required
                value={doneToday}
                onChange={(e) => setDoneToday(e.target.value)}
                className={noteClass}
                placeholder="مثال: أدخلت 40 طلب — راجعت 12 فاتورة — جهزت شحنات بوسطة"
                disabled={loading || saving}
              />
            </label>
          )}

          <label className="grid gap-1 text-sm font-extrabold text-[#14213D]">
            خطة بكرة
            <textarea
              required
              value={planTomorrow}
              onChange={(e) => setPlanTomorrow(e.target.value)}
              className={noteClass}
              placeholder="مثال: إكمال مراجعة طلبات الأمس — تغطية تغليف لو حصل ضغط"
              disabled={loading || saving}
            />
          </label>

          <label className="grid gap-1 text-sm font-extrabold text-[#14213D]">
            المعوقات
            <textarea
              value={blockers}
              onChange={(e) => setBlockers(e.target.value)}
              className={noteClass}
              placeholder="مثال: بيانات عملاء ناقصة — انتظار مخزون — مفيش معوقات"
              disabled={loading || saving}
            />
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={loading || saving}
              className="rounded-xl bg-[#deba83] px-5 py-3 text-sm font-extrabold text-black disabled:opacity-60"
            >
              {saving ? "جاري الحفظ..." : "حفظ التقرير"}
            </button>
            {savedAt ? (
              <p className="text-xs font-bold text-[#14213D]/60">
                آخر حفظ: {new Date(savedAt).toLocaleString("ar-EG")}
              </p>
            ) : null}
          </div>
        </form>
      ) : (
        <div className="space-y-3 rounded-3xl border border-black/10 bg-white p-4 shadow-sm sm:p-6">
          <label className="grid max-w-xs gap-1 text-sm font-extrabold text-[#14213D]">
            تاريخ العرض
            <input
              type="date"
              value={teamDate}
              onChange={(e) => setTeamDate(e.target.value)}
              className="rounded-xl border border-black/10 bg-[#F5F5F0] px-3 py-2 font-bold"
            />
          </label>
          {missingTeamHint ? <p className="text-sm font-bold text-[#14213D]/60">{missingTeamHint}</p> : null}
          <div className="space-y-3">
            {teamRows.map((row) => {
              const statuses = parseStatuses(row.taskStatusJson);
              return (
                <article key={row.id} className="rounded-2xl border border-black/10 bg-[#F5F5F0] p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-base font-extrabold text-[#14213D]">{row.agentName}</h2>
                    <p className="text-xs font-bold text-[#14213D]/60">
                      {[row.department, row.workLocation].filter(Boolean).join(" · ") || "بدون قسم"}
                      {row.qualityScore != null ? ` · جودة ${row.qualityScore}/5` : ""}
                    </p>
                  </div>
                  <div className="mt-3 grid gap-2 text-sm font-bold text-[#14213D]">
                    {Object.keys(statuses).length ? (
                      <div className="space-y-1">
                        <span className="text-[#826544]">حالات المهام: </span>
                        {Object.entries(statuses).map(([key, value]) => (
                          <p key={key} className="text-xs">
                            {key}: {STATUS_LABELS[value.status]}
                            {value.note ? ` — ${value.note}` : ""}
                          </p>
                        ))}
                      </div>
                    ) : (
                      <p>
                        <span className="text-[#826544]">النهاردة: </span>
                        {row.doneToday}
                      </p>
                    )}
                    <p>
                      <span className="text-[#826544]">بكرة: </span>
                      {row.planTomorrow}
                    </p>
                    <p>
                      <span className="text-[#826544]">معوقات: </span>
                      {row.blockers}
                    </p>
                    {row.qualityNote ? (
                      <p>
                        <span className="text-[#826544]">ملاحظة المشرف: </span>
                        {row.qualityNote}
                      </p>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
