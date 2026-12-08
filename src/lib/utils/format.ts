import { DEFAULT_TIMEZONE } from "@/lib/constants";

const LOCALE = "en-GB";

/**
 * Timezone stored on an event, or the Oblee default when it is missing or not a
 * zone the runtime knows. Formatting with an unknown zone throws, so every
 * stored value is checked once, where rows become domain objects.
 */
export function normaliseTimezone(timezone: string | null | undefined): string {
  if (!timezone) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat(LOCALE, { timeZone: timezone }).format(0);
    return timezone;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function money(value: number): string {
  return `₦${Number(value).toLocaleString("en-US")}`;
}

export function formatDateParts(
  iso: string,
  timezone: string = DEFAULT_TIMEZONE,
): { weekday: string; day: string; month: string } {
  const date = new Date(iso);
  const weekday = new Intl.DateTimeFormat(LOCALE, { weekday: "short", timeZone: timezone }).format(date);
  const day = new Intl.DateTimeFormat(LOCALE, { day: "numeric", timeZone: timezone }).format(date);
  const month = new Intl.DateTimeFormat(LOCALE, { month: "short", timeZone: timezone }).format(date);
  return { weekday: weekday.toUpperCase(), day, month: month.toUpperCase() };
}

export function formatEventDate(iso: string, timezone: string = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat(LOCALE, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: timezone,
  }).format(new Date(iso));
}

/** Long calendar date, e.g. "7 January 2027". */
export function formatLongDate(iso: string, timezone: string = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat(LOCALE, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: timezone,
  }).format(new Date(iso));
}

export function formatEventDateShort(iso: string, timezone: string = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat(LOCALE, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: timezone,
  }).format(new Date(iso));
}

export function formatTime(iso: string, timezone: string = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat(LOCALE, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: timezone,
  })
    .format(new Date(iso))
    .replace(/\s/g, " ");
}

/** Calendar date (YYYY-MM-DD) of an instant in the event timezone. */
export function dateKey(iso: string, timezone: string = DEFAULT_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: timezone,
  }).format(new Date(iso));
  return parts;
}

export function todayKey(timezone: string = DEFAULT_TIMEZONE, now: Date = new Date()): string {
  return dateKey(now.toISOString(), timezone);
}

export function weekdayIndex(iso: string, timezone: string = DEFAULT_TIMEZONE): number {
  const label = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: timezone }).format(new Date(iso));
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(label);
}

export function isToday(iso: string, timezone: string = DEFAULT_TIMEZONE, now: Date = new Date()): boolean {
  return dateKey(iso, timezone) === todayKey(timezone, now);
}

/** Prototype weekend rule: Friday, Saturday and Sunday. */
export function isWeekend(iso: string, timezone: string = DEFAULT_TIMEZONE): boolean {
  return [5, 6, 0].includes(weekdayIndex(iso, timezone));
}

export function carouselDateLabel(
  iso: string,
  timezone: string = DEFAULT_TIMEZONE,
  now: Date = new Date(),
): string {
  if (isToday(iso, timezone, now)) return "Tonight";
  return new Intl.DateTimeFormat(LOCALE, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: timezone,
  }).format(new Date(iso));
}

export function relativeDay(iso: string, timezone: string = DEFAULT_TIMEZONE, now: Date = new Date()): number {
  const target = new Date(`${dateKey(iso, timezone)}T00:00:00Z`).getTime();
  const base = new Date(`${dateKey(now.toISOString(), timezone)}T00:00:00Z`).getTime();
  return Math.round((target - base) / 86_400_000);
}

/**
 * Offset of a zone at a given instant, in milliseconds. Intl formats the
 * instant in the target zone; comparing that wall clock with the same fields
 * interpreted as UTC gives the zone's offset without relying on a fixed list.
 */
function timezoneOffsetMs(instant: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);

  const hour = value("hour") === 24 ? 0 : value("hour");
  const wallClockAsUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    hour,
    value("minute"),
    value("second"),
  );
  return wallClockAsUtc - instant.getTime();
}

/** Builds the event start instant from a calendar date, wall-clock time and timezone. */
export function toInstant(date: string, time: string, timezone: string = DEFAULT_TIMEZONE): string {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  const wallClockAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0);

  // First use the offset at the naive guess, then re-evaluate at the resolved
  // instant so zones with daylight-saving transitions settle on the right side.
  let instant = wallClockAsUtc - timezoneOffsetMs(new Date(wallClockAsUtc), timezone);
  const correctedOffset = timezoneOffsetMs(new Date(instant), timezone);
  instant = wallClockAsUtc - correctedOffset;
  return new Date(instant).toISOString();
}

export function fromInstant(iso: string, timezone: string = DEFAULT_TIMEZONE): { date: string; time: string } {
  const date = dateKey(iso, timezone);
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: timezone,
  }).format(new Date(iso));
  return { date, time };
}

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "").replace(/^0+/, "");
}

export function contactLink(contact: { kind: string; countryCode: string; value: string }): string {
  const value = contact.value.trim();
  if (contact.kind === "email") return `mailto:${value}`;
  if (contact.kind === "call") return `tel:${contact.countryCode}${digitsOnly(value)}`;
  return `https://wa.me/${contact.countryCode.replace("+", "")}${digitsOnly(value)}`;
}

export function contactText(contact: { kind: string; countryCode: string; value: string }): string {
  if (contact.kind === "email") return contact.value.trim();
  return `${contact.countryCode} ${digitsOnly(contact.value)}`;
}

export function directionsUrl(venue: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(venue)}`;
}

export function mapEmbedUrl(venue: string): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(venue)}&output=embed`;
}

export function initials(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

export function formatNotificationTime(iso: string, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  const options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  };

  if (timeZone) {
    try {
      return new Intl.DateTimeFormat("en-NG", { ...options, timeZone }).format(date);
    } catch {
      // Fall through to the runtime's own zone for an invalid stored value.
    }
  }
  return new Intl.DateTimeFormat("en-NG", options).format(date);
}
