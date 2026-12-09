/**
 * Date ranges for the admin dashboard. Pure so the boundaries can be tested
 * without a database. Days are UTC: the database stores timestamptz and the
 * aggregates compare against explicit instants.
 */

export const RANGE_OPTIONS = [
  { key: "today", label: "Today" },
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "90d", label: "90 days" },
  { key: "custom", label: "Custom" },
] as const;

export type RangeKey = (typeof RANGE_OPTIONS)[number]["key"];

export interface AdminRange {
  key: RangeKey;
  label: string;
  /** Inclusive first day, YYYY-MM-DD (UTC). */
  fromDate: string;
  /** Inclusive last day, YYYY-MM-DD (UTC). */
  toDate: string;
  /** Start instant for timestamptz comparisons. */
  from: Date;
  /** Exclusive end instant (start of the day after toDate). */
  to: Date;
  /** True when the requested custom range had to be clamped or replaced. */
  adjusted: boolean;
}

const MAX_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

function utcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function parseDay(value: string | undefined | null): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

export function resolveAdminRange(
  params: { range?: string; from?: string; to?: string } = {},
  now: Date = new Date(),
): AdminRange {
  const today = utcDay(now);
  const requested = params.range as RangeKey | undefined;
  const known = RANGE_OPTIONS.some((option) => option.key === requested);
  const key: RangeKey = known ? (requested as RangeKey) : "30d";

  const span = (days: number, rangeKey: RangeKey, adjusted = false): AdminRange => {
    const from = new Date(today.getTime() - (days - 1) * DAY_MS);
    return {
      key: rangeKey,
      label: RANGE_OPTIONS.find((option) => option.key === rangeKey)?.label ?? "30 days",
      fromDate: isoDay(from),
      toDate: isoDay(today),
      from,
      to: new Date(today.getTime() + DAY_MS),
      adjusted,
    };
  };

  if (key === "today") return span(1, "today");
  if (key === "7d") return span(7, "7d");
  if (key === "90d") return span(90, "90d");

  if (key === "custom") {
    const from = parseDay(params.from);
    const to = parseDay(params.to);
    if (from && to) {
      const swapped = from > to;
      let start = swapped ? to : from;
      let end = swapped ? from : to;
      let adjusted = swapped;
      if (end > today) {
        end = today;
        adjusted = true;
      }
      if (daysBetween(start, end) + 1 > MAX_DAYS) {
        start = new Date(end.getTime() - (MAX_DAYS - 1) * DAY_MS);
        adjusted = true;
      }
      return {
        key: "custom",
        label: "Custom range",
        fromDate: isoDay(start),
        toDate: isoDay(end),
        from: start,
        to: new Date(end.getTime() + DAY_MS),
        adjusted,
      };
    }
    return span(30, "30d", true);
  }

  return span(30, "30d");
}

/** Query string for a range, so links keep the filter. */
export function rangeQuery(range: AdminRange): string {
  if (range.key !== "custom") return `range=${range.key}`;
  return `range=custom&from=${range.fromDate}&to=${range.toDate}`;
}
