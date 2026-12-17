// Report date ranges and wording. Pure, shared by the Reports page, the CSV
// download and tests.

import { addDays, localMoment, zonedToInstant } from "../schedule/resolve";

export type RangeKey = "7d" | "30d" | "month" | "lastmonth" | "custom";

export const RANGE_LABELS: Record<RangeKey, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  lastmonth: "Last month",
  custom: "Pick dates",
};

export interface ReportRange {
  key: RangeKey;
  /** Local dates, inclusive. */
  fromDate: string;
  toDate: string;
  /** Instants for the query: [from, to). */
  from: Date;
  to: Date;
  label: string;
}

const isDate = (v: string | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export function formatDay(date: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
}

/** Reads ?range=&from=&to= into a date range in the organization's time zone. */
export function resolveRange(params: { range?: string; from?: string; to?: string }, timeZone: string, now = new Date()): ReportRange {
  const today = localMoment(now, timeZone).date;
  const key: RangeKey = (Object.keys(RANGE_LABELS) as RangeKey[]).includes(params.range as RangeKey)
    ? (params.range as RangeKey)
    : isDate(params.from) ? "custom" : "7d";
  let fromDate: string;
  let toDate = today;
  switch (key) {
    case "30d":
      fromDate = addDays(today, -29);
      break;
    case "month":
      fromDate = `${today.slice(0, 7)}-01`;
      break;
    case "lastmonth": {
      const firstThis = `${today.slice(0, 7)}-01`;
      toDate = addDays(firstThis, -1);
      fromDate = `${toDate.slice(0, 7)}-01`;
      break;
    }
    case "custom":
      fromDate = isDate(params.from) ? params.from : addDays(today, -6);
      toDate = isDate(params.to) ? params.to : today;
      if (fromDate > toDate) [fromDate, toDate] = [toDate, fromDate];
      if (toDate > today) toDate = today;
      if (fromDate > toDate) fromDate = toDate;
      // Keep a report to about a year.
      if (fromDate < addDays(toDate, -400)) fromDate = addDays(toDate, -400);
      break;
    default:
      fromDate = addDays(today, -6);
  }
  const sameYear = fromDate.slice(0, 4) === toDate.slice(0, 4);
  const label =
    fromDate === toDate
      ? formatDay(fromDate, { month: "long", day: "numeric", year: "numeric" })
      : `${formatDay(fromDate, sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" })} to ${formatDay(toDate, { month: "short", day: "numeric", year: "numeric" })}`;
  return {
    key,
    fromDate,
    toDate,
    from: zonedToInstant(`${fromDate}T00:00`, timeZone),
    to: zonedToInstant(`${addDays(toDate, 1)}T00:00`, timeZone),
    label,
  };
}

/** "3 hr 20 min", "45 min", "under a minute". */
export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return s > 0 ? "under a minute" : "none";
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h === 0) return `${m} min`;
  if (h >= 100) return `${h.toLocaleString("en-US")} hr`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

export function formatPlays(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

/** Every local date in the range, for charts with no gaps. */
export function daysIn(range: Pick<ReportRange, "fromDate" | "toDate">): string[] {
  const out: string[] = [];
  for (let d = range.fromDate; d <= range.toDate && out.length < 500; d = addDays(d, 1)) out.push(d);
  return out;
}

/** CSV cell: quotes when needed, and defuses spreadsheet formulas. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
