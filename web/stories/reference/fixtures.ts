import type {
  CycleFixture,
  GoalFixture,
  LogEntry,
  PlanFixture,
  ScenarioId,
  TrackFixture,
} from "./model";

export function firstRunTracks(): ReadonlyArray<TrackFixture> {
  return [
    {
      id: "year",
      planId: "my-plan",
      label: "Year",
      scale: "2026",
      cycles: [
        {
          id: "y2026",
          title: "My Plan 2026",
          when: "2026",
          goals: [],
          remaining: "8 goals",
          unfinished: false,
        },
      ],
    },
    {
      id: "month",
      planId: "my-plan",
      label: "Month",
      scale: "Dec",
      cycles: [
        {
          id: "dec",
          title: "My Plan December",
          when: "December",
          goals: [],
          remaining: "4 goals",
          unfinished: false,
        },
      ],
    },
    {
      id: "week",
      planId: "my-plan",
      label: "Week",
      scale: "W52",
      cycles: [
        {
          id: "w52",
          title: "My Plan W52",
          when: "W52",
          goals: [],
          remaining: "3 goals",
          unfinished: false,
        },
      ],
    },
    {
      id: "day",
      planId: "my-plan",
      label: "Day",
      scale: "Thu 24",
      cycles: [
        {
          id: "thu24",
          title: "My Plan Thu 24",
          when: "Today",
          goals: [],
          remaining: "0 goals",
          unfinished: false,
        },
      ],
    },
  ];
}

export function populatedTracks(): ReadonlyArray<TrackFixture> {
  return [
    {
      id: "month",
      planId: "my-plan",
      label: "Month",
      scale: "NOV–JAN",
      cycles: [
        cycle(
          "alpha1",
          "Alpha 1 Release",
          "NOV 22",
          ["Ship Alpha 1 RC", "Fix email verification link"],
          "4d 18h",
          false,
        ),
        cycle("beta", "Public Beta", "JAN 08", ["Open signups"], "12d", false),
      ],
    },
    {
      id: "week-a",
      planId: "my-plan",
      label: "Week",
      scale: "W51–W01",
      cycles: [
        cycle(
          "w51",
          "RC Walkthrough",
          "W51",
          ["Run RC audit", "Notion notes"],
          "1d 4h",
          false,
        ),
        cycle(
          "w52",
          "Design Freeze",
          "W52",
          ["Lock UI spec", "Verify link"],
          "4d 18h",
          false,
        ),
      ],
    },
    {
      id: "sprint",
      planId: "side",
      label: "Sprint",
      scale: "Sp 24",
      cycles: [
        cycle(
          "sp24",
          "UI Foundation",
          "Sp 24",
          ["Token system", "Tray layout"],
          "1d 14h",
          true,
        ),
        cycle(
          "rollout",
          "Core Rollout",
          "Sp 25",
          ["Batch 1 & 2"],
          "6h 30m",
          false,
        ),
      ],
    },
    {
      id: "day",
      planId: "my-plan",
      label: "Day",
      scale: "TUE–THU",
      cycles: [
        cycle(
          "wed23",
          "Design Sprint",
          "WED 23",
          ["Lock Batch 1"],
          "8h 30m",
          false,
        ),
        cycle("admin", "Domain admin", "TUE 22", ["Renew DNS"], "0h", true),
      ],
    },
    {
      id: "hour",
      planId: "side",
      label: "Hour",
      scale: "14:00–16:00",
      cycles: [
        cycle(
          "h15",
          "Batch 2 v4",
          "15:00–16:00",
          ["+1 more"],
          "30m left",
          false,
        ),
      ],
    },
  ];
}

function cycle(
  id: string,
  title: string,
  when: string,
  goals: ReadonlyArray<string>,
  remaining: string,
  unfinished: boolean,
): CycleFixture {
  return { id, title, when, goals, remaining, unfinished };
}

export function plansFor(scenario: ScenarioId): ReadonlyArray<PlanFixture> {
  if (scenario === "s01") {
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

export function trayGoals(scenario: ScenarioId): ReadonlyArray<GoalFixture> {
  if (scenario === "s01" || scenario === "s09") {
    return [];
  }
  return [
    {
      id: "g1",
      title: "Ship Alpha 1 RC",
      state: "active",
      queued: scenario === "s10",
      parentId: "",
      sequence: "Month · Dec",
    },
    {
      id: "g2",
      title: "Implement Review UX",
      state: "todo",
      queued: false,
      parentId: "",
      sequence: "",
    },
    {
      id: "g3",
      title: "Fix all the jank",
      state: "active",
      queued: false,
      parentId: "g2",
      sequence: "next",
    },
    {
      id: "g4",
      title: "Fix calendar jank",
      state: "todo",
      queued: false,
      parentId: "g3",
      sequence: "next",
    },
    {
      id: "g5",
      title: "Brand pack & tokens",
      state: "done",
      queued: false,
      parentId: "",
      sequence: "Week · W51",
    },
  ];
}

export function logEntries(): ReadonlyArray<LogEntry> {
  return [
    {
      id: "l1",
      stamp: "W52 · 15:18",
      body: "Calendar itself morphs into the Chronograph — zero duplicate mental models.",
    },
    {
      id: "l2",
      stamp: "UI Found. · 14:40",
      body: "Locked Peacock Teal tokens and shared-scale multi-plan tracks.",
    },
  ];
}

export function tracksFor(scenario: ScenarioId): ReadonlyArray<TrackFixture> {
  if (scenario === "s01") return firstRunTracks();
  return populatedTracks();
}
