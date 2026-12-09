import { NextResponse } from "next/server";

import { resolveCsViewer } from "@/lib/cs/confirmations";
import { cairoTodayYmd } from "@/lib/cs/order-window";
import {
  addTaskCatalogItem,
  deactivateTaskCatalogItem,
  ensureTaskMatrixTables,
  listMatrixAgents,
  listMatrixAssignments,
  listTaskCatalog,
  listTaskStages,
  renameTaskCatalogItem,
  renameTaskStage,
  saveMatrixAssignments,
  updateTaskCatalogMeta,
  type AssignmentRole,
  type MatrixAssignment,
} from "@/lib/cs/task-catalog";
import { getPrismaClient } from "@/lib/db";
import { requireCsSession } from "@/lib/session-guards";

async function requireMatrixAdmin() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return { error: NextResponse.json({ message: "غير مصرح." }, { status: 401 }) };
  }
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const canManage = viewer.isAdmin || viewer.isSupervisor || Boolean(session.user.csIsAdmin);
  if (!canManage) {
    return { error: NextResponse.json({ message: "غير مصرح بمصفوفة التوزيع." }, { status: 403 }) };
  }
  return { session, viewer };
}

export async function GET(request: Request) {
  const auth = await requireMatrixAdmin();
  if ("error" in auth && auth.error) return auth.error;

  await ensureTaskMatrixTables();
  const url = new URL(request.url);
  const tab = url.searchParams.get("tab") || "matrix";
  const date = (url.searchParams.get("date") || cairoTodayYmd()).slice(0, 10);

  const [agents, assignments, catalog, stages] = await Promise.all([
    listMatrixAgents(),
    listMatrixAssignments(),
    listTaskCatalog(),
    listTaskStages(),
  ]);

  if (tab === "kpi") {
    const prisma = getPrismaClient();
    const reports = prisma
      ? await prisma.$queryRawUnsafe<
          Array<{
            agentId: number;
            agentName: string;
            kpiJson: string | null;
            doneToday: string;
            updatedAt: Date;
          }>
        >(
          `SELECT r.\`agentId\`, COALESCE(a.\`name\`, '') AS \`agentName\`, r.\`kpiJson\`, r.\`doneToday\`, r.\`updatedAt\`
           FROM \`CsDailyReport\` r
           LEFT JOIN \`CsAgent\` a ON a.\`id\` = r.\`agentId\`
           WHERE r.\`reportDate\` = ?`,
          date,
        )
      : [];

    const primaryByAgent = new Map<number, string[]>();
    for (const row of assignments) {
      if (row.role !== "primary") continue;
      const list = primaryByAgent.get(row.agentId) || [];
      list.push(row.catalogKey);
      primaryByAgent.set(row.agentId, list);
    }

    const kpiBoard = agents.map((agent) => {
      const report = reports.find((r) => Number(r.agentId) === agent.id);
      let kpi: Record<string, number> = {};
      if (report?.kpiJson) {
        try {
          kpi = JSON.parse(report.kpiJson) as Record<string, number>;
        } catch {
          kpi = {};
        }
      }
      const primaryKeys = primaryByAgent.get(agent.id) || [];
      const missingPrimary = primaryKeys.filter((key) => {
        const item = catalog.find((t) => t.key === key);
        if (!item) return false;
        const val = kpi[item.kpiKey];
        return val == null || !Number.isFinite(Number(val));
      });
      return {
        agentId: agent.id,
        agentName: agent.name,
        department: agent.department,
        hasReport: Boolean(report),
        primaryCount: primaryKeys.length,
        missingPrimaryCount: missingPrimary.length,
        kpi,
        updatedAt: report?.updatedAt ? new Date(report.updatedAt).toISOString() : null,
      };
    });

    return NextResponse.json({
      ok: true,
      today: cairoTodayYmd(),
      date,
      stages,
      catalog,
      agents,
      assignments,
      kpiBoard,
    });
  }

  return NextResponse.json({
    ok: true,
    today: cairoTodayYmd(),
    stages,
    catalog,
    agents,
    assignments,
  });
}

export async function PUT(request: Request) {
  const auth = await requireMatrixAdmin();
  if ("error" in auth && auth.error) return auth.error;

  let body: { assignments?: Array<{ agentId?: number; catalogKey?: string; role?: string }> } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  const assignments: MatrixAssignment[] = (body.assignments || []).map((row) => ({
    agentId: Number(row.agentId),
    catalogKey: String(row.catalogKey || ""),
    role: (row.role === "backup" ? "backup" : "primary") as AssignmentRole,
  }));

  const result = await saveMatrixAssignments(assignments);
  if (!result.ok) {
    return NextResponse.json({ message: result.message }, { status: 400 });
  }

  const [agents, saved, catalog, stages] = await Promise.all([
    listMatrixAgents(),
    listMatrixAssignments(),
    listTaskCatalog(),
    listTaskStages(),
  ]);
  return NextResponse.json({
    ok: true,
    count: result.count,
    agents,
    assignments: saved,
    catalog,
    stages,
  });
}

export async function PATCH(request: Request) {
  const auth = await requireMatrixAdmin();
  if ("error" in auth && auth.error) return auth.error;

  let body: {
    action?: string;
    catalogKey?: string;
    name?: string;
    stageId?: number;
    label?: string;
    expectedMinutes?: number;
    weight?: number;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  if (body.action === "updateTaskMeta") {
    const result = await updateTaskCatalogMeta(String(body.catalogKey || ""), {
      expectedMinutes: body.expectedMinutes,
      weight: body.weight,
    });
    if (!result.ok) {
      return NextResponse.json({ message: result.message }, { status: 400 });
    }
    const [catalog, stages] = await Promise.all([listTaskCatalog(), listTaskStages()]);
    return NextResponse.json({ ...result, catalog, stages });
  }

  if (body.action === "addTask") {
    const result = await addTaskCatalogItem(Number(body.stageId), body.name);
    if (!result.ok) {
      return NextResponse.json({ message: result.message }, { status: 400 });
    }
    const [catalog, stages, assignments] = await Promise.all([
      listTaskCatalog(),
      listTaskStages(),
      listMatrixAssignments(),
    ]);
    return NextResponse.json({
      ok: true,
      item: result.item,
      catalog,
      stages,
      assignments,
    });
  }

  if (body.action === "removeTask") {
    const result = await deactivateTaskCatalogItem(String(body.catalogKey || ""));
    if (!result.ok) {
      return NextResponse.json({ message: result.message }, { status: 400 });
    }
    const [catalog, stages, assignments] = await Promise.all([
      listTaskCatalog(),
      listTaskStages(),
      listMatrixAssignments(),
    ]);
    return NextResponse.json({
      ok: true,
      catalogKey: result.catalogKey,
      catalog,
      stages,
      assignments,
    });
  }

  if (body.stageId != null || body.label != null) {
    const result = await renameTaskStage(Number(body.stageId), String(body.label || ""));
    if (!result.ok) {
      return NextResponse.json({ message: result.message }, { status: 400 });
    }
    const [catalog, stages] = await Promise.all([listTaskCatalog(), listTaskStages()]);
    return NextResponse.json({
      ok: true,
      stageId: result.stageId,
      label: result.label,
      catalog,
      stages,
    });
  }

  const result = await renameTaskCatalogItem(String(body.catalogKey || ""), String(body.name || ""));
  if (!result.ok) {
    return NextResponse.json({ message: result.message }, { status: 400 });
  }

  const [catalog, stages] = await Promise.all([listTaskCatalog(), listTaskStages()]);
  return NextResponse.json({
    ok: true,
    catalogKey: result.catalogKey,
    name: result.name,
    catalog,
    stages,
  });
}
