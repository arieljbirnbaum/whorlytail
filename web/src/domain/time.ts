import { Temporal } from "temporal-polyfill";
import type { DateTime } from "../protocol/schema.generated.ts";

export type { DateTime } from "../protocol/schema.generated.ts";

/** The server's tz database can know a zone that this browser does not. */
const UNKNOWN_ZONE_FALLBACK = "UTC";

type WallDateTime = Extract<DateTime, { readonly wall: unknown }>["wall"];

const wallInstants = new WeakMap<WallDateTime, number>();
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

function resolveZone(timeZone: string): string {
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

/** "compatible" is the RFC 5545 rule that the server resolves by. */
function resolveWall({ local, timeZone }: WallDateTime): number {
  return Temporal.PlainDateTime.from(local).toZonedDateTime(
    resolveZone(timeZone),
    { disambiguation: "compatible" },
  ).epochMilliseconds;
}

export function fixedDateTime(instantMs: number, timeZone: string): DateTime {
  return {
    fixed: {
      instant: new Date(instantMs).toISOString(),
      timeZone,
    },
  };
}

/** Called for every card on every frame, so wall times resolve only once. */
export function instantMs(value: DateTime): number {
  if ("fixed" in value) {
    const parsed = Date.parse(value.fixed.instant);
    if (Number.isNaN(parsed)) {
      throw new Error(`Invalid fixed instant ${value.fixed.instant}`);
    }
    return parsed;
  }
  const known = wallInstants.get(value.wall);
  if (known !== undefined) {
    return known;
  }
  const resolved = resolveWall(value.wall);
  wallInstants.set(value.wall, resolved);
  return resolved;
}
