import { cairoClock, isWithinCairoDateRange } from "@/lib/cs/order-window";

export type TemimaSheetEdit = {
  dayYmd: string;
  confirmationId: number;
  kind: "include" | "exclude";
};

export type TemimaSheetOrder = {
  id: number;
  shippingCompany?: string | null;
  confirmedAt?: string | Date | null;
  confirmationEditedAt?: string | Date | null;
  shippingAssignedAt?: string | Date | null;
  handedToCarrierAt?: string | Date | null;
  customerSnapshot?: unknown;
};

export type TemimaCutoff = { dayYmd: string; minutes: number };

const TEMIMA_CUTOFF_LOCK_USERNAMES = new Set(["mona", "hasnaa"]);

/** قفل شيت سيد بالزر أو الساعة: أدمن أو mona أو hasnaa فقط. */
export function canLockTemimaCutoff(input: { isAdmin?: boolean; username?: string | null }) {
  if (input.isAdmin) return true;
  const username = String(input.username || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
  return TEMIMA_CUTOFF_LOCK_USERNAMES.has(username);
}

export type TemimaSheetLocker = {
  dayYmd: string;
  username: string;
  name: string;
};

export function cutoffMinutes(hour: number, minute: number) {
  return hour * 60 + minute;
}

export function isValidTemimaCutoff(hour: number, minute: number) {
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return false;
  if (hour < 0 || hour > 23) return false;
  if (minute < 0 || minute > 59) return false;
  return true;
}

export function formatCutoffMinutes(minutes: number) {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${hour}:${String(minute).padStart(2, "0")}`;
}

const CAIRO_WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

export function formatSayedSheetHeading(ymd: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return "شيت مخزن سيد تميمة";
  const [year, month, day] = ymd.split("-").map((part) => Number(part));
  const short = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    weekday: "short",
  }).format(new Date(Date.UTC(year, month - 1, day, 12, 0, 0)));
  const weekday = CAIRO_WEEKDAYS[["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(short)] || "";
  return `شيت مخزن سيد تميمة يوم ${weekday} ${day}-${month}`;
}

export function formatCutoffClock12(minutes: number) {
  const hour24 = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const hour12 = hour24 % 12 || 12;
  const period = hour24 < 12 ? "ص" : "م";
  return `${hour12}:${String(minute).padStart(2, "0")} ${period}`;
}

export function cutoffMinutesFrom12(hour12: number, minute: number, period: "ص" | "م") {
  if (!Number.isInteger(hour12) || hour12 < 1 || hour12 > 12) return null;
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;
  const hour24 = period === "ص" ? (hour12 === 12 ? 0 : hour12) : hour12 === 12 ? 12 : hour12 + 12;
  return hour24 * 60 + minute;
}

function clockOf(value: string | Date | null | undefined) {
  const iso = value instanceof Date ? value.toISOString() : value;
  return cairoClock(iso);
}

function cutoffFor(iso: string | Date | null | undefined, cutoffs: TemimaCutoff[]) {
  const clock = clockOf(iso);
  if (!clock) return null;
  return { clock, cutoff: cutoffs.find((row) => row.dayYmd === clock.ymd) || null };
}

/** No cutoff that day means the sheet stays open. A cutoff keeps times strictly before it. */
export function isBeforeTemimaCutoff(iso: string | Date | null | undefined, cutoffs: TemimaCutoff[]) {
  const found = cutoffFor(iso, cutoffs);
  if (!found) return false;
  if (!found.cutoff) return true;
  return found.clock.minutes < found.cutoff.minutes;
}

export function isLateTemimaConfirm(confirmedAt: string | Date | null | undefined, cutoffs: TemimaCutoff[]) {
  const found = cutoffFor(confirmedAt, cutoffs);
  if (!found?.cutoff) return false;
  return found.clock.minutes >= found.cutoff.minutes;
}

export function onSayedTemimaSheet(
  confirmedAt: string | Date | null | undefined,
  handedToCarrierAt: string | Date | null | undefined,
  dateFrom: string,
  dateTo: string,
  cutoffs: TemimaCutoff[],
) {
  const saved =
    Boolean(confirmedAt) &&
    isWithinCairoDateRange(confirmedAt instanceof Date ? confirmedAt.toISOString() : confirmedAt, dateFrom, dateTo) &&
    isBeforeTemimaCutoff(confirmedAt, cutoffs);
  const handed =
    Boolean(handedToCarrierAt) &&
    isWithinCairoDateRange(
      handedToCarrierAt instanceof Date ? handedToCarrierAt.toISOString() : handedToCarrierAt,
      dateFrom,
      dateTo,
    ) &&
    isBeforeTemimaCutoff(handedToCarrierAt, cutoffs);
  return saved || handed;
}

export function onSecondTemimaSheet(
  confirmedAt: string | Date | null | undefined,
  dateFrom: string,
  dateTo: string,
  cutoffs: TemimaCutoff[],
) {
  if (!confirmedAt) return false;
  const iso = confirmedAt instanceof Date ? confirmedAt.toISOString() : confirmedAt;
  if (!isWithinCairoDateRange(iso, dateFrom, dateTo)) return false;
  return isLateTemimaConfirm(confirmedAt, cutoffs);
}

/** First handoff keeps its time. A later-day mark moves only a post-cutoff order. */
export function resolveHandedToCarrierAt(
  previous: string | Date | null | undefined,
  confirmedAt: string | Date | null | undefined,
  now: Date,
  cutoffs: TemimaCutoff[],
) {
  const prevIso = previous instanceof Date ? previous.toISOString() : previous || "";
  if (!prevIso) return now;
  const prev = cairoClock(prevIso);
  const next = cairoClock(now.toISOString());
  const kept = previous instanceof Date ? previous : new Date(prevIso);
  if (!prev || !next || prev.ymd === next.ymd) return kept;
  if (next.ymd > prev.ymd && isLateTemimaConfirm(confirmedAt, cutoffs)) return now;
  return kept;
}

function isoOf(value: string | Date | null | undefined) {
  if (!value) return "";
  return value instanceof Date ? value.toISOString() : value;
}

type SheetOrder = {
  shippingCompany?: string | null;
  status?: string | null;
  confirmedAt?: string | Date | null;
  confirmationEditedAt?: string | Date | null;
  shippingAssignedAt?: string | Date | null;
  handedToCarrier?: boolean | null;
  handedToCarrierAt?: string | Date | null;
  customerSnapshot?: unknown;
};

function timeMs(value: string | Date | null | undefined) {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isFinite(time) ? time : null;
}

function isHomeConfirmOnlySave(order: SheetOrder) {
  const snap = order.customerSnapshot as { homeConfirmSaved?: boolean | null } | null | undefined;
  return Boolean(snap?.homeConfirmSaved);
}

/**
 * Order-page save that counts for Temima sheet.
 * Stamping shipping after the first save does not enter the sheet until the order page is saved again.
 * Home-confirm account saves do not count until a normal CS save clears homeConfirmSaved.
 */
function temimaSaveAt(order: SheetOrder): string | Date | null {
  if (!order.confirmedAt) return null;
  if (isHomeConfirmOnlySave(order)) return null;
  const firstSave = timeMs(order.confirmedAt);
  const shippedAt = timeMs(order.shippingAssignedAt);
  if (firstSave != null && shippedAt != null && shippedAt > firstSave) {
    const editedAt = order.confirmationEditedAt;
    const edited = timeMs(editedAt);
    if (edited == null || edited < shippedAt) return null;
    return editedAt || null;
  }
  return order.confirmedAt;
}

function temimaConfirmed(order: SheetOrder) {
  if (order.shippingCompany !== "sayed_temima") return false;
  if (order.status && order.status !== "CONFIRMED") return false;
  return Boolean(temimaSaveAt(order));
}

/** Handoff day when the handoff is before that day's close. A handoff at or after close does not enter. */
function handoffBeforeCloseYmd(order: SheetOrder, cutoffs: TemimaCutoff[]): string | null {
  if (!temimaConfirmed(order)) return null;
  if (order.handedToCarrier === false) return null;
  const handed = clockOf(order.handedToCarrierAt);
  if (!handed) return null;
  const cutoff = cutoffs.find((row) => row.dayYmd === handed.ymd) || null;
  if (cutoff && handed.minutes >= cutoff.minutes) return null;
  return handed.ymd;
}

/** True when the Temima order-page save is at or after that day's close. No close means the day is still open. */
function savedAtOrAfterClose(order: SheetOrder, cutoffs: TemimaCutoff[]) {
  const save = clockOf(temimaSaveAt(order));
  if (!save) return false;
  const cutoff = cutoffs.find((row) => row.dayYmd === save.ymd) || null;
  return Boolean(cutoff && save.minutes >= cutoff.minutes);
}

/** Save day when the Temima order-page save is before that day's close. A save after close is not on a sheet. */
function saveBeforeCloseYmd(order: SheetOrder, cutoffs: TemimaCutoff[]): string | null {
  if (!temimaConfirmed(order)) return null;
  if (savedAtOrAfterClose(order, cutoffs)) return null;
  return clockOf(temimaSaveAt(order))?.ymd || null;
}

/** Sheet day is a handoff before close, otherwise a save before close. Nothing after close enters that day. */
export function sayedSheetYmd(order: SheetOrder, cutoffs: TemimaCutoff[]): string | null {
  return handoffBeforeCloseYmd(order, cutoffs) || saveBeforeCloseYmd(order, cutoffs);
}

function editKind(confirmationId: number, dayYmd: string, edits: TemimaSheetEdit[]) {
  if (!dayYmd) return null;
  return edits.find((row) => row.confirmationId === confirmationId && row.dayYmd === dayYmd)?.kind || null;
}

function includedInRange(confirmationId: number, dateFrom: string, dateTo: string, edits: TemimaSheetEdit[]) {
  return edits.some(
    (row) =>
      row.confirmationId === confirmationId &&
      row.kind === "include" &&
      row.dayYmd >= dateFrom &&
      row.dayYmd <= dateTo,
  );
}

function naturalDayVisible(
  iso: string,
  confirmationId: number,
  dateFrom: string,
  dateTo: string,
  cutoffs: TemimaCutoff[],
  edits: TemimaSheetEdit[],
  late: boolean,
) {
  if (!iso || !isWithinCairoDateRange(iso, dateFrom, dateTo)) return false;
  const day = cairoClock(iso)?.ymd || "";
  if (editKind(confirmationId, day, edits) === "exclude") return false;
  return late ? isLateTemimaConfirm(iso, cutoffs) : isBeforeTemimaCutoff(iso, cutoffs);
}

/** One sheet membership: the sheet day, plus an admin include or exclude for that day. */
export function onUnifiedSayedSheet(
  order: TemimaSheetOrder & { status?: string | null; handedToCarrier?: boolean | null },
  dateFrom: string,
  dateTo: string,
  cutoffs: TemimaCutoff[],
  edits: TemimaSheetEdit[],
) {
  if (!dateFrom || !dateTo || !order.id) return false;
  if (dateFrom === dateTo) {
    const kind = editKind(order.id, dateFrom, edits);
    if (kind === "include") return true;
    if (kind === "exclude") return false;
  }
  const day = sayedSheetYmd(order, cutoffs);
  if (day && day >= dateFrom && day <= dateTo && editKind(order.id, day, edits) !== "exclude") return true;
  return edits.some(
    (row) =>
      row.kind === "include" &&
      row.confirmationId === order.id &&
      row.dayYmd >= dateFrom &&
      row.dayYmd <= dateTo,
  );
}

/** Admin include/exclude for a sheet day overrides the cutoff rule. */
export function onEditedSayedTemimaSheet(
  order: TemimaSheetOrder,
  dateFrom: string,
  dateTo: string,
  cutoffs: TemimaCutoff[],
  edits: TemimaSheetEdit[],
) {
  if (!dateFrom || !dateTo) return false;
  if (dateFrom === dateTo) {
    const kind = editKind(order.id, dateFrom, edits);
    if (kind === "include") return true;
    if (kind === "exclude") return false;
  } else if (includedInRange(order.id, dateFrom, dateTo, edits)) {
    return true;
  }
  if (order.shippingCompany && order.shippingCompany !== "sayed_temima") return false;
  const saved = naturalDayVisible(isoOf(order.confirmedAt), order.id, dateFrom, dateTo, cutoffs, edits, false);
  const handed = naturalDayVisible(isoOf(order.handedToCarrierAt), order.id, dateFrom, dateTo, cutoffs, edits, false);
  return saved || handed;
}

/** An included order leaves the second sheet. An excluded late order stays there. */
export function onEditedSecondTemimaSheet(
  order: TemimaSheetOrder,
  dateFrom: string,
  dateTo: string,
  cutoffs: TemimaCutoff[],
  edits: TemimaSheetEdit[],
) {
  if (!dateFrom || !dateTo) return false;
  if (dateFrom === dateTo && editKind(order.id, dateFrom, edits) === "include") return false;
  if (dateFrom !== dateTo && includedInRange(order.id, dateFrom, dateTo, edits)) return false;
  if (order.shippingCompany && order.shippingCompany !== "sayed_temima") return false;
  return onSecondTemimaSheet(order.confirmedAt, dateFrom, dateTo, cutoffs);
}
