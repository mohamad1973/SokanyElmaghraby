"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";

type Stage = { id: number; key: string; label: string };
type CatalogItem = {
  key: string;
  stageId: number;
  sortOrder: number;
  name: string;
  kpiKey: string;
  kpiLabel: string;
  expectedMinutes?: number;
  weight?: number;
};
type Agent = { id: number; name: string; department: string | null };
type Assignment = { agentId: number; catalogKey: string; role: "primary" | "backup" };
type CellRole = "" | "primary" | "backup";
type KpiBoardRow = {
  agentId: number;
  agentName: string;
  department: string | null;
  hasReport: boolean;
  primaryCount: number;
  missingPrimaryCount: number;
  kpi: Record<string, number>;
  updatedAt: string | null;
};

function cellKey(agentId: number, catalogKey: string) {
  return `${agentId}:${catalogKey}`;
}

function nextRole(current: CellRole): CellRole {
  if (current === "") return "primary";
  if (current === "primary") return "backup";
  return "";
}

function roleLabel(role: CellRole) {
  if (role === "primary") return "P";
  if (role === "backup") return "B";
  return "";
}

export function JobMatrixClient() {
  const [tab, setTab] = useState<"matrix" | "kpi">("matrix");
  const [stages, setStages] = useState<Stage[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [cells, setCells] = useState<Record<string, CellRole>>({});
  const [stageFilter, setStageFilter] = useState<number | "all">("all");
  const [kpiBoard, setKpiBoard] = useState<KpiBoardRow[]>([]);
  const [kpiDate, setKpiDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editingStageId, setEditingStageId] = useState<number | null>(null);
  const [editingStageLabel, setEditingStageLabel] = useState("");
  const [renaming, setRenaming] = useState(false);

  const applyAssignments = useCallback((list: Assignment[]) => {
    const next: Record<string, CellRole> = {};
    for (const row of list) {
      next[cellKey(row.agentId, row.catalogKey)] = row.role;
    }
    setCells(next);
    setDirty(false);
  }, []);

  const loadMatrix = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/cs/job-matrix");
      const data = (await res.json()) as {
        stages?: Stage[];
        catalog?: CatalogItem[];
        agents?: Agent[];
        assignments?: Assignment[];
        today?: string;
        message?: string;
      };
      if (!res.ok) throw new Error(data.message || "تعذر التحميل");
      setStages(data.stages || []);
      setCatalog(data.catalog || []);
      setAgents(data.agents || []);
      applyAssignments(data.assignments || []);
      if (data.today) setKpiDate((prev) => prev || data.today || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر التحميل");
    } finally {
      setLoading(false);
    }
  }, [applyAssignments]);

  const loadKpi = useCallback(async (date: string) => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ tab: "kpi", date: date || "" });
      const res = await fetch(`/api/cs/job-matrix?${qs}`);
      const data = (await res.json()) as {
        stages?: Stage[];
        catalog?: CatalogItem[];
        agents?: Agent[];
        assignments?: Assignment[];
        kpiBoard?: KpiBoardRow[];
        date?: string;
        today?: string;
        message?: string;
      };
      if (!res.ok) throw new Error(data.message || "تعذر تحميل KPI");
      setStages(data.stages || []);
      setCatalog(data.catalog || []);
      setAgents(data.agents || []);
      applyAssignments(data.assignments || []);
      setKpiBoard(data.kpiBoard || []);
      setKpiDate(data.date || data.today || date);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر تحميل KPI");
    } finally {
      setLoading(false);
    }
  }, [applyAssignments]);

  useEffect(() => {
    void loadMatrix();
  }, [loadMatrix]);

  useEffect(() => {
    if (tab === "kpi") void loadKpi(kpiDate);
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps -- load when switching tab

  const visibleStages = useMemo(() => {
    const list = stageFilter === "all" ? stages : stages.filter((stage) => stage.id === stageFilter);
    return list.map((stage) => ({
      stage,
      tasks: catalog.filter((item) => item.stageId === stage.id),
    }));
  }, [stages, catalog, stageFilter]);

  function toggleCell(agentId: number, catalogKey: string) {
    const key = cellKey(agentId, catalogKey);
    setCells((prev) => {
      const next = { ...prev, [key]: nextRole(prev[key] || "") };
      if (!next[key]) delete next[key];
      return next;
    });
    setDirty(true);
    setMessage("");
  }

  async function onSave() {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const assignments: Assignment[] = Object.entries(cells)
        .filter(([, role]) => role === "primary" || role === "backup")
        .map(([key, role]) => {
          const [agentId, catalogKey] = key.split(":");
          return {
            agentId: Number(agentId),
            catalogKey,
            role: role as "primary" | "backup",
          };
        });
      const res = await fetch("/api/cs/job-matrix", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignments }),
      });
      const data = (await res.json()) as {
        assignments?: Assignment[];
        catalog?: CatalogItem[];
        stages?: Stage[];
        message?: string;
        count?: number;
      };
      if (!res.ok) throw new Error(data.message || "تعذر الحفظ");
      applyAssignments(data.assignments || assignments);
      if (data.catalog) setCatalog(data.catalog);
      if (data.stages) setStages(data.stages);
      setMessage(`تم حفظ المصفوفة (${data.count ?? assignments.length} تعيين).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر الحفظ");
    } finally {
      setSaving(false);
    }
  }

  function beginRename(task: CatalogItem) {
    if (renaming) return;
    setEditingStageId(null);
    setEditingStageLabel("");
    setEditingKey(task.key);
    setEditingName(task.name);
    setError("");
    setMessage("");
  }

  function cancelRename() {
    setEditingKey(null);
    setEditingName("");
  }

  function beginStageRename(stageId: number) {
    if (renaming) return;
    const current = stages.find((stage) => stage.id === stageId);
    if (!current) return;
    setEditingKey(null);
    setEditingName("");
    setEditingStageId(stageId);
    setEditingStageLabel(current.label);
    setError("");
    setMessage("");
  }

  function cancelStageRename() {
    setEditingStageId(null);
    setEditingStageLabel("");
  }

  async function commitRename(catalogKey: string) {
    const current = catalog.find((item) => item.key === catalogKey);
    const nextName = editingName.trim();
    if (!current) {
      cancelRename();
      return;
    }
    if (nextName === current.name.trim()) {
      cancelRename();
      return;
    }
    if (nextName.length < 2) {
      setError("المسمّى الوظيفي قصير.");
      return;
    }

    setRenaming(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/cs/job-matrix", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ catalogKey, name: nextName }),
      });
      const data = (await res.json()) as {
        catalog?: CatalogItem[];
        stages?: Stage[];
        name?: string;
        message?: string;
      };
      if (!res.ok) throw new Error(data.message || "تعذر حفظ المسمّى");
      if (data.catalog) {
        setCatalog(data.catalog);
      } else {
        setCatalog((prev) =>
          prev.map((item) => (item.key === catalogKey ? { ...item, name: data.name || nextName } : item)),
        );
      }
      if (data.stages) setStages(data.stages);
      setMessage("تم حفظ المسمّى الوظيفي.");
      cancelRename();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر حفظ المسمّى");
    } finally {
      setRenaming(false);
    }
  }

  async function saveTaskMeta(catalogKey: string, patch: { expectedMinutes?: number; weight?: number }) {
    setRenaming(true);
    setError("");
    try {
      const res = await fetch("/api/cs/job-matrix", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "updateTaskMeta", catalogKey, ...patch }),
      });
      const data = (await res.json()) as { catalog?: CatalogItem[]; message?: string };
      if (!res.ok) throw new Error(data.message || "تعذر حفظ الوقت/الوزن");
      if (data.catalog) setCatalog(data.catalog);
      setMessage("تم حفظ الوقت/الوزن.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر حفظ الوقت/الوزن");
    } finally {
      setRenaming(false);
    }
  }

  async function addTask(stageId: number) {
    if (renaming || saving) return;
    setRenaming(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/cs/job-matrix", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "addTask", stageId, name: "مهمة جديدة" }),
      });
      const data = (await res.json()) as {
        catalog?: CatalogItem[];
        stages?: Stage[];
        item?: CatalogItem;
        message?: string;
      };
      if (!res.ok) throw new Error(data.message || "تعذر إضافة المهمة");
      if (data.catalog) setCatalog(data.catalog);
      if (data.stages) setStages(data.stages);
      if (data.item) {
        setEditingStageId(null);
        setEditingStageLabel("");
        setEditingKey(data.item.key);
        setEditingName(data.item.name);
      }
      setMessage("تمت إضافة المهمة.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر إضافة المهمة");
    } finally {
      setRenaming(false);
    }
  }

  async function removeTask(task: CatalogItem) {
    if (renaming || saving) return;
    if (!window.confirm(`إلغاء المهمة «${task.name}» من المصفوفة؟`)) return;
    setRenaming(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/cs/job-matrix", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "removeTask", catalogKey: task.key }),
      });
      const data = (await res.json()) as {
        catalog?: CatalogItem[];
        stages?: Stage[];
        assignments?: Assignment[];
        message?: string;
      };
      if (!res.ok) throw new Error(data.message || "تعذر إلغاء المهمة");
      if (data.catalog) setCatalog(data.catalog);
      if (data.stages) setStages(data.stages);
      if (data.assignments) {
        applyAssignments(data.assignments);
      } else {
        setCells((prev) => {
          const next = { ...prev };
          for (const key of Object.keys(next)) {
            if (key.endsWith(`:${task.key}`)) delete next[key];
          }
          return next;
        });
        setDirty(true);
      }
      if (editingKey === task.key) cancelRename();
      setMessage("تم إلغاء المهمة.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر إلغاء المهمة");
    } finally {
      setRenaming(false);
    }
  }

  async function commitStageRename(stageId: number) {
    const current = stages.find((stage) => stage.id === stageId);
    const nextLabel = editingStageLabel.trim();
    if (!current) {
      cancelStageRename();
      return;
    }
    if (nextLabel === current.label.trim()) {
      cancelStageRename();
      return;
    }
    if (nextLabel.length < 2) {
      setError("عنوان المرحلة قصير.");
      return;
    }

    setRenaming(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/cs/job-matrix", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stageId, label: nextLabel }),
      });
      const data = (await res.json()) as {
        stages?: Stage[];
        catalog?: CatalogItem[];
        label?: string;
        message?: string;
      };
      if (!res.ok) throw new Error(data.message || "تعذر حفظ عنوان المرحلة");
      if (data.stages) {
        setStages(data.stages);
      } else {
        setStages((prev) =>
          prev.map((stage) => (stage.id === stageId ? { ...stage, label: data.label || nextLabel } : stage)),
        );
      }
      if (data.catalog) setCatalog(data.catalog);
      setMessage("تم حفظ عنوان المرحلة.");
      cancelStageRename();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر حفظ عنوان المرحلة");
    } finally {
      setRenaming(false);
    }
  }

  function onPrint() {
    window.setTimeout(() => window.print(), 50);
  }

  const stageLabel = (stageId: number) => stages.find((s) => s.id === stageId)?.label || `مرحلة ${stageId}`;

  return (
    <div className="space-y-4">
      <div className="no-print rounded-3xl border border-black/10 bg-white p-4 shadow-sm sm:p-6">
        <p className="text-sm font-bold text-[#826544]">Tooliano CS</p>
        <h1 className="mt-1 text-2xl font-extrabold text-[#14213D]">مصفوفة توزيع المهام</h1>
        <p className="mt-2 text-sm font-bold text-[#14213D]/70">
          اضغط الخلية للتبديل: فارغ → P أساسي → B احتياطي. احفظ ثم اطبع PDF للمراجعة وإعادة التخطيط.
          ضغطتين على عنوان المرحلة أو اسم المهمة للتعديل. + لإضافة وظيفة و − لإلغائها.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl bg-[#F5F5F0] p-1">
          <button
            type="button"
            onClick={() => setTab("matrix")}
            className={`rounded-xl px-3 py-2 text-sm font-extrabold ${
              tab === "matrix" ? "bg-[#deba83] text-black" : "text-[#14213D]/70"
            }`}
          >
            المصفوفة
          </button>
          <button
            type="button"
            onClick={() => setTab("kpi")}
            className={`rounded-xl px-3 py-2 text-sm font-extrabold ${
              tab === "kpi" ? "bg-[#deba83] text-black" : "text-[#14213D]/70"
            }`}
          >
            رقابة KPI
          </button>
        </div>

        {tab === "matrix" ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs font-extrabold text-[#14213D]">
              المرحلة
              <select
                value={stageFilter === "all" ? "all" : String(stageFilter)}
                onChange={(e) =>
                  setStageFilter(e.target.value === "all" ? "all" : Number(e.target.value))
                }
                className="rounded-lg border border-black/10 bg-[#F5F5F0] px-2 py-1.5 font-bold"
              >
                <option value="all">الكل</option>
                {stages.map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    {stage.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={loading || saving || !dirty}
              onClick={() => void onSave()}
              className="rounded-xl bg-[#deba83] px-4 py-2 text-sm font-extrabold text-black disabled:opacity-60"
            >
              {saving ? "جاري الحفظ..." : "حفظ التوزيع"}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadMatrix()}
              className="rounded-xl border border-black/15 bg-white px-4 py-2 text-sm font-extrabold text-[#14213D] disabled:opacity-60"
            >
              إعادة تحميل
            </button>
            <button
              type="button"
              onClick={onPrint}
              className="rounded-xl border border-black/15 bg-white px-4 py-2 text-sm font-extrabold text-[#14213D]"
            >
              طباعة PDF
            </button>
            <span className="text-xs font-bold text-[#14213D]/60">P أساسي · B احتياطي</span>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs font-extrabold text-[#14213D]">
              التاريخ
              <input
                type="date"
                value={kpiDate}
                onChange={(e) => setKpiDate(e.target.value)}
                className="rounded-lg border border-black/10 bg-[#F5F5F0] px-2 py-1.5 font-bold"
              />
            </label>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadKpi(kpiDate)}
              className="rounded-xl bg-[#deba83] px-4 py-2 text-sm font-extrabold text-black disabled:opacity-60"
            >
              تحديث
            </button>
            <button
              type="button"
              onClick={onPrint}
              className="rounded-xl border border-black/15 bg-white px-4 py-2 text-sm font-extrabold text-[#14213D]"
            >
              طباعة PDF
            </button>
          </div>
        )}
      </div>

      {error ? (
        <p className="no-print rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">{error}</p>
      ) : null}
      {message ? (
        <p className="no-print rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800">
          {message}
        </p>
      ) : null}
      {loading ? <p className="no-print text-sm font-bold text-[#14213D]/60">جاري التحميل...</p> : null}

      {tab === "matrix" ? (
        <>
          <div className="print-only mb-3 text-right">
            <p className="text-sm font-bold">Tooliano CS</p>
            <h1 className="text-xl font-extrabold">مصفوفة توزيع المهام</h1>
            <p className="text-xs font-bold">
              {new Date().toLocaleString("ar-EG")} · P أساسي · B احتياطي
              {stageFilter !== "all" ? ` · ${stageLabel(stageFilter)}` : ""}
            </p>
          </div>

          <div className="max-h-[calc(100dvh-12rem)] overflow-auto rounded-3xl border border-black/10 bg-white shadow-sm print:max-h-none print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
            <table className="min-w-full border-collapse text-right text-[11px] font-bold text-[#14213D] sm:text-xs">
              <thead>
                <tr className="bg-[#F5F5F0]">
                  <th className="sticky top-0 right-0 z-30 border border-black/10 bg-[#F5F5F0] px-2 py-2 text-right print:static">
                    المهمة
                  </th>
                  {agents.map((agent) => (
                    <th
                      key={agent.id}
                      className="sticky top-0 z-20 border border-black/10 bg-[#F5F5F0] px-1 py-2 align-bottom print:static"
                      title={agent.department || ""}
                    >
                      <span className="inline-block max-w-[5rem] whitespace-normal leading-tight">
                        {agent.name}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleStages.map(({ stage, tasks }) => (
                  <Fragment key={stage.id}>
                    <tr className="bg-[#deba83]/35">
                      <td
                        colSpan={agents.length + 1}
                        className="border border-black/10 px-2 py-1.5 text-xs font-extrabold"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          {editingStageId === stage.id ? (
                            <input
                              autoFocus
                              dir="rtl"
                              value={editingStageLabel}
                              disabled={renaming}
                              onChange={(e) => setEditingStageLabel(e.target.value)}
                              onBlur={() => void commitStageRename(stage.id)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void commitStageRename(stage.id);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  cancelStageRename();
                                }
                              }}
                              className="no-print w-full max-w-xl rounded-lg border border-[#14213D]/25 bg-white px-2 py-1 text-xs font-extrabold text-[#14213D]"
                              aria-label="تعديل عنوان المرحلة"
                            />
                          ) : (
                            <button
                              type="button"
                              onDoubleClick={() => beginStageRename(stage.id)}
                              className="min-w-0 flex-1 text-right font-extrabold"
                              title="ضغطتين لتعديل عنوان المرحلة"
                            >
                              {stage.label || stageLabel(stage.id)}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={renaming || saving}
                            onClick={() => void addTask(stage.id)}
                            className="no-print grid size-7 shrink-0 place-items-center rounded-lg bg-emerald-600 text-sm font-extrabold text-white disabled:opacity-50"
                            title="إضافة وظيفة"
                            aria-label="إضافة وظيفة"
                          >
                            +
                          </button>
                        </div>
                      </td>
                    </tr>
                    {tasks.map((task) => (
                      <tr key={task.key} className="group odd:bg-white even:bg-[#FAFAF7]">
                        <td className="sticky right-0 z-10 border border-black/10 bg-white px-2 py-1.5 group-odd:bg-white group-even:bg-[#FAFAF7] print:static">
                          <div className="flex items-start gap-1">
                            <div className="min-w-0 flex-1">
                              {editingKey === task.key ? (
                                <input
                                  autoFocus
                                  dir="rtl"
                                  value={editingName}
                                  disabled={renaming}
                                  onChange={(e) => setEditingName(e.target.value)}
                                  onBlur={() => void commitRename(task.key)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      void commitRename(task.key);
                                    } else if (e.key === "Escape") {
                                      e.preventDefault();
                                      cancelRename();
                                    }
                                  }}
                                  className="no-print w-full min-w-[10rem] rounded-lg border border-[#deba83] bg-white px-2 py-1 text-xs font-extrabold text-[#14213D]"
                                  aria-label="تعديل المسمّى الوظيفي"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onDoubleClick={() => beginRename(task)}
                                  className="block w-full text-right font-extrabold"
                                  title="ضغطتين لتعديل المسمّى"
                                >
                                  {task.name}
                                </button>
                              )}
                              <span className="mt-0.5 block text-[10px] font-bold text-[#826544]">
                                KPI: {task.kpiLabel}
                              </span>
                              <div
                                className="no-print mt-1 flex flex-wrap items-center gap-2 text-[10px] font-bold text-[#14213D]/70"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <label className="inline-flex items-center gap-1">
                                  دقائق
                                  <input
                                    type="number"
                                    min={1}
                                    max={1440}
                                    defaultValue={task.expectedMinutes ?? 30}
                                    disabled={renaming || saving}
                                    className="w-14 rounded border border-black/15 bg-white px-1 py-0.5"
                                    onBlur={(e) => {
                                      const next = Number(e.target.value);
                                      if (!Number.isFinite(next) || next < 1) return;
                                      if (next === (task.expectedMinutes ?? 30)) return;
                                      void saveTaskMeta(task.key, { expectedMinutes: next });
                                    }}
                                  />
                                </label>
                                <label className="inline-flex items-center gap-1">
                                  وزن
                                  <input
                                    type="number"
                                    min={1}
                                    max={100}
                                    defaultValue={task.weight ?? 1}
                                    disabled={renaming || saving}
                                    className="w-12 rounded border border-black/15 bg-white px-1 py-0.5"
                                    onBlur={(e) => {
                                      const next = Number(e.target.value);
                                      if (!Number.isFinite(next) || next < 1) return;
                                      if (next === (task.weight ?? 1)) return;
                                      void saveTaskMeta(task.key, { weight: next });
                                    }}
                                  />
                                </label>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={renaming || saving}
                              onClick={() => void removeTask(task)}
                              className="no-print grid size-7 shrink-0 place-items-center rounded-lg bg-red-600 text-sm font-extrabold text-white disabled:opacity-50"
                              title="إلغاء الوظيفة"
                              aria-label="إلغاء الوظيفة"
                            >
                              −
                            </button>
                          </div>
                        </td>
                        {agents.map((agent) => {
                          const role = cells[cellKey(agent.id, task.key)] || "";
                          return (
                            <td key={`${agent.id}-${task.key}`} className="border border-black/10 p-0 text-center">
                              <button
                                type="button"
                                onClick={() => toggleCell(agent.id, task.key)}
                                className={`no-print flex h-9 w-full min-w-[2.25rem] items-center justify-center font-extrabold ${
                                  role === "primary"
                                    ? "bg-emerald-100 text-emerald-900"
                                    : role === "backup"
                                      ? "bg-amber-100 text-amber-900"
                                      : "hover:bg-[#deba83]/25"
                                }`}
                                title={`${agent.name} · ${task.name}`}
                              >
                                {roleLabel(role)}
                              </button>
                              <span className="print-only inline-block min-w-[1.5rem] py-1">
                                {roleLabel(role)}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <div className="print-only mb-3 text-right">
            <p className="text-sm font-bold">Tooliano CS</p>
            <h1 className="text-xl font-extrabold">رقابة KPI اليومية</h1>
            <p className="text-xs font-bold">{kpiDate}</p>
          </div>
          <div className="space-y-3">
            {kpiBoard.map((row) => (
              <article
                key={row.agentId}
                className="rounded-2xl border border-black/10 bg-white p-4 shadow-sm print:break-inside-avoid print:shadow-none"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-base font-extrabold text-[#14213D]">{row.agentName}</h2>
                  <p className="text-xs font-bold text-[#14213D]/60">
                    {row.department || "بدون قسم"}
                    {row.hasReport ? " · تقرير محفوظ" : " · بدون تقرير"}
                    {row.primaryCount
                      ? ` · أساسي ${row.primaryCount - row.missingPrimaryCount}/${row.primaryCount} KPI`
                      : " · بدون مهام أساسية"}
                  </p>
                </div>
                {Object.keys(row.kpi).length ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {Object.entries(row.kpi).map(([key, value]) => {
                      const label =
                        catalog.find((item) => item.kpiKey === key)?.kpiLabel || key;
                      return (
                        <span
                          key={key}
                          className="rounded-full bg-[#F5F5F0] px-2.5 py-1 text-[11px] font-extrabold text-[#14213D]"
                        >
                          {label}: {value}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-2 text-xs font-bold text-[#14213D]/50">لا توجد أرقام KPI لهذا اليوم.</p>
                )}
              </article>
            ))}
          </div>
        </>
      )}

      <style>{`
        .print-only { display: none; }
        @media print {
          @page { size: A4 landscape; margin: 8mm; }
          body { background: white !important; }
          .no-print { display: none !important; }
          .print-only { display: block !important; }
          td .print-only { display: inline-block !important; }
          .cs-app > header, .cs-app > div:not(main) { display: none !important; }
          .cs-app > main { max-width: none !important; padding: 0 !important; margin: 0 !important; }
        }
      `}</style>
    </div>
  );
}
