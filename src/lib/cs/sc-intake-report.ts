import "server-only";

import { cairoTodayYmd, cairoYmdBounds, cairoYmdFromIso } from "@/lib/cs/order-window";
import { ensureScCenterTables } from "@/lib/cs/sc-centers";
import { customerRequestLabel } from "@/lib/cs/sc-customer-request";
import { SC_DEFECTS, SC_PURCHASE_SOURCES, SC_TICKET_STATUS } from "@/lib/cs/sc-intake";
import { getPrismaClient } from "@/lib/db";

export type ScIntakeReportRow = {
  id: number;
  createdAt: string | null;
  createdDay: string;
  customerName: string;
  customerPhone: string;
  centerName: string;
  productName: string;
  productCode: string;
  defectsLabel: string;
  defectOther: string;
  complaintNote: string;
  customerRequest: string;
  customerRequestLabel: string;
  staffProposal: string;
  status: string;
  statusLabel: string;
  priority: boolean;
  wooOrderNumber: string;
  purchaseSourceLabel: string;
  confirmationId: number | null;
};

export type ScIntakeReportProduct = {
  productName: string;
  productCode: string;
  count: number;
};

export type ScIntakeReportInput = {
  dateFrom?: string;
  dateTo?: string;
  status?: string;
  q?: string;
  productName?: string;
  productCode?: string;
  allDates?: boolean;
};

function isYmd(value?: string): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

function parseJsonList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((item) => String(item).trim()).filter(Boolean);
  const text = String(raw || "").trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) return parsed.map((item) => String(item).trim()).filter(Boolean);
  } catch {
    return [];
  }
  return [];
}

function defectLabels(raw: unknown) {
  const ids = parseJsonList(raw);
  const byId = new Map<string, string>(SC_DEFECTS.map((row) => [row.id, row.label]));
  return ids.map((id) => byId.get(id) || id).filter(Boolean).join(" · ");
}

function purchaseSourceLabel(value: string) {
  const id = String(value || "").trim();
  return SC_PURCHASE_SOURCES.find((row) => row.id === id)?.label || id || "—";
}

function isoOrNull(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  if (!text || text.startsWith("0000")) return null;
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function getScIntakeReport(input: ScIntakeReportInput = {}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureScCenterTables();

  const today = cairoTodayYmd();
  let dateFrom = isYmd(input.dateFrom) ? input.dateFrom : today;
  let dateTo = isYmd(input.dateTo) ? input.dateTo : today;
  if (dateFrom > dateTo) {
    const swap = dateFrom;
    dateFrom = dateTo;
    dateTo = swap;
  }

  const fromBounds = cairoYmdBounds(dateFrom);
  const toBounds = cairoYmdBounds(dateTo);
  if (!fromBounds || !toBounds) {
    return { ok: false as const, message: "تاريخ غير صالح." };
  }

  const statusFilter = String(input.status || "").trim();
  const statusOk = statusFilter && statusFilter !== "all" && statusFilter in SC_TICKET_STATUS ? statusFilter : "";
  const q = String(input.q || "").trim();
  const productName = String(input.productName || "").trim();
  const productCode = String(input.productCode || "").trim();
  const allDates = Boolean(input.allDates) && Boolean(productName);

  const params: Array<string | Date> = [];
  let where = `1=1`;
  if (!allDates) {
    where += ` AND t.createdAt >= ? AND t.createdAt < ?`;
    params.push(fromBounds.start, toBounds.endExclusive);
  }
  if (statusOk) {
    where += ` AND t.status = ?`;
    params.push(statusOk);
  }
  if (productName) {
    where += ` AND t.productName = ? AND COALESCE(t.productCode, '') = ?`;
    params.push(productName, productCode);
  }
  if (q) {
    const like = `%${q.replace(/[%_]/g, "")}%`;
    where += ` AND (
      cu.name LIKE ? OR cu.phone LIKE ? OR t.productName LIKE ? OR t.productCode LIKE ?
      OR t.wooOrderNumber LIKE ? OR t.complaintNote LIKE ? OR t.defectOther LIKE ?
      OR CAST(t.id AS CHAR) = ?
    )`;
    params.push(like, like, like, like, like, like, like, q.replace(/\D/g, "") || q);
  }

  type Row = {
    id: number;
    createdAt: Date | string;
    productName: string | null;
    productCode: string | null;
    defects: string | null;
    defectOther: string | null;
    complaintNote: string | null;
    customerRequest: string | null;
    staffProposal: string | null;
    status: string;
    priority: number | boolean | null;
    wooOrderNumber: string | null;
    purchaseSource: string | null;
    confirmationId: number | null;
    customerName: string | null;
    customerPhone: string | null;
    centerName: string | null;
  };

  const rows = await prisma.$queryRawUnsafe<Row[]>(
    `SELECT
       t.id, t.createdAt, t.productName, t.productCode, t.defects, t.defectOther,
       t.complaintNote, t.customerRequest, t.staffProposal, t.status, t.priority,
       t.wooOrderNumber, t.purchaseSource, t.confirmationId,
       cu.name AS customerName, cu.phone AS customerPhone, c.name AS centerName
     FROM ScTicket t
     INNER JOIN ScCustomer cu ON cu.id = t.customerId
     INNER JOIN ScCenter c ON c.id = t.centerId
     WHERE ${where}
     ORDER BY t.createdAt DESC, t.id DESC
     LIMIT 2000`,
    ...params,
  );

  const productRows = await prisma.$queryRawUnsafe<
    Array<{ productName: string | null; productCode: string | null; n: number | bigint }>
  >(
    `SELECT t.productName, COALESCE(t.productCode, '') AS productCode, COUNT(*) AS n
     FROM ScTicket t
     WHERE t.productName IS NOT NULL AND TRIM(t.productName) <> ''
     GROUP BY t.productName, COALESCE(t.productCode, '')
     ORDER BY t.productName ASC, productCode ASC
     LIMIT 800`,
  );
  const products: ScIntakeReportProduct[] = productRows.map((row) => ({
    productName: String(row.productName || "").trim(),
    productCode: String(row.productCode || "").trim(),
    count: Number(row.n) || 0,
  }));

  const mapped: ScIntakeReportRow[] = rows.map((row) => {
    const createdAt = isoOrNull(row.createdAt);
    const request = String(row.customerRequest || "").trim();
    const status = String(row.status || "");
    return {
      id: Number(row.id),
      createdAt,
      createdDay: createdAt ? cairoYmdFromIso(createdAt) || "" : "",
      customerName: String(row.customerName || "").trim() || "—",
      customerPhone: String(row.customerPhone || "").trim() || "—",
      centerName: String(row.centerName || "").trim() || "—",
      productName: String(row.productName || "").trim() || "—",
      productCode: String(row.productCode || "").trim(),
      defectsLabel: defectLabels(row.defects) || "—",
      defectOther: String(row.defectOther || "").trim(),
      complaintNote: String(row.complaintNote || "").trim(),
      customerRequest: request,
      customerRequestLabel: customerRequestLabel(request) || "—",
      staffProposal: String(row.staffProposal || "").trim() || "—",
      status,
      statusLabel: SC_TICKET_STATUS[status] || status || "—",
      priority: Number(row.priority) === 1 || row.priority === true,
      wooOrderNumber: String(row.wooOrderNumber || "").trim(),
      purchaseSourceLabel: purchaseSourceLabel(String(row.purchaseSource || "")),
      confirmationId: row.confirmationId == null ? null : Number(row.confirmationId),
    };
  });

  return {
    ok: true as const,
    dateFrom,
    dateTo,
    status: statusOk || "all",
    q,
    productName,
    productCode,
    allDates,
    products,
    count: mapped.length,
    rows: mapped,
  };
}
