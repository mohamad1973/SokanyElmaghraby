import "server-only";

import { resolveCsViewer } from "@/lib/cs/confirmations";
import { getPrismaClient } from "@/lib/db";
import { cairoYmdBounds } from "@/lib/cs/order-window";
import {
  cashPayoutPathLabel,
  cashRefundMethodLabel,
  cashRefundStatusLabel,
} from "@/lib/cs/sc-cash-payout-labels";
import { ensureScCenterTables, type ScAccess } from "@/lib/cs/sc-centers";
import { normalizeScPhone } from "@/lib/cs/sc-intake";

export type CashPayoutPath = "carrier" | "accounts";
export type CashPayoutPathInput = CashPayoutPath | "none";
export type CashRefundStatus = "none" | "pending" | "paid";
export type CashRefundMethod = "wallet" | "instapay";

export { cashPayoutPathLabel, cashRefundMethodLabel, cashRefundStatusLabel };

export function normalizeCashPayoutPath(value: unknown): CashPayoutPath | null {
  const s = String(value || "")
    .trim()
    .toLowerCase();
  if (s === "carrier" || s === "accounts") return s;
  return null;
}

export function normalizeCashPayoutPathInput(value: unknown): CashPayoutPathInput | null {
  const s = String(value || "")
    .trim()
    .toLowerCase();
  if (s === "none" || s === "carrier" || s === "accounts") return s;
  return null;
}

export function normalizeCashRefundStatus(value: unknown): CashRefundStatus {
  const s = String(value || "")
    .trim()
    .toLowerCase();
  if (s === "pending" || s === "paid") return s;
  return "none";
}

export function normalizeCashRefundMethod(value: unknown): CashRefundMethod | null {
  const s = String(value || "")
    .trim()
    .toLowerCase();
  if (s === "wallet" || s === "instapay") return s;
  return null;
}

function money(value: unknown) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

async function addEvent(ticketId: number, kind: string, message: string, agentId: number | null) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  await prisma.$executeRawUnsafe(
    `INSERT INTO ScTicketEvent (ticketId, kind, message, agentId, createdAt) VALUES (?, ?, ?, ?, NOW(3))`,
    ticketId,
    kind,
    message.slice(0, 2000),
    agentId,
  );
}

function canSetPayout(access: ScAccess) {
  return access.isManager || access.canReceive || access.canRefund || access.canInspect;
}

async function canSaveCashCodes(access: ScAccess, agentId: number) {
  if (canSetPayout(access) || access.isAdmin) return true;
  return canMarkCashPayoutPaid(agentId);
}

export async function canMarkCashPayoutPaid(agentId: number) {
  const viewer = await resolveCsViewer(agentId);
  return Boolean(viewer.isAdmin || viewer.isSupervisor || viewer.isAccounting);
}

export async function suggestCashRefundAmount(ticket: {
  confirmationId?: number | null;
  wooOrderNumber?: string | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return 0;
  const confirmationId = Number(ticket.confirmationId) || 0;
  if (confirmationId > 0) {
    const rows = await prisma.$queryRawUnsafe<Array<{ customerSnapshot: unknown }>>(
      `SELECT customerSnapshot FROM CsOrderConfirmation WHERE id = ? LIMIT 1`,
      confirmationId,
    );
    const snap = (rows[0]?.customerSnapshot || {}) as Record<string, unknown>;
    const total = money(snap.wooTotal ?? snap.total);
    if (total > 0) return total;
  }
  const woo = String(ticket.wooOrderNumber || "").replace(/\D/g, "");
  if (woo) {
    const rows = await prisma.$queryRawUnsafe<Array<{ customerSnapshot: unknown }>>(
      `SELECT customerSnapshot FROM CsOrderConfirmation WHERE wooOrderNumber = ? OR wooOrderId = ? ORDER BY id DESC LIMIT 1`,
      woo,
      Number(woo) || 0,
    );
    const snap = (rows[0]?.customerSnapshot || {}) as Record<string, unknown>;
    return money(snap.wooTotal ?? snap.total);
  }
  return 0;
}

type TicketCashRow = {
  id: number;
  cashPayoutPath: string | null;
  cashRefundStatus: string | null;
  customerName: string;
  customerPhone: string;
  confirmationId: number | null;
  wooOrderNumber: string | null;
};

async function loadTicketCash(ticketId: number): Promise<TicketCashRow | null> {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  const rows = await prisma.$queryRawUnsafe<
    Array<{
      id: number;
      cashPayoutPath: string | null;
      cashRefundStatus: string | null;
      customerName: string;
      customerPhone: string;
      confirmationId: number | null;
      wooOrderNumber: string | null;
    }>
  >(
    `SELECT t.id, t.cashPayoutPath, t.cashRefundStatus, t.confirmationId, t.wooOrderNumber,
            cu.name AS customerName, cu.phone AS customerPhone
     FROM ScTicket t
     INNER JOIN ScCustomer cu ON cu.id = t.customerId
     WHERE t.id = ? LIMIT 1`,
    ticketId,
  );
  return rows[0] || null;
}

export async function setScCashPayoutPath(
  access: ScAccess,
  agentId: number,
  input: {
    ticketId: number;
    path: CashPayoutPathInput;
    amount?: number | null;
    shippingDeduct?: number | null;
    toPhone?: string | null;
    toMethod?: string | null;
    instapayName?: string | null;
    customerName?: string | null;
    note?: string | null;
    /** Company wallet/instapay account the refund is paid from (deposit-like). */
    fromAccount?: string | null;
  },
) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  if (!canSetPayout(access)) return { ok: false as const, message: "غير مصرح بتعديل حالة الدفع." };
  await ensureScCenterTables();

  const ticketId = Number(input.ticketId) || 0;
  if (!ticketId) return { ok: false as const, message: "التكت غير موجود." };
  const row = await loadTicketCash(ticketId);
  if (!row) return { ok: false as const, message: "التكت غير موجود." };

  const currentStatus = normalizeCashRefundStatus(row.cashRefundStatus);
  if (currentStatus === "paid" && !access.isAdmin) {
    return { ok: false as const, message: "المرتد مدفوع بالفعل — الأدمن فقط يقدر يغيّر المسار." };
  }

  if (input.path === "none" || input.path === "carrier") {
    const clearPath = input.path === "none";
    await prisma.$executeRawUnsafe(
      `UPDATE ScTicket SET
        cashPayoutPath = ${clearPath ? "NULL" : "'carrier'"},
        cashRefundAmount = NULL,
        cashRefundShippingDeduct = NULL,
        cashRefundNet = NULL,
        cashRefundToPhone = NULL,
        cashRefundToMethod = NULL,
        cashRefundInstapayName = NULL,
        cashRefundCustomerName = NULL,
        cashRefundStatus = 'none',
        cashRefundRequestedAt = NULL,
        cashRefundPaidAt = NULL,
        cashRefundPaidByAgentId = NULL,
        cashRefundNote = NULL,
        cashRefundReturnNumber = NULL,
        cashRefundCustomerCode = NULL,
        cashRefundUpdatedAt = NULL,
        updatedAt = CURRENT_TIMESTAMP(3)
       WHERE id = ?`,
      ticketId,
    );
    await addEvent(
      ticketId,
      "cash_payout",
      clearPath ? "إلغاء تعليم حالة الدفع" : "مرتد نقدي تبع شركة الشحن",
      agentId,
    );
    return { ok: true as const };
  }

  const amount = money(input.amount);
  const shippingDeduct = money(input.shippingDeduct);
  if (amount <= 0) return { ok: false as const, message: "أدخل قيمة المرتد." };
  if (shippingDeduct > amount) return { ok: false as const, message: "خصم الشحن أكبر من قيمة المرتد." };
  const net = Math.round((amount - shippingDeduct) * 100) / 100;
  const toMethod = normalizeCashRefundMethod(input.toMethod);
  if (!toMethod) return { ok: false as const, message: "اختَر طريقة التحويل (محفظة أو انستا)." };
  const toPhone = normalizeScPhone(String(input.toPhone || ""));
  if (toPhone.length < 10) return { ok: false as const, message: "أدخل رقم الموبايل للتحويل." };
  const instapayName =
    toMethod === "instapay" ? String(input.instapayName || "").trim().slice(0, 191) : "";
  if (toMethod === "instapay" && !instapayName) {
    return { ok: false as const, message: "أدخل اسم حساب الانستا باي." };
  }
  const customerName = String(input.customerName || row.customerName || "")
    .trim()
    .slice(0, 191);
  const fromAccount = String(input.fromAccount || "").trim().slice(0, 191);
  if (!fromAccount) {
    return { ok: false as const, message: "اختَر حساب الشركة المحوِّل منه." };
  }
  const userNote = String(input.note || "").trim();
  const note = [`من حساب الشركة: ${fromAccount}`, userNote].filter(Boolean).join("\n").slice(0, 2000);

  await prisma.$executeRawUnsafe(
    `UPDATE ScTicket SET
      cashPayoutPath = 'accounts',
      cashRefundAmount = ?,
      cashRefundShippingDeduct = ?,
      cashRefundNet = ?,
      cashRefundToPhone = ?,
      cashRefundToMethod = ?,
      cashRefundInstapayName = ?,
      cashRefundCustomerName = ?,
      cashRefundStatus = 'pending',
      cashRefundRequestedAt = CURRENT_TIMESTAMP(3),
      cashRefundPaidAt = NULL,
      cashRefundPaidByAgentId = NULL,
      cashRefundNote = ?,
      cashRefundUpdatedAt = CURRENT_TIMESTAMP(3),
      updatedAt = CURRENT_TIMESTAMP(3)
     WHERE id = ?`,
    amount,
    shippingDeduct,
    net,
    toPhone.slice(0, 32),
    toMethod,
    instapayName || null,
    customerName || null,
    note,
    ticketId,
  );
  await addEvent(
    ticketId,
    "cash_payout",
    `مرتد نقدي حساباتنا · صافي ${net} ج.م · ${toMethod === "instapay" ? "انستا" : "محفظة"} ${toPhone}`,
    agentId,
  );
  return { ok: true as const, net };
}

export async function markScCashPayoutPaid(agentId: number, ticketId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  if (!(await canMarkCashPayoutPaid(agentId))) {
    return { ok: false as const, message: "غير مصرح بتعليمليم المرتد كمدفوع." };
  }
  await ensureScCenterTables();

  const id = Number(ticketId) || 0;
  if (!id) return { ok: false as const, message: "التكت غير موجود." };
  const row = await loadTicketCash(id);
  if (!row) return { ok: false as const, message: "التكت غير موجود." };
  if (normalizeCashPayoutPath(row.cashPayoutPath) !== "accounts") {
    return { ok: false as const, message: "التكت مش على مسار حساباتنا." };
  }
  if (normalizeCashRefundStatus(row.cashRefundStatus) !== "pending") {
    return { ok: false as const, message: "مفيش مرتد معلّق للدفع." };
  }

  await prisma.$executeRawUnsafe(
    `UPDATE ScTicket SET
      cashRefundStatus = 'paid',
      cashRefundPaidAt = CURRENT_TIMESTAMP(3),
      cashRefundPaidByAgentId = ?,
      cashRefundUpdatedAt = CURRENT_TIMESTAMP(3),
      updatedAt = CURRENT_TIMESTAMP(3)
     WHERE id = ?`,
    agentId,
    id,
  );
  await addEvent(id, "cash_payout_paid", "تم تعليم المرتد النقدي كمدفوع", agentId);
  return { ok: true as const };
}

export async function saveScCashRefundCodes(
  agentId: number,
  input: {
    ticketId: number;
    returnNumber?: string | null;
    customerCode?: string | null;
  },
  access?: ScAccess | null,
) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const allowed = access
    ? await canSaveCashCodes(access, agentId)
    : await canMarkCashPayoutPaid(agentId);
  if (!allowed) {
    return { ok: false as const, message: "غير مصرح بتعديل رقم المرتد أو كود العميل." };
  }
  await ensureScCenterTables();

  const ticketId = Number(input.ticketId) || 0;
  if (!ticketId) return { ok: false as const, message: "التكت غير موجود." };
  const row = await loadTicketCash(ticketId);
  if (!row) return { ok: false as const, message: "التكت غير موجود." };

  const returnNumber = String(input.returnNumber || "")
    .trim()
    .slice(0, 64);
  const customerCode = String(input.customerCode || "")
    .trim()
    .slice(0, 64);

  await prisma.$executeRawUnsafe(
    `UPDATE ScTicket SET
      cashRefundReturnNumber = ?,
      cashRefundCustomerCode = ?,
      cashRefundUpdatedAt = CURRENT_TIMESTAMP(3),
      updatedAt = CURRENT_TIMESTAMP(3)
     WHERE id = ?`,
    returnNumber || null,
    customerCode || null,
    ticketId,
  );
  await addEvent(
    ticketId,
    "cash_payout_codes",
    `رقم مرتد: ${returnNumber || "—"} · كود عميل: ${customerCode || "—"}`,
    agentId,
  );
  return { ok: true as const, returnNumber, customerCode };
}

export type CashPayoutReportRow = {
  ticketId: number;
  productName: string;
  customerName: string;
  customerPhone: string;
  toPhone: string;
  toMethod: string;
  toMethodLabel: string;
  instapayName: string;
  amount: number;
  shippingDeduct: number;
  net: number;
  status: CashRefundStatus;
  statusLabel: string;
  note: string;
  wooOrderNumber: string;
  centerName: string;
  requestedAt: string | null;
  paidAt: string | null;
  paidByName: string;
  returnNumber: string;
  customerCode: string;
  orderValue: number;
  savedAt: string | null;
};

function iso(value: Date | string | null) {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.toISOString();
}

async function orderValuesForTickets(
  rows: Array<{ confirmationId: number | null; wooOrderNumber: string | null }>,
) {
  const prisma = getPrismaClient();
  const values = rows.map(() => 0);
  if (!prisma || !rows.length) return values;

  const confIds = [
    ...new Set(rows.map((row) => Number(row.confirmationId) || 0).filter((id) => id > 0)),
  ];
  const byConf = new Map<number, number>();
  if (confIds.length) {
    const snaps = await prisma.$queryRawUnsafe<Array<{ id: number; customerSnapshot: unknown }>>(
      `SELECT id, customerSnapshot FROM CsOrderConfirmation WHERE id IN (${confIds.map(() => "?").join(",")})`,
      ...confIds,
    );
    for (const snap of snaps) {
      const data = (snap.customerSnapshot || {}) as Record<string, unknown>;
      byConf.set(Number(snap.id), money(data.wooTotal ?? data.total));
    }
  }

  const needWoo = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => !(Number(row.confirmationId) > 0 && (byConf.get(Number(row.confirmationId)) || 0) > 0))
    .map(({ row, index }) => ({
      index,
      woo: String(row.wooOrderNumber || "").replace(/\D/g, ""),
    }))
    .filter((item) => item.woo);

  const byWoo = new Map<string, number>();
  if (needWoo.length) {
    const woos = [...new Set(needWoo.map((item) => item.woo))];
    for (const woo of woos) {
      const snaps = await prisma.$queryRawUnsafe<Array<{ customerSnapshot: unknown }>>(
        `SELECT customerSnapshot FROM CsOrderConfirmation
         WHERE wooOrderNumber = ? OR wooOrderId = ?
         ORDER BY id DESC LIMIT 1`,
        woo,
        Number(woo) || 0,
      );
      const data = (snaps[0]?.customerSnapshot || {}) as Record<string, unknown>;
      byWoo.set(woo, money(data.wooTotal ?? data.total));
    }
  }

  return rows.map((row, index) => {
    const confId = Number(row.confirmationId) || 0;
    if (confId > 0 && byConf.has(confId)) return byConf.get(confId) || 0;
    const woo = String(row.wooOrderNumber || "").replace(/\D/g, "");
    return woo ? byWoo.get(woo) || 0 : 0;
  });
}

export async function listScCashPayouts(input: {
  status?: "pending" | "paid" | "all";
  from?: string;
  to?: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureScCenterTables();

  const status = input.status === "paid" || input.status === "all" ? input.status : "pending";
  const from = String(input.from || "").trim();
  const to = String(input.to || "").trim();
  const clauses: string[] = [`t.cashPayoutPath = 'accounts'`];
  const params: Array<string | number | Date> = [];
  const savedAtExpr = `COALESCE(t.cashRefundUpdatedAt, t.cashRefundRequestedAt, t.createdAt)`;

  if (status === "pending") {
    clauses.push(`t.cashRefundStatus = 'pending'`);
  } else if (status === "paid") {
    clauses.push(`t.cashRefundStatus = 'paid'`);
  } else {
    clauses.push(`t.cashRefundStatus IN ('pending', 'paid')`);
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    const bounds = cairoYmdBounds(from);
    if (bounds) {
      clauses.push(`${savedAtExpr} >= ?`);
      params.push(bounds.start);
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    const bounds = cairoYmdBounds(to);
    if (bounds) {
      clauses.push(`${savedAtExpr} < ?`);
      params.push(bounds.endExclusive);
    }
  }

  const rows = await prisma.$queryRawUnsafe<
    Array<{
      id: number;
      productName: string;
      customerName: string;
      customerPhone: string;
      confirmationId: number | null;
      cashRefundToPhone: string | null;
      cashRefundToMethod: string | null;
      cashRefundInstapayName: string | null;
      cashRefundCustomerName: string | null;
      cashRefundAmount: number | string | null;
      cashRefundShippingDeduct: number | string | null;
      cashRefundNet: number | string | null;
      cashRefundStatus: string | null;
      cashRefundNote: string | null;
      cashRefundReturnNumber: string | null;
      cashRefundCustomerCode: string | null;
      wooOrderNumber: string | null;
      centerName: string | null;
      cashRefundRequestedAt: Date | string | null;
      cashRefundPaidAt: Date | string | null;
      cashRefundUpdatedAt: Date | string | null;
      paidByName: string | null;
      savedAt: Date | string | null;
    }>
  >(
    `SELECT t.id, t.productName, t.confirmationId, t.cashRefundToPhone, t.cashRefundToMethod, t.cashRefundInstapayName,
            t.cashRefundCustomerName, t.cashRefundAmount, t.cashRefundShippingDeduct, t.cashRefundNet,
            t.cashRefundStatus, t.cashRefundNote, t.cashRefundReturnNumber, t.cashRefundCustomerCode,
            t.wooOrderNumber, t.cashRefundRequestedAt, t.cashRefundPaidAt, t.cashRefundUpdatedAt,
            ${savedAtExpr} AS savedAt,
            cu.name AS customerName, cu.phone AS customerPhone, c.name AS centerName,
            a.name AS paidByName
     FROM ScTicket t
     INNER JOIN ScCustomer cu ON cu.id = t.customerId
     LEFT JOIN ScCenter c ON c.id = t.centerId
     LEFT JOIN CsAgent a ON a.id = t.cashRefundPaidByAgentId
     WHERE ${clauses.join(" AND ")}
     ORDER BY ${savedAtExpr} DESC, t.id DESC
     LIMIT 500`,
    ...params,
  );

  const orderValues = await orderValuesForTickets(rows);

  const mapped: CashPayoutReportRow[] = rows.map((row, index) => {
    const st = normalizeCashRefundStatus(row.cashRefundStatus);
    const method = String(row.cashRefundToMethod || "");
    return {
      ticketId: Number(row.id),
      productName: row.productName || "",
      customerName: String(row.cashRefundCustomerName || row.customerName || "").trim(),
      customerPhone: row.customerPhone || "",
      toPhone: String(row.cashRefundToPhone || "").trim(),
      toMethod: method,
      toMethodLabel: cashRefundMethodLabel(method),
      instapayName: String(row.cashRefundInstapayName || "").trim(),
      amount: money(row.cashRefundAmount),
      shippingDeduct: money(row.cashRefundShippingDeduct),
      net: money(row.cashRefundNet),
      status: st,
      statusLabel: cashRefundStatusLabel(st),
      note: String(row.cashRefundNote || "").trim(),
      wooOrderNumber: String(row.wooOrderNumber || "").trim(),
      centerName: String(row.centerName || "").trim(),
      requestedAt: iso(row.cashRefundRequestedAt),
      paidAt: iso(row.cashRefundPaidAt),
      paidByName: String(row.paidByName || "").trim(),
      returnNumber: String(row.cashRefundReturnNumber || "").trim(),
      customerCode: String(row.cashRefundCustomerCode || "").trim(),
      orderValue: orderValues[index] || 0,
      savedAt: iso(row.savedAt),
    };
  });

  return { ok: true as const, rows: mapped, status, from, to };
}
