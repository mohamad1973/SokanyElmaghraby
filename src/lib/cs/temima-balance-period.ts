function ymdParts(ymd: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function isTemimaBalanceYmd(value?: string): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

export function addTemimaBalanceDays(ymd: string, days: number) {
  const parts = ymdParts(ymd);
  if (!parts) return ymd;
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, "0")}-${String(utc.getUTCDate()).padStart(2, "0")}`;
}

function weekdayIndex(ymd: string) {
  const parts = ymdParts(ymd);
  if (!parts) return 0;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

function sundayOnOrBefore(ymd: string) {
  return addTemimaBalanceDays(ymd, -weekdayIndex(ymd));
}

function monthStartYmd(ymd: string) {
  return `${ymd.slice(0, 7)}-01`;
}

function monthEndYmd(ymd: string) {
  const parts = ymdParts(ymd);
  if (!parts) return ymd;
  const last = new Date(Date.UTC(parts.year, parts.month, 0));
  return `${last.getUTCFullYear()}-${String(last.getUTCMonth() + 1).padStart(2, "0")}-${String(last.getUTCDate()).padStart(2, "0")}`;
}

/** Sunday–Saturday period clipped to the calendar month that contains `seedYmd`. */
export function resolveTemimaBalancePeriodBounds(seedYmd: string) {
  if (!isTemimaBalanceYmd(seedYmd)) return { sunday: seedYmd, saturday: seedYmd };
  const sunday = sundayOnOrBefore(seedYmd);
  const monthStart = monthStartYmd(seedYmd);
  const monthEnd = monthEndYmd(seedYmd);
  const start = sunday < monthStart ? monthStart : sunday;
  const weekSaturday = addTemimaBalanceDays(sunday, 6);
  const end = weekSaturday > monthEnd ? monthEnd : weekSaturday;
  return { sunday: start, saturday: end };
}

export function temimaBalancePeriodStart(seedYmd: string) {
  return resolveTemimaBalancePeriodBounds(seedYmd).sunday;
}

/** First clipped period of a calendar month always starts on day 01. */
export function isTemimaBalanceMonthOpeningPeriod(startYmd: string) {
  return isTemimaBalanceYmd(startYmd) && startYmd.endsWith("-01");
}

export function nextTemimaBalancePeriodBounds(endYmd: string) {
  return resolveTemimaBalancePeriodBounds(addTemimaBalanceDays(endYmd, 1));
}
