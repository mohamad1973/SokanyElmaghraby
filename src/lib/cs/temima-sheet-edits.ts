import "server-only";

import { getPrismaClient } from "@/lib/db";
import { serializeCsQueueItem } from "@/lib/cs/confirmations";
import { addCairoYmdDays, cairoClock, cairoTodayYmd, cairoYmdBounds } from "@/lib/cs/order-window";
import { ensureTemimaDayCutoff, listTemimaCutoffs } from "@/lib/cs/temima-cutoff";
import {
  addTemimaFreezeIds,
  clearTemimaPrepareHold,
  hasTemimaFreezeDay,
  hasTemimaPrepareHold,
  incrementTemimaSheetPrintCount,
  listEarliestFreezeDays,
  listTemimaFreezePairs,
  listTemimaFrozenDays,
  listTemimaSheetSerials,
  removeTemimaFreezeExcept,
  removeTemimaFreezeId,
  saveTemimaFreeze,
} from "@/lib/cs/temima-sheet-freeze";
import { markTemimaSheetHandedToCarrier } from "@/lib/cs/temima-late";
import { onUnifiedSayedSheet, sayedSheetYmd, type TemimaSheetEdit } from "@/lib/cs/temima-sheet";

function asKind(value: string): TemimaSheetEdit["kind"] | null {
  return value === "include" || value === "exclude" ? value : null;
}

export type TemimaSheetSearchHit = {
  id: number;
  wooOrderNumber: string;
  customerName: string;
  phone: string;
  status: string;
};

function cleanLike(value: string) {
  return value.trim().slice(0, 80).replace(/[\\%_]/g, "");
}

function snapshotText(value: string | null | undefined) {
  const text = String(value || "").trim();
  return text === "null" ? "" : text;
}

/** One-shot: mark Temima-blocking flag on legacy home-confirm-only saves. */
let homeConfirmSavedFlagsReady: Promise<void> | null = null;

async function ensureHomeConfirmSavedFlags() {
  if (homeConfirmSavedFlagsReady) return homeConfirmSavedFlagsReady;
  homeConfirmSavedFlagsReady = (async () => {
    const prisma = getPrismaClient();
    if (!prisma) return;
    try {
      // Home-only agents: roles/role contain home_confirm and do not include agent/supervisor/admin.
      await prisma.$executeRawUnsafe(`
        UPDATE CsOrderConfirmation o
        INNER JOIN CsAgent a ON a.id = o.confirmedByAgentId
        SET o.customerSnapshot = JSON_SET(COALESCE(o.customerSnapshot, JSON_OBJECT()), '$.homeConfirmSaved', true)
        WHERE o.status = 'CONFIRMED'
          AND o.shippingCompany = 'sayed_temima'
          AND o.confirmedByAgentId IS NOT NULL
          AND (
            CONCAT(',', REPLACE(COALESCE(a.roles, a.role, ''), ' ', ''), ',') LIKE '%,home_confirm,%'
            OR COALESCE(a.roles, a.role, '') = 'home_confirm'
          )
          AND CONCAT(',', REPLACE(COALESCE(a.roles, a.role, ''), ' ', ''), ',') NOT LIKE '%,agent,%'
          AND CONCAT(',', REPLACE(COALESCE(a.roles, a.role, ''), ' ', ''), ',') NOT LIKE '%,supervisor,%'
          AND CONCAT(',', REPLACE(COALESCE(a.roles, a.role, ''), ' ', ''), ',') NOT LIKE '%,admin,%'
          AND IFNULL(JSON_UNQUOTE(JSON_EXTRACT(o.customerSnapshot, '$.homeConfirmSaved')), '') NOT IN ('false', '0')
          AND (
            o.confirmationEditedAt IS NULL
            OR o.confirmationEditedAt <= o.confirmedAt
          )
      `);
    } catch (error) {
      console.warn(
        "[temima-sheet] homeConfirmSaved backfill skipped",
        error instanceof Error ? error.message : error,
      );
    }
  })();
  return homeConfirmSavedFlagsReady;
}

export async function searchTemimaSheetOrders(rawQuery: string) {
  const prisma = getPrismaClient();
  const query = rawQuery.trim().slice(0, 80);
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة.", matches: [] as TemimaSheetSearchHit[] };
  if (query.length < 2) return { ok: true as const, matches: [] as TemimaSheetSearchHit[] };

  const hasLetters = /[A-Za-z\u0600-\u06FF]/.test(query);
  const digits = query.replace(/\D/g, "");
  const where: string[] = [];
  const params: string[] = [];
  if (hasLetters) {
    where.push("JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.customerName')) LIKE ?");
    params.push(`%${cleanLike(query)}%`);
  }
  if (digits.length >= 3) {
    where.push("REPLACE(REPLACE(wooOrderNumber, '#', ''), ' ', '') = ?");
    params.push(digits);
    where.push("JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.phone')) LIKE ?");
    params.push(`%${digits}%`);
  }
  if (!where.length) return { ok: true as const, matches: [] as TemimaSheetSearchHit[] };

  const rows = await prisma.$queryRawUnsafe<
    Array<{
      id: number | bigint;
      wooOrderNumber: string;
      status: string;
      customerName: string | null;
      phone: string | null;
    }>
  >(
    `SELECT id, wooOrderNumber, status,
      JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.customerName')) AS customerName,
      JSON_UNQUOTE(JSON_EXTRACT(customerSnapshot, '$.phone')) AS phone
     FROM CsOrderConfirmation
     WHERE ${where.join(" OR ")}
     ORDER BY id DESC
     LIMIT 20`,
    ...params,
  );
  return {
    ok: true as const,
    matches: rows.map((row) => ({
      id: Number(row.id),
      wooOrderNumber: String(row.wooOrderNumber || ""),
      customerName: snapshotText(row.customerName),
      phone: snapshotText(row.phone),
      status: String(row.status || ""),
    })),
  };
}

export async function listTemimaSheetEdits(): Promise<TemimaSheetEdit[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  const rows = await prisma.csTemimaSheetEdit.findMany({
    orderBy: { dayYmd: "desc" },
    take: 2000,
    select: { dayYmd: true, confirmationId: true, kind: true },
  });
  return rows.flatMap((row) => {
    const kind = asKind(row.kind);
    return kind ? [{ dayYmd: row.dayYmd, confirmationId: row.confirmationId, kind }] : [];
  });
}

export async function mergeIncludedConfirmations<T extends { id: number }>(items: T[]) {
  const prisma = getPrismaClient();
  const edits = await listTemimaSheetEdits();
  if (!prisma) return { items, edits };
  const have = new Set(items.map((item) => item.id));
  const missing = [
    ...new Set(
      edits.filter((row) => row.kind === "include" && !have.has(row.confirmationId)).map((row) => row.confirmationId),
    ),
  ];
  if (!missing.length) return { items, edits };
  const rows = await prisma.csOrderConfirmation.findMany({
    where: { id: { in: missing } },
    include: { assignedAgent: true },
  });
  const extra = rows.map((row) => serializeCsQueueItem(row)) as unknown as T[];
  return { items: [...items, ...extra], edits };
}

const SHEET_PICK = {
  id: true,
  status: true,
  shippingCompany: true,
  confirmedAt: true,
  confirmationEditedAt: true,
  shippingAssignedAt: true,
  handedToCarrier: true,
  handedToCarrierAt: true,
  customerSnapshot: true,
} as const;

const SHEET_DAY_OR = (from: Date, endExclusive: Date) => [
  { confirmedAt: { gte: from, lt: endExclusive } },
  { confirmationEditedAt: { gte: from, lt: endExclusive } },
  { handedToCarrierAt: { gte: from, lt: endExclusive } },
];

function eachSheetDay(dateFrom: string, dateTo: string) {
  const days: string[] = [];
  let cursor = dateFrom;
  while (cursor && cursor <= dateTo && days.length < 40) {
    days.push(cursor);
    cursor = addCairoYmdDays(cursor, 1);
  }
  return days;
}

async function idsOwnedInsideRange(ids: number[], dateFrom: string, dateTo: string) {
  const unique = [...new Set(ids)];
  const owners = await listEarliestFreezeDays(unique);
  if (!owners.size) return unique.sort((a, b) => b - a);
  return unique
    .filter((id) => {
      const owner = owners.get(id);
      if (!owner) return true;
      return owner >= dateFrom && owner <= dateTo;
    })
    .sort((a, b) => b - a);
}

let restoredTodayYmd = "";
let restoringToday: Promise<void> | null = null;

function cairoIso(value: Date | string | null | undefined) {
  if (!value) return "";
  return value instanceof Date ? value.toISOString() : String(value);
}

function touchedToday(value: Date | string | null | undefined, start: Date, end: Date) {
  if (!value) return false;
  const time = new Date(cairoIso(value)).getTime();
  return time >= start.getTime() && time < end.getTime();
}

async function pinOrderToSaveDay(
  prisma: NonNullable<ReturnType<typeof getPrismaClient>>,
  confirmationId: number,
  saveDay: string,
  today: string,
) {
  await prisma.csTemimaSheetEdit.upsert({
    where: { dayYmd_confirmationId: { dayYmd: saveDay, confirmationId } },
    create: { dayYmd: saveDay, confirmationId, kind: "include" },
    update: { kind: "include" },
  });
  await prisma.csTemimaSheetEdit.upsert({
    where: { dayYmd_confirmationId: { dayYmd: today, confirmationId } },
    create: { dayYmd: today, confirmationId, kind: "exclude" },
    update: { kind: "exclude" },
  });
  await removeTemimaFreezeId(today, confirmationId);
  if (await hasTemimaFreezeDay(saveDay)) {
    await addTemimaFreezeIds(saveDay, [confirmationId]);
    await markTemimaSheetHandedToCarrier([confirmationId]);
  }
  const { removeTemimaBalanceIssueForConfirmation, syncTemimaBalanceIssues } = await import("@/lib/cs/temima-balance");
  await removeTemimaBalanceIssueForConfirmation(confirmationId, today);
  await syncTemimaBalanceIssues(saveDay);
}

async function restoreTodayEditsToClosedSheetDay() {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const today = cairoTodayYmd();
  const bounds = cairoYmdBounds(today);
  if (!bounds) return;
  const itemAdds = await prisma.$queryRawUnsafe<Array<{ confirmationId: number | bigint }>>(
    "SELECT DISTINCT confirmationId FROM CsOrderItemAdd WHERE status = 'approved' AND decidedAt >= ? AND decidedAt < ?",
    bounds.start,
    bounds.endExclusive,
  );
  const itemIds = [...new Set(itemAdds.map((row) => Number(row.confirmationId)).filter((id) => id > 0))];
  const [edited, edits] = await Promise.all([
    prisma.csOrderConfirmation.findMany({
      where: {
        shippingCompany: "sayed_temima",
        status: "CONFIRMED",
        confirmedAt: { not: null, lt: bounds.start },
        OR: [
          { confirmationEditedAt: { gte: bounds.start, lt: bounds.endExclusive } },
          { handedToCarrierAt: { gte: bounds.start, lt: bounds.endExclusive } },
          ...(itemIds.length ? [{ id: { in: itemIds } }] : []),
        ],
      },
      select: {
        id: true,
        confirmedAt: true,
        confirmationEditedAt: true,
        shippingAssignedAt: true,
        handedToCarrierAt: true,
      },
    }),
    listTemimaSheetEdits(),
  ]);
  for (const row of edited) {
    const firstSave = row.confirmedAt ? new Date(cairoIso(row.confirmedAt)).getTime() : 0;
    const shippedAt = row.shippingAssignedAt ? new Date(cairoIso(row.shippingAssignedAt)).getTime() : 0;
    if (firstSave && shippedAt && shippedAt > firstSave) continue;
    const clock = cairoClock(cairoIso(row.confirmedAt));
    if (!clock || clock.ymd >= today) continue;
    const moved = edits.some(
      (edit) =>
        edit.confirmationId === row.id &&
        ((edit.dayYmd === clock.ymd && edit.kind === "exclude") ||
          (edit.dayYmd === today && edit.kind === "include")),
    );
    if (moved) continue;
    const touched =
      itemIds.includes(row.id) ||
      touchedToday(row.confirmationEditedAt, bounds.start, bounds.endExclusive) ||
      touchedToday(row.handedToCarrierAt, bounds.start, bounds.endExclusive);
    if (!touched) continue;
    await pinOrderToSaveDay(prisma, row.id, clock.ymd, today);
  }
}

function restoreTodayEditsOnce() {
  const today = cairoTodayYmd();
  if (restoredTodayYmd === today) return Promise.resolve();
  if (!restoringToday) {
    restoringToday = restoreTodayEditsToClosedSheetDay()
      .then(() => {
        restoredTodayYmd = cairoTodayYmd();
      })
      .finally(() => {
        restoringToday = null;
      });
  }
  return restoringToday;
}

async function liveUnifiedSayedSheetIds(dateFrom: string, dateTo: string) {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo) || dateFrom > dateTo) return [];
  const from = cairoYmdBounds(dateFrom);
  const to = cairoYmdBounds(dateTo);
  if (!from || !to) return [];
  const [cutoffs, edits] = await Promise.all([listTemimaCutoffs(), listTemimaSheetEdits()]);
  const rows = await prisma.csOrderConfirmation.findMany({
    where: {
      status: "CONFIRMED",
      shippingCompany: "sayed_temima",
      OR: SHEET_DAY_OR(from.start, to.endExclusive),
    },
    select: SHEET_PICK,
    orderBy: { id: "desc" },
    take: 5000,
  });
  const have = new Set(rows.map((row) => row.id));
  const includeIds = [
    ...new Set(
      edits
        .filter((row) => row.kind === "include" && row.dayYmd >= dateFrom && row.dayYmd <= dateTo && !have.has(row.confirmationId))
        .map((row) => row.confirmationId),
    ),
  ];
  const extra = includeIds.length
    ? await prisma.csOrderConfirmation.findMany({
        where: { id: { in: includeIds } },
        select: SHEET_PICK,
      })
    : [];
  const ids = [...rows, ...extra]
    .filter((row) => onUnifiedSayedSheet(row, dateFrom, dateTo, cutoffs, edits))
    .map((row) => row.id);
  return idsOwnedInsideRange(ids, dateFrom, dateTo);
}

/** A closed day is snapshotted once. Later saves, edits, and handoffs do not change it. */
export async function captureTemimaSheetFreeze(dayYmd: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayYmd)) return;
  const cutoffs = await listTemimaCutoffs();
  if (!cutoffs.some((row) => row.dayYmd === dayYmd)) return;
  if (await hasTemimaFreezeDay(dayYmd)) return;
  const ids = await liveUnifiedSayedSheetIds(dayYmd, dayYmd);
  await saveTemimaFreeze(dayYmd, ids);
  await markTemimaSheetHandedToCarrier(ids);
}

async function ensureClosedDaysFrozen(dateFrom: string, dateTo: string) {
  const cutoffs = await listTemimaCutoffs();
  for (const day of eachSheetDay(dateFrom, dateTo)) {
    if (!cutoffs.some((row) => row.dayYmd === day)) continue;
    if (await hasTemimaFreezeDay(day)) continue;
    if (await hasTemimaPrepareHold(day)) continue;
    await captureTemimaSheetFreeze(day);
  }
}

export async function closeTemimaSheetFromPrint(dayYmd: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayYmd)) return { ok: false as const, message: "اليوم غير صحيح." };
  if (await hasTemimaFreezeDay(dayYmd)) {
    return { ok: true as const, dayYmd, frozen: true as const, message: "الشيت متقفل." };
  }
  const cutoff = await ensureTemimaDayCutoff(dayYmd);
  if (!cutoff.ok) return cutoff;
  const frozen = await freezePreparedTemimaDay(dayYmd);
  if (!frozen.ok) return frozen;
  await markTemimaWarehouseSheetPrinted(dayYmd);
  return { ...frozen, minutes: cutoff.minutes };
}

/**
 * Record one sheet print for a day. Freezes when app copies are >= 4 in one job,
 * or when the day has been printed 4+ times (even 1 copy each).
 */
async function markTemimaWarehouseSheetPrinted(dayYmd: string) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const items = await listUnifiedSayedSheet(dayYmd, dayYmd);
  const ids = [...new Set(items.map((item) => Number(item.id)).filter((id) => Number.isInteger(id) && id > 0))];
  if (!ids.length) return;
  await prisma.csOrderConfirmation.updateMany({
    where: { id: { in: ids } },
    data: { warehouseSheetPrinted: true } as never,
  });
}

export async function recordTemimaSheetPrint(dayYmd: string, copies: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayYmd)) return { ok: false as const, message: "اليوم غير صحيح." };
  const copyCount = Number.isInteger(copies) && copies > 0 ? Math.min(copies, 20) : 1;
  const count = await incrementTemimaSheetPrintCount(dayYmd);
  await markTemimaWarehouseSheetPrinted(dayYmd);
  if (await hasTemimaFreezeDay(dayYmd)) {
    return {
      ok: true as const,
      dayYmd,
      count,
      frozen: true as const,
      message: "الشيت متقفل.",
    };
  }
  const shouldFreeze = copyCount >= 4 || count >= 4;
  if (!shouldFreeze) {
    return {
      ok: true as const,
      dayYmd,
      count,
      frozen: false as const,
      message: `تم تسجيل الطباعة (${count}/4).`,
    };
  }
  const result = await closeTemimaSheetFromPrint(dayYmd);
  if (!result.ok) return result;
  return {
    ...result,
    count,
    message:
      copyCount >= 4
        ? result.message || "اتقفل وتجمد الشيت بعد الطباعة."
        : "اتقفل وتجمد الشيت بعد أربع طباعات.",
  };
}

/** Admin backfill: snapshot the orders visible on a prepared day. A second press does not replace the snapshot. */
export async function freezePreparedTemimaDay(dayYmd: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayYmd)) return { ok: false as const, message: "اليوم غير صحيح." };
  if (await hasTemimaFreezeDay(dayYmd)) {
    return { ok: true as const, dayYmd, frozen: true as const, message: "الشيت متجمد من وقت القفل." };
  }
  const cutoff = await ensureTemimaDayCutoff(dayYmd);
  if (!cutoff.ok) {
    return { ok: false as const, message: "تعذر قفل اليوم. حدّد يوم واحد في من/إلى وحاول تاني." };
  }
  await captureTemimaSheetFreeze(dayYmd);
  await clearTemimaPrepareHold(dayYmd);
  if (!(await hasTemimaFreezeDay(dayYmd))) return { ok: false as const, message: "تعذر تجميد اليوم." };
  return { ok: true as const, dayYmd, frozen: true as const, message: "اتقفل وتجمد." };
}

export async function listUnifiedSayedSheetIds(dateFrom: string, dateTo: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo) || dateFrom > dateTo) return [];
  await ensureHomeConfirmSavedFlags();
  await restoreTodayEditsOnce();
  await ensureClosedDaysFrozen(dateFrom, dateTo);
  const days = eachSheetDay(dateFrom, dateTo);
  const frozen = await listTemimaFrozenDays(dateFrom, dateTo);
  const pairs = await listTemimaFreezePairs(dateFrom, dateTo);
  const frozenIds = new Set(pairs.filter((pair) => frozen.has(pair.dayYmd)).map((pair) => pair.confirmationId));
  if (days.length && days.every((day) => frozen.has(day))) {
    return idsOwnedInsideRange([...frozenIds], dateFrom, dateTo);
  }
  const liveIds = await liveUnifiedSayedSheetIds(dateFrom, dateTo);
  if (!frozen.size) return liveIds;
  const prisma = getPrismaClient();
  if (!prisma || !liveIds.length) return idsOwnedInsideRange([...frozenIds], dateFrom, dateTo);
  const [cutoffs, edits] = await Promise.all([listTemimaCutoffs(), listTemimaSheetEdits()]);
  const rows = await prisma.csOrderConfirmation.findMany({
    where: { id: { in: liveIds } },
    select: SHEET_PICK,
  });
  const openIds = new Set<number>();
  for (const row of rows) {
    const day = sayedSheetYmd(row, cutoffs);
    if (day && day >= dateFrom && day <= dateTo && !frozen.has(day)) {
      const excluded = edits.some((edit) => edit.confirmationId === row.id && edit.dayYmd === day && edit.kind === "exclude");
      if (!excluded) openIds.add(row.id);
    }
    for (const edit of edits) {
      if (edit.kind !== "include" || edit.confirmationId !== row.id) continue;
      if (edit.dayYmd < dateFrom || edit.dayYmd > dateTo || frozen.has(edit.dayYmd)) continue;
      openIds.add(row.id);
    }
  }
  return idsOwnedInsideRange([...frozenIds, ...openIds], dateFrom, dateTo);
}

async function loadSayedSheetCandidates(dateFrom: string, dateTo: string, edits: TemimaSheetEdit[]) {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  const from = cairoYmdBounds(dateFrom);
  const to = cairoYmdBounds(dateTo);
  if (!from || !to) return [];
  const rows = await prisma.csOrderConfirmation.findMany({
    where: {
      status: "CONFIRMED",
      shippingCompany: "sayed_temima",
      OR: SHEET_DAY_OR(from.start, to.endExclusive),
    },
    select: SHEET_PICK,
    orderBy: { id: "desc" },
    take: 5000,
  });
  const have = new Set(rows.map((row) => row.id));
  const includeIds = [
    ...new Set(
      edits
        .filter((row) => row.kind === "include" && row.dayYmd >= dateFrom && row.dayYmd <= dateTo && !have.has(row.confirmationId))
        .map((row) => row.confirmationId),
    ),
  ];
  if (!includeIds.length) return rows;
  const extra = await prisma.csOrderConfirmation.findMany({
    where: { id: { in: includeIds } },
    select: SHEET_PICK,
  });
  return [...rows, ...extra];
}

function clockYmd(value: Date | string | null | undefined) {
  if (!value) return "";
  const iso = value instanceof Date ? value.toISOString() : String(value);
  return cairoClock(iso)?.ymd || "";
}

/** Settlement day map: freeze pairs plus live save/handoff/assign dates. Does not freeze on read. */
export async function listSettlementSheetDayMap(dateFrom: string, dateTo: string) {
  const map = new Map<number, string>();
  const prisma = getPrismaClient();
  if (!prisma) return map;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo) || dateFrom > dateTo) return map;
  const from = cairoYmdBounds(dateFrom);
  const to = cairoYmdBounds(dateTo);
  if (!from || !to) return map;
  const [pairs, cutoffs, edits] = await Promise.all([
    listTemimaFreezePairs(dateFrom, dateTo),
    listTemimaCutoffs(),
    listTemimaSheetEdits(),
  ]);
  for (const pair of pairs) {
    if (pair.dayYmd < dateFrom || pair.dayYmd > dateTo || map.has(pair.confirmationId)) continue;
    map.set(pair.confirmationId, pair.dayYmd);
  }
  const rows = await prisma.csOrderConfirmation.findMany({
    where: {
      status: "CONFIRMED",
      shippingCompany: "sayed_temima",
      OR: [
        { confirmedAt: { gte: from.start, lt: to.endExclusive } },
        { confirmationEditedAt: { gte: from.start, lt: to.endExclusive } },
        { handedToCarrierAt: { gte: from.start, lt: to.endExclusive } },
        { shippingAssignedAt: { gte: from.start, lt: to.endExclusive } },
      ],
    },
    select: SHEET_PICK,
    orderBy: { id: "desc" },
    take: 5000,
  });
  const have = new Set(rows.map((row) => row.id));
  const includeIds = [
    ...new Set(
      edits
        .filter((row) => row.kind === "include" && row.dayYmd >= dateFrom && row.dayYmd <= dateTo && !have.has(row.confirmationId))
        .map((row) => row.confirmationId),
    ),
  ];
  const extra = includeIds.length
    ? await prisma.csOrderConfirmation.findMany({
        where: { id: { in: includeIds } },
        select: SHEET_PICK,
      })
    : [];
  for (const row of [...rows, ...extra]) {
    if (map.has(row.id)) continue;
    const day = sayedSheetYmd(row, cutoffs);
    if (day && day >= dateFrom && day <= dateTo && !edits.some((edit) => edit.confirmationId === row.id && edit.dayYmd === day && edit.kind === "exclude")) {
      map.set(row.id, day);
      continue;
    }
    const include = edits.find(
      (edit) => edit.kind === "include" && edit.confirmationId === row.id && edit.dayYmd >= dateFrom && edit.dayYmd <= dateTo,
    );
    if (include) {
      map.set(row.id, include.dayYmd);
      continue;
    }
    const clocks = [
      clockYmd(row.handedToCarrierAt),
      clockYmd(row.confirmationEditedAt),
      clockYmd(row.confirmedAt),
      clockYmd(row.shippingAssignedAt),
    ];
    const inRange = clocks.find((ymd) => ymd >= dateFrom && ymd <= dateTo);
    map.set(row.id, inRange || dateFrom);
  }
  return map;
}

/** Settlement day assignment in one pass. The first day in the range keeps the order. */
export async function sayedSheetDayMap(dateFrom: string, dateTo: string) {
  const map = new Map<number, string>();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo) || dateFrom > dateTo) return map;
  await ensureHomeConfirmSavedFlags();
  await restoreTodayEditsOnce();
  await ensureClosedDaysFrozen(dateFrom, dateTo);
  const days = eachSheetDay(dateFrom, dateTo).slice(0, 8);
  if (!days.length) return map;
  const spanTo = days[days.length - 1];
  const [frozen, pairs, cutoffs, edits] = await Promise.all([
    listTemimaFrozenDays(dateFrom, spanTo),
    listTemimaFreezePairs(dateFrom, spanTo),
    listTemimaCutoffs(),
    listTemimaSheetEdits(),
  ]);
  const openDays = days.filter((day) => !frozen.has(day));
  const candidates = openDays.length ? await loadSayedSheetCandidates(dateFrom, spanTo, edits) : [];
  const earliest = await listEarliestFreezeDays([
    ...pairs.map((pair) => pair.confirmationId),
    ...candidates.map((row) => row.id),
  ]);
  for (const day of days) {
    if (frozen.has(day)) {
      for (const pair of pairs) {
        if (pair.dayYmd !== day || map.has(pair.confirmationId)) continue;
        const owner = earliest.get(pair.confirmationId);
        if (!owner || owner === day) map.set(pair.confirmationId, day);
      }
      continue;
    }
    for (const row of candidates) {
      if (map.has(row.id)) continue;
      if (!onUnifiedSayedSheet(row, day, day, cutoffs, edits)) continue;
      const owner = earliest.get(row.id);
      if (owner && owner !== day) continue;
      map.set(row.id, day);
    }
  }
  return map;
}

export async function listUnifiedSayedSheet(dateFrom: string, dateTo: string) {
  const prisma = getPrismaClient();
  const ids = await listUnifiedSayedSheetIds(dateFrom, dateTo);
  if (!prisma || !ids.length) return [];
  const rows = await prisma.csOrderConfirmation.findMany({
    where: { id: { in: ids } },
    include: { assignedAgent: true },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const serials = await listTemimaSheetSerials(dateFrom, dateTo);
  return ids.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const serial = serials.get(id);
    return [{ ...serializeCsQueueItem(row), sheetSerial: serial && serial > 0 ? serial : null }];
  });
}

export async function listSayedSheetOrders(dateFrom: string, dateTo: string) {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo) || dateFrom > dateTo) return [];
  const from = cairoYmdBounds(dateFrom);
  const to = cairoYmdBounds(dateTo);
  if (!from || !to) return [];
  const rows = await prisma.csOrderConfirmation.findMany({
    where: {
      status: "CONFIRMED",
      shippingCompany: "sayed_temima",
      OR: SHEET_DAY_OR(from.start, to.endExclusive),
    },
    include: { assignedAgent: true },
    take: 2000,
  });
  const edits = await listTemimaSheetEdits();
  const have = new Set(rows.map((row) => row.id));
  const missing = [
    ...new Set(
      edits
        .filter((row) => row.kind === "include" && row.dayYmd >= dateFrom && row.dayYmd <= dateTo && !have.has(row.confirmationId))
        .map((row) => row.confirmationId),
    ),
  ];
  const extra = missing.length
    ? await prisma.csOrderConfirmation.findMany({
        where: { id: { in: missing } },
        include: { assignedAgent: true },
      })
    : [];
  return [...rows, ...extra].map((row) => serializeCsQueueItem(row));
}

/** Same rows every Temima screen shows for these days, including admin include and exclude. */
export async function listVisibleSayedSheet(dateFrom: string, dateTo: string) {
  return listUnifiedSayedSheet(dateFrom, dateTo);
}

export async function listSayedSheetByIds(ids: number[]) {
  const prisma = getPrismaClient();
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  if (!prisma || !unique.length) return [];
  const rows = await prisma.csOrderConfirmation.findMany({
    where: { id: { in: unique } },
    include: { assignedAgent: true },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return unique.flatMap((id) => {
    const row = byId.get(id);
    return row ? [serializeCsQueueItem(row)] : [];
  });
}

export async function closedPreviousSayedSheetDay(order: {
  id: number;
  confirmedAt?: Date | string | null;
  shippingCompany?: string | null;
  status?: string | null;
}) {
  if (order.shippingCompany !== "sayed_temima") return null;
  if (order.status && order.status !== "CONFIRMED") return null;
  const today = cairoTodayYmd();
  const owners = await listEarliestFreezeDays([order.id]);
  const frozen = owners.get(order.id);
  if (frozen && frozen < today) return frozen;
  const clock = cairoClock(cairoIso(order.confirmedAt));
  if (!clock || clock.ymd >= today) return null;
  return clock.ymd;
}

export async function placeSayedOrderOnChosenDay(
  confirmationId: number,
  choice: "previous" | "today",
  closedDay: string,
) {
  const prisma = getPrismaClient();
  if (!prisma || !/^\d{4}-\d{2}-\d{2}$/.test(closedDay)) return;
  const today = cairoTodayYmd();
  if (choice === "previous") {
    await pinOrderToSaveDay(prisma, confirmationId, closedDay, today);
    return;
  }
  await removeTemimaFreezeExcept(confirmationId, today);
  await prisma.csTemimaSheetEdit.upsert({
    where: { dayYmd_confirmationId: { dayYmd: closedDay, confirmationId } },
    create: { dayYmd: closedDay, confirmationId, kind: "exclude" },
    update: { kind: "exclude" },
  });
  await prisma.csTemimaSheetEdit.upsert({
    where: { dayYmd_confirmationId: { dayYmd: today, confirmationId } },
    create: { dayYmd: today, confirmationId, kind: "include" },
    update: { kind: "include" },
  });
  if (await hasTemimaFreezeDay(today)) {
    await addTemimaFreezeIds(today, [confirmationId]);
    await markTemimaSheetHandedToCarrier([confirmationId]);
  }
  const { removeTemimaBalanceIssueForConfirmation, syncTemimaBalanceIssues } = await import("@/lib/cs/temima-balance");
  await removeTemimaBalanceIssueForConfirmation(confirmationId, closedDay);
  await syncTemimaBalanceIssues(today);
}

export async function includeTemimaOrders(dayYmd: string, confirmationIds: number[]) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayYmd)) return { ok: false as const, message: "اليوم غير صحيح." };
  const ids = [...new Set(confirmationIds.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 20);
  if (!ids.length) return { ok: false as const, message: "اختر أوردر من النتائج." };
  const rows = await prisma.csOrderConfirmation.findMany({
    where: { id: { in: ids } },
    include: { assignedAgent: true },
  });
  if (!rows.length) return { ok: false as const, message: "مش موجود في الأوردرات." };
  const owners = await listEarliestFreezeDays(rows.map((row) => row.id));
  const edits: Array<{ dayYmd: string; confirmationId: number; kind: "include" | "exclude" }> = [];
  let moved = 0;
  for (const row of rows) {
    const owner = owners.get(row.id) || "";
    if (owner && owner !== dayYmd) {
      await removeTemimaFreezeExcept(row.id, dayYmd);
      await prisma.csTemimaSheetEdit.upsert({
        where: { dayYmd_confirmationId: { dayYmd: owner, confirmationId: row.id } },
        create: { dayYmd: owner, confirmationId: row.id, kind: "exclude" },
        update: { kind: "exclude" },
      });
      edits.push({ dayYmd: owner, confirmationId: row.id, kind: "exclude" });
      moved += 1;
    }
    await prisma.csTemimaSheetEdit.upsert({
      where: { dayYmd_confirmationId: { dayYmd, confirmationId: row.id } },
      create: { dayYmd, confirmationId: row.id, kind: "include" },
      update: { kind: "include" },
    });
    edits.push({ dayYmd, confirmationId: row.id, kind: "include" });
  }
  if (await hasTemimaFreezeDay(dayYmd)) {
    const added = rows.map((row) => row.id);
    await addTemimaFreezeIds(dayYmd, added);
    await markTemimaSheetHandedToCarrier(added);
  }
  // Drop issued rows from previous sheet days when moving, then sync the target day week.
  const { removeTemimaBalanceIssueForConfirmation, syncTemimaBalanceIssues } = await import("@/lib/cs/temima-balance");
  for (const edit of edits) {
    if (edit.kind === "exclude") {
      await removeTemimaBalanceIssueForConfirmation(edit.confirmationId, edit.dayYmd);
    }
  }
  await syncTemimaBalanceIssues(dayYmd);
  return {
    ok: true as const,
    edits,
    items: rows.map((row) => serializeCsQueueItem(row)),
    message: moved ? `اتضاف ${rows.length} من شيت يوم مقفول.` : `اتضاف ${rows.length}.`,
  };
}

export async function excludeTemimaOrder(dayYmd: string, confirmationId: number) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayYmd) || !Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: false as const, message: "الأوردر غير صحيح." };
  }
  const order = await prisma.csOrderConfirmation.findUnique({ where: { id: confirmationId }, select: { id: true } });
  if (!order) return { ok: false as const, message: "الأوردر مش موجود." };
  await prisma.csTemimaSheetEdit.upsert({
    where: { dayYmd_confirmationId: { dayYmd, confirmationId } },
    create: { dayYmd, confirmationId, kind: "exclude" },
    update: { kind: "exclude" },
  });
  if (await hasTemimaFreezeDay(dayYmd)) await removeTemimaFreezeId(dayYmd, confirmationId);
  await prisma.csOrderConfirmation.update({
    where: { id: confirmationId },
    data: { courierAgentId: null, courierAssignedAt: null, courierOutcome: null, courierRefusalReason: null },
  });
  // Keep Temima balance issued rows aligned with the visible sheet.
  const { removeTemimaBalanceIssueForConfirmation, syncTemimaBalanceIssues } = await import("@/lib/cs/temima-balance");
  await removeTemimaBalanceIssueForConfirmation(confirmationId, dayYmd);
  await syncTemimaBalanceIssues(dayYmd);
  return { ok: true as const, edit: { dayYmd, confirmationId, kind: "exclude" as const } };
}

/** True when this confirmation belongs to a Temima sheet day that is frozen (manual freeze or print lock). */
export async function isTemimaConfirmationOnFrozenSheet(confirmationId: number) {
  if (!Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { frozen: false as const, dayYmd: null as string | null };
  }
  const owners = await listEarliestFreezeDays([confirmationId]);
  const freezeOwned = owners.get(confirmationId) || null;
  if (freezeOwned && (await hasTemimaFreezeDay(freezeOwned))) {
    return { frozen: true as const, dayYmd: freezeOwned };
  }

  const prisma = getPrismaClient();
  if (!prisma) return { frozen: false as const, dayYmd: null as string | null };
  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    select: {
      shippingCompany: true,
      status: true,
      confirmedAt: true,
      confirmationEditedAt: true,
      shippingAssignedAt: true,
      handedToCarrier: true,
      handedToCarrierAt: true,
      customerSnapshot: true,
    },
  });
  if (!row || row.shippingCompany !== "sayed_temima") {
    return { frozen: false as const, dayYmd: null as string | null };
  }
  const cutoffs = await listTemimaCutoffs();
  const dayYmd = sayedSheetYmd(
    {
      ...row,
      // Sheet-day rules require CONFIRMED; cancelled rows still need their historical day.
      status: "CONFIRMED",
    },
    cutoffs,
  );
  if (dayYmd && (await hasTemimaFreezeDay(dayYmd))) {
    return { frozen: true as const, dayYmd };
  }
  return { frozen: false as const, dayYmd };
}
