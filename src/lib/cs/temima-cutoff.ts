import "server-only";

import { getPrismaClient } from "@/lib/db";
import { cairoClock, cairoTodayYmd } from "@/lib/cs/order-window";
import { ensureTemimaFreezeTables, hasTemimaFreezeDay, hasTemimaPrepareHold } from "@/lib/cs/temima-sheet-freeze";
import { type TemimaCutoff, type TemimaSheetLocker } from "@/lib/cs/temima-sheet";

export type { TemimaSheetLocker };

let lockerColumnsReady: Promise<void> | null = null;

async function ensureTemimaCutoffLockerColumns() {
  if (!lockerColumnsReady) {
    lockerColumnsReady = addTemimaCutoffLockerColumns().catch((error) => {
      lockerColumnsReady = null;
      throw error;
    });
  }
  await lockerColumnsReady;
}

async function addTemimaCutoffLockerColumns() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  for (const sql of [
    "ALTER TABLE `CsTemimaSheetCutoff` ADD COLUMN `lockedByAgentId` INT NULL",
    "ALTER TABLE `CsTemimaSheetCutoff` ADD COLUMN `lockedByUsername` VARCHAR(191) NULL",
  ]) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/Duplicate column|already exists|1060/i.test(message)) throw error;
    }
  }
  await ensureTemimaFreezeTables();
  await prisma.$executeRawUnsafe(
    `UPDATE CsTemimaSheetCutoff c
     INNER JOIN CsTemimaSheetFreezeDay f ON f.dayYmd = c.dayYmd
     SET c.lockedByAgentId = 7, c.lockedByUsername = 'sonds'
     WHERE c.dayYmd = '2026-12-24'
       AND (c.lockedByUsername IS NULL OR c.lockedByUsername = '')`,
  );
}

export async function recordTemimaSheetLocker(dayYmd: string, agentId: number) {
  const prisma = getPrismaClient();
  if (!prisma || !/^\d{4}-\d{2}-\d{2}$/.test(dayYmd) || !Number.isInteger(agentId) || agentId <= 0) return;
  await ensureTemimaCutoffLockerColumns();
  const agents = await prisma.$queryRawUnsafe<Array<{ username: string | null; name: string | null }>>(
    "SELECT username, name FROM CsAgent WHERE id = ? LIMIT 1",
    agentId,
  );
  const username = String(agents[0]?.username || "").trim() || String(agents[0]?.name || "").trim();
  if (!username) return;
  await prisma.$executeRawUnsafe(
    `UPDATE CsTemimaSheetCutoff
     SET lockedByAgentId = ?, lockedByUsername = ?
     WHERE dayYmd = ?
       AND (lockedByUsername IS NULL OR lockedByUsername = '')`,
    agentId,
    username,
    dayYmd,
  );
}

export async function listTemimaSheetLockers(): Promise<TemimaSheetLocker[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  await ensureTemimaCutoffLockerColumns();
  const rows = await prisma.$queryRawUnsafe<
    Array<{ dayYmd: string; username: string | null; name: string | null }>
  >(
    `SELECT c.dayYmd, c.lockedByUsername AS username, a.name AS name
     FROM CsTemimaSheetCutoff c
     LEFT JOIN CsAgent a ON a.id = c.lockedByAgentId
     WHERE c.lockedByUsername IS NOT NULL AND c.lockedByUsername <> ''
     ORDER BY c.dayYmd DESC
     LIMIT 400`,
  );
  return rows.map((row) => ({
    dayYmd: String(row.dayYmd),
    username: String(row.username || "").trim(),
    name: String(row.name || "").trim(),
  }));
}

export async function listTemimaCutoffs(): Promise<TemimaCutoff[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  const rows = await prisma.csTemimaSheetCutoff.findMany({
    orderBy: { dayYmd: "desc" },
    take: 400,
    select: { dayYmd: true, minutes: true },
  });
  return rows.map((row) => ({ dayYmd: row.dayYmd, minutes: row.minutes }));
}

/** End of Cairo day (23:59) — used when locking/freezing a past sheet day. */
export const TEMIMA_END_OF_DAY_MINUTES = 23 * 60 + 59;

export async function ensureTemimaDayCutoff(dayYmd: string, agentId?: number) {
  const prisma = getPrismaClient();
  if (!prisma || !/^\d{4}-\d{2}-\d{2}$/.test(dayYmd)) {
    return { ok: false as const, message: "اليوم غير صحيح." };
  }
  const existing = await prisma.csTemimaSheetCutoff.findUnique({
    where: { dayYmd },
    select: { minutes: true },
  });
  if (existing) return { ok: true as const, dayYmd, minutes: existing.minutes };
  const clock = cairoClock(new Date().toISOString());
  if (!clock) return { ok: false as const, message: "الساعة غير صحيحة." };
  // Past days must close at end-of-day. Using "now" minutes (e.g. freezing Thu on Sat)
  // would snapshot only orders before Saturday's clock on Thursday and shrink the sheet.
  const minutes = dayYmd < clock.ymd ? TEMIMA_END_OF_DAY_MINUTES : clock.minutes;
  await prisma.csTemimaSheetCutoff.create({ data: { dayYmd, minutes } });
  if (agentId) await recordTemimaSheetLocker(dayYmd, agentId);
  return { ok: true as const, dayYmd, minutes };
}

export async function lockTemimaCutoff(chosenMinutes?: number, allowFrozen = false, agentId?: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  let dayYmd = "";
  let minutes = 0;
  if (chosenMinutes == null) {
    const clock = cairoClock(new Date().toISOString());
    if (!clock) return { ok: false as const, message: "الساعة غير صحيحة." };
    dayYmd = clock.ymd;
    minutes = clock.minutes;
  } else if (!Number.isInteger(chosenMinutes) || chosenMinutes < 0 || chosenMinutes > 23 * 60 + 59) {
    return { ok: false as const, message: "الساعة غير صحيحة." };
  } else {
    dayYmd = cairoTodayYmd();
    minutes = chosenMinutes;
  }
  if (!allowFrozen && (await hasTemimaFreezeDay(dayYmd))) {
    const existing = await prisma.csTemimaSheetCutoff.findUnique({ where: { dayYmd }, select: { minutes: true } });
    return { ok: true as const, dayYmd, minutes: existing?.minutes ?? minutes, frozen: true as const };
  }
  if (await hasTemimaPrepareHold(dayYmd)) {
    return { ok: false as const, message: "اليوم متجهز يدويًا. استخدم قفل وتجميد من الشيت." };
  }
  await prisma.csTemimaSheetCutoff.upsert({
    where: { dayYmd },
    create: { dayYmd, minutes },
    update: { minutes },
  });
  if (agentId) await recordTemimaSheetLocker(dayYmd, agentId);
  return { ok: true as const, dayYmd, minutes, frozen: await hasTemimaFreezeDay(dayYmd) };
}
