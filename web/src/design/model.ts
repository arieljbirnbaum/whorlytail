import type { PlanAccentId } from "./tokens.ts";
import type { GoalState } from "./ui/state.ts";
import { nextState, stateIcon } from "./ui/state.ts";

export type Surface = "calendar" | "focus" | "review";
export type PlanVisibility = "show" | "dim" | "hide";
export type { GoalState };
export { nextState, stateIcon };
export type ModalId =
  | "none"
  | "goal"
  | "cycle"
  | "plan"
  | "settings"
  | "delete";

export type Cadence = "year" | "month" | "week" | "sprint" | "day" | "hour";

export type TrackView = {
  id: string;
  planId: string;
  label: string;
  scale: string;
  cadence: Cadence;
  cycles: ReadonlyArray<CycleView>;
};

export type CycleView = {
  id: string;
  title: string;
  when: string;
  startLabel: string;
  endLabel: string;
  goals: ReadonlyArray<string>;
  remaining: string;
  unfinished: boolean;
  startMin: number;
  durationMin: number;
};

export type PlanView = {
  id: string;
  title: string;
  accent: PlanAccentId;
  visibility: PlanVisibility;
  tracks: number;
};

export type GoalView = {
  id: string;
  title: string;
  state: GoalState;
  queued: boolean;
  parentId: string;
  sequence: string;
  description: string;
  outcome: string;
};

export type LogEntry = {
  id: string;
  stamp: string;
  body: string;
};

export type ToastState = {
  message: string;
  undoLabel: string;
};

export type CadenceTick = {
  label: string;
  atMin: number;
  major: boolean;
};

export type CalendarTrack = TrackView & {
  accent: PlanAccentId;
  visibility: PlanVisibility;
  ticks: ReadonlyArray<CadenceTick>;
};

export const NOW_MIN = 0;
export const CALENDAR_CANVAS_PX = 1080;
export const CALENDAR_SCROLL_PAD_PX = 720;
export const CHRONO_CANVAS_PX = 720;
export const NOW_FRACTION = 0.52;
export const TRACK_HEADER_PX = 36;

export function cadenceOf(track: TrackView): Cadence {
  return track.cadence;
}

export function cadenceSpanMin(cadence: Cadence): number {
  if (cadence === "hour") return 4 * 60;
  if (cadence === "day") return 4 * 24 * 60;
  if (cadence === "week" || cadence === "sprint") return 21 * 24 * 60;
  if (cadence === "month") return 92 * 24 * 60;
  return 366 * 24 * 60;
}

export function cadenceWindowStart(cadence: Cadence): number {
  return NOW_MIN - cadenceSpanMin(cadence) * NOW_FRACTION;
}

export function timeToPx(
  cadence: Cadence,
  minutes: number,
  canvasPx: number,
): number {
  return (
    ((minutes - cadenceWindowStart(cadence)) / cadenceSpanMin(cadence)) *
    canvasPx
  );
}

export function nowCanvasPx(canvasPx: number): number {
  return NOW_FRACTION * canvasPx;
}

export function durationToPx(
  cadence: Cadence,
  durationMin: number,
  canvasPx: number,
): number {
  return (durationMin / cadenceSpanMin(cadence)) * canvasPx;
}

export function accentVar(accent: PlanAccentId): string {
  return `var(--wt-plan-${accent}-solid)`;
}

export function accentBg(accent: PlanAccentId): string {
  return `var(--wt-plan-${accent}-bg)`;
}

export function accentFg(accent: PlanAccentId): string {
  return `var(--wt-plan-${accent}-fg)`;
}
