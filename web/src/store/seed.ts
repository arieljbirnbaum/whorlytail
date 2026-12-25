import { DAY_MS, MONTH_MS, QUARTER_MS, WEEK_MS } from "../domain/scale.ts";
import { fixedDateTime } from "../domain/time.ts";
import type { CycleInterval } from "../domain/types.ts";
import type {
  WorkspaceRepository,
  WorkspaceSnapshot,
} from "./workspaceRepository.ts";

const ZONE = "Europe/Berlin";

function interval(startMs: number, endMs: number): CycleInterval {
  return {
    startTime: fixedDateTime(startMs, ZONE),
    endTime: fixedDateTime(endMs, ZONE),
  };
}

export function seededWorkspace(nowMs: number): WorkspaceSnapshot {
  return {
    nowMs,
    plans: [
      {
        plan: "plan-studio",
        name: "Studio",
        createdAt: new Date(nowMs - 90 * DAY_MS).toISOString(),
        timeZone: ZONE,
        effectiveTimeZone: ZONE,
      },
      {
        plan: "plan-garden",
        name: "Garden",
        createdAt: new Date(nowMs - 60 * DAY_MS).toISOString(),
        timeZone: ZONE,
        effectiveTimeZone: ZONE,
      },
      {
        plan: "plan-atlas",
        name: "Atlas",
        createdAt: new Date(nowMs - 40 * DAY_MS).toISOString(),
        timeZone: ZONE,
        effectiveTimeZone: ZONE,
      },
    ],
    planAccents: [
      { plan: "plan-studio", accent: "teal" },
      { plan: "plan-garden", accent: "emerald" },
      { plan: "plan-atlas", accent: "cobalt" },
    ],
    tracks: [
      {
        track: "track-studio-day",
        plan: "plan-studio",
        scale: "day",
        order: 0,
      },
      {
        track: "track-studio-week",
        plan: "plan-studio",
        scale: "week",
        order: 1,
      },
      {
        track: "track-garden-week",
        plan: "plan-garden",
        scale: "week",
        order: 2,
      },
      {
        track: "track-garden-month",
        plan: "plan-garden",
        scale: "month",
        order: 3,
      },
      {
        track: "track-atlas-quarter",
        plan: "plan-atlas",
        scale: "quarter",
        order: 4,
      },
    ],
    cycles: [
      {
        cycle: "cycle-yesterday",
        interval: interval(nowMs - DAY_MS, nowMs),
      },
      {
        cycle: "cycle-today",
        interval: interval(nowMs, nowMs + DAY_MS),
      },
      {
        cycle: "cycle-tomorrow",
        interval: interval(nowMs + DAY_MS, nowMs + 2 * DAY_MS),
      },
      {
        cycle: "cycle-last-week",
        interval: interval(nowMs - WEEK_MS, nowMs),
      },
      {
        cycle: "cycle-this-week",
        interval: interval(nowMs, nowMs + WEEK_MS),
      },
      {
        cycle: "cycle-garden-week",
        interval: interval(nowMs - 2 * DAY_MS, nowMs + 5 * DAY_MS),
      },
      {
        cycle: "cycle-garden-month",
        interval: interval(nowMs - 10 * DAY_MS, nowMs + MONTH_MS - 10 * DAY_MS),
      },
      {
        cycle: "cycle-atlas-past",
        interval: interval(nowMs - QUARTER_MS, nowMs - 7 * DAY_MS),
      },
      {
        cycle: "cycle-atlas-now",
        interval: interval(nowMs - 7 * DAY_MS, nowMs + QUARTER_MS - 7 * DAY_MS),
      },
    ],
    cycleMemberships: [
      { cycle: "cycle-yesterday", track: "track-studio-day" },
      { cycle: "cycle-today", track: "track-studio-day" },
      { cycle: "cycle-tomorrow", track: "track-studio-day" },
      { cycle: "cycle-last-week", track: "track-studio-week" },
      { cycle: "cycle-this-week", track: "track-studio-week" },
      { cycle: "cycle-garden-week", track: "track-garden-week" },
      { cycle: "cycle-garden-month", track: "track-garden-month" },
      { cycle: "cycle-atlas-past", track: "track-atlas-quarter" },
      { cycle: "cycle-atlas-now", track: "track-atlas-quarter" },
    ],
    goals: [
      {
        goal: "goal-notes",
        title: "Write ship notes",
        description: "Capture yesterday's ship notes.",
        state: "completed",
      },
      {
        goal: "goal-focus",
        title: "Hold studio focus",
        description: "Keep the studio day on the calendar.",
        state: "inProgress",
      },
      {
        goal: "goal-review",
        title: "Run review pass",
        description: "Review tomorrow's cycle.",
        state: "needsAction",
      },
      {
        goal: "goal-calendar",
        title: "Land calendar preview",
        description: "Ship the calendar preview.",
        state: "inProgress",
      },
      {
        goal: "goal-tend",
        title: "Tend the beds",
        description: "Garden tending this week.",
        state: "needsAction",
      },
      {
        goal: "goal-quarter",
        title: "Close quarter goals",
        description: "Close Atlas quarter goals.",
        state: "needsAction",
      },
    ],
    schedule: [
      { goal: "goal-notes", cycle: "cycle-yesterday" },
      { goal: "goal-focus", cycle: "cycle-today" },
      { goal: "goal-review", cycle: "cycle-tomorrow" },
      { goal: "goal-calendar", cycle: "cycle-this-week" },
      { goal: "goal-tend", cycle: "cycle-garden-week" },
      { goal: "goal-quarter", cycle: "cycle-atlas-now" },
    ],
    blocks: [
      { blocker: "goal-notes", blocked: "goal-focus" },
      { blocker: "goal-focus", blocked: "goal-review" },
      { blocker: "goal-calendar", blocked: "goal-quarter" },
      { blocker: "goal-tend", blocked: "goal-calendar" },
    ],
  };
}

export function createMemoryRepository(nowMs: number): WorkspaceRepository {
  const snapshot = seededWorkspace(nowMs);
  return {
    read: () => snapshot,
  };
}
