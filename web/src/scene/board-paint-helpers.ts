import type { DependencyEdge } from "../domain/dependencies.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import { goalTitleIsUntitled, goalTitleLabel } from "../ui/labels.ts";
import { PLAN_TINT_VARS, planTintSlot } from "./plan-signals.ts";
import { CALENDAR_NARROW_VIEWPORT_PX } from "./projection.ts";

export type BoardPaintInput = {
  readonly planId: string;
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly timeZone: string;
  readonly nowMs: number;
  readonly searchQuery: string;
  readonly searchFocusGoal: string | null;
  readonly selectedGoal: string | null;
  readonly reviewableCycles: ReadonlySet<string>;
};

export const PAD_X = 12;
export const CALENDAR_PAD_X = 92;
/** Left Now gutter on viewports at or below `CALENDAR_NARROW_VIEWPORT_PX`. */
export const CALENDAR_PAD_X_NARROW = 68;
export { CALENDAR_NARROW_VIEWPORT_PX };
export const PAD_Y = 10;

export function calendarPadLeft(viewportWidth: number): number {
  if (viewportWidth <= CALENDAR_NARROW_VIEWPORT_PX) {
    return CALENDAR_PAD_X_NARROW;
  }
  return CALENDAR_PAD_X;
}
export const COLUMN_GAP = 6;
export const TRAY_MIN_HEIGHT = 88;
export const TRAY_COLLAPSED_HEIGHT = 28;
export const TRAY_HANDLE_PAD = 28;
export const TRAY_ADAPTIVE_MAX = 360;

export type TrayBandInput = {
  readonly dock: "top" | "bottom";
  readonly viewportHeight: number;
  readonly contentHeight: number;
  readonly userHeight: number | null;
  readonly collapsed: boolean;
};

export function trayBand(input: TrayBandInput): {
  readonly top: number;
  readonly height: number;
} {
  const maxOpen = Math.max(
    TRAY_MIN_HEIGHT,
    Math.floor(input.viewportHeight * 0.7),
  );
  let trayHeight = TRAY_COLLAPSED_HEIGHT;
  if (!input.collapsed) {
    const adaptiveCap = Math.min(
      TRAY_ADAPTIVE_MAX,
      Math.max(TRAY_MIN_HEIGHT, Math.floor(input.viewportHeight * 0.45)),
    );
    const adaptive = Math.min(
      adaptiveCap,
      Math.max(TRAY_MIN_HEIGHT, input.contentHeight + TRAY_HANDLE_PAD),
    );
    const requested = input.userHeight === null ? adaptive : input.userHeight;
    trayHeight = Math.min(maxOpen, Math.max(TRAY_MIN_HEIGHT, requested));
  }
  return {
    top: input.dock === "top" ? 0 : input.viewportHeight - trayHeight,
    height: trayHeight,
  };
}

export function cssHex(name: string): number {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  const six = /^#([\da-fA-F]{6})$/.exec(raw);
  const sixDigits = six?.[1];
  if (sixDigits !== undefined) return Number.parseInt(sixDigits, 16);
  const three = /^#([\da-fA-F]{3})$/.exec(raw);
  const threeDigits = three?.[1];
  if (threeDigits !== undefined) {
    const red = threeDigits[0];
    const green = threeDigits[1];
    const blue = threeDigits[2];
    if (red === undefined || green === undefined || blue === undefined) {
      throw new Error(`${name} is not a hex color`);
    }
    return Number.parseInt(`${red}${red}${green}${green}${blue}${blue}`, 16);
  }
  throw new Error(`${name} is not a hex color`);
}

export function planTintForPlan(planId: string): number {
  const name = PLAN_TINT_VARS[planTintSlot(planId)];
  if (name === undefined) return cssHex("--wt-plan-teal-solid");
  return cssHex(name);
}

export function planTintForTrack(planId: string, trackIndex: number): number {
  void trackIndex;
  return planTintForPlan(planId);
}

export function occupantsInCycle(input: {
  readonly cycle: string;
  readonly schedule: readonly SchedulePlacement[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
}): readonly {
  readonly id: string;
  readonly title: string;
  readonly untitled: boolean;
}[] {
  const rows: {
    readonly id: string;
    readonly title: string;
    readonly untitled: boolean;
  }[] = [];
  for (const placement of input.schedule) {
    if (placement.cycle !== input.cycle) continue;
    const record = input.goals.get(placement.goal);
    const untitled = record === undefined || goalTitleIsUntitled(record.title);
    const title =
      record === undefined ? goalTitleLabel("") : goalTitleLabel(record.title);
    rows.push({ id: placement.goal, title, untitled });
  }
  rows.sort((left, right) => left.title.localeCompare(right.title));
  return rows;
}

export function fitLine(value: string, width: number): string {
  return truncate(value, charsForWidth(width));
}

export function charsForWidth(width: number): number {
  return Math.max(10, Math.floor((width - 16) / 7));
}

export function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  const budget = Math.max(1, max - 1);
  const slice = value.slice(0, budget);
  const breakAt = Math.max(
    slice.lastIndexOf(" "),
    slice.lastIndexOf("–"),
    slice.lastIndexOf("-"),
  );
  const cut =
    breakAt >= Math.floor(budget * 0.5) ? slice.slice(0, breakAt) : slice;
  return `${cut.trimEnd()}…`;
}

export type PixiModule = typeof import("pixi.js");
export type PixiContainer = InstanceType<PixiModule["Container"]>;
