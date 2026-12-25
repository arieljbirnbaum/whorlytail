import type {
  CycleView,
  GoalView,
  LogEntry,
  PlanView,
  ScenarioId,
  TrackView,
} from "./model.ts";
import { scenarioRoot } from "./model.ts";
import { storyStartMin } from "./ticks.ts";

export function firstRunTracks(): ReadonlyArray<TrackView> {
  return [
    track("year", "my-plan", "Year", "2026", "year", [
      cycle(
        "y2026",
        "My Plan 2026",
        "2026",
        [],
        "8 goals",
        false,
        -511200,
        525600,
      ),
    ]),
    track("month", "my-plan", "Month", "Dec", "month", [
      cycle(
        "dec",
        "My Plan December",
        "December",
        [],
        "4 goals",
        false,
        -30240,
        44640,
      ),
    ]),
    track("week", "my-plan", "Week", "W52", "week", [
      cycle("w52", "My Plan W52", "W52", [], "3 goals", false, -1440, 10080),
    ]),
    track("day", "my-plan", "Day", "Wed 23", "day", [
      cycle(
        "wed23",
        "My Plan Wed 23",
        "Today",
        [],
        "0 goals",
        false,
        1440,
        1440,
      ),
    ]),
  ];
}

export function populatedTracks(): ReadonlyArray<TrackView> {
  return [
    track("month", "my-plan", "Month", "NOV–JAN", "month", [
      cycle(
        "alpha1",
        "Alpha 1 Release",
        "NOV 22",
        ["Ship Alpha 1 RC", "Fix email verification link"],
        "4d 18h",
        false,
        -43200,
        51840,
      ),
      cycle(
        "beta",
        "Public Beta",
        "JAN 08",
        ["Open signups"],
        "12d",
        false,
        24480,
        20160,
      ),
    ]),
    track("week-a", "my-plan", "Week", "W51–W01", "week", [
      cycle(
        "w51",
        "RC Walkthrough",
        "W51",
        ["Run RC audit", "Notion notes"],
        "1d 4h",
        true,
        -11520,
        10080,
      ),
      cycle(
        "w52",
        "Design Freeze",
        "W52",
        ["Lock UI spec", "Verify link"],
        "4d 18h",
        false,
        -1440,
        10080,
      ),
    ]),
    track("sprint", "side", "Sprint", "Sp 24", "sprint", [
      cycle(
        "sp24",
        "UI Foundation",
        "Sp 24",
        ["Token system", "Tray layout"],
        "1d 14h",
        true,
        -1440,
        2880,
      ),
      cycle(
        "rollout",
        "Core Rollout",
        "Sp 25",
        ["Batch 1 & 2"],
        "6h 30m",
        false,
        4320,
        10080,
      ),
    ]),
    track("day", "my-plan", "Day", "TUE–THU", "day", [
      cycle(
        "admin",
        "Domain admin",
        "TUE 22",
        ["Renew DNS"],
        "0h",
        true,
        13 * 60,
        3 * 60,
      ),
      cycle(
        "wed23",
        "Design Sprint",
        "WED 23",
        ["Lock Batch 1"],
        "8h 30m",
        false,
        24 * 60 + 9 * 60,
        10 * 60,
      ),
    ]),
    track("hour", "side", "Hour", "14:00–16:00", "hour", [
      cycle(
        "h15",
        "Batch 2 v4",
        "15:00–16:00",
        ["+1 more"],
        "30m left",
        false,
        24 * 60 + 15 * 60,
        60,
      ),
    ]),
  ];
}

function cycle(
  id: string,
  title: string,
  when: string,
  goals: ReadonlyArray<string>,
  remaining: string,
  unfinished: boolean,
  startMin: number,
  durationMin: number,
): CycleView {
  return {
    id,
    title,
    when,
    startLabel: when,
    endLabel: when,
    goals,
    remaining,
    unfinished,
    startMin: storyStartMin(startMin),
    durationMin,
  };
}

function track(
  id: string,
  planId: string,
  label: string,
  scale: string,
  cadence: TrackView["cadence"],
  cycles: ReadonlyArray<CycleView>,
): TrackView {
  return { id, planId, label, scale, cadence, cycles };
}

export function plansFor(scenario: ScenarioId): ReadonlyArray<PlanView> {
  const root = scenarioRoot(scenario);
  if (root === "s01") {
    return [
      {
        id: "my-plan",
        title: "My Plan",
        accent: "teal",
        visibility: "show",
        tracks: 4,
      },
    ];
  }
  return [
    {
      id: "my-plan",
      title: "My Plan",
      accent: "teal",
      visibility: "show",
      tracks: 4,
    },
    {
      id: "side",
      title: "Side Projects",
      accent: "plum",
      visibility: "show",
      tracks: 2,
    },
    {
      id: "archive",
      title: "Archive 2026",
      accent: "slate",
      visibility: "dim",
      tracks: 1,
    },
  ];
}

export function trayGoals(scenario: ScenarioId): ReadonlyArray<GoalView> {
  const root = scenarioRoot(scenario);
  if (root === "s01" || root === "s09") {
    return [];
  }
  return [
    goal(
      "g1",
      "Ship Alpha 1 RC",
      "active",
      root === "s10",
      "",
      "Month · Dec",
      "Ship the release candidate.",
      "RC is tagged.",
    ),
    goal(
      "g2",
      "Implement Review UX",
      "todo",
      false,
      "",
      "",
      "Build the separate Review surface.",
      "Review opens from Calendar and Focus.",
    ),
    goal(
      "g3",
      "Fix all the jank",
      "active",
      false,
      "g2",
      "",
      "Clean up calendar track proportions, modal language, and tray stacking.",
      "Locked until auto-save modal grammar.",
    ),
    goal(
      "g4",
      "Fix calendar jank",
      "todo",
      false,
      "g3",
      "",
      "Align cycle blocks to the vertical time axis.",
      "Tracks share one Now line.",
    ),
    goal(
      "g5",
      "Brand pack & tokens",
      "done",
      false,
      "",
      "Week · W51",
      "Lock Peacock tokens.",
      "Tokens ship in src/design.",
    ),
    goal(
      "g6",
      "Fix email verification link",
      "unfinished",
      false,
      "",
      "",
      "Inspect token expiry route.",
      "Verification links stay valid.",
    ),
    goal(
      "g7",
      "Publish Alpha 1 UX spec",
      "todo",
      false,
      "",
      "",
      "Write the Alpha 1 UX spec.",
      "Spec is published.",
    ),
  ];
}

function goal(
  id: string,
  title: string,
  state: GoalView["state"],
  queued: boolean,
  parentId: string,
  sequence: string,
  description: string,
  outcome: string,
): GoalView {
  return { id, title, state, queued, parentId, sequence, description, outcome };
}

export function logEntries(): ReadonlyArray<LogEntry> {
  return [
    {
      id: "l1",
      stamp: "W52 · 15:18",
      body: "Calendar itself morphs into the Chronograph.",
    },
    {
      id: "l2",
      stamp: "UI Found. · 14:40",
      body: "Locked Peacock Teal tokens and shared-scale multi-plan tracks.",
    },
  ];
}

export function emptyFocusTracks(): ReadonlyArray<TrackView> {
  return [
    track("month", "my-plan", "Month", "Dec", "month", []),
    track("week", "my-plan", "Week", "W52", "week", []),
    track("day", "my-plan", "Day", "Wed 23", "day", []),
  ];
}

export function tracksFor(scenario: ScenarioId): ReadonlyArray<TrackView> {
  const root = scenarioRoot(scenario);
  if (root === "s09") return emptyFocusTracks();
  if (root === "s01") return firstRunTracks();
  return populatedTracks();
}
