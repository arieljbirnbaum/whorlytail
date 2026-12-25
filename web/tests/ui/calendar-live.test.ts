import assert from "node:assert/strict";
import { test } from "node:test";
import { NOW_MIN } from "../../src/design/model.ts";
import { localPartsInZone } from "../../src/domain/datetime.ts";
import {
  calendarTracksFromBoards,
  liveTicks,
  minutesFromNow,
} from "../../src/ui/calendar-live.ts";

const zone = "Europe/Berlin";
const nowMs = Date.parse("2026-06-15T13:30:00Z");

test("live month ticks land on local month starts", () => {
  const ticks = liveTicks({ cadence: "month", nowMs, timeZone: zone });
  assert.equal(ticks.length, 5);
  for (const tick of ticks) {
    const instant = nowMs + (tick.atMin - NOW_MIN) * 60 * 1000;
    const parts = localPartsInZone(instant, zone);
    assert.notEqual(parts, null);
    if (parts === null) continue;
    assert.equal(parts.day, 1);
    assert.equal(parts.hour, 0);
    assert.equal(parts.minute, 0);
  }
});

test("minutesFromNow uses the design now origin", () => {
  assert.equal(minutesFromNow(nowMs, nowMs), NOW_MIN);
});

test("calendar tracks include live cycles from a plan board", () => {
  const tracks = calendarTracksFromBoards({
    boards: [
      {
        plan: {
          plan: "plan-home",
          name: "Home",
          createdAt: "2026-01-01T00:00:00Z",
          timeZone: zone,
          effectiveTimeZone: zone,
        },
        goals: new Map([
          [
            "goal-alpha",
            {
              id: "goal-alpha",
              title: "Alpha",
              description: "",
              state: "needsAction",
            },
          ],
        ]),
        tracks: [
          {
            track: "track-week",
            cycles: [
              {
                cycle: "cycle-week",
                interval: {
                  startTime: {
                    wall: {
                      local: "2026-06-15T00:00:00",
                      timeZone: zone,
                    },
                  },
                  endTime: {
                    wall: {
                      local: "2026-06-22T00:00:00",
                      timeZone: zone,
                    },
                  },
                },
              },
            ],
          },
        ],
        schedule: [{ goal: "goal-alpha", cycle: "cycle-week" }],
        parents: [],
        dues: [],
        cycleReviews: [],
        goalOutcomes: [],
      },
    ],
    accents: new Map(),
    visibilityOf: () => "show",
    nowMs,
    timeZone: zone,
  });
  assert.equal(tracks.length, 1);
  const track = tracks[0];
  assert.notEqual(track, undefined);
  if (track === undefined) return;
  assert.equal(track.label.startsWith("Home · "), true);
  assert.equal(track.cycles.length, 1);
  const cycle = track.cycles[0];
  assert.notEqual(cycle, undefined);
  if (cycle === undefined) return;
  assert.deepEqual(cycle.goals, ["Alpha"]);
});
