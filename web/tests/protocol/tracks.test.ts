import assert from "node:assert/strict";
import { test } from "node:test";
import { puntMutations } from "../../src/domain/backlog.ts";
import type { WireDateTime } from "../../src/domain/datetime.ts";
import type { SchedulePlacement } from "../../src/domain/schedule.ts";
import type { CycleInterval, WireTrackRow } from "../../src/domain/tracks.ts";
import { parseStoredBacklog } from "../../src/persist.ts";
import {
  decideBacklogPair,
  encodeCommand,
  parseDuesRead,
  parseScheduleRead,
  parseTracksRead,
  tracksQuery,
} from "../../src/protocol/index.ts";
import {
  applyBacklogCommand,
  type BacklogSync,
  emptyBacklog,
  replaceBacklog,
  takeBacklog,
  visibleDues,
  visibleSchedule,
  visibleTracks,
} from "../../src/sync/backlog.ts";

const plan =
  "whorlytail://ada@whorlytail.test/plan/00000000-0000-4000-8000-000000000001";
const track =
  "whorlytail://ada@whorlytail.test/plan/00000000-0000-4000-8000-000000000001/track/00000000-0000-4000-8000-000000000002";
const cycle =
  "whorlytail://ada@whorlytail.test/plan/00000000-0000-4000-8000-000000000001/cycle/00000000-0000-4000-8000-000000000003";
const goal =
  "whorlytail://ada@whorlytail.test/plan/00000000-0000-4000-8000-000000000001/goal/00000000-0000-4000-8000-000000000004";

const wallDue: WireDateTime = {
  wall: { local: "2026-12-12T17:00:00", timeZone: "Europe/Berlin" },
};

const interval: CycleInterval = {
  startTime: {
    wall: { local: "2026-12-08T00:00:00", timeZone: "Europe/Berlin" },
  },
  endTime: {
    wall: { local: "2026-12-15T00:00:00", timeZone: "Europe/Berlin" },
  },
};

test("tracks, schedule, and dues queries carry the plan version", () => {
  assert.deepEqual(tracksQuery(plan, null), {
    plan: { plan, query: "tracks" },
  });
  assert.deepEqual(tracksQuery(plan, 7), {
    plan: { plan, query: "tracks", version: 7 },
  });
  assert.deepEqual(parseTracksRead({ unmodified: null, version: 7 }), {
    kind: "unmodified",
    version: 7,
  });
  assert.deepEqual(parseTracksRead({ version: 8, result: [] }), {
    kind: "snapshot",
    version: 8,
    tracks: [],
  });
  assert.deepEqual(parseScheduleRead({ version: 8, result: [] }), {
    kind: "snapshot",
    version: 8,
    schedule: [],
  });
  assert.deepEqual(parseDuesRead({ version: 8, result: [] }), {
    kind: "snapshot",
    version: 8,
    dues: [],
  });
});

test("rejects track and schedule payloads that are not closed", () => {
  assert.equal(parseTracksRead({ version: 7 }), null);
  assert.equal(
    parseTracksRead({
      version: 7,
      result: [{ track, cycles: [], unexpected: true }],
    }),
    null,
  );
  assert.equal(
    parseScheduleRead({
      version: 7,
      result: [{ goal, cycle, unexpected: true }],
    }),
    null,
  );
  assert.equal(
    parseDuesRead({
      version: 7,
      result: [{ goal, due: wallDue, unexpected: true }],
    }),
    null,
  );
});

test("track, cycle, schedule, and due bodies nest composites", () => {
  assert.deepEqual(
    encodeCommand({
      plan,
      idempotencyKey: "t1",
      version: 1,
      mutation: { kind: "addTrack", track, index: 0 },
    }),
    {
      plan: {
        plan,
        command: "addTrack",
        track,
        index: 0,
        idempotencyKey: "t1",
        version: 1,
      },
    },
  );
  assert.deepEqual(
    encodeCommand({
      plan,
      idempotencyKey: "c1",
      version: 2,
      mutation: { kind: "addCycle", track, cycle, interval },
    }),
    {
      plan: {
        plan,
        command: "addCycle",
        track,
        cycle,
        interval,
        idempotencyKey: "c1",
        version: 2,
      },
    },
  );
  assert.deepEqual(
    encodeCommand({
      plan,
      idempotencyKey: "m1",
      version: 3,
      mutation: { kind: "moveCycle", cycle, track },
    }),
    {
      plan: {
        plan,
        command: "moveCycle",
        cycle,
        track,
        idempotencyKey: "m1",
        version: 3,
      },
    },
  );
  assert.deepEqual(
    encodeCommand({
      plan,
      idempotencyKey: "s1",
      version: 4,
      mutation: { kind: "setSchedule", placement: { goal, cycle } },
    }),
    {
      plan: {
        plan,
        command: "setSchedule",
        placement: { goal, cycle },
        idempotencyKey: "s1",
        version: 4,
      },
    },
  );
  assert.deepEqual(
    encodeCommand({
      plan,
      idempotencyKey: "d1",
      version: 5,
      mutation: { kind: "setDue", goal, due: wallDue },
    }),
    {
      plan: {
        plan,
        command: "setDue",
        goal,
        due: wallDue,
        idempotencyKey: "d1",
        version: 5,
      },
    },
  );
});

test("pending track and schedule commands overlay the confirmed snapshot", () => {
  const confirmed: WireTrackRow = { track, cycles: [] };
  const sync: BacklogSync = {
    version: 2,
    goals: new Map(),
    blocks: [],
    parents: [],
    tracks: [confirmed],
    schedule: [],
    dues: [],
    pending: [
      {
        idempotencyKey: "c1",
        mutation: { kind: "addCycle", track, cycle, interval },
      },
      {
        idempotencyKey: "s1",
        mutation: { kind: "setSchedule", placement: { goal, cycle } },
      },
      {
        idempotencyKey: "d1",
        mutation: { kind: "setDue", goal, due: wallDue },
      },
    ],
  };
  const tracks = visibleTracks(sync);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0]?.track, track);
  assert.equal(tracks[0]?.cycles[0]?.cycle, cycle);
  assert.deepEqual(visibleSchedule(sync), [{ goal, cycle }]);
  assert.deepEqual(visibleDues(sync), [{ goal, due: wallDue }]);
  assert.equal(sync.tracks[0], confirmed);
});

test("removing a cycle clears placements that pointed at it", () => {
  const sync: BacklogSync = {
    version: 4,
    goals: new Map(),
    blocks: [],
    parents: [],
    tracks: [{ track, cycles: [{ cycle, interval }] }],
    schedule: [
      { goal, cycle },
      { goal: `${goal}-other`, cycle: `${cycle}-kept` },
    ],
    dues: [{ goal, due: wallDue }],
    pending: [
      { idempotencyKey: "r", mutation: { kind: "removeCycle", cycle } },
    ],
  };
  const taken = takeBacklog(sync, 5);
  assert.deepEqual(taken.tracks, [{ track, cycles: [] }]);
  assert.deepEqual(taken.schedule, [
    { goal: `${goal}-other`, cycle: `${cycle}-kept` },
  ]);
  assert.deepEqual(taken.dues, [{ goal, due: wallDue }]);
});

test("removing a goal clears its schedule and due", () => {
  const next = applyBacklogCommand(
    {
      goals: new Map([
        [
          goal,
          {
            id: goal,
            state: "needsAction",
            title: "Alpha",
            description: "",
          },
        ],
      ]),
      blocks: [],
      parents: [],
      tracks: [{ track, cycles: [{ cycle, interval }] }],
      schedule: [{ goal, cycle }],
      dues: [{ goal, due: wallDue }],
    },
    { idempotencyKey: "r", mutation: { kind: "removeGoal", goal } },
  );
  assert.equal(next.goals.has(goal), false);
  assert.deepEqual(next.schedule, []);
  assert.deepEqual(next.dues, []);
  assert.deepEqual(next.tracks, [{ track, cycles: [{ cycle, interval }] }]);
});

test("a bulk punt sequence overlays create, schedule, and cancel", () => {
  const deferred = `${goal}-deferred`;
  const steps = puntMutations({
    deferredGoal: deferred,
    deferredTitle: "Later",
    deferredDescription: "",
    link: null,
    placement: { goal: deferred, cycle },
    due: wallDue,
    cancelGoal: goal,
  });
  assert.deepEqual(
    encodeCommand({
      plan,
      idempotencyKey: "punt-1",
      version: 6,
      mutation: { kind: "bulk", commands: steps },
    }),
    {
      plan: {
        plan,
        command: "bulk",
        commands: [
          {
            command: "setGoal",
            goal: deferred,
            title: "Later",
            description: "",
          },
          {
            command: "setSchedule",
            placement: { goal: deferred, cycle },
          },
          {
            command: "setDue",
            goal: deferred,
            due: wallDue,
          },
          {
            command: "setState",
            goal,
            state: "cancelled",
          },
        ],
        idempotencyKey: "punt-1",
        version: 6,
      },
    },
  );
  const sync: BacklogSync = {
    version: 6,
    goals: new Map([
      [
        goal,
        {
          id: goal,
          state: "inProgress",
          title: "Now",
          description: "",
        },
      ],
    ]),
    blocks: [],
    parents: [],
    tracks: [{ track, cycles: [{ cycle, interval }] }],
    schedule: [],
    dues: [],
    pending: [
      { idempotencyKey: "punt-1", mutation: { kind: "bulk", commands: steps } },
    ],
  };
  const taken = takeBacklog(sync, 7);
  assert.equal(taken.goals.get(deferred)?.title, "Later");
  assert.equal(taken.goals.get(goal)?.state, "cancelled");
  assert.deepEqual(taken.schedule, [{ goal: deferred, cycle }]);
  assert.deepEqual(taken.dues, [{ goal: deferred, due: wallDue }]);
});

test("matching plan slices replace tracks, schedule, and dues together", () => {
  const tracks: readonly WireTrackRow[] = [
    { track, cycles: [{ cycle, interval }] },
  ];
  const schedule: readonly SchedulePlacement[] = [{ goal, cycle }];
  const dues = [{ goal, due: wallDue }];
  assert.deepEqual(
    decideBacklogPair({
      localVersion: 1,
      goals: { kind: "snapshot", version: 5, goals: [] },
      blocks: { kind: "snapshot", version: 5, blocks: [] },
      parents: { kind: "snapshot", version: 5, parents: [] },
      tracks: { kind: "snapshot", version: 5, tracks },
      schedule: { kind: "snapshot", version: 5, schedule },
      dues: { kind: "snapshot", version: 5, dues },
    }),
    {
      kind: "replace",
      version: 5,
      goals: [],
      blocks: [],
      parents: [],
      tracks,
      schedule,
      dues,
    },
  );
  const replaced = replaceBacklog(
    emptyBacklog(),
    5,
    new Map(),
    [],
    [],
    tracks,
    schedule,
    dues,
  );
  assert.equal(replaced.version, 5);
  assert.deepEqual(replaced.tracks, tracks);
  assert.deepEqual(replaced.schedule, schedule);
  assert.deepEqual(replaced.dues, dues);
});

test("a stored backlog keeps tracks, schedule, and dues", () => {
  const stored = parseStoredBacklog({
    version: 5,
    goals: [],
    blocks: [],
    parents: [],
    tracks: [{ track, cycles: [{ cycle, interval }] }],
    schedule: [{ goal, cycle }],
    dues: [{ goal, due: wallDue }],
  });
  assert.ok(stored);
  assert.deepEqual(stored.tracks, [{ track, cycles: [{ cycle, interval }] }]);
  assert.deepEqual(stored.schedule, [{ goal, cycle }]);
  assert.deepEqual(stored.dues, [{ goal, due: wallDue }]);
  assert.equal(
    parseStoredBacklog({
      version: 5,
      goals: [],
      blocks: [],
    }),
    null,
  );
});
