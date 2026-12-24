import {
  addLocalMinutesMs,
  dateTimeFromInstant,
  localPartsInZone,
  resolveInstantMs,
} from "../domain/datetime.ts";
import type { CycleInterval } from "../domain/tracks.ts";

const MONTHS: readonly string[] = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const MONTH_INDEX = new Map(
  MONTHS.map((name, index) => [name.toLowerCase(), index + 1]),
);

export function formatCycleEndpoint(
  instantMs: number,
  timeZone: string,
): string {
  const parts = localPartsInZone(instantMs, timeZone);
  if (parts === null) return "";
  const month = MONTHS[parts.month - 1];
  if (month === undefined) return "";
  return `${String(parts.day)} ${month} ${String(parts.year)} · ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

export function formatCycleEndEndpoint(
  endMs: number,
  timeZone: string,
): string {
  const parts = localPartsInZone(endMs, timeZone);
  if (parts === null) return "";
  if (parts.hour === 0 && parts.minute === 0 && parts.second === 0) {
    const previous = addLocalMinutesMs({
      instantMs: endMs,
      minutes: -1,
      timeZone,
    });
    if (previous !== null) return formatCycleEndpoint(previous, timeZone);
  }
  return formatCycleEndpoint(endMs, timeZone);
}

export function parseCycleEndpoint(
  text: string,
  timeZone: string,
): number | null {
  const match =
    /^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s*[·.•]?\s*(\d{1,2}):(\d{2})$/.exec(
      text.trim(),
    );
  if (match === null) return null;
  const day = Number(match[1]);
  const monthName = match[2];
  const year = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (monthName === undefined) return null;
  const month = MONTH_INDEX.get(monthName.toLowerCase());
  if (
    month === undefined ||
    !Number.isInteger(day) ||
    !Number.isInteger(year) ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute)
  ) {
    return null;
  }
  if (hour > 23 || minute > 59 || day < 1 || day > 31) return null;
  const civil = new Date(Date.UTC(year, month - 1, day));
  if (
    civil.getUTCFullYear() !== year ||
    civil.getUTCMonth() !== month - 1 ||
    civil.getUTCDate() !== day
  ) {
    return null;
  }
  return resolveInstantMs({
    wall: {
      local: `${pad4(year)}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:00`,
      timeZone,
    },
  });
}

export function parseCycleEndEndpoint(
  text: string,
  timeZone: string,
): number | null {
  const parsed = parseCycleEndpoint(text, timeZone);
  if (parsed === null) return null;
  const parts = localPartsInZone(parsed, timeZone);
  if (parts === null) return null;
  if (parts.hour === 23 && parts.minute === 59) {
    return addLocalMinutesMs({
      instantMs: parsed,
      minutes: 1,
      timeZone,
    });
  }
  return parsed;
}

export function intervalFromEndpointText(input: {
  readonly startText: string;
  readonly endText: string;
  readonly timeZone: string;
}): CycleInterval | null {
  const startMs = parseCycleEndpoint(input.startText, input.timeZone);
  const endMs = parseCycleEndEndpoint(input.endText, input.timeZone);
  if (startMs === null || endMs === null) return null;
  if (!(startMs < endMs)) return null;
  const startTime = dateTimeFromInstant(startMs, input.timeZone);
  const endTime = dateTimeFromInstant(endMs, input.timeZone);
  if (startTime === null || endTime === null) return null;
  return { startTime, endTime };
}

export function intervalFromInstants(input: {
  readonly startMs: number;
  readonly endMs: number;
  readonly timeZone: string;
}): CycleInterval | null {
  if (!(input.startMs < input.endMs)) return null;
  const startTime = dateTimeFromInstant(input.startMs, input.timeZone);
  const endTime = dateTimeFromInstant(input.endMs, input.timeZone);
  if (startTime === null || endTime === null) return null;
  return { startTime, endTime };
}

export function intervalKeepingStoredEndpoints(input: {
  readonly startText: string;
  readonly endText: string;
  readonly timeZone: string;
  readonly current: CycleInterval;
}): CycleInterval | null {
  const drafts = endpointDraftsFromInterval(input.current, input.timeZone);
  if (drafts === null) {
    return intervalFromEndpointText({
      startText: input.startText,
      endText: input.endText,
      timeZone: input.timeZone,
    });
  }
  const storedStart = resolveInstantMs(input.current.startTime);
  const storedEnd = resolveInstantMs(input.current.endTime);
  const startMs =
    input.startText === drafts.start && storedStart !== null
      ? storedStart
      : parseCycleEndpoint(input.startText, input.timeZone);
  const endMs =
    input.endText === drafts.end && storedEnd !== null
      ? storedEnd
      : parseCycleEndEndpoint(input.endText, input.timeZone);
  if (startMs === null || endMs === null) return null;
  return intervalFromInstants({
    startMs,
    endMs,
    timeZone: input.timeZone,
  });
}

export function exclusiveEndFromStartStyleInstant(
  instantMs: number,
  timeZone: string,
): number | null {
  const parts = localPartsInZone(instantMs, timeZone);
  if (parts === null) return null;
  if (parts.hour === 23 && parts.minute === 59) {
    return addLocalMinutesMs({
      instantMs,
      minutes: 1,
      timeZone,
    });
  }
  return instantMs;
}

export type WallInstantChoice = {
  readonly instantMs: number;
  readonly label: string;
};

export function wallInstantsForEndpoint(
  text: string,
  timeZone: string,
): readonly WallInstantChoice[] {
  const parsed = parseCycleEndpoint(text, timeZone);
  if (parsed === null) return [];
  const parts = localPartsInZone(parsed, timeZone);
  if (parts === null) return [];
  const found: { readonly instantMs: number; readonly offsetLabel: string }[] =
    [];
  const seen = new Set<number>();
  for (let deltaMinutes = -180; deltaMinutes <= 180; deltaMinutes += 30) {
    const candidate = parsed + deltaMinutes * 60 * 1000;
    const local = localPartsInZone(candidate, timeZone);
    if (local === null) continue;
    if (
      local.year !== parts.year ||
      local.month !== parts.month ||
      local.day !== parts.day ||
      local.hour !== parts.hour ||
      local.minute !== parts.minute
    ) {
      continue;
    }
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    const offsetMin = Math.round(
      (Date.UTC(
        local.year,
        local.month - 1,
        local.day,
        local.hour,
        local.minute,
        0,
      ) -
        candidate) /
        60000,
    );
    const sign = offsetMin >= 0 ? "+" : "-";
    const abs = Math.abs(offsetMin);
    const hours = Math.floor(abs / 60);
    const minutes = abs % 60;
    found.push({
      instantMs: candidate,
      offsetLabel: `UTC${sign}${String(hours)}${minutes === 0 ? "" : `:${pad2(minutes)}`}`,
    });
  }
  found.sort((left, right) => left.instantMs - right.instantMs);
  return found.map((choice, index) => ({
    instantMs: choice.instantMs,
    label: `${choice.offsetLabel} ${index === 0 ? "1st" : "2nd"}`,
  }));
}

export function endpointDraftsFromInterval(
  interval: CycleInterval,
  timeZone: string,
): { readonly start: string; readonly end: string } | null {
  const startMs = resolveInstantMs(interval.startTime);
  const endMs = resolveInstantMs(interval.endTime);
  if (startMs === null || endMs === null) return null;
  return {
    start: formatCycleEndpoint(startMs, timeZone),
    end: formatCycleEndEndpoint(endMs, timeZone),
  };
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function pad4(value: number): string {
  if (value < 10) return `000${value}`;
  if (value < 100) return `00${value}`;
  if (value < 1000) return `0${value}`;
  return String(value);
}
