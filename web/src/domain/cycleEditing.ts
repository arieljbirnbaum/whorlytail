import { match } from "ts-pattern";
import {
  applyDuration,
  type DurationAmount,
  type DurationAnchor,
} from "./duration.ts";
import type { TrackId } from "./ids.ts";
import type { PlacedCycle, PlanTables } from "./planTables.ts";
import {
  DAY_MS,
  NEW_TRACK_SCALE,
  scaleOfDuration,
  type TrackScale,
} from "./scale.ts";
import { type DateTime, instantMs } from "./time.ts";
import type { BacklogStep, CycleInterval } from "./types.ts";
import {
  dateText,
  dateTimeAt,
  dateTimeOf,
  dateZone,
  HOUR_MS,
  MINUTE_MS,
  periodStart,
  scaleLength,
  wallClockAt,
  wallClockOf,
} from "./wallClock.ts";
import { scaledTracks } from "./workspace.ts";

export type IntervalField = "start" | "end" | "duration";

export type IntervalEdit =
  | { readonly field: "start"; readonly value: DateTime }
  | { readonly field: "end"; readonly value: DateTime }
  | {
      readonly field: "duration";
      readonly amount: DurationAmount;
      readonly anchor: DurationAnchor;
    };

export type PropagatedInterval = {
  readonly interval: CycleInterval;
  readonly moved: IntervalField;
};

export function durationMs(interval: CycleInterval): number {
  return instantMs(interval.endTime) - instantMs(interval.startTime);
}

function shifted(value: DateTime, byMs: number): DateTime {
  return dateTimeAt(instantMs(value) + byMs, dateZone(value));
}

export function propagateInterval(
  interval: CycleInterval,
  edit: IntervalEdit,
): PropagatedInterval {
  return match(edit)
    .returnType<PropagatedInterval>()
    .with({ field: "start" }, ({ value }) => ({
      interval: {
        startTime: value,
        endTime: shifted(
          interval.endTime,
          instantMs(value) - instantMs(interval.startTime),
        ),
      },
      moved: "end",
    }))
    .with({ field: "end" }, ({ value }) => ({
      interval: { startTime: interval.startTime, endTime: value },
      moved: "duration",
    }))
    .with({ field: "duration" }, (change) => ({
      interval: applyDuration(interval, change.amount, change.anchor),
      moved: change.anchor === "start" ? "end" : "start",
    }))
    .exhaustive();
}

function unitText(count: number, unit: string): string {
  return `${String(count)} ${unit}${count === 1 ? "" : "s"}`;
}

export function durationText(lengthMs: number): string {
  const totalMinutes = Math.round(lengthMs / MINUTE_MS);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  const parts = [
    days > 0 ? unitText(days, "day") : null,
    hours > 0 ? `${String(hours)}h` : null,
    minutes > 0 ? `${String(minutes)}m` : null,
  ].filter((part) => part !== null);
  return parts.length === 0 ? "0m" : parts.join(" ");
}

const DURATION_UNITS: ReadonlyMap<string, number> = new Map([
  ["w", 7 * DAY_MS],
  ["wk", 7 * DAY_MS],
  ["week", 7 * DAY_MS],
  ["weeks", 7 * DAY_MS],
  ["d", DAY_MS],
  ["day", DAY_MS],
  ["days", DAY_MS],
  ["h", HOUR_MS],
  ["hr", HOUR_MS],
  ["hrs", HOUR_MS],
  ["hour", HOUR_MS],
  ["hours", HOUR_MS],
  ["m", MINUTE_MS],
  ["min", MINUTE_MS],
  ["mins", MINUTE_MS],
  ["minute", MINUTE_MS],
  ["minutes", MINUTE_MS],
]);

export function parseDuration(text: string): number | null {
  const normalized = text.trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(normalized)) {
    const days = Number(normalized) * DAY_MS;
    return days > 0 ? days : null;
  }
  const pattern = /(\d+(?:\.\d+)?)\s*([a-z]+)/g;
  let total = 0;
  let consumed = "";
  for (const found of normalized.matchAll(pattern)) {
    const unit = DURATION_UNITS.get(found[2] ?? "");
    if (unit === undefined) {
      return null;
    }
    total += Number(found[1]) * unit;
    consumed += found[0];
  }
  const leftover =
    normalized.replace(/\s+/g, "").length - consumed.replace(/\s+/g, "").length;
  return leftover === 0 && total > 0 ? Math.round(total) : null;
}

export function cyclesOn(tables: PlanTables, track: TrackId): PlacedCycle[] {
  return Object.values(tables.cycles)
    .filter((cycle) => cycle.track === track)
    .toSorted(
      (left, right) =>
        instantMs(left.interval.startTime) -
        instantMs(right.interval.startTime),
    );
}

function overlaps(left: CycleInterval, right: CycleInterval): boolean {
  return (
    instantMs(left.startTime) < instantMs(right.endTime) &&
    instantMs(right.startTime) < instantMs(left.endTime)
  );
}

export function freeInterval(
  tables: PlanTables,
  track: TrackId,
  scale: TrackScale,
  aroundMs: number,
  timeZone: string,
): CycleInterval {
  const taken = cyclesOn(tables, track).map(({ interval }) => interval);
  const period = periodStart(wallClockAt(aroundMs, timeZone), scale);
  let start = dateTimeOf(period, timeZone, null);
  let end = dateTimeOf(period.add(scaleLength(scale)), timeZone, null);
  for (;;) {
    const candidate = { startTime: start, endTime: end };
    const blocker = taken.find((interval) => overlaps(candidate, interval));
    if (blocker === undefined) {
      return candidate;
    }
    start = dateTimeAt(instantMs(blocker.endTime), timeZone);
    end = dateTimeOf(
      wallClockOf(start).add(scaleLength(scale)),
      timeZone,
      null,
    );
  }
}

export function scaleUnit(scale: TrackScale): string {
  return match(scale)
    .with("day", () => "Day")
    .with("week", () => "Week")
    .with("month", () => "Month")
    .with("quarter", () => "Quarter")
    .with("year", () => "Year")
    .exhaustive();
}

export type NamedTrack = {
  readonly track: TrackId;
  readonly scale: TrackScale;
  readonly index: number;
  readonly name: string;
};

export function namedTracks(tables: PlanTables): readonly NamedTrack[] {
  const tracks = scaledTracks(tables);
  const seen = new Map<TrackScale, number>();
  return tracks.map((track) => {
    const ordinal = (seen.get(track.scale) ?? 0) + 1;
    seen.set(track.scale, ordinal);
    const isShared =
      tracks.filter((other) => other.scale === track.scale).length > 1;
    const unit = scaleUnit(track.scale);
    return {
      ...track,
      name: isShared ? `${unit} ${String(ordinal)}` : unit,
    };
  });
}

export function trackOf(tables: PlanTables, track: TrackId): NamedTrack | null {
  return namedTracks(tables).find((entry) => entry.track === track) ?? null;
}

export function cycleScale(tables: PlanTables, cycle: PlacedCycle): TrackScale {
  return (
    trackOf(tables, cycle.track)?.scale ??
    scaleOfDuration(
      instantMs(cycle.interval.endTime) - instantMs(cycle.interval.startTime),
    )
  );
}

export function dueScale(
  tables: PlanTables,
  cycle: PlacedCycle | undefined,
): TrackScale {
  return cycle === undefined ? "day" : cycleScale(tables, cycle);
}

/** A new track takes the scale of the last one. */
export function nextTrackScale(tables: PlanTables): TrackScale {
  return scaledTracks(tables).at(-1)?.scale ?? NEW_TRACK_SCALE;
}

export function rangeText(interval: CycleInterval): string {
  const start = wallClockOf(interval.startTime);
  const end = wallClockOf(interval.endTime);
  const format: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  return `${dateText(start, format)} – ${dateText(end, format)}`;
}

export function cycleLabel(tables: PlanTables, cycle: PlacedCycle): string {
  const track = trackOf(tables, cycle.track);
  const range = rangeText(cycle.interval);
  return track === null ? range : `${track.name} · ${range}`;
}

export function removeTrackSteps(
  tables: PlanTables,
  track: TrackId,
): readonly BacklogStep[] {
  return [
    ...cyclesOn(tables, track).map(
      ({ cycle }): BacklogStep => ({ command: "removeCycle", cycle }),
    ),
    { command: "removeTrack", track },
  ];
}

export function counted(count: number, noun: string): string {
  return unitText(count, noun);
}

export function keepingScales(
  tables: PlanTables,
  tracks: readonly TrackId[],
  steps: readonly BacklogStep[],
): readonly BacklogStep[] {
  const pinned = namedTracks(tables)
    .filter(
      ({ track }) =>
        tracks.includes(track) && tables.trackScales[track] === undefined,
    )
    .map(
      ({ track, scale }): BacklogStep => ({
        command: "setTrackScale",
        track,
        scale,
      }),
    );
  return [...pinned, ...steps];
}
