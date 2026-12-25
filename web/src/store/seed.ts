import { DAY_MS, MONTH_MS, QUARTER_MS, WEEK_MS } from "../domain/scale.ts";
import type {
  WorkspaceRepository,
  WorkspaceSnapshot,
} from "./workspaceRepository.ts";

export function seededWorkspace(nowMs: number): WorkspaceSnapshot {
  return {
    nowMs,
    plans: [
      { id: "plan-studio", name: "Studio", accent: "teal" },
      { id: "plan-garden", name: "Garden", accent: "emerald" },
      { id: "plan-atlas", name: "Atlas", accent: "cobalt" },
    ],
    tracks: [
      {
        id: "track-studio-day",
        planId: "plan-studio",
        title: "Studio",
        scale: "day",
        order: 0,
      },
      {
        id: "track-studio-week",
        planId: "plan-studio",
        title: "Studio",
        scale: "week",
        order: 1,
      },
      {
        id: "track-garden-week",
        planId: "plan-garden",
        title: "Garden",
        scale: "week",
        order: 2,
      },
      {
        id: "track-garden-month",
        planId: "plan-garden",
        title: "Garden",
        scale: "month",
        order: 3,
      },
      {
        id: "track-atlas-quarter",
        planId: "plan-atlas",
        title: "Atlas",
        scale: "quarter",
        order: 4,
      },
    ],
    cycles: [
      {
        id: "cycle-yesterday",
        trackId: "track-studio-day",
        title: "Yesterday ship notes",
        startMs: nowMs - DAY_MS,
        endMs: nowMs,
      },
      {
        id: "cycle-today",
        trackId: "track-studio-day",
        title: "Today studio focus",
        startMs: nowMs,
        endMs: nowMs + DAY_MS,
      },
      {
        id: "cycle-tomorrow",
        trackId: "track-studio-day",
        title: "Tomorrow review pass",
        startMs: nowMs + DAY_MS,
        endMs: nowMs + 2 * DAY_MS,
      },
      {
        id: "cycle-last-week",
        trackId: "track-studio-week",
        title: "Last week wrap",
        startMs: nowMs - WEEK_MS,
        endMs: nowMs,
      },
      {
        id: "cycle-this-week",
        trackId: "track-studio-week",
        title: "This week calendar",
        startMs: nowMs,
        endMs: nowMs + WEEK_MS,
      },
      {
        id: "cycle-garden-week",
        trackId: "track-garden-week",
        title: "Garden tending week",
        startMs: nowMs - 2 * DAY_MS,
        endMs: nowMs + 5 * DAY_MS,
      },
      {
        id: "cycle-garden-month",
        trackId: "track-garden-month",
        title: "December garden month",
        startMs: nowMs - 10 * DAY_MS,
        endMs: nowMs + MONTH_MS - 10 * DAY_MS,
      },
      {
        id: "cycle-atlas-past",
        trackId: "track-atlas-quarter",
        title: "Atlas last quarter",
        startMs: nowMs - QUARTER_MS,
        endMs: nowMs - 7 * DAY_MS,
      },
      {
        id: "cycle-atlas-now",
        trackId: "track-atlas-quarter",
        title: "Atlas current quarter",
        startMs: nowMs - 7 * DAY_MS,
        endMs: nowMs + QUARTER_MS - 7 * DAY_MS,
      },
    ],
    items: [
      {
        id: "item-notes",
        planId: "plan-studio",
        cycleId: "cycle-yesterday",
        title: "Write ship notes",
      },
      {
        id: "item-focus",
        planId: "plan-studio",
        cycleId: "cycle-today",
        title: "Hold studio focus",
      },
      {
        id: "item-review",
        planId: "plan-studio",
        cycleId: "cycle-tomorrow",
        title: "Run review pass",
      },
      {
        id: "item-calendar",
        planId: "plan-studio",
        cycleId: "cycle-this-week",
        title: "Land calendar preview",
      },
      {
        id: "item-tend",
        planId: "plan-garden",
        cycleId: "cycle-garden-week",
        title: "Tend the beds",
      },
      {
        id: "item-quarter",
        planId: "plan-atlas",
        cycleId: "cycle-atlas-now",
        title: "Close quarter goals",
      },
    ],
    dependencies: [
      {
        id: "dep-notes-focus",
        edge: { blocker: "item-notes", blocked: "item-focus" },
      },
      {
        id: "dep-focus-review",
        edge: { blocker: "item-focus", blocked: "item-review" },
      },
      {
        id: "dep-calendar-quarter",
        edge: { blocker: "item-calendar", blocked: "item-quarter" },
      },
      {
        id: "dep-tend-calendar",
        edge: { blocker: "item-tend", blocked: "item-calendar" },
      },
    ],
  };
}

export function createMemoryRepository(nowMs: number): WorkspaceRepository {
  const snapshot = seededWorkspace(nowMs);
  return {
    read: () => snapshot,
  };
}
