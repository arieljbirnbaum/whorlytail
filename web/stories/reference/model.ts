export type {
  Cadence,
  CadenceTick,
  CalendarTrack,
  CycleView,
  GoalState,
  GoalView,
  LogEntry,
  ModalId,
  PlanView,
  PlanVisibility,
  Surface,
  ToastState,
  TrackView,
} from "../../src/design/model.ts";
export {
  accentBg,
  accentFg,
  accentVar,
  CALENDAR_CANVAS_PX,
  CALENDAR_SCROLL_PAD_PX,
  CHRONO_CANVAS_PX,
  cadenceOf,
  cadenceSpanMin,
  cadenceWindowStart,
  durationToPx,
  NOW_FRACTION,
  NOW_MIN,
  nextState,
  nowCanvasPx,
  stateIcon,
  TRACK_HEADER_PX,
  timeToPx,
} from "../../src/design/model.ts";
export { ticksFor } from "./ticks.ts";

import type { ModalId } from "../../src/design/model.ts";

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

export type StoryLayout = {
  scenario: ScenarioId;
  mobile: boolean;
  nowOffscreen: boolean;
  modal: ModalId;
  trayOpen: boolean;
  markMenuOpen: boolean;
};

export function scenarioRoot(scenario: ScenarioId): ScenarioId {
  if (scenario === "s02b") return "s02";
  if (scenario === "s07a" || scenario === "s07b" || scenario === "s07c") {
    return "s07";
  }
  if (scenario === "s10b") return "s10";
  return scenario;
}
