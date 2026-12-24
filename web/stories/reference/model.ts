import type { PlanAccentId } from "../../src/design/tokens.ts";
import type { GoalState } from "../../src/design/ui/state.ts";
import { nextState, stateIcon } from "../../src/design/ui/state.ts";

export type ScenarioId =
  | "s01"
  | "s02"
  | "s02b"
  | "s03"
  | "s04"
  | "s05"
  | "s06"
  | "s07"
  | "s07a"
  | "s07b"
  | "s07c"
  | "s08"
  | "s09"
  | "s10"
  | "s10b";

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

export type TrackFixture = {
  id: string;
  planId: string;
  label: string;
  scale: string;
  cadence: Cadence;
  cycles: ReadonlyArray<CycleFixture>;
};

export type CycleFixture = {
  id: string;
  title: string;
  when: string;
  goals: ReadonlyArray<string>;
  remaining: string;
  unfinished: boolean;
  startMin: number;
  durationMin: number;
};

export type PlanFixture = {
  id: string;
  title: string;
  accent: PlanAccentId;
  visibility: PlanVisibility;
  tracks: number;
};

export type GoalFixture = {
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

export type StoryLayout = {
  scenario: ScenarioId;
  mobile: boolean;
  nowOffscreen: boolean;
  modal: ModalId;
  trayOpen: boolean;
  markMenuOpen: boolean;
};

export const NOW_MIN = 1440 + 15 * 60 + 30;
export const CALENDAR_CANVAS_PX = 1080;
export const CALENDAR_SCROLL_PAD_PX = 720;
export const CHRONO_CANVAS_PX = 720;
export const NOW_FRACTION = 0.52;
export const TRACK_HEADER_PX = 36;

export type CadenceTick = {
  label: string;
  atMin: number;
  major: boolean;
};

export function cadenceOf(track: TrackFixture): Cadence {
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

export function ticksFor(cadence: Cadence): ReadonlyArray<CadenceTick> {
  if (cadence === "hour") {
    return [
      { label: "14:00", atMin: 24 * 60 + 14 * 60, major: true },
      { label: "15:00", atMin: 24 * 60 + 15 * 60, major: false },
      { label: "16:00", atMin: 24 * 60 + 16 * 60, major: false },
    ];
  }
  if (cadence === "day") {
    return [
      { label: "TUE 22", atMin: 0, major: true },
      { label: "06:00", atMin: 6 * 60, major: false },
      { label: "12:00", atMin: 12 * 60, major: false },
      { label: "18:00", atMin: 18 * 60, major: false },
      { label: "WED 23", atMin: 24 * 60, major: true },
      { label: "06:00", atMin: 30 * 60, major: false },
      { label: "12:00", atMin: 36 * 60, major: false },
      { label: "18:00", atMin: 42 * 60, major: false },
      { label: "THU 24", atMin: 48 * 60, major: true },
      { label: "FRI 25", atMin: 72 * 60, major: true },
    ];
  }
  if (cadence === "week" || cadence === "sprint") {
    return [
      { label: "W51", atMin: -11520, major: true },
      { label: "W52", atMin: -1440, major: true },
      { label: "W01", atMin: 8640, major: true },
    ];
  }
  if (cadence === "month") {
    return [
      { label: "NOV", atMin: -73440, major: true },
      { label: "DEC", atMin: -30240, major: true },
      { label: "JAN", atMin: 14400, major: true },
    ];
  }
  return [
    { label: "2026", atMin: -511200, major: true },
    { label: "2027", atMin: 14400, major: true },
  ];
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

export function scenarioRoot(scenario: ScenarioId): ScenarioId {
  if (scenario === "s02b") return "s02";
  if (scenario === "s07a" || scenario === "s07b" || scenario === "s07c") {
    return "s07";
  }
  if (scenario === "s10b") return "s10";
  return scenario;
}
