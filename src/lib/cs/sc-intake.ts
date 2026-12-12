import "server-only";

import { ensureScCenterTables, resolveScAccess, type ScAccess } from "@/lib/cs/sc-centers";
import { isScCustomerRequestId } from "@/lib/cs/sc-customer-request";
import { loadScPhoneHistory } from "@/lib/cs/sc-intake-history";
import { createFulfillmentFromOrder } from "@/lib/cs/fulfillment-return";
import { listMonaCourierAgents, monaCourierBucketFromName } from "@/lib/cs/mona-courier";
import { getPrismaClient } from "@/lib/db";

export const SC_PURCHASE_SOURCES = [
  { id: "online", label: "متجر سوكاني أونلاين" },
  { id: "dealer", label: "تاجر" },
  { id: "wholesale", label: "جملة" },
  { id: "other", label: "أخرى" },
] as const;

export const SC_DEFECTS = [
  { id: "chop", label: "لا يفرم" },
  { id: "grind", label: "لا يطحن" },
  { id: "suction", label: "لا يشفط" },
  { id: "heat", label: "لا يسخن" },
] as const;

export const SC_TICKET_STATUS: Record<string, string> = {
  intake: "استقبال جديد",
  quoted: "عرض فني",
  received: "مستلم للإصلاح",
  declined: "رفض الإصلاح",
  return_pending: "استرجاع بانتظار الموافقة",
  exchange_pending: "استبدال بانتظار الموافقة",
  return_approved: "استرجاع مقبول",
  exchange_approved: "استبدال مقبول",
  request_rejected: "طلب مرفوض",
};

export type ScTicketStatus = keyof typeof SC_TICKET_STATUS;

export function normalizeScPhone(value: string) {
  return String(value || "").replace(/\D/g, "");
}

function last10(phone: string) {
  const digits = normalizeScPhone(phone);
  return digits.slice(-10);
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

function allowedCenterId(access: ScAccess, requested?: number | null) {
  if (access.isManager) {
    return requested && Number.isInteger(requested) ? requested : null;
  }
  return access.centerId;
}

async function addEvent(ticketId: number, kind: string, message: string, agentId: number | null) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  await prisma.$executeRawUnsafe(
    `INSERT INTO ScTicketEvent (ticketId, kind, message, agentId, createdAt) VALUES (?, ?, ?, ?, NOW(3))`,
    ticketId,
    kind,
    message,
    agentId,
  );
}

type TicketRow = {
  id: number;
  customerId: number;
  centerId: number;
  agentId: number;
  techAgentId: number | null;
  wooProductId: number | null;
  productName: string;
  productCode: string;
  purchaseSource: string;
  purchaseSourceNote: string;
  purchaseDate: Date | string | null;
  usageKind: string;
  visualKind: string;
  powerCut: number | boolean;
  defects: string;
  defectOther: string;
  techSpecs: string;
  inWarranty: number | boolean | null;
  partAvailable: number | boolean | null;
  chargeType: string | null;
  cost: number | null;
  durationText: string;
  techNotes: string;
  refundKind: string | null;
  refundReason: string;
  hqDecision: string | null;
  hqNote: string;
  hqDecidedAt: Date | string | null;
  complaintNote: string | null;
  customerRequest: string | null;
  staffProposal: string | null;
  managementNote: string | null;
  confirmationId: number | null;
  wooOrderNumber: string | null;
  fulfillmentConfirmationId: number | null;
  waybillCarrier: string | null;
  waybillTracking: string | null;
  priority: number | boolean | null;
  cashPayoutPath: string | null;
  cashRefundAmount: number | string | null;
  cashRefundShippingDeduct: number | string | null;
  cashRefundNet: number | string | null;
  cashRefundToPhone: string | null;
  cashRefundToMethod: string | null;
  cashRefundInstapayName: string | null;
  cashRefundCustomerName: string | null;
  cashRefundStatus: string | null;
  cashRefundRequestedAt: Date | string | null;
  cashRefundPaidAt: Date | string | null;
  cashRefundPaidByAgentId: number | null;
  cashRefundNote: string | null;
  cashRefundReturnNumber: string | null;
  cashRefundCustomerCode: string | null;
  cashRefundUpdatedAt: Date | string | null;
  status: string;
  quotedAt: Date | string | null;
  acceptedAt: Date | string | null;
  createdAt: Date | string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  centerName: string;
};

function ymd(value: Date | string | null) {
  if (!value) return "";
  const text = typeof value === "string" ? value : value.toISOString();
  return text.slice(0, 10);
}

function iso(value: Date | string | null) {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.toISOString();
}

function boolish(value: number | boolean | null | undefined) {
  if (value == null) return null;
  return Boolean(value);
}

async function photosOf(ticketIds: number[]) {
  const prisma = getPrismaClient();
  if (!prisma || !ticketIds.length) return new Map<number, Array<{ id: number; kind: string; url: string }>>();
  const rows = await prisma.$queryRawUnsafe<Array<{ id: number; ticketId: number; kind: string; url: string }>>(
    `SELECT id, ticketId, kind, url FROM ScTicketPhoto WHERE ticketId IN (${ticketIds.map(() => "?").join(",")}) ORDER BY id ASC`,
    ...ticketIds,
  );
  const map = new Map<number, Array<{ id: number; kind: string; url: string }>>();
  for (const row of rows) {
    const list = map.get(Number(row.ticketId)) || [];
    list.push({ id: Number(row.id), kind: row.kind, url: row.url });
    map.set(Number(row.ticketId), list);
  }
  return map;
}

function mapTicket(
  row: TicketRow,
  photos: Array<{ id: number; kind: string; url: string }>,
  events: Array<{ id: number; kind: string; message: string; createdAt: string | null }> = [],
) {
  return {
    id: Number(row.id),
    customerId: Number(row.customerId),
    centerId: Number(row.centerId),
    centerName: row.centerName || "",
    agentId: Number(row.agentId),
    productName: row.productName || "",
    productCode: row.productCode || "",
    wooProductId: row.wooProductId == null ? null : Number(row.wooProductId),
    purchaseSource: row.purchaseSource || "",
    purchaseSourceNote: row.purchaseSourceNote || "",
    purchaseDate: ymd(row.purchaseDate),
    usageKind: row.usageKind || "",
    visualKind: row.visualKind || "",
    powerCut: Boolean(row.powerCut),
    defects: parseJsonList(row.defects),
    defectOther: row.defectOther || "",
    techSpecs: row.techSpecs || "",
    inWarranty: boolish(row.inWarranty),
    partAvailable: boolish(row.partAvailable),
    chargeType: row.chargeType || "",
    cost: row.cost == null ? null : Number(row.cost),
    durationText: row.durationText || "",
    techNotes: row.techNotes || "",
    refundKind: row.refundKind || "",
    refundReason: row.refundReason || "",
    hqDecision: row.hqDecision || "",
    hqNote: row.hqNote || "",
    hqDecidedAt: iso(row.hqDecidedAt),
    complaintNote: row.complaintNote || "",
    customerRequest: row.customerRequest || "",
    staffProposal: row.staffProposal || "",
    managementNote: row.managementNote || "",
    confirmationId: row.confirmationId == null ? null : Number(row.confirmationId),
    wooOrderNumber: row.wooOrderNumber || "",
    fulfillmentConfirmationId: row.fulfillmentConfirmationId == null ? null : Number(row.fulfillmentConfirmationId),
    waybillCarrier: row.waybillCarrier || "",
    waybillTracking: row.waybillTracking || "",
    priority: Number(row.priority) === 1 || row.priority === true,
    cashPayoutPath: row.cashPayoutPath || "",
    cashRefundAmount: row.cashRefundAmount == null ? null : Number(row.cashRefundAmount),
    cashRefundShippingDeduct:
      row.cashRefundShippingDeduct == null ? null : Number(row.cashRefundShippingDeduct),
    cashRefundNet: row.cashRefundNet == null ? null : Number(row.cashRefundNet),
    cashRefundToPhone: row.cashRefundToPhone || "",
    cashRefundToMethod: row.cashRefundToMethod || "",
    cashRefundInstapayName: row.cashRefundInstapayName || "",
    cashRefundCustomerName: row.cashRefundCustomerName || "",
    cashRefundStatus: row.cashRefundStatus || "",
    cashRefundRequestedAt: iso(row.cashRefundRequestedAt),
    cashRefundPaidAt: iso(row.cashRefundPaidAt),
    cashRefundPaidByAgentId:
      row.cashRefundPaidByAgentId == null ? null : Number(row.cashRefundPaidByAgentId),
    cashRefundNote: row.cashRefundNote || "",
    cashRefundReturnNumber: row.cashRefundReturnNumber || "",
    cashRefundCustomerCode: row.cashRefundCustomerCode || "",
    cashRefundUpdatedAt: iso(row.cashRefundUpdatedAt),
    status: row.status,
    statusLabel: SC_TICKET_STATUS[row.status] || row.status,
    quotedAt: iso(row.quotedAt),
    acceptedAt: iso(row.acceptedAt),
    createdAt: iso(row.createdAt),
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    customerAddress: row.customerAddress,
    invoicePhotos: photos.filter((photo) => photo.kind === "invoice"),
    productPhotos: photos.filter((photo) => photo.kind === "product"),
    complaintPhotos: photos.filter((photo) => photo.kind === "complaint"),
    events,
  };
}

const TICKET_SELECT = `
  t.id, t.customerId, t.centerId, t.agentId, t.techAgentId, t.wooProductId, t.productName, t.productCode,
  t.purchaseSource, t.purchaseSourceNote, t.purchaseDate, t.usageKind, t.visualKind, t.powerCut, t.defects,
  t.defectOther, t.techSpecs, t.inWarranty, t.partAvailable, t.chargeType, t.cost, t.durationText, t.techNotes,
  t.refundKind, t.refundReason, t.hqDecision, t.hqNote, t.hqDecidedAt, t.complaintNote, t.customerRequest,
  t.staffProposal, t.managementNote, t.confirmationId, t.wooOrderNumber, t.fulfillmentConfirmationId,
  t.waybillCarrier, t.waybillTracking, t.priority, t.cashPayoutPath, t.cashRefundAmount, t.cashRefundShippingDeduct,
  t.cashRefundNet, t.cashRefundToPhone, t.cashRefundToMethod, t.cashRefundInstapayName,
  t.cashRefundCustomerName, t.cashRefundStatus, t.cashRefundRequestedAt, t.cashRefundPaidAt,
  t.cashRefundPaidByAgentId, t.cashRefundNote, t.cashRefundReturnNumber, t.cashRefundCustomerCode,
  t.cashRefundUpdatedAt, t.status, t.quotedAt, t.acceptedAt, t.createdAt,
  cu.name AS customerName, cu.phone AS customerPhone, cu.address AS customerAddress,
  c.name AS centerName
`;

async function resolveDeskSearchPhone(queryRaw: string): Promise<
  { ok: true; phone: string } | { ok: false; message: string }
> {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false, message: "قاعدة البيانات غير متصلة." };
  const query = String(queryRaw || "").trim();
  if (query.length < 2) {
    return { ok: false, message: "اكتب موبايل أو رقم أوردر أو اسم أوضح." };
  }

  const digits = normalizeScPhone(query);
  const stripped = query.replace(/[\s#]/g, "");
  const mostlyDigits = digits.length > 0 && digits.length >= Math.ceil(stripped.length * 0.7);

  // Phone-first when enough digits (Egyptian mobiles are typically 10–11).
  if (mostlyDigits && digits.length >= 8) {
    return { ok: true, phone: digits };
  }

  // Order number (e.g. 161193 or #161193).
  if (mostlyDigits && digits.length >= 3) {
    const orderRows = await prisma.$queryRawUnsafe<Array<{ phone: string | null }>>(
      `SELECT COALESCE(JSON_UNQUOTE(JSON_EXTRACT(\`customerSnapshot\`, '$.phone')), '') AS phone
       FROM \`CsOrderConfirmation\`
       WHERE \`wooOrderNumber\` = ? OR \`wooOrderNumber\` LIKE ? OR CAST(\`wooOrderId\` AS CHAR) = ?
       ORDER BY \`id\` DESC
       LIMIT 1`,
      digits,
      `%${digits}%`,
      digits,
    );
    const orderPhone = normalizeScPhone(String(orderRows[0]?.phone || ""));
    if (orderPhone.length >= 8) return { ok: true, phone: orderPhone };

    // Short digit strings may still be a partial phone.
    if (digits.length >= 4) return { ok: true, phone: digits };
  }

  // Customer name (ScCustomer + CS snapshot).
  const like = `%${query}%`;
  const named = await prisma.$queryRawUnsafe<Array<{ phone: string }>>(
    `SELECT phone FROM ScCustomer
     WHERE name LIKE ?
     ORDER BY id DESC
     LIMIT 1`,
    like,
  );
  const namedPhone = normalizeScPhone(String(named[0]?.phone || ""));
  if (namedPhone.length >= 8) return { ok: true, phone: namedPhone };

  const snapNamed = await prisma.$queryRawUnsafe<Array<{ phone: string | null }>>(
    `SELECT COALESCE(JSON_UNQUOTE(JSON_EXTRACT(\`customerSnapshot\`, '$.phone')), '') AS phone
     FROM \`CsOrderConfirmation\`
     WHERE COALESCE(JSON_UNQUOTE(JSON_EXTRACT(\`customerSnapshot\`, '$.customerName')), '') LIKE ?
     ORDER BY \`id\` DESC
     LIMIT 1`,
    like,
  );
  const snapPhone = normalizeScPhone(String(snapNamed[0]?.phone || ""));
  if (snapPhone.length >= 8) return { ok: true, phone: snapPhone };

  if (mostlyDigits && digits.length >= 4) return { ok: true, phone: digits };

  return { ok: false, message: "مفيش نتيجة. جرّب موبايل أو رقم أوردر أو اسم أوضح." };
}

export async function searchScCustomer(access: ScAccess, phoneQuery: string) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureScCenterTables();
  const resolved = await resolveDeskSearchPhone(phoneQuery);
  if (!resolved.ok) return { ok: false as const, message: resolved.message };
  const digits = resolved.phone;
  if (digits.length < 4) return { ok: false as const, message: "اكتب موبايل أو رقم أوردر أو اسم أوضح." };
  const tail = last10(digits);
  const customers = await prisma.$queryRawUnsafe<Array<{ id: number; phone: string; name: string; address: string }>>(
    `SELECT id, phone, name, address FROM ScCustomer
     WHERE phone = ? OR RIGHT(phone, 10) = ? OR phone LIKE ?
     ORDER BY id DESC LIMIT 5`,
    digits,
    tail,
    `%${digits}%`,
  );
  const loadedHistory = await loadScPhoneHistory(digits);
  const customer = customers[0];
  const history = {
    ...loadedHistory,
    profile: {
      name: String(customer?.name || loadedHistory.profile.name || "").trim(),
      phone: String(customer?.phone || loadedHistory.profile.phone || digits).trim(),
      address: String(customer?.address || loadedHistory.profile.address || "").trim() || loadedHistory.profile.address,
    },
  };
  if (!customer) {
    return { ok: true as const, found: false as const, phone: digits, history };
  }
  const centerFilter = access.isManager ? "" : " AND t.centerId = ?";
  const params: Array<string | number> = [Number(customer.id)];
  if (!access.isManager) {
    if (!access.centerId) return { ok: false as const, message: "حسابك مش مربوط بمركز." };
    params.push(access.centerId);
  }
  const tickets = await prisma.$queryRawUnsafe<TicketRow[]>(
    `SELECT ${TICKET_SELECT}
     FROM ScTicket t
     JOIN ScCustomer cu ON cu.id = t.customerId
     LEFT JOIN ScCenter c ON c.id = t.centerId
     WHERE t.customerId = ?${centerFilter}
     ORDER BY t.id DESC`,
    ...params,
  );
  const photoMap = await photosOf(tickets.map((row) => Number(row.id)));
  return {
    ok: true as const,
    found: true as const,
    customer: {
      id: Number(customer.id),
      phone: history.profile.phone || customer.phone,
      name: history.profile.name || customer.name,
      address: history.profile.address || customer.address,
    },
    tickets: tickets.map((row) => mapTicket(row, photoMap.get(Number(row.id)) || [])),
    history,
  };
}

export async function loadScTicketById(ticketId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureScCenterTables();
  const rows = await prisma.$queryRawUnsafe<TicketRow[]>(
    `SELECT ${TICKET_SELECT}
     FROM ScTicket t
     JOIN ScCustomer cu ON cu.id = t.customerId
     LEFT JOIN ScCenter c ON c.id = t.centerId
     WHERE t.id = ? LIMIT 1`,
    ticketId,
  );
  if (!rows[0]) return { ok: false as const, message: "التذكرة غير موجودة." };
  const photoMap = await photosOf([ticketId]);
  const events = await prisma.$queryRawUnsafe<Array<{ id: number; kind: string; message: string; createdAt: Date | string }>>(
    `SELECT id, kind, message, createdAt FROM ScTicketEvent WHERE ticketId = ? ORDER BY id DESC LIMIT 40`,
    ticketId,
  );
  return {
    ok: true as const,
    ticket: mapTicket(
      rows[0],
      photoMap.get(ticketId) || [],
      events.map((event) => ({
        id: Number(event.id),
        kind: event.kind,
        message: event.message,
        createdAt: iso(event.createdAt),
      })),
    ),
  };
}

export async function loadScTicket(access: ScAccess, ticketId: number) {
  const loaded = await loadScTicketById(ticketId);
  if (!loaded.ok) return loaded;
  if (!access.isManager && access.centerId !== loaded.ticket.centerId) {
    return { ok: false as const, message: "غير مصرح." };
  }
  return loaded;
}

export async function listScManagerInbox() {
  const prisma = getPrismaClient();
  if (!prisma) return [] as Array<ReturnType<typeof mapTicket> & { kind: string }>;
  await ensureScCenterTables();
  const rows = await prisma.$queryRawUnsafe<TicketRow[]>(
    `SELECT ${TICKET_SELECT}
     FROM ScTicket t
     JOIN ScCustomer cu ON cu.id = t.customerId
     LEFT JOIN ScCenter c ON c.id = t.centerId
     WHERE t.status IN ('intake', 'return_pending', 'exchange_pending')
     ORDER BY t.id DESC
     LIMIT 80`,
  );
  const photoMap = await photosOf(rows.map((row) => Number(row.id)));
  return rows.map((row) => ({
    kind: row.status === "intake" ? "intake" : row.status === "exchange_pending" ? "exchange" : "return",
    ...mapTicket(row, photoMap.get(Number(row.id)) || []),
  }));
}

async function upsertCustomer(input: { name: string; phone: string; address: string }) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const phone = normalizeScPhone(input.phone);
  const name = input.name.trim();
  const address = input.address.trim();
  if (phone.length < 10) return { ok: false as const, message: "رقم الموبايل ناقص." };
  if (name.length < 2) return { ok: false as const, message: "اسم العميل قصير." };
  if (!address) return { ok: false as const, message: "العنوان مطلوب." };
  const existing = await prisma.$queryRawUnsafe<Array<{ id: number }>>(
    `SELECT id FROM ScCustomer WHERE phone = ? OR RIGHT(phone, 10) = ? LIMIT 1`,
    phone,
    last10(phone),
  );
  if (existing[0]) {
    await prisma.$executeRawUnsafe(
      `UPDATE ScCustomer SET name = ?, phone = ?, address = ?, updatedAt = NOW(3) WHERE id = ?`,
      name,
      phone,
      address,
      existing[0].id,
    );
    return { ok: true as const, id: Number(existing[0].id) };
  }
  await prisma.$executeRawUnsafe(
    `INSERT INTO ScCustomer (phone, name, address, createdAt, updatedAt) VALUES (?, ?, ?, NOW(3), NOW(3))`,
    phone,
    name,
    address,
  );
  const created = await prisma.$queryRawUnsafe<Array<{ id: number }>>(`SELECT id FROM ScCustomer WHERE phone = ? LIMIT 1`, phone);
  if (!created[0]) return { ok: false as const, message: "تعذر حفظ العميل." };
  return { ok: true as const, id: Number(created[0].id) };
}

function cleanUrls(values: unknown) {
  return parseJsonList(values).filter((url) => url.startsWith("/api/media/") || url.startsWith("https://")).slice(0, 12);
}

export async function saveScIntake(
  access: ScAccess,
  agentId: number,
  input: {
    name: string;
    phone: string;
    address: string;
    centerId?: number;
    wooProductId?: number | null;
    productName: string;
    productCode?: string;
    purchaseSource: string;
    purchaseSourceNote?: string;
    purchaseDate?: string;
    usageKind: string;
    visualKind: string;
    powerCut?: boolean;
    defects?: string[];
    defectOther?: string;
    invoiceUrls?: string[];
    productUrls?: string[];
    complaintUrls?: string[];
    complaintNote?: string;
    customerRequest?: string;
    staffProposal?: string;
    confirmationId?: number | null;
    wooOrderNumber?: string;
    priority?: boolean;
  },
) {
  if (!access.canInspect) return { ok: false as const, message: "غير مصرح بالاستقبال." };
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await ensureScCenterTables();
  const centerId = allowedCenterId(access, input.centerId ?? access.centerId);
  if (!centerId) return { ok: false as const, message: "اختار مركز الصيانة." };
  const center = await prisma.$queryRawUnsafe<Array<{ id: number }>>(`SELECT id FROM ScCenter WHERE id = ? LIMIT 1`, centerId);
  if (!center[0]) return { ok: false as const, message: "المركز غير موجود." };
  const productName = input.productName.trim();
  if (productName.length < 2) return { ok: false as const, message: "اختار منتج سوكاني." };
  if (input.usageKind && input.usageKind !== "new" && input.usageKind !== "used") return { ok: false as const, message: "حدد المنتج جديد أو مستخدم." };
  if (input.visualKind && input.visualKind !== "intact" && input.visualKind !== "broken") return { ok: false as const, message: "حدد سليم ظاهريًا أو به كسر." };
  const sourceOk = SC_PURCHASE_SOURCES.some((row) => row.id === input.purchaseSource);
  if (!sourceOk) return { ok: false as const, message: "حدد من أين اشتري المنتج." };
  const customerRequest = String(input.customerRequest || "").trim();
  if (!isScCustomerRequestId(customerRequest)) {
    return { ok: false as const, message: "اختَر طلب العميل من القائمة." };
  }
  const customer = await upsertCustomer({ name: input.name, phone: input.phone, address: input.address });
  if (!customer.ok) return customer;
  const allowedDefects = new Set<string>(SC_DEFECTS.map((row) => row.id));
  const defects = (input.defects || []).filter((id) => allowedDefects.has(id));
  const purchaseDate = input.purchaseDate && /^\d{4}-\d{2}-\d{2}$/.test(input.purchaseDate) ? input.purchaseDate : null;
  const confirmationId = Number(input.confirmationId);
  await prisma.$executeRawUnsafe(
    `INSERT INTO ScTicket (
      customerId, centerId, agentId, wooProductId, productName, productCode, purchaseSource, purchaseSourceNote,
      purchaseDate, usageKind, visualKind, powerCut, defects, defectOther, techSpecs, durationText, techNotes,
      refundReason, hqNote, complaintNote, customerRequest, staffProposal, managementNote, confirmationId, wooOrderNumber,
      waybillCarrier, waybillTracking, priority, status, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', '', '', ?, ?, ?, '', ?, ?, '', '', ?, 'intake', NOW(3), NOW(3))`,
    customer.id,
    centerId,
    agentId,
    input.wooProductId || null,
    productName,
    String(input.productCode || "").slice(0, 64),
    input.purchaseSource,
    String(input.purchaseSourceNote || "").trim(),
    purchaseDate,
    input.usageKind === "new" || input.usageKind === "used" ? input.usageKind : "",
    input.visualKind === "intact" || input.visualKind === "broken" ? input.visualKind : "",
    input.powerCut ? 1 : 0,
    JSON.stringify(defects),
    String(input.defectOther || "").trim(),
    String(input.complaintNote || "").trim(),
    customerRequest,
    String(input.staffProposal || "").trim(),
    Number.isInteger(confirmationId) && confirmationId > 0 ? confirmationId : null,
    String(input.wooOrderNumber || "").slice(0, 64),
    input.priority ? 1 : 0,
  );
  const created = await prisma.$queryRawUnsafe<Array<{ id: number }>>(
    `SELECT id FROM ScTicket WHERE customerId = ? AND centerId = ? ORDER BY id DESC LIMIT 1`,
    customer.id,
    centerId,
  );
  const ticketId = Number(created[0]?.id || 0);
  if (!ticketId) return { ok: false as const, message: "تعذر حفظ الزيارة." };
  const invoices = cleanUrls(input.invoiceUrls);
  const products = cleanUrls(input.productUrls);
  const complaints = cleanUrls(input.complaintUrls);
  for (const url of invoices) {
    await prisma.$executeRawUnsafe(`INSERT INTO ScTicketPhoto (ticketId, kind, url, createdAt) VALUES (?, 'invoice', ?, NOW(3))`, ticketId, url.slice(0, 255));
  }
  for (const url of products) {
    await prisma.$executeRawUnsafe(`INSERT INTO ScTicketPhoto (ticketId, kind, url, createdAt) VALUES (?, 'product', ?, NOW(3))`, ticketId, url.slice(0, 255));
  }
  for (const url of complaints) {
    await prisma.$executeRawUnsafe(`INSERT INTO ScTicketPhoto (ticketId, kind, url, createdAt) VALUES (?, 'complaint', ?, NOW(3))`, ticketId, url.slice(0, 255));
  }
  await addEvent(ticketId, "intake", `استقبال ${productName}`, agentId);
  return { ok: true as const, id: ticketId, customerId: customer.id };
}

export async function saveScTicketPriority(
  access: ScAccess,
  agentId: number,
  ticketId: number,
  priority: boolean,
) {
  if (!access.canInspect) return { ok: false as const, message: "غير مصرح بالاستقبال." };
  const loaded = await loadScTicket(access, ticketId);
  if (!loaded.ok) return loaded;
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  await prisma.$executeRawUnsafe(
    `UPDATE ScTicket SET priority = ?, updatedAt = NOW(3) WHERE id = ?`,
    priority ? 1 : 0,
    ticketId,
  );
  await addEvent(ticketId, "priority", priority ? "تعليم أولوية" : "شيل الأولوية", agentId);
  return { ok: true as const, priority };
}

export async function saveScQuote(
  access: ScAccess,
  agentId: number,
  input: {
    ticketId: number;
    techSpecs: string;
    inWarranty: boolean;
    partAvailable: boolean;
    chargeType: "paid" | "warranty_free";
    cost?: number | null;
    durationText: string;
    techNotes?: string;
  },
) {
  if (!access.canTech) return { ok: false as const, message: "غير مصرح بالتقييم الفني." };
  const loaded = await loadScTicket(access, input.ticketId);
  if (!loaded.ok) return loaded;
  if (!["intake", "quoted"].includes(loaded.ticket.status)) {
    return { ok: false as const, message: "التذكرة مش في مرحلة التقييم." };
  }
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const cost = input.chargeType === "warranty_free" ? 0 : Math.max(0, Math.floor(Number(input.cost) || 0));
  await prisma.$executeRawUnsafe(
    `UPDATE ScTicket SET techAgentId = ?, techSpecs = ?, inWarranty = ?, partAvailable = ?, chargeType = ?, cost = ?,
     durationText = ?, techNotes = ?, status = 'quoted', quotedAt = NOW(3), updatedAt = NOW(3) WHERE id = ?`,
    agentId,
    input.techSpecs.trim(),
    input.inWarranty ? 1 : 0,
    input.partAvailable ? 1 : 0,
    input.chargeType,
    cost,
    input.durationText.trim(),
    String(input.techNotes || "").trim(),
    input.ticketId,
  );
  await addEvent(input.ticketId, "quote", `تكلفة ${cost} · ${input.durationText.trim() || "بدون مدة"}`, agentId);
  return { ok: true as const };
}

export async function receiveScTicket(access: ScAccess, agentId: number, ticketId: number, techNotes?: string) {
  if (!access.canReceive) return { ok: false as const, message: "غير مصرح باستلام المنتج." };
  const loaded = await loadScTicket(access, ticketId);
  if (!loaded.ok) return loaded;
  if (loaded.ticket.status !== "quoted") return { ok: false as const, message: "اعرض التقييم على العميل أولاً." };
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const notes = String(techNotes || "").trim() || loaded.ticket.techNotes;
  await prisma.$executeRawUnsafe(
    `UPDATE ScTicket SET status = 'received', acceptedAt = NOW(3), techNotes = ?, updatedAt = NOW(3) WHERE id = ?`,
    notes,
    ticketId,
  );
  await addEvent(ticketId, "accept", "العميل وافق واستُلم المنتج", agentId);
  return { ok: true as const };
}

export async function declineScTicket(access: ScAccess, agentId: number, ticketId: number, note?: string) {
  if (!access.canReceive && !access.canTech && !access.canInspect) return { ok: false as const, message: "غير مصرح." };
  const loaded = await loadScTicket(access, ticketId);
  if (!loaded.ok) return loaded;
  if (!["intake", "quoted"].includes(loaded.ticket.status)) return { ok: false as const, message: "لا يمكن رفض الإصلاح في الحالة دي." };
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const notes = String(note || "").trim() || loaded.ticket.techNotes;
  await prisma.$executeRawUnsafe(`UPDATE ScTicket SET status = 'declined', techNotes = ?, updatedAt = NOW(3) WHERE id = ?`, notes, ticketId);
  await addEvent(ticketId, "decline", note?.trim() || "العميل رفض الإصلاح", agentId);
  return { ok: true as const };
}

export async function requestScRefund(
  access: ScAccess,
  agentId: number,
  input: { ticketId: number; kind: "return" | "exchange"; reason: string },
) {
  if (!access.canRefund) return { ok: false as const, message: "غير مصرح بطلب الاسترجاع." };
  const loaded = await loadScTicket(access, input.ticketId);
  if (!loaded.ok) return loaded;
  if (["return_pending", "exchange_pending"].includes(loaded.ticket.status)) {
    return { ok: false as const, message: "فيه طلب معلّق بالفعل." };
  }
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const status = input.kind === "exchange" ? "exchange_pending" : "return_pending";
  await prisma.$executeRawUnsafe(
    `UPDATE ScTicket SET refundKind = ?, refundReason = ?, hqDecision = NULL, hqNote = '', hqDecidedAt = NULL, status = ?, updatedAt = NOW(3) WHERE id = ?`,
    input.kind,
    input.reason.trim(),
    status,
    input.ticketId,
  );
  await addEvent(input.ticketId, input.kind === "exchange" ? "exchange_request" : "return_request", input.reason.trim() || "طلب العميل", agentId);
  try {
    const confId = Number(loaded.ticket.confirmationId || 0);
    const tracking =
      String(loaded.ticket.waybillTracking || "").trim() ||
      (confId > 0 ? `CS-${confId}` : `SC-T${input.ticketId}`);
    const { recordReturnTrackEvent } = await import("@/lib/cs/return-track");
    await recordReturnTrackEvent({
      trackingNumber: tracking,
      confirmationId: confId > 0 ? confId : null,
      stage: "ticket_created",
      actorAgentId: agentId,
      meta: { ticketId: input.ticketId, kind: input.kind },
    });
  } catch (error) {
    console.warn("[return-track] ticket_created", error instanceof Error ? error.message : error);
  }
  return { ok: true as const };
}

export async function decideScRefund(
  access: ScAccess,
  agentId: number,
  input: { ticketId: number; decision: "approved" | "rejected"; note?: string },
) {
  if (!access.isManager) return { ok: false as const, message: "الموافقة لمدير المراكز فقط." };
  const loaded = await loadScTicket(access, input.ticketId);
  if (!loaded.ok) return loaded;
  if (!["return_pending", "exchange_pending"].includes(loaded.ticket.status)) {
    return { ok: false as const, message: "مفيش طلب معلّق." };
  }
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const approved = input.decision === "approved";
  const nextStatus = approved ? (loaded.ticket.refundKind === "exchange" ? "exchange_approved" : "return_approved") : "request_rejected";
  const note = String(input.note || "").trim();
  await prisma.$executeRawUnsafe(
    `UPDATE ScTicket SET hqDecision = ?, hqNote = ?, managementNote = ?, hqDecidedAt = NOW(3), status = ?, updatedAt = NOW(3) WHERE id = ?`,
    input.decision,
    note,
    note,
    nextStatus,
    input.ticketId,
  );
  await addEvent(input.ticketId, "hq_decision", approved ? "موافقة مدير المراكز" : "رفض مدير المراكز", agentId);
  if (approved) {
    try {
      const confId = Number(loaded.ticket.confirmationId || 0);
      const tracking =
        String(loaded.ticket.waybillTracking || "").trim() ||
        (confId > 0 ? `CS-${confId}` : `SC-T${input.ticketId}`);
      const { recordReturnTrackEvent } = await import("@/lib/cs/return-track");
      await recordReturnTrackEvent({
        trackingNumber: tracking,
        confirmationId: confId > 0 ? confId : null,
        stage: "ticket_approved",
        actorAgentId: agentId,
        meta: { ticketId: input.ticketId, decision: input.decision },
      });
    } catch (error) {
      console.warn("[return-track] ticket_approved", error instanceof Error ? error.message : error);
    }
  }
  return { ok: true as const };
}

export async function createScTicketWaybill(
  access: ScAccess,
  agentId: number,
  input: { ticketId: number; carrier: "bosta" | "sayed_temima" | "eid" | "momen"; monaCourierId?: number | null },
) {
  if (!access.canRefund && !access.isManager) return { ok: false as const, message: "غير مصرح بإنشاء البوليصة." };
  const loaded = await loadScTicket(access, input.ticketId);
  if (!loaded.ok) return loaded;
  if (!["return_approved", "exchange_approved"].includes(loaded.ticket.status)) {
    return { ok: false as const, message: "البوليصة بعد موافقة الاسترجاع أو الاستبدال." };
  }
  let confirmationId = Number(loaded.ticket.confirmationId);
  const prisma = getPrismaClient();
  if ((!Number.isInteger(confirmationId) || confirmationId <= 0) && loaded.ticket.wooOrderNumber && prisma) {
    const found = await prisma.csOrderConfirmation.findFirst({
      where: { wooOrderNumber: loaded.ticket.wooOrderNumber, parentConfirmationId: null },
      select: { id: true },
    });
    confirmationId = Number(found?.id || 0);
  }
  if (!Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: false as const, message: "البوليصة محتاجة أوردر من الموقع. شراء التاجر يتعمل استلام حضوري." };
  }
  let monaCourierId = input.monaCourierId ?? null;
  if ((input.carrier === "eid" || input.carrier === "momen") && !monaCourierId) {
    const agents = await listMonaCourierAgents();
    const match = agents.find((agent) => monaCourierBucketFromName(agent.name) === input.carrier);
    if (!match) return { ok: false as const, message: "مفيش مندوب عيد أو مؤمن متاح." };
    monaCourierId = match.id;
  }
  const kind = loaded.ticket.refundKind === "exchange" ? ("exchange" as const) : ("return" as const);
  const returning = {
    name: loaded.ticket.productName,
    productId: loaded.ticket.wooProductId,
    quantity: 1,
  };
  const created = await createFulfillmentFromOrder({
    parentId: confirmationId,
    agentId,
    kind,
    desk: input.carrier,
    allowAnyParent: true,
    monaCourierId,
    collectAmount: 0,
    returning,
    outbound: kind === "exchange" ? returning : null,
    phone: loaded.ticket.customerPhone,
    address: loaded.ticket.customerAddress,
    customerName: loaded.ticket.customerName,
  });
  if (!created.ok) return { ok: false as const, message: created.message };
  if (prisma) {
    await prisma.$executeRawUnsafe(
      `UPDATE ScTicket SET fulfillmentConfirmationId = ?, waybillCarrier = ?, waybillTracking = ?, updatedAt = NOW(3) WHERE id = ?`,
      created.confirmationId,
      input.carrier,
      created.trackingNumber || "",
      input.ticketId,
    );
  }
  await addEvent(input.ticketId, "waybill", `بوليصة ${input.carrier} ${created.trackingNumber || created.confirmationId}`, agentId);
  return {
    ok: true as const,
    confirmationId: created.confirmationId,
    trackingNumber: created.trackingNumber || "",
    carrier: input.carrier,
    printUrl:
      input.carrier === "bosta"
        ? `/api/cs/confirmations/${created.confirmationId}/bosta-awb`
        : `/cs/print/sokany-awb/${created.confirmationId}`,
  };
}
