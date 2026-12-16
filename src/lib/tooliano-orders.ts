import "server-only";

import { getPrismaClient } from "@/lib/db";
import { getProductsByIds } from "@/lib/woocommerce";
import type { AdminOrder, OrdersQuery } from "@/lib/orders";

export const TOOLIANO_ORDER_STATUSES = ["NEW", "CONFIRMED", "CANCELLED", "POSTPONED"] as const;
export type ToolianoOrderStatus = (typeof TOOLIANO_ORDER_STATUSES)[number];

export type ToolianoOrderRecord = {
  id: number;
  orderNumber: string;
  status: string;
  customerName: string;
  phone: string;
  email: string | null;
  governorate: string;
  area: string;
  address: string;
  note: string | null;
  paymentMethod: string;
  currency: string;
  total: string;
  customerId: number | null;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{
    id: number;
    productId: number;
    name: string;
    sku: string | null;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
  }>;
};

let tablesReady: Promise<void> | null = null;

export async function ensureToolianoOrderTables() {
  if (!tablesReady) {
    tablesReady = (async () => {
      const prisma = getPrismaClient();
      if (!prisma) return;
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`ToolianoOrder\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`orderNumber\` VARCHAR(32) NOT NULL,
          \`status\` VARCHAR(32) NOT NULL DEFAULT 'NEW',
          \`customerName\` VARCHAR(191) NOT NULL,
          \`phone\` VARCHAR(32) NOT NULL,
          \`email\` VARCHAR(191) NULL,
          \`governorate\` VARCHAR(128) NOT NULL,
          \`area\` VARCHAR(128) NOT NULL,
          \`address\` TEXT NOT NULL,
          \`note\` TEXT NULL,
          \`paymentMethod\` VARCHAR(32) NOT NULL DEFAULT 'cod',
          \`currency\` VARCHAR(8) NOT NULL DEFAULT 'EGP',
          \`total\` DECIMAL(12,2) NOT NULL,
          \`customerId\` INT NULL,
          \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`ToolianoOrder_orderNumber_key\` (\`orderNumber\`),
          KEY \`ToolianoOrder_status_createdAt_idx\` (\`status\`, \`createdAt\`),
          KEY \`ToolianoOrder_phone_idx\` (\`phone\`),
          KEY \`ToolianoOrder_createdAt_idx\` (\`createdAt\`)
        ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`ToolianoOrderItem\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`orderId\` INT NOT NULL,
          \`productId\` INT NOT NULL,
          \`name\` VARCHAR(255) NOT NULL,
          \`sku\` VARCHAR(64) NULL,
          \`quantity\` INT NOT NULL,
          \`unitPrice\` DECIMAL(12,2) NOT NULL,
          \`lineTotal\` DECIMAL(12,2) NOT NULL,
          PRIMARY KEY (\`id\`),
          KEY \`ToolianoOrderItem_orderId_idx\` (\`orderId\`),
          KEY \`ToolianoOrderItem_productId_idx\` (\`productId\`),
          CONSTRAINT \`ToolianoOrderItem_orderId_fkey\`
            FOREIGN KEY (\`orderId\`) REFERENCES \`ToolianoOrder\`(\`id\`)
            ON DELETE CASCADE ON UPDATE CASCADE
        ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
      `);
    })().catch((error) => {
      tablesReady = null;
      throw error;
    });
  }
  await tablesReady;
}

function money(n: number) {
  return (Math.round(n * 100) / 100).toFixed(2);
}

function asStatus(value: string | undefined): ToolianoOrderStatus | "all" {
  const s = String(value || "all").trim().toUpperCase();
  if (!s || s === "ALL") return "all";
  if ((TOOLIANO_ORDER_STATUSES as readonly string[]).includes(s)) return s as ToolianoOrderStatus;
  return "all";
}

function formatBoundary(value: string | undefined, edge: "start" | "end") {
  const raw = String(value || "").trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return edge === "start" ? `${raw} 00:00:00` : `${raw} 23:59:59`;
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace("T", " ");
}

function mapRow(row: {
  id: number;
  orderNumber: string;
  status: string;
  customerName: string;
  phone: string;
  email: string | null;
  governorate: string;
  area: string;
  address: string;
  note: string | null;
  paymentMethod: string;
  currency: string;
  total: unknown;
  customerId: number | null;
  createdAt: Date;
  updatedAt: Date;
  items?: Array<{
    id: number;
    productId: number;
    name: string;
    sku: string | null;
    quantity: number;
    unitPrice: unknown;
    lineTotal: unknown;
  }>;
}): ToolianoOrderRecord {
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    status: row.status,
    customerName: row.customerName,
    phone: row.phone,
    email: row.email,
    governorate: row.governorate,
    area: row.area,
    address: row.address,
    note: row.note,
    paymentMethod: row.paymentMethod,
    currency: row.currency,
    total: money(Number(row.total) || 0),
    customerId: row.customerId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    items: (row.items || []).map((item) => ({
      id: item.id,
      productId: item.productId,
      name: item.name,
      sku: item.sku,
      quantity: item.quantity,
      unitPrice: money(Number(item.unitPrice) || 0),
      lineTotal: money(Number(item.lineTotal) || 0),
    })),
  };
}

export function toolianoOrderToAdminOrder(order: ToolianoOrderRecord): AdminOrder {
  return {
    id: order.id,
    number: order.orderNumber,
    customerName: order.customerName,
    phone: order.phone,
    phone2: "",
    address: order.address,
    governorate: order.governorate,
    area: order.area,
    status: order.status,
    paymentMethod: order.paymentMethod === "fawry" ? "Fawry" : "الدفع عند الاستلام",
    paymentMethodId: order.paymentMethod,
    datePaid: null,
    total: order.total,
    currency: order.currency,
    dateCreated: order.createdAt.toISOString(),
    fulfillmentMode: "internal",
    bostaTrackingNumber: null,
    items: order.items.map((item) => ({
      id: item.id,
      name: item.name,
      sku: item.sku || "",
      quantity: item.quantity,
      total: item.lineTotal,
      price: Number(item.unitPrice) || 0,
    })),
  };
}

export async function createToolianoOrder(input: {
  customerId?: number | null;
  customerEmail?: string | null;
  name: string;
  phone: string;
  governorate: string;
  area: string;
  address: string;
  note?: string;
  paymentMethod: "cod" | "fawry";
  /** When set (e.g. GB COD remaining after deposit), overrides sum of line totals. */
  totalOverride?: number;
  items: Array<{ productId: number; quantity: number; price?: string; name?: string }>;
}): Promise<{ ok: true; order: ToolianoOrderRecord } | { ok: false; message: string }> {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false, message: "قاعدة البيانات غير متصلة." };

  try {
    await ensureToolianoOrderTables();
  } catch (error) {
    console.error("[tooliano-orders] ensure tables failed", error);
    return { ok: false, message: "تعذر تجهيز جداول طلبات توليانو." };
  }

  const productIds = [
    ...new Set(input.items.map((item) => item.productId).filter((id) => Number.isFinite(id) && id > 0)),
  ];
  const products = [];
  for (let i = 0; i < productIds.length; i += 4) {
    products.push(...(await getProductsByIds(productIds.slice(i, i + 4))));
  }
  const byId = new Map(products.map((p) => [p.id, p]));

  const lines: Array<{
    productId: number;
    name: string;
    sku: string | null;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }> = [];

  for (const item of input.items) {
    const product = item.productId > 0 ? byId.get(item.productId) : undefined;
    const qty = Math.max(1, Math.floor(item.quantity));
    const fromCart = Number(String(item.price || "").replace(/,/g, ""));
    const fromProduct = Number(String(product?.price || "").replace(/,/g, ""));
    const unit =
      Number.isFinite(fromCart) && fromCart > 0
        ? fromCart
        : Number.isFinite(fromProduct) && fromProduct > 0
          ? fromProduct
          : 0;
    const manualName = String(item.name || "").trim();
    if (!product && unit <= 0 && !manualName) {
      return { ok: false, message: `منتج غير متاح (#${item.productId}).` };
    }
    lines.push({
      productId: item.productId > 0 ? item.productId : 0,
      name: product?.name || manualName || `منتج #${item.productId}`,
      sku: product?.sku || null,
      quantity: qty,
      unitPrice: unit,
      lineTotal: unit * qty,
    });
  }

  if (!lines.length) return { ok: false, message: "السلة فارغة." };
  const summed = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  const override = Number(input.totalOverride);
  const total =
    Number.isFinite(override) && override >= 0 ? override : summed;

  try {
    const created = await prisma.$transaction(async (tx) => {
      const stubNumber = `TL-TMP-${Date.now()}`;
      const order = await tx.toolianoOrder.create({
        data: {
          orderNumber: stubNumber,
          status: "NEW",
          customerName: input.name.trim(),
          phone: input.phone.trim(),
          email: input.customerEmail?.trim() || null,
          governorate: input.governorate.trim(),
          area: input.area.trim(),
          address: input.address.trim(),
          note: input.note?.trim() || null,
          paymentMethod: input.paymentMethod,
          currency: "EGP",
          total,
          customerId: input.customerId ?? null,
          items: {
            create: lines.map((line) => ({
              productId: line.productId,
              name: line.name,
              sku: line.sku,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              lineTotal: line.lineTotal,
            })),
          },
        },
        include: { items: true },
      });

      const orderNumber = `TL-${order.id}`;
      return tx.toolianoOrder.update({
        where: { id: order.id },
        data: { orderNumber },
        include: { items: true },
      });
    });

    return { ok: true, order: mapRow(created) };
  } catch (error) {
    console.error("[tooliano-orders] create failed", error);
    return { ok: false, message: "تعذر حفظ الطلب." };
  }
}

export async function listToolianoOrders(query: OrdersQuery = {}): Promise<{
  orders: ToolianoOrderRecord[];
  error?: string;
}> {
  const prisma = getPrismaClient();
  if (!prisma) return { orders: [], error: "قاعدة البيانات غير متصلة." };

  try {
    await ensureToolianoOrderTables();
  } catch {
    return { orders: [], error: "تعذر تجهيز جداول طلبات توليانو." };
  }

  const perPage = Math.min(Math.max(Number(query.perPage) || 50, 1), 100);
  const page = Math.max(Number(query.page) || 1, 1);
  const status = asStatus(query.status);
  const search = String(query.search || "").trim();
  const after = formatBoundary(query.after, "start");
  const before = formatBoundary(query.before, "end");

  const where: {
    status?: string;
    createdAt?: { gte?: Date; lte?: Date };
    OR?: Array<Record<string, unknown>>;
  } = {};

  if (status !== "all") where.status = status;
  if (after || before) {
    where.createdAt = {};
    if (after) where.createdAt.gte = new Date(after.replace(" ", "T") + "Z");
    if (before) where.createdAt.lte = new Date(before.replace(" ", "T") + "Z");
  }
  if (search) {
    where.OR = [
      { orderNumber: { contains: search } },
      { phone: { contains: search } },
      { customerName: { contains: search } },
    ];
  }

  try {
    const rows = await prisma.toolianoOrder.findMany({
      where,
      include: { items: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * perPage,
      take: perPage,
    });
    return { orders: rows.map(mapRow) };
  } catch (error) {
    console.warn("[tooliano-orders] list failed", error);
    return { orders: [], error: "تعذر قراءة طلبات توليانو." };
  }
}

export async function getToolianoOrderById(idOrNumber: string | number): Promise<ToolianoOrderRecord | null> {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  try {
    await ensureToolianoOrderTables();
  } catch {
    return null;
  }

  const raw = String(idOrNumber || "").trim();
  if (!raw) return null;
  const asId = Number(raw.replace(/^TL-/i, ""));

  try {
    const row = await prisma.toolianoOrder.findFirst({
      where: Number.isFinite(asId) && asId > 0
        ? { OR: [{ id: asId }, { orderNumber: raw }, { orderNumber: `TL-${asId}` }] }
        : { orderNumber: raw },
      include: { items: true },
    });
    return row ? mapRow(row) : null;
  } catch {
    return null;
  }
}

export async function updateToolianoOrderStatus(
  id: number,
  status: ToolianoOrderStatus,
): Promise<{ ok: true; order: ToolianoOrderRecord } | { ok: false; message: string }> {
  if (!(TOOLIANO_ORDER_STATUSES as readonly string[]).includes(status)) {
    return { ok: false, message: "حالة غير صالحة." };
  }
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false, message: "قاعدة البيانات غير متصلة." };
  try {
    await ensureToolianoOrderTables();
    const row = await prisma.toolianoOrder.update({
      where: { id },
      data: { status },
      include: { items: true },
    });
    return { ok: true, order: mapRow(row) };
  } catch {
    return { ok: false, message: "تعذر تحديث الحالة." };
  }
}
