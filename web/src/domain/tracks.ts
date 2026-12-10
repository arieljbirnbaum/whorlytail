import { z } from "zod";
import {
  dateTimeSortKey,
  sameDateTime,
  wireDateTimeSchema,
} from "./datetime.ts";

export const cycleIntervalSchema = z.strictObject({
  startTime: wireDateTimeSchema,
  endTime: wireDateTimeSchema,
});

export type CycleInterval = z.infer<typeof cycleIntervalSchema>;

export const wireCycleRowSchema = z.strictObject({
  cycle: z.string(),
  interval: cycleIntervalSchema,
});

export type WireCycleRow = z.infer<typeof wireCycleRowSchema>;

export const wireTrackRowSchema = z.strictObject({
  track: z.string(),
  cycles: z.array(wireCycleRowSchema),
});

export type WireTrackRow = z.infer<typeof wireTrackRowSchema>;

export const wireTrackListSchema = z
  .array(wireTrackRowSchema)
  .superRefine((tracks, ctx) => {
    const trackIds = new Set<string>();
    const cycleIds = new Set<string>();
    for (const [trackIndex, track] of tracks.entries()) {
      if (trackIds.has(track.track)) {
        ctx.addIssue({
          code: "custom",
          message: "duplicate track",
          path: [trackIndex, "track"],
        });
        return;
      }
      trackIds.add(track.track);
      const cyclesOnTrack = new Set<string>();
      for (const [cycleIndex, cycle] of track.cycles.entries()) {
        if (cyclesOnTrack.has(cycle.cycle) || cycleIds.has(cycle.cycle)) {
          ctx.addIssue({
            code: "custom",
            message: "duplicate cycle",
            path: [trackIndex, "cycles", cycleIndex, "cycle"],
          });
          return;
        }
        cyclesOnTrack.add(cycle.cycle);
        cycleIds.add(cycle.cycle);
      }
    }
  });

export function sameInterval(
  left: CycleInterval,
  right: CycleInterval,
): boolean {
  return (
    sameDateTime(left.startTime, right.startTime) &&
    sameDateTime(left.endTime, right.endTime)
  );
}

export function sameCycleRow(left: WireCycleRow, right: WireCycleRow): boolean {
  return (
    left.cycle === right.cycle && sameInterval(left.interval, right.interval)
  );
}

export function sameTrackRow(left: WireTrackRow, right: WireTrackRow): boolean {
  if (left.track !== right.track) return false;
  if (left.cycles.length !== right.cycles.length) return false;
  for (let index = 0; index < left.cycles.length; index += 1) {
    const leftCycle = left.cycles[index];
    const rightCycle = right.cycles[index];
    if (
      leftCycle === undefined ||
      rightCycle === undefined ||
      !sameCycleRow(leftCycle, rightCycle)
    )
      return false;
  }
  return true;
}

export function compareCyclesByStart(
  left: WireCycleRow,
  right: WireCycleRow,
): number {
  return (
    dateTimeSortKey(left.interval.startTime).localeCompare(
      dateTimeSortKey(right.interval.startTime),
    ) || left.cycle.localeCompare(right.cycle)
  );
}

export function findCycleTrack(
  tracks: readonly WireTrackRow[],
  cycle: string,
): string | null {
  for (const track of tracks) {
    if (track.cycles.some((row) => row.cycle === cycle)) return track.track;
  }
  return null;
}

export function trackHasCycles(
  tracks: readonly WireTrackRow[],
  track: string,
): boolean {
  const row = tracks.find((item) => item.track === track);
  return row !== undefined && row.cycles.length > 0;
}

export function addTrackRow(
  tracks: readonly WireTrackRow[],
  track: string,
  index: number,
): readonly WireTrackRow[] {
  if (tracks.some((row) => row.track === track)) return tracks;
  if (index < 0 || index > tracks.length) return tracks;
  const row: WireTrackRow = { track, cycles: [] };
  return [...tracks.slice(0, index), row, ...tracks.slice(index)];
}

export function removeTrackRow(
  tracks: readonly WireTrackRow[],
  track: string,
): readonly WireTrackRow[] {
  const row = tracks.find((item) => item.track === track);
  if (row === undefined) return tracks;
  if (row.cycles.length > 0) return tracks;
  return tracks.filter((item) => item.track !== track);
}

export function moveTrackRow(
  tracks: readonly WireTrackRow[],
  track: string,
  index: number,
): readonly WireTrackRow[] {
  const current = tracks.findIndex((item) => item.track === track);
  if (current === -1) return tracks;
  const without = tracks.filter((item) => item.track !== track);
  if (index < 0 || index > without.length) return tracks;
  const row = tracks[current];
  if (row === undefined) return tracks;
  return [...without.slice(0, index), row, ...without.slice(index)];
}

export function addCycleRow(
  tracks: readonly WireTrackRow[],
  track: string,
  cycle: string,
  interval: CycleInterval,
): readonly WireTrackRow[] {
  if (findCycleTrack(tracks, cycle) !== null) return tracks;
  const trackIndex = tracks.findIndex((item) => item.track === track);
  if (trackIndex === -1) return tracks;
  const existing = tracks[trackIndex];
  if (existing === undefined) return tracks;
  const cycles = [...existing.cycles, { cycle, interval }].sort(
    compareCyclesByStart,
  );
  const next = [...tracks];
  next[trackIndex] = { track: existing.track, cycles };
  return next;
}

export function removeCycleRow(
  tracks: readonly WireTrackRow[],
  cycle: string,
): readonly WireTrackRow[] {
  const trackIndex = tracks.findIndex((item) =>
    item.cycles.some((row) => row.cycle === cycle),
  );
  if (trackIndex === -1) return tracks;
  const existing = tracks[trackIndex];
  if (existing === undefined) return tracks;
  const cycles = existing.cycles.filter((row) => row.cycle !== cycle);
  const next = [...tracks];
  next[trackIndex] = { track: existing.track, cycles };
  return next;
}

export function setCycleIntervalRow(
  tracks: readonly WireTrackRow[],
  cycle: string,
  interval: CycleInterval,
): readonly WireTrackRow[] {
  const trackIndex = tracks.findIndex((item) =>
    item.cycles.some((row) => row.cycle === cycle),
  );
  if (trackIndex === -1) return tracks;
  const existing = tracks[trackIndex];
  if (existing === undefined) return tracks;
  const cycles = existing.cycles
    .map((row) => (row.cycle === cycle ? { cycle: row.cycle, interval } : row))
    .sort(compareCyclesByStart);
  const next = [...tracks];
  next[trackIndex] = { track: existing.track, cycles };
  return next;
}

export function moveCycleRow(
  tracks: readonly WireTrackRow[],
  cycle: string,
  track: string,
): readonly WireTrackRow[] {
  const sourceIndex = tracks.findIndex((item) =>
    item.cycles.some((row) => row.cycle === cycle),
  );
  const destinationIndex = tracks.findIndex((item) => item.track === track);
  if (sourceIndex === -1 || destinationIndex === -1) return tracks;
  const source = tracks[sourceIndex];
  const destination = tracks[destinationIndex];
  if (source === undefined || destination === undefined) return tracks;
  const moving = source.cycles.find((row) => row.cycle === cycle);
  if (moving === undefined) return tracks;
  if (source.track === track) return tracks;
  const next = [...tracks];
  next[sourceIndex] = {
    track: source.track,
    cycles: source.cycles.filter((row) => row.cycle !== cycle),
  };
  next[destinationIndex] = {
    track: destination.track,
    cycles: [...destination.cycles, moving].sort(compareCyclesByStart),
  };
  return next;
}

export function mergeTrackRows(
  previous: readonly WireTrackRow[],
  incoming: readonly WireTrackRow[],
): readonly WireTrackRow[] {
  return incoming.map((track) => {
    const existing = previous.find((item) => item.track === track.track);
    if (existing !== undefined && sameTrackRow(existing, track))
      return existing;
    const cycles = track.cycles.map((cycle) => {
      const prior = existing?.cycles.find((item) => item.cycle === cycle.cycle);
      if (prior !== undefined && sameCycleRow(prior, cycle)) return prior;
      return cycle;
    });
    return { track: track.track, cycles };
  });
}
