import { TrackScale } from "../protocol/schema.generated.ts";

export type { TrackScale };

export const DAY_MS = 86_400_000;
export const WEEK_MS = 7 * DAY_MS;
export const MONTH_MS = 30 * DAY_MS;
export const QUARTER_MS = 90 * DAY_MS;
export const YEAR_MS = 365 * DAY_MS;

export function scaleDurationMs(scale: TrackScale): number {
  switch (scale) {
    case "day":
      return DAY_MS;
    case "week":
      return WEEK_MS;
    case "month":
      return MONTH_MS;
    case "quarter":
      return QUARTER_MS;
    case "year":
      return YEAR_MS;
  }
}

export function scaleLabel(scale: TrackScale): string {
  switch (scale) {
    case "day":
      return "Days";
    case "week":
      return "Weeks";
    case "month":
      return "Months";
    case "quarter":
      return "Quarters";
    case "year":
      return "Years";
  }
}

export function scaleGlyph(scale: TrackScale): string {
  switch (scale) {
    case "day":
      return "D";
    case "week":
      return "W";
    case "month":
      return "M";
    case "quarter":
      return "Q";
    case "year":
      return "Y";
  }
}

export const TRACK_SCALES: readonly TrackScale[] = TrackScale.options;

export const NEW_TRACK_SCALE: TrackScale = "week";

/** Nearest by ratio, so a 10-day cycle is a week and not a month. */
export function scaleOfDuration(durationMs: number): TrackScale {
  const distance = (scale: TrackScale): number =>
    Math.abs(Math.log(durationMs / scaleDurationMs(scale)));
  return TRACK_SCALES.reduce((nearest, scale) =>
    distance(scale) < distance(nearest) ? scale : nearest,
  );
}
