import type { WallDateTime } from "../protocol/dateTime.ts";
import type { DateTime } from "../protocol/schema.generated.ts";

export type { DateTime } from "../protocol/schema.generated.ts";

const DAY_MS = 86_400_000;
const UNKNOWN_ZONE_FALLBACK = "UTC";

const zoneFormats = new Map<string, Intl.DateTimeFormat>();
const wallInstants = new WeakMap<WallDateTime, number>();

function createZoneFormat(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    calendar: "iso8601",
    numberingSystem: "latn",
    hourCycle: "h23",
    era: "short",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
}

/** The server's tz database can know a zone that this browser does not. */
function zoneFormat(timeZone: string): Intl.DateTimeFormat {
  const known = zoneFormats.get(timeZone);
  if (known !== undefined) {
    return known;
  }
  let format: Intl.DateTimeFormat;
  try {
    format = createZoneFormat(timeZone);
  } catch {
    format = createZoneFormat(UNKNOWN_ZONE_FALLBACK);
  }
  zoneFormats.set(timeZone, format);
  return format;
}

export function isKnownTimeZone(timeZone: string): boolean {
  try {
    createZoneFormat(timeZone);
    return true;
  } catch {
    return false;
  }
}

function offsetMs(instant: number, timeZone: string): number {
  const parts = new Map(
    zoneFormat(timeZone)
      .formatToParts(instant)
      .map((part) => [part.type, Number(part.value)]),
  );
  const field = (type: Intl.DateTimeFormatPartTypes): number =>
    parts.get(type) ?? 0;
  const shown = Date.UTC(
    field("year"),
    field("month") - 1,
    field("day"),
    field("hour"),
    field("minute"),
    field("second"),
  );
  return shown - Math.floor(instant / 1_000) * 1_000;
}

/**
 * RFC 5545, as the server resolves it: a time skipped by a forward transition
 * takes the offset from before it, and a repeated time is its first occurrence.
 */
function resolveWall(wall: WallDateTime): number {
  const localAsUtc = Date.parse(`${wall.local}Z`);
  if (Number.isNaN(localAsUtc)) {
    throw new Error(`Invalid wall local ${wall.local}`);
  }
  const before = offsetMs(localAsUtc - DAY_MS, wall.timeZone);
  const after = offsetMs(localAsUtc + DAY_MS, wall.timeZone);
  const withBefore = localAsUtc - before;
  const withAfter = localAsUtc - after;
  if (offsetMs(withBefore, wall.timeZone) === before) {
    return withBefore;
  }
  return offsetMs(withAfter, wall.timeZone) === after ? withAfter : withBefore;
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
