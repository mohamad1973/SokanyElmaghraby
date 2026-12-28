import "server-only";

import type { Prisma } from "@prisma/client";
import { cairoYmdFromIso } from "@/lib/cs/order-window";
import {
  onUnifiedSayedSheet,
  sayedSheetYmd,
  type TemimaCutoff,
  type TemimaSheetEdit,
} from "@/lib/cs/temima-sheet";
import type { getPrismaClient } from "@/lib/db";

type Db = Prisma.TransactionClient | NonNullable<ReturnType<typeof getPrismaClient>>;

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function dayText(value: unknown) {
  const text =
    value instanceof Date ? value.toISOString().slice(0, 10) : String(value || "").slice(0, 10);
  return YMD.test(text) ? text : "";
}

function clockDay(value: Date | string | null | undefined) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? cairoYmdFromIso(date.toISOString()) : "";
}

type Resolved = { actual: string; issue: string; computed: string };

async function resolveChunk(db: Db, ids: number[], cutoffs: TemimaCutoff[]) {
  const result = new Map<number, Resolved & { parentId: number | null }>();
  if (!ids.length) return result;
  const marks = ids.map(() => "?").join(",");
  const orders = await db.csOrderConfirmation.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      status: true,
      shippingCompany: true,
      confirmedAt: true,
      confirmationEditedAt: true,
      shippingAssignedAt: true,
      handedToCarrier: true,
      handedToCarrierAt: true,
      customerSnapshot: true,
      parentConfirmationId: true,
    },
  });
  const frozen = await db.$queryRawUnsafe<Array<{ confirmationId: number; dayYmd: string }>>(
    `SELECT confirmationId, MIN(dayYmd) AS dayYmd FROM CsTemimaSheetFreeze
      WHERE confirmationId IN (${marks}) GROUP BY confirmationId`,
    ...ids,
  );
  const editRows = await db.$queryRawUnsafe<
    Array<{ confirmationId: number; dayYmd: string; kind: string }>
  >(
    `SELECT confirmationId, dayYmd, kind FROM CsTemimaSheetEdit
      WHERE confirmationId IN (${marks}) ORDER BY dayYmd ASC`,
    ...ids,
  );
  const issues = await db.$queryRawUnsafe<Array<{ confirmationId: number; sheetDay: string | null }>>(
    `SELECT confirmationId, sheetDay FROM CsTemimaBalanceMovement
      WHERE kind = 'issue' AND confirmationId IN (${marks}) ORDER BY id ASC`,
    ...ids,
  );

  const freezeById = new Map(frozen.map((row) => [Number(row.confirmationId), dayText(row.dayYmd)]));
  const editsById = new Map<number, TemimaSheetEdit[]>();
  for (const row of editRows) {
    if (row.kind !== "include" && row.kind !== "exclude") continue;
    const id = Number(row.confirmationId);
    const list = editsById.get(id) || [];
    list.push({ confirmationId: id, dayYmd: dayText(row.dayYmd), kind: row.kind });
    editsById.set(id, list);
  }

  const candidatesById = new Map<number, string[]>();
  for (const order of orders) {
    const edits = editsById.get(order.id) || [];
    const days = new Set<string>();
    const natural = sayedSheetYmd(order, cutoffs);
    if (natural) days.add(natural);
    for (const edit of edits) if (edit.kind === "include" && edit.dayYmd) days.add(edit.dayYmd);
    candidatesById.set(order.id, [...days].sort());
  }

  const allDays = [...new Set([...candidatesById.values()].flat())];
  const frozenDays = new Set<string>();
  for (let i = 0; i < allDays.length; i += 200) {
    const part = allDays.slice(i, i + 200);
    const rows = await db.$queryRawUnsafe<Array<{ dayYmd: string }>>(
      `SELECT dayYmd FROM CsTemimaSheetFreezeDay
        WHERE dayYmd IN (${part.map(() => "?").join(",")})`,
      ...part,
    );
    for (const row of rows) frozenDays.add(dayText(row.dayYmd));
  }

  for (const order of orders) {
    const edits = editsById.get(order.id) || [];
    const excluded = (day: string) =>
      edits.some((edit) => edit.dayYmd === day && edit.kind === "exclude");
    let actual = freezeById.get(order.id) || "";
    if (!actual) {
      const clocks = [
        clockDay(order.confirmedAt),
        clockDay(order.confirmationEditedAt),
        clockDay(order.handedToCarrierAt),
      ];
      for (const day of candidatesById.get(order.id) || []) {
        if (frozenDays.has(day)) continue;
        const included = edits.some((edit) => edit.dayYmd === day && edit.kind === "include");
        const naturalCandidate =
          order.status === "CONFIRMED" &&
          order.shippingCompany === "sayed_temima" &&
          clocks.includes(day);
        if (!included && !naturalCandidate) continue;
        if (onUnifiedSayedSheet(order, day, day, cutoffs, edits)) {
          actual = day;
          break;
        }
      }
    }
    const issue =
      issues
        .filter((row) => Number(row.confirmationId) === order.id)
        .map((row) => dayText(row.sheetDay))
        .find((day) => day && !excluded(day)) || "";
    const computed =
      [
        sayedSheetYmd(order, cutoffs) || "",
        clockDay(order.handedToCarrierAt),
        clockDay(order.confirmedAt),
      ].find((day) => day && !excluded(day)) || "";
    result.set(order.id, {
      actual,
      issue,
      computed,
      parentId: order.parentConfirmationId ? Number(order.parentConfirmationId) : null,
    });
  }
  return result;
}

/** Read-only lookup of the Sayed sheet day on which each returned order went out. */
export async function resolveTemimaReturnSheetDays(db: Db, confirmationIds: number[]) {
  const ids = [...new Set(confirmationIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  const days = new Map<number, string>();
  if (!ids.length) return days;
  const cutoffRows = await db.$queryRawUnsafe<Array<{ dayYmd: string; minutes: number }>>(
    "SELECT dayYmd, minutes FROM CsTemimaSheetCutoff ORDER BY dayYmd DESC",
  );
  const cutoffs = cutoffRows.map((row) => ({
    dayYmd: dayText(row.dayYmd),
    minutes: Number(row.minutes),
  }));

  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const own = await resolveChunk(db, part, cutoffs);
    const parentIds = [
      ...new Set(
        [...own.values()]
          .filter((row) => !row.actual && row.parentId)
          .map((row) => Number(row.parentId)),
      ),
    ];
    const parents = await resolveChunk(db, parentIds, cutoffs);
    for (const id of part) {
      const row = own.get(id);
      if (!row) continue;
      const parent = row.parentId ? parents.get(row.parentId) : undefined;
      const day =
        row.actual ||
        parent?.actual ||
        row.issue ||
        parent?.issue ||
        row.computed ||
        parent?.computed ||
        "";
      if (day) days.set(id, day);
    }
  }
  return days;
}

export function temimaReturnAccountingDay(receiptDay: string, sheetDay: string | undefined) {
  if (!sheetDay) return receiptDay;
  return receiptDay.slice(0, 7) === sheetDay.slice(0, 7) ? receiptDay : sheetDay;
}
