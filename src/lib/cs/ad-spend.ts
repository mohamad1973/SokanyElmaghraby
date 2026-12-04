import "server-only";

import { ensureCsTables } from "@/lib/cs/agents";
import { getPrismaClient } from "@/lib/db";

export type AdSpendEntry = {
  id: number;
  dateFrom: string;
  dateTo: string;
  amountEgp: number;
  channel: string;
  note: string;
  createdBy: number | null;
  createdAt: string | null;
};

function isYmd(value?: string): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

function isoOrNull(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  if (!text || text.startsWith("0000")) return null;
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function ensureAdSpendTable() {
  await ensureCsTables();
  const prisma = getPrismaClient();
  if (!prisma) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`CsAdSpendEntry\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`dateFrom\` VARCHAR(10) NOT NULL,
      \`dateTo\` VARCHAR(10) NOT NULL,
      \`amountEgp\` DECIMAL(12,2) NOT NULL,
      \`channel\` VARCHAR(64) NOT NULL DEFAULT '',
      \`note\` VARCHAR(255) NOT NULL DEFAULT '',
      \`createdBy\` INT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      INDEX \`CsAdSpendEntry_dateFrom_dateTo_idx\`(\`dateFrom\`, \`dateTo\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);
}

/** Entries whose [dateFrom, dateTo] overlap the report window. */
export async function listAdSpendOverlapping(dateFrom: string, dateTo: string): Promise<AdSpendEntry[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  if (!isYmd(dateFrom) || !isYmd(dateTo)) return [];
  await ensureAdSpendTable();

  const rows = await prisma.$queryRawUnsafe<
    Array<{
      id: number;
      dateFrom: string;
      dateTo: string;
      amountEgp: unknown;
      channel: string | null;
      note: string | null;
      createdBy: number | null;
      createdAt: Date | string | null;
    }>
  >(
    `SELECT id, dateFrom, dateTo, amountEgp, channel, note, createdBy, createdAt
     FROM CsAdSpendEntry
     WHERE dateFrom <= ? AND dateTo >= ?
     ORDER BY dateFrom DESC, id DESC
     LIMIT 200`,
    dateTo,
    dateFrom,
  );

  return rows.map((row) => ({
    id: Number(row.id),
    dateFrom: String(row.dateFrom),
    dateTo: String(row.dateTo),
    amountEgp: Math.round(Number(row.amountEgp || 0) * 100) / 100,
    channel: String(row.channel || "").trim(),
    note: String(row.note || "").trim(),
    createdBy: row.createdBy == null ? null : Number(row.createdBy),
    createdAt: isoOrNull(row.createdAt),
  }));
}

export async function sumAdSpendOverlapping(dateFrom: string, dateTo: string) {
  const rows = await listAdSpendOverlapping(dateFrom, dateTo);
  const total = rows.reduce((sum, row) => sum + row.amountEgp, 0);
  return { total: Math.round(total * 100) / 100, entries: rows };
}

export async function createAdSpendEntry(input: {
  dateFrom: string;
  dateTo: string;
  amountEgp: number;
  channel?: string;
  note?: string;
  createdBy?: number | null;
}): Promise<{ ok: true; entry: AdSpendEntry } | { ok: false; message: string }> {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false, message: "قاعدة البيانات غير متصلة." };
  if (!isYmd(input.dateFrom) || !isYmd(input.dateTo)) {
    return { ok: false, message: "تاريخ غير صحيح." };
  }
  let dateFrom = input.dateFrom;
  let dateTo = input.dateTo;
  if (dateTo < dateFrom) dateTo = dateFrom;
  const amount = Number(input.amountEgp);
  if (!Number.isFinite(amount) || amount < 0) {
    return { ok: false, message: "المبلغ غير صحيح." };
  }
  await ensureAdSpendTable();
  const channel = String(input.channel || "").trim().slice(0, 64);
  const note = String(input.note || "").trim().slice(0, 255);
  const createdBy = input.createdBy && Number.isFinite(input.createdBy) ? Number(input.createdBy) : null;

  await prisma.$executeRawUnsafe(
    `INSERT INTO CsAdSpendEntry (dateFrom, dateTo, amountEgp, channel, note, createdBy, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3))`,
    dateFrom,
    dateTo,
    amount,
    channel,
    note,
    createdBy,
  );

  const inserted = await prisma.$queryRawUnsafe<Array<{ id: number; createdAt: Date | string | null }>>(
    `SELECT id, createdAt FROM CsAdSpendEntry ORDER BY id DESC LIMIT 1`,
  );
  const id = Number(inserted[0]?.id || 0);
  return {
    ok: true,
    entry: {
      id,
      dateFrom,
      dateTo,
      amountEgp: Math.round(amount * 100) / 100,
      channel,
      note,
      createdBy,
      createdAt: isoOrNull(inserted[0]?.createdAt),
    },
  };
}

export async function deleteAdSpendEntry(id: number): Promise<{ ok: true } | { ok: false; message: string }> {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false, message: "قاعدة البيانات غير متصلة." };
  if (!Number.isFinite(id) || id <= 0) return { ok: false, message: "معرف غير صحيح." };
  await ensureAdSpendTable();
  await prisma.$executeRawUnsafe(`DELETE FROM CsAdSpendEntry WHERE id = ? LIMIT 1`, id);
  return { ok: true };
}
