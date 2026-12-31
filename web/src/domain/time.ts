import { Temporal } from "temporal-polyfill";
import type { DateTime } from "../protocol/schema.generated.ts";

export type { DateTime } from "../protocol/schema.generated.ts";

/** The server's tz database can know a zone that this browser does not. */
const UNKNOWN_ZONE_FALLBACK = "UTC";

type WallDateTime = Extract<DateTime, { readonly wall: unknown }>["wall"];

const resolvedInstants = new WeakMap<DateTime, number>();
const resolvedZones = new Map<string, string>();

/** The server takes exact tz database names; `Temporal` also takes offsets and any case. */
export function isKnownTimeZone(timeZone: string): boolean {
  try {
    const { timeZoneId } =
      Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(timeZone);
    return timeZoneId === timeZone && !/^[+-]/.test(timeZone);
  } catch {
    return false;
  }
}

/** The zone name of the first date that names an unknown one. */
export function firstUnknownZone(dates: readonly DateTime[]): string | null {
  const zones = dates.map((date) =>
    "fixed" in date ? date.fixed.timeZone : date.wall.timeZone,
  );
  return zones.find((zone) => !isKnownTimeZone(zone)) ?? null;
}

export function resolveZone(timeZone: string): string {
  const resolved = resolvedZones.get(timeZone);
  if (resolved !== undefined) {
    return resolved;
  }
  const isKnown = isKnownTimeZone(timeZone);
  if (!isKnown) {
    console.warn(
      `This browser does not know the time zone ${timeZone}; its times are placed as ${UNKNOWN_ZONE_FALLBACK}`,
    );
  }
  const zone = isKnown ? timeZone : UNKNOWN_ZONE_FALLBACK;
  resolvedZones.set(timeZone, zone);
  return zone;
}

const DAY_END = "T24:00:00";

/** The server also writes the 24:00:00 that ends a day, and digits past the nanosecond. */
function plainDateTime(text: string): Temporal.PlainDateTime {
  const readable = text.replace(/(\.\d{9})\d+/, "$1");
  return readable.includes(DAY_END)
    ? Temporal.PlainDateTime.from(readable.replace(DAY_END, "T00:00:00")).add({
        days: 1,
      })
    : Temporal.PlainDateTime.from(readable);
}

/** "compatible" is the RFC 5545 rule that the server resolves by. */
function resolveWall({ local, timeZone }: WallDateTime): number {
  return plainDateTime(local).toZonedDateTime(resolveZone(timeZone), {
    disambiguation: "compatible",
  }).epochMilliseconds;
}

export function zoneOf(value: DateTime): string {
  return "fixed" in value ? value.fixed.timeZone : value.wall.timeZone;
}

export function wallDateTime(local: string, timeZone: string): DateTime {
  return { wall: { local, timeZone } };
}

export function fixedDateTime(instantMs: number, timeZone: string): DateTime {
  return {
    fixed: {
      instant: new Date(instantMs).toISOString(),
      timeZone,
    },
  };
}

function resolve(value: DateTime): number {
  if ("wall" in value) {
    return resolveWall(value.wall);
  }
  return plainDateTime(value.fixed.instant.replace(/Z$/, "")).toZonedDateTime(
    "UTC",
  ).epochMilliseconds;
}

/** Called for every card on every frame, so each date resolves only once. */
export function instantMs(value: DateTime): number {
  const known = resolvedInstants.get(value);
  if (known !== undefined) {
    return known;
  }
  const resolved = resolve(value);
  resolvedInstants.set(value, resolved);
  return resolved;
}

export function offsetLabel(offsetNanoseconds: number): string {
  if (offsetNanoseconds === 0) {
    return "UTC";
  }
  const sign = offsetNanoseconds < 0 ? "−" : "+";
  const totalMinutes = Math.abs(offsetNanoseconds) / 60e9;
  const hours = Math.trunc(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0
    ? `UTC${sign}${String(hours)}`
    : `UTC${sign}${String(hours)}:${String(minutes).padStart(2, "0")}`;
}
