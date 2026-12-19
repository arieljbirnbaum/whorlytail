import { findCurrentCycles } from "../domain/do.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import {
  chronometerMobileTrackLabel,
  chronometerTrackLabel,
  remainingTimeLabel,
} from "../ui/labels.ts";
import { cycleBoundsMs, trackRhythmMs } from "./projection.ts";

export type ChronometerCyclePhase = "past" | "present" | "future";

export type ChronometerCycleLayout = {
  readonly cycle: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly top: number;
  readonly height: number;
  readonly phase: ChronometerCyclePhase;
  readonly label: string;
  readonly elapsedFraction: number;
};

export type ChronometerTrackLayout = {
  readonly track: string;
  readonly index: number;
  readonly tintIndex: number;
  readonly x: number;
  readonly width: number;
  readonly heading: string;
  readonly remaining: string | null;
  readonly nowY: number;
  readonly windowStartMs: number;
  readonly windowEndMs: number;
  readonly cycles: readonly ChronometerCycleLayout[];
};

export type ChronometerPoint = {
  readonly x: number;
  readonly y: number;
};

export type ChronometerStripLayout = {
  readonly orientation: "vertical" | "horizontal";
  readonly tracks: readonly ChronometerTrackLayout[];
  readonly polyline: readonly ChronometerPoint[];
  readonly nowAnchor: ChronometerPoint | null;
};

export const CHRONOMETER_HEADER_PX = 52;
export const CHRONOMETER_FOOTER_PX = 8;
const PAD_X = 8;
const VERTICAL_PAD_X = 32;
const GUTTER_PX = 6;
const MOBILE_ROW_PX = 22;
const MOBILE_CAPTION_PX = 18;

export function chronometerIsHorizontal(input: {
  readonly width: number;
  readonly height: number;
}): boolean {
  return input.height < 180 || input.width > input.height;
}

export function layoutChronometer(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly nowMs: number;
  readonly timeZone: string;
  readonly width: number;
  readonly height: number;
}): ChronometerStripLayout {
  const ordered = orderedChronometerTracks(input.tracks);
  if (ordered.length === 0) {
    return {
      orientation: chronometerIsHorizontal(input) ? "horizontal" : "vertical",
      tracks: [],
      polyline: [],
      nowAnchor: null,
    };
  }
  if (chronometerIsHorizontal(input)) {
    return layoutHorizontal({
      tracks: ordered,
      sourceTracks: input.tracks,
      nowMs: input.nowMs,
      timeZone: input.timeZone,
      width: input.width,
      height: input.height,
    });
  }
  return layoutVertical({
    tracks: ordered,
    sourceTracks: input.tracks,
    nowMs: input.nowMs,
    timeZone: input.timeZone,
    width: input.width,
    height: input.height,
  });
}

export function orderedChronometerTracks(
  tracks: readonly WireTrackRow[],
): readonly WireTrackRow[] {
  return [...tracks]
    .map((track, index) => ({
      track,
      index,
      rhythmMs: trackRhythmMs(track, index),
    }))
    .sort((left, right) => {
      if (left.rhythmMs !== right.rhythmMs)
        return right.rhythmMs - left.rhythmMs;
      return left.index - right.index;
    })
    .map((row) => row.track);
}

function layoutVertical(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly sourceTracks: readonly WireTrackRow[];
  readonly nowMs: number;
  readonly timeZone: string;
  readonly width: number;
  readonly height: number;
}): ChronometerStripLayout {
  const count = input.tracks.length;
  const inner = Math.max(1, input.width - VERTICAL_PAD_X - PAD_X);
  const gutters = GUTTER_PX * Math.max(0, count - 1);
  const trackWidth = Math.max(18, (inner - gutters) / Math.max(1, count));
  const bodyTop = CHRONOMETER_HEADER_PX;
  const bodyHeight = Math.max(
    24,
    input.height - CHRONOMETER_HEADER_PX - CHRONOMETER_FOOTER_PX,
  );
  const current = findCurrentCycles(input.tracks, input.nowMs);
  const currentByTrack = new Map(current.map((item) => [item.track, item]));
  const tracks: ChronometerTrackLayout[] = [];
  for (const [index, track] of input.tracks.entries()) {
    const x = VERTICAL_PAD_X + index * (trackWidth + GUTTER_PX);
    const tintIndex = sourceTrackIndex(input.sourceTracks, track.track);
    const rhythmMs = trackRhythmMs(track, tintIndex);
    const currentCycle = currentByTrack.get(track.track);
    const window = trackWindow({
      track,
      nowMs: input.nowMs,
      rhythmMs,
      current: currentCycle === undefined ? null : currentCycle,
    });
    const spanMs = Math.max(1, window.endMs - window.startMs);
    const nowY =
      bodyTop + ((input.nowMs - window.startMs) / spanMs) * bodyHeight;
    const cycles = cyclesInWindow({
      track,
      nowMs: input.nowMs,
      timeZone: input.timeZone,
      windowStartMs: window.startMs,
      windowEndMs: window.endMs,
      bodyTop,
      bodyHeight,
    });
    const headingCycle =
      currentCycle === undefined
        ? nearestCycle(track, input.nowMs)
        : currentCycle;
    tracks.push({
      track: track.track,
      index,
      tintIndex,
      x,
      width: trackWidth,
      heading: chronometerTrackLabel({
        startMs: headingCycle === null ? null : headingCycle.startMs,
        endMs: headingCycle === null ? null : headingCycle.endMs,
        timeZone: input.timeZone,
      }),
      remaining:
        currentCycle === undefined
          ? null
          : remainingTimeLabel({
              endMs: currentCycle.endMs,
              nowMs: input.nowMs,
            }),
      nowY,
      windowStartMs: window.startMs,
      windowEndMs: window.endMs,
      cycles,
    });
  }
  const polyline = verticalNowPolyline(tracks);
  const first = tracks[0];
  return {
    orientation: "vertical",
    tracks,
    polyline,
    nowAnchor:
      first === undefined
        ? null
        : { x: Math.max(2, first.x - 2), y: first.nowY },
  };
}

function layoutHorizontal(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly sourceTracks: readonly WireTrackRow[];
  readonly nowMs: number;
  readonly timeZone: string;
  readonly width: number;
  readonly height: number;
}): ChronometerStripLayout {
  const current = findCurrentCycles(input.tracks, input.nowMs);
  const currentByTrack = new Map(current.map((item) => [item.track, item]));
  const tracks: ChronometerTrackLayout[] = [];
  const rowGap = 4;
  const usable = Math.max(1, input.height - MOBILE_CAPTION_PX - 6);
  const rowHeight = Math.max(
    16,
    Math.min(
      MOBILE_ROW_PX,
      (usable - rowGap * Math.max(0, input.tracks.length - 1)) /
        Math.max(1, input.tracks.length),
    ),
  );
  for (const [index, track] of input.tracks.entries()) {
    const y = MOBILE_CAPTION_PX + index * (rowHeight + rowGap);
    const tintIndex = sourceTrackIndex(input.sourceTracks, track.track);
    const rhythmMs = trackRhythmMs(track, tintIndex);
    const currentCycle = currentByTrack.get(track.track);
    const headingCycle =
      currentCycle === undefined
        ? nearestCycle(track, input.nowMs)
        : currentCycle;
    const elapsed =
      currentCycle === undefined
        ? 0
        : elapsedFraction(
            currentCycle.startMs,
            currentCycle.endMs,
            input.nowMs,
          );
    tracks.push({
      track: track.track,
      index,
      tintIndex,
      x: 8,
      width: input.width - 16,
      heading: chronometerMobileTrackLabel({
        startMs: headingCycle === null ? null : headingCycle.startMs,
        endMs: headingCycle === null ? null : headingCycle.endMs,
        rhythmMs,
        timeZone: input.timeZone,
      }),
      remaining:
        currentCycle === undefined
          ? null
          : remainingTimeLabel({
              endMs: currentCycle.endMs,
              nowMs: input.nowMs,
            }),
      nowY: y + rowHeight / 2,
      windowStartMs:
        currentCycle === undefined ? input.nowMs : currentCycle.startMs,
      windowEndMs:
        currentCycle === undefined ? input.nowMs : currentCycle.endMs,
      cycles:
        currentCycle === undefined
          ? []
          : [
              {
                cycle: currentCycle.cycle,
                startMs: currentCycle.startMs,
                endMs: currentCycle.endMs,
                top: y,
                height: rowHeight,
                phase: "present",
                label: chronometerMobileTrackLabel({
                  startMs: currentCycle.startMs,
                  endMs: currentCycle.endMs,
                  rhythmMs,
                  timeZone: input.timeZone,
                }),
                elapsedFraction: elapsed,
              },
            ],
    });
  }
  return {
    orientation: "horizontal",
    tracks,
    polyline: [],
    nowAnchor: null,
  };
}

export function horizontalBarMetrics(input: { readonly width: number }): {
  readonly barLeft: number;
  readonly barWidth: number;
  readonly remainingLeft: number;
} {
  const barLeft = 78;
  const remainingWidth = 44;
  return {
    barLeft,
    barWidth: Math.max(24, input.width - barLeft - remainingWidth - 10),
    remainingLeft: input.width - remainingWidth - 6,
  };
}

function verticalNowPolyline(
  tracks: readonly ChronometerTrackLayout[],
): readonly ChronometerPoint[] {
  const points: ChronometerPoint[] = [];
  for (const [index, track] of tracks.entries()) {
    const left = track.x;
    const right = track.x + track.width;
    if (index === 0) {
      points.push({ x: 2, y: track.nowY });
    }
    points.push({ x: left, y: track.nowY });
    points.push({ x: right, y: track.nowY });
    const next = tracks[index + 1];
    if (next !== undefined && next.nowY !== track.nowY) {
      points.push({ x: right, y: next.nowY });
    }
  }
  return points;
}

function trackWindow(input: {
  readonly track: WireTrackRow;
  readonly nowMs: number;
  readonly rhythmMs: number;
  readonly current: { readonly startMs: number; readonly endMs: number } | null;
}): { readonly startMs: number; readonly endMs: number } {
  const previous = previousCycle(input.track, input.nowMs);
  const next = nextCycle(input.track, input.nowMs);
  const current = input.current;
  if (current !== null) {
    const startMs =
      previous === null
        ? current.startMs - input.rhythmMs * 0.2
        : previous.startMs;
    const endMs =
      next === null ? current.endMs + input.rhythmMs * 0.2 : next.endMs;
    return { startMs, endMs };
  }
  return {
    startMs: input.nowMs - input.rhythmMs,
    endMs: input.nowMs + input.rhythmMs,
  };
}

function cyclesInWindow(input: {
  readonly track: WireTrackRow;
  readonly nowMs: number;
  readonly timeZone: string;
  readonly windowStartMs: number;
  readonly windowEndMs: number;
  readonly bodyTop: number;
  readonly bodyHeight: number;
}): readonly ChronometerCycleLayout[] {
  const spanMs = Math.max(1, input.windowEndMs - input.windowStartMs);
  const found: ChronometerCycleLayout[] = [];
  for (const cycle of input.track.cycles) {
    const bounds = cycleBoundsMs(cycle);
    if (bounds === null) continue;
    if (
      bounds.endMs <= input.windowStartMs ||
      bounds.startMs >= input.windowEndMs
    )
      continue;
    const topMs = Math.max(bounds.startMs, input.windowStartMs);
    const bottomMs = Math.min(bounds.endMs, input.windowEndMs);
    const top =
      input.bodyTop +
      ((topMs - input.windowStartMs) / spanMs) * input.bodyHeight;
    const bottom =
      input.bodyTop +
      ((bottomMs - input.windowStartMs) / spanMs) * input.bodyHeight;
    found.push({
      cycle: cycle.cycle,
      startMs: bounds.startMs,
      endMs: bounds.endMs,
      top,
      height: Math.max(8, bottom - top),
      phase: cyclePhase(bounds.startMs, bounds.endMs, input.nowMs),
      label: chronometerTrackLabel({
        startMs: bounds.startMs,
        endMs: bounds.endMs,
        timeZone: input.timeZone,
      }),
      elapsedFraction: elapsedFraction(
        bounds.startMs,
        bounds.endMs,
        input.nowMs,
      ),
    });
  }
  return found;
}

function cyclePhase(
  startMs: number,
  endMs: number,
  nowMs: number,
): ChronometerCyclePhase {
  if (endMs <= nowMs) return "past";
  if (startMs > nowMs) return "future";
  return "present";
}

function previousCycle(
  track: WireTrackRow,
  nowMs: number,
): { readonly startMs: number; readonly endMs: number } | null {
  let best: { startMs: number; endMs: number } | null = null;
  for (const cycle of track.cycles) {
    const bounds = cycleBoundsMs(cycle);
    if (bounds === null || bounds.endMs > nowMs) continue;
    if (best === null || bounds.endMs > best.endMs) best = bounds;
  }
  return best;
}

function nextCycle(
  track: WireTrackRow,
  nowMs: number,
): { readonly startMs: number; readonly endMs: number } | null {
  let best: { startMs: number; endMs: number } | null = null;
  for (const cycle of track.cycles) {
    const bounds = cycleBoundsMs(cycle);
    if (bounds === null || bounds.startMs <= nowMs) continue;
    if (best === null || bounds.startMs < best.startMs) best = bounds;
  }
  return best;
}

function nearestCycle(
  track: WireTrackRow,
  nowMs: number,
): { readonly startMs: number; readonly endMs: number } | null {
  const current = track.cycles
    .map((cycle) => cycleBoundsMs(cycle))
    .find(
      (bounds) =>
        bounds !== null && bounds.startMs <= nowMs && nowMs < bounds.endMs,
    );
  if (current !== undefined && current !== null) return current;
  const upcoming = nextCycle(track, nowMs);
  if (upcoming !== null) return upcoming;
  return previousCycle(track, nowMs);
}

function sourceTrackIndex(
  tracks: readonly WireTrackRow[],
  track: string,
): number {
  const found = tracks.findIndex((row) => row.track === track);
  return Math.max(found, 0);
}

export function elapsedFraction(
  startMs: number,
  endMs: number,
  nowMs: number,
): number {
  const span = endMs - startMs;
  if (span <= 0) return 1;
  const elapsed = nowMs - startMs;
  if (elapsed <= 0) return 0;
  if (elapsed >= span) return 1;
  return elapsed / span;
}
