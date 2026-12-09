"use client";

import { useCallback, useEffect, useState } from "react";

type DutyTask = {
  catalogKey: string;
  name: string;
  role: "primary" | "backup";
  expectedMinutes: number;
  weight: number;
};

type DutyRow = {
  agentId: number;
  agentName: string;
  department: string | null;
  primary: DutyTask[];
  backup: DutyTask[];
  primaryMinutes: number;
  backupMinutes: number;
  totalMinutes: number;
};

export function StaffDutiesReportClient() {
  const [rows, setRows] = useState<DutyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/cs/staff-duties");
      const data = (await res.json()) as { rows?: DutyRow[]; message?: string };
      if (!res.ok) throw new Error(data.message || "تعذر التحميل");
      setRows(data.rows || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر التحميل");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-3" dir="rtl">
      <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-black/10">
        <h2 className="text-lg font-extrabold text-[#14213D]">توزيع مهام الموظفين</h2>
        <p className="mt-1 text-xs font-bold text-[#14213D]/70">
          من مصفوفة المهام: أساسي (P) وفرعي (B) مع الوقت المتوقع بالدقائق.
        </p>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="mt-3 rounded-xl bg-[#deba83] px-3 py-1.5 text-xs font-extrabold text-black disabled:opacity-60"
        >
          تحديث
        </button>
      </div>
      {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">{error}</p> : null}
      {loading ? <p className="text-sm font-bold text-[#14213D]/60">جاري التحميل...</p> : null}
      <div className="space-y-3">
        {rows.map((row) => (
          <article key={row.agentId} className="rounded-2xl border border-black/10 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-extrabold text-[#14213D]">{row.agentName}</h3>
              <p className="text-xs font-bold text-[#14213D]/60">
                {row.department || "بدون قسم"} · إجمالي متوقع {row.totalMinutes} دقيقة
              </p>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <div>
                <p className="text-xs font-extrabold text-emerald-800">أساسي ({row.primary.length}) · {row.primaryMinutes} د</p>
                <ul className="mt-1 space-y-1">
                  {row.primary.length ? (
                    row.primary.map((task) => (
                      <li key={task.catalogKey} className="rounded-lg bg-emerald-50 px-2 py-1 text-xs font-bold text-[#14213D]">
                        {task.name} · {task.expectedMinutes}د · وزن {task.weight}
                      </li>
                    ))
                  ) : (
                    <li className="text-xs font-bold text-[#14213D]/45">لا مهام أساسية</li>
                  )}
                </ul>
              </div>
              <div>
                <p className="text-xs font-extrabold text-amber-800">فرعي ({row.backup.length}) · {row.backupMinutes} د</p>
                <ul className="mt-1 space-y-1">
                  {row.backup.length ? (
                    row.backup.map((task) => (
                      <li key={task.catalogKey} className="rounded-lg bg-amber-50 px-2 py-1 text-xs font-bold text-[#14213D]">
                        {task.name} · {task.expectedMinutes}د · وزن {task.weight}
                      </li>
                    ))
                  ) : (
                    <li className="text-xs font-bold text-[#14213D]/45">لا مهام فرعية</li>
                  )}
                </ul>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
