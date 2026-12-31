import { BRAND } from "@/lib/config";

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/;

/** Offset of the operating timezone from UTC at a given instant, in milliseconds. */
const offsetAt = (instant: number): number => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: BRAND.timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(instant)
      .map((part) => [part.type, Number(part.value)]),
  );
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return wall - Math.floor(instant / 1000) * 1000;
};

/**
 * Dispatch systems send wall-clock times without an offset. `new Date` would read
 * those in the server's zone (UTC on most hosts) and shift every pickup by hours.
 * A bare date is noon local, so that it cannot slide to the previous day.
 */
export function parseDispatchDate(value: string): Date {
  const match = value.trim().match(LOCAL);
  if (!match) return new Date(value);
  const [, year, month, day, hour, minute, second] = match;
  const wall = Date.UTC(+year, +month - 1, +day, hour ? +hour : 12, +(minute ?? 0), +(second ?? 0));
  // Second pass settles instants near a daylight-saving transition.
  const first = wall - offsetAt(wall);
  return new Date(wall - offsetAt(first));
}

export const hasClockTime = (value: string): boolean => /\d{1,2}:\d{2}|\d\s*[ap]m\b/i.test(value);

/**
 * A due date is a calendar day. Dispatch sends it as a bare date or as midnight UTC, and
 * midnight UTC read in Las Vegas is the day before.
 */
export const formatDueDay = (value: string): string => {
  const date = parseDispatchDate(value);
  const calendarDay = date.getTime() % 86_400_000 === 0;
  return calendarDay
    ? date.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })
    : formatDay(date);
};

/** "Dec 29, 2026" in the operating timezone; the host's zone is usually UTC and a day ahead by evening. */
export const formatDay = (date: Date): string =>
  date.toLocaleDateString("en-US", { timeZone: BRAND.timezone, month: "short", day: "numeric", year: "numeric" });

export const formatDateTime = (date: Date): string =>
  date.toLocaleString("en-US", {
    timeZone: BRAND.timezone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });

/** YYYY-MM-DD of the operating day, for keys and spreadsheet cells. */
export const localDateKey = (date: Date): string => date.toLocaleDateString("en-CA", { timeZone: BRAND.timezone });

const format = (value: Date | string | null | undefined, options: Intl.DateTimeFormatOptions): string => {
  if (!value) return "Not recorded";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-US", { timeZone: BRAND.timezone, ...options }).format(date);
};

export const formatShortDateTime = (value: Date | string | null | undefined): string =>
  format(value, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export const formatFullDateTime = (value: Date | string | null | undefined): string =>
  format(value, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
