import { z } from "zod";

export const wireFixedSchema = z.strictObject({
  instant: z.string(),
  timeZone: z.string(),
});

export const wireWallSchema = z.strictObject({
  local: z.string(),
  timeZone: z.string(),
});

export const wireDateTimeSchema = z.union([
  z.strictObject({ fixed: wireFixedSchema }),
  z.strictObject({ wall: wireWallSchema }),
]);

export type WireDateTime = z.infer<typeof wireDateTimeSchema>;

export function sameDateTime(left: WireDateTime, right: WireDateTime): boolean {
  if ("fixed" in left && "fixed" in right) {
    return (
      left.fixed.instant === right.fixed.instant &&
      left.fixed.timeZone === right.fixed.timeZone
    );
  }
  if ("wall" in left && "wall" in right) {
    return (
      left.wall.local === right.wall.local &&
      left.wall.timeZone === right.wall.timeZone
    );
  }
  return false;
}

export function dateTimeSortKey(value: WireDateTime): string {
  if ("fixed" in value) return `fixed:${value.fixed.instant}`;
  return `wall:${value.wall.local}`;
}

export type LocalParts = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
};

export function resolveInstantMs(value: WireDateTime): number | null {
  if ("fixed" in value) {
    const ms = Date.parse(value.fixed.instant);
    return Number.isFinite(ms) ? ms : null;
  }
  return resolveWallMs(value.wall.local, value.wall.timeZone);
}

export function compareInstantMs(left: number, right: number): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function cycleContainsInstant(
  interval: {
    readonly startTime: WireDateTime;
    readonly endTime: WireDateTime;
  },
  instantMs: number,
): boolean {
  const start = resolveInstantMs(interval.startTime);
  const end = resolveInstantMs(interval.endTime);
  if (start === null || end === null) return false;
  return start <= instantMs && instantMs < end;
}

export function localPartsInZone(
  instantMs: number,
  timeZone: string,
): LocalParts | null {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    const bags = formatter.formatToParts(new Date(instantMs));
    const year = partNumber(bags, "year");
    const month = partNumber(bags, "month");
    const day = partNumber(bags, "day");
    const hour = partNumber(bags, "hour");
    const minute = partNumber(bags, "minute");
    const second = partNumber(bags, "second");
    if (
      year === null ||
      month === null ||
      day === null ||
      hour === null ||
      minute === null ||
      second === null
    )
      return null;
    return { year, month, day, hour, minute, second };
  } catch {
    return null;
  }
}

export function sameLocalDay(
  instantMs: number,
  timeZone: string,
  otherMs: number,
): boolean {
  const left = localPartsInZone(instantMs, timeZone);
  const right = localPartsInZone(otherMs, timeZone);
  if (left === null || right === null) return false;
  return (
    left.year === right.year &&
    left.month === right.month &&
    left.day === right.day
  );
}

export function parseLocalParts(local: string): LocalParts | null {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?$/.exec(local);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    !Number.isInteger(second)
  )
    return null;
  return { year, month, day, hour, minute, second };
}

function resolveWallMs(local: string, timeZone: string): number | null {
  const wanted = parseLocalParts(local);
  if (wanted === null) return null;
  if (localPartsInZone(0, timeZone) === null) return null;
  let utc = Date.UTC(
    wanted.year,
    wanted.month - 1,
    wanted.day,
    wanted.hour,
    wanted.minute,
    wanted.second,
  );
  for (let round = 0; round < 4; round += 1) {
    const shown = localPartsInZone(utc, timeZone);
    if (shown === null) return null;
    const delta = partsAsUtcMs(wanted) - partsAsUtcMs(shown);
    if (delta === 0) {
      const earlier = utc - 60 * 60 * 1000;
      const earlierShown = localPartsInZone(earlier, timeZone);
      if (earlierShown !== null && sameParts(earlierShown, wanted))
        return earlier;
      return utc;
    }
    utc += delta;
  }
  const landed = localPartsInZone(utc, timeZone);
  if (landed !== null && sameParts(landed, wanted)) return utc;
  return utc;
}

function partsAsUtcMs(parts: LocalParts): number {
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
}

function sameParts(left: LocalParts, right: LocalParts): boolean {
  return (
    left.year === right.year &&
    left.month === right.month &&
    left.day === right.day &&
    left.hour === right.hour &&
    left.minute === right.minute &&
    left.second === right.second
  );
}

function partNumber(
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): number | null {
  const part = parts.find((item) => item.type === type);
  if (part === undefined) return null;
  const value = Number(part.value);
  return Number.isFinite(value) ? value : null;
}
