import { afterEach, describe, expect, it, vi } from "vitest";
import { MIN_TICK_SPACING_PX } from "../../src/calendar/rail.ts";
import {
  calendarTicks,
  formatNow,
  formatViewed,
  type LabelKind,
  labeledTick,
  labelShapes,
  MIN_MINOR_SPACING_PX,
  nextTick,
  startOfTick,
  type Tick,
  type TickKind,
} from "../../src/calendar/ticks.ts";
import {
  DAY_MS,
  MONTH_MS,
  QUARTER_MS,
  WEEK_MS,
} from "../../src/domain/scale.ts";

const HOUR_MS = 3_600_000;
const YEAR_MS = 365 * DAY_MS;

afterEach(() => {
  vi.unstubAllEnvs();
});

function describeTick(tick: Tick): string {
  return tick.tier === "minor" ? "minor" : `${tick.tier} ${tick.label}`;
}

function labeled(ticks: readonly Tick[]): string[] {
  return ticks.filter((tick) => tick.tier !== "minor").map(describeTick);
}

function minorTimes(ticks: readonly Tick[]): number[] {
  return ticks.filter((tick) => tick.tier === "minor").map(({ time }) => time);
}

const zones = [
  {
    zone: "UTC",
    clockChangeDays: ["2026-03-29T00:00Z", "2026-10-25T00:00Z"],
    dayLengths: [24, 24],
  },
  {
    zone: "Europe/Berlin",
    clockChangeDays: ["2026-03-29T00:00+01:00", "2026-10-25T00:00+02:00"],
    dayLengths: [23, 25],
  },
  {
    zone: "America/Los_Angeles",
    clockChangeDays: ["2026-03-08T00:00-08:00", "2026-11-01T00:00-07:00"],
    dayLengths: [23, 25],
  },
];

describe.each(zones)("graduated ruler in $zone", (zoneCase) => {
  const { zone, clockChangeDays, dayLengths } = zoneCase;

  /** Reads the wall clock through Intl, independently of the tick code. */
  function wallClock(timeMs: number) {
    const parts = new Map(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,
        weekday: "short",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(timeMs)
        .map((part) => [part.type, part.value]),
    );
    return {
      weekday: parts.get("weekday"),
      month: Number(parts.get("month")),
      day: Number(parts.get("day")),
      time: `${String(parts.get("hour"))}:${String(parts.get("minute"))}:${String(parts.get("second"))}`,
    };
  }

  function labelsFrom(kind: LabelKind, startMs: number, count: number) {
    const labels: string[] = [];
    let time = startOfTick(startMs, kind);
    for (let index = 0; index < count; index += 1) {
      labels.push(describeTick(labeledTick(time, kind)));
      time = nextTick(time, kind);
    }
    return labels;
  }

  it("adds the parent unit only on the parent's boundary", () => {
    vi.stubEnv("TZ", zone);
    const cases: readonly {
      readonly kind: LabelKind;
      readonly from: Date;
      readonly labels: readonly string[];
    }[] = [
      {
        kind: "hour",
        from: new Date(2026, 11, 26, 22),
        labels: [
          "standard 22:00",
          "standard 23:00",
          "major 27 Dec",
          "standard 01:00",
        ],
      },
      {
        kind: "sixHour",
        from: new Date(2026, 11, 26, 12),
        labels: [
          "standard 12:00",
          "standard 18:00",
          "major 27 Dec",
          "standard 06:00",
        ],
      },
      {
        kind: "day",
        from: new Date(2026, 11, 30),
        labels: ["standard 30", "standard 31", "major 1 Jan", "standard 2"],
      },
      {
        kind: "week",
        from: new Date(2026, 11, 14),
        labels: [
          "standard W51",
          "standard W52",
          "standard W53",
          "major W01 2027",
          "standard W02",
        ],
      },
      {
        kind: "month",
        from: new Date(2026, 10, 1),
        labels: [
          "standard Nov",
          "standard Dec",
          "major Jan 2027",
          "standard Feb",
        ],
      },
      {
        kind: "quarter",
        from: new Date(2026, 6, 1),
        labels: ["standard Q3", "standard Q4", "major Q1 2027", "standard Q2"],
      },
      {
        kind: "year",
        from: new Date(2026, 0, 1),
        labels: ["standard 2026", "standard 2027", "standard 2028"],
      },
    ];
    for (const { kind, from, labels } of cases) {
      expect(labelsFrom(kind, from.getTime(), labels.length)).toEqual(labels);
    }
  });

  it("names the ISO week-year, not the calendar year", () => {
    vi.stubEnv("TZ", zone);
    const week = (year: number, month: number, day: number) =>
      describeTick(
        labeledTick(new Date(year, month - 1, day).getTime(), "week"),
      );
    expect(week(2024, 12, 30)).toBe("major W01 2025");
    expect(week(2025, 12, 29)).toBe("major W01 2026");
    expect(week(2026, 12, 28)).toBe("standard W53");
    expect(week(2027, 1, 4)).toBe("major W01 2027");
    expect(week(2027, 12, 27)).toBe("standard W52");
    expect(week(2028, 1, 3)).toBe("major W01 2028");
  });

  it("puts every boundary on the local midnight of its calendar unit", () => {
    vi.stubEnv("TZ", zone);
    const cases: readonly {
      readonly kind: TickKind;
      readonly count: number;
      readonly fits: (clock: ReturnType<typeof wallClock>) => boolean;
    }[] = [
      { kind: "day", count: 365, fits: () => true },
      { kind: "week", count: 53, fits: ({ weekday }) => weekday === "Mon" },
      {
        kind: "halfMonth",
        count: 24,
        fits: ({ day }) => day === 1 || day === 16,
      },
      { kind: "month", count: 12, fits: ({ day }) => day === 1 },
      {
        kind: "quarter",
        count: 4,
        fits: ({ month, day }) => day === 1 && [1, 4, 7, 10].includes(month),
      },
      {
        kind: "year",
        count: 1,
        fits: ({ month, day }) => month === 1 && day === 1,
      },
    ];
    const end = new Date(2027, 0, 1).getTime();
    for (const { kind, count, fits } of cases) {
      const clocks: ReturnType<typeof wallClock>[] = [];
      let time = startOfTick(new Date(2026, 0, 1, 15, 4).getTime(), kind);
      while (time < end) {
        expect(startOfTick(time, kind)).toBe(time);
        expect(startOfTick(time + 1, kind)).toBe(time);
        expect(startOfTick(time - 1, kind)).toBeLessThan(time);
        clocks.push(wallClock(time));
        time = nextTick(time, kind);
      }
      expect(clocks).toHaveLength(count);
      for (const clock of clocks) {
        expect(clock.time).toBe("00:00:00");
        expect(fits(clock)).toBe(true);
      }
    }
  });

  it("keeps wall-clock ticks and every real hour across clock changes", () => {
    vi.stubEnv("TZ", zone);
    for (const [index, day] of clockChangeDays.entries()) {
      const midnight = Date.parse(day);
      const nextMidnight = nextTick(midnight, "day");
      const hours = dayLengths[index];
      expect(startOfTick(midnight + 15 * HOUR_MS, "day")).toBe(midnight);
      expect(nextMidnight - midnight).toBe((hours ?? 0) * HOUR_MS);
      expect(wallClock(nextMidnight).time).toBe("00:00:00");
      expect(labelsFrom("sixHour", midnight, 5).slice(1, 4)).toEqual([
        "standard 06:00",
        "standard 12:00",
        "standard 18:00",
      ]);

      let time = midnight;
      let count = 0;
      while (time < nextMidnight) {
        expect(startOfTick(time + 1, "hour")).toBe(time);
        const following = nextTick(time, "hour");
        expect(following - time).toBe(HOUR_MS);
        time = following;
        count += 1;
      }
      expect(count).toBe(hours);
    }
  });

  it("never lets labels collide or notches crowd, at any zoom", () => {
    vi.stubEnv("TZ", zone);
    for (const scale of [DAY_MS, WEEK_MS, MONTH_MS, QUARTER_MS, YEAR_MS]) {
      for (let zt = 24; zt <= 12_000; zt *= 1.13) {
        const density = zt / scale;
        for (const visiblePx of [299, 349, 728, 816, 1_300]) {
          const start = new Date(2026, 1, 20).getTime();
          const ticks = calendarTicks(
            start,
            start + visiblePx / density,
            scale,
            density,
          );
          for (let index = 1; index < ticks.length; index += 1) {
            const before = ticks[index - 1];
            const after = ticks[index];
            if (before === undefined || after === undefined) {
              throw new Error("missing tick");
            }
            const gap = (after.time - before.time) * density;
            const bothLabeled =
              before.tier !== "minor" && after.tier !== "minor";
            expect(gap).toBeGreaterThanOrEqual(
              (bothLabeled ? MIN_TICK_SPACING_PX : MIN_MINOR_SPACING_PX) - 1e-6,
            );
          }
        }
      }
    }
  });
});

describe("label unit", () => {
  const start = new Date(2026, 11, 14).getTime();
  const labelsAt = (scale: number, zt: number, visiblePx: number) =>
    labeled(
      calendarTicks(start, start + (visiblePx * scale) / zt, scale, zt / scale),
    );

  it("shows each track's own unit in the first view", () => {
    expect(labelsAt(WEEK_MS, 268, 816)).toEqual([
      "standard W51",
      "standard W52",
      "standard W53",
      "major W01 2027",
    ]);
    expect(labelsAt(MONTH_MS, 268, 816)).toEqual([
      "standard Dec",
      "major Jan 2027",
      "standard Feb",
      "standard Mar",
    ]);
    expect(labelsAt(QUARTER_MS, 268, 816)).toEqual([
      "standard Q4",
      "major Q1 2027",
      "standard Q2",
      "standard Q3",
    ]);
  });

  it("labels hours on a day track once they have room", () => {
    expect(labelsAt(DAY_MS, 109, 218)).toEqual([
      "standard 14",
      "standard 15",
      "standard 16",
    ]);
    expect(labelsAt(DAY_MS, 268, 268)).toEqual([
      "major 14 Dec",
      "standard 06:00",
      "standard 12:00",
      "standard 18:00",
      "major 15 Dec",
    ]);
    expect(labelsAt(DAY_MS, 1_200, 100)).toEqual([
      "major 14 Dec",
      "standard 01:00",
      "standard 02:00",
    ]);
  });

  it("refines once the view holds fewer than two of the track's unit", () => {
    expect(labelsAt(WEEK_MS, 420, 420)[0]).toBe("standard 14");
    expect(labelsAt(MONTH_MS, 1_200, 816)).toContain("major 1 Jan");
    expect(labelsAt(QUARTER_MS, 600, 816)).toContain("major Jan 2027");
  });

  it("coarsens past the track's own unit when its pills would touch", () => {
    expect(labelsAt(DAY_MS, 10, 280)).toEqual([
      "standard W51",
      "standard W52",
      "standard W53",
      "major W01 2027",
      "standard W02",
    ]);
    expect(labelsAt(QUARTER_MS, 10, 0)).toEqual(["standard 2026"]);
  });
});

describe("minor ticks", () => {
  const start = new Date(2026, 11, 1).getTime();
  const minorsAt = (scale: number, zt: number, spanMs: number) =>
    minorTimes(calendarTicks(start, start + spanMs, scale, zt / scale));

  it("divides each unit by its listed sub-unit", () => {
    const hours = minorsAt(DAY_MS, 268, DAY_MS).map((time) =>
      new Date(time).getHours(),
    );
    expect(hours).toHaveLength(20);
    expect(hours).not.toContain(6);

    const sixHours = minorsAt(DAY_MS, 109, DAY_MS).map((time) =>
      new Date(time).getHours(),
    );
    expect(sixHours).toEqual([6, 12, 18]);
    const days = minorsAt(WEEK_MS, 268, 20 * DAY_MS).map((time) =>
      new Date(time).getDay(),
    );
    expect(days).toHaveLength(18);
    expect(days).not.toContain(1);

    const weeks = minorsAt(MONTH_MS, 268, 30 * DAY_MS).map((time) =>
      new Date(time).getDate(),
    );
    expect(weeks).toEqual([30, 7, 14, 21, 28]);

    const months = minorsAt(QUARTER_MS, 268, 200 * DAY_MS).map((time) =>
      new Date(time).getMonth(),
    );
    expect(months).toEqual([11, 1, 2, 4, 5]);

    const quarters = minorsAt(YEAR_MS, 200, 2 * YEAR_MS).map((time) =>
      new Date(time).getMonth(),
    );
    expect(new Set(quarters)).toEqual(new Set([3, 6, 9]));
  });

  it("falls back to a coarser sub-unit, then hides", () => {
    const noons = minorsAt(DAY_MS, 30, DAY_MS).map((time) =>
      new Date(time).getHours(),
    );
    expect(noons).toEqual([12]);
    const halves = minorsAt(MONTH_MS, 30, 30 * DAY_MS).map((time) =>
      new Date(time).getDate(),
    );
    expect(halves).toEqual([16]);
    expect(minorsAt(WEEK_MS, 50, 14 * DAY_MS)).toEqual([]);
    expect(minorsAt(QUARTER_MS, 24, 200 * DAY_MS)).toEqual([]);
  });

  it("drops a week notch that would crowd the 1st", () => {
    const from = new Date(2026, 5, 1).getTime();
    const pixelsPerMs = 40 / MONTH_MS;
    const dates = minorTimes(
      calendarTicks(from, from + 60 * DAY_MS, MONTH_MS, pixelsPerMs),
    ).map((time) => new Date(time).getDate());
    expect(dates).toEqual([8, 15, 22, 13, 20]);
  });
});

describe("pill labels", () => {
  it("matches the precision each track can show", () => {
    const now = new Date(2026, 11, 27, 7, 2).getTime();
    const at = (scale: number, zt: number) =>
      formatNow(now, (zt / scale) * DAY_MS);
    for (const zt of [239, 268]) {
      expect(at(DAY_MS, zt)).toBe("Now · 07:02");
      expect(at(WEEK_MS, zt)).toBe("Now · 27 Dec");
      expect(at(MONTH_MS, zt)).toBe("Now · Dec 2026");
      expect(at(QUARTER_MS, zt)).toBe("Now · Q4 2026");
    }
    expect(at(DAY_MS, 24)).toBe("Now · 27 Dec");
    expect(at(QUARTER_MS, 24)).toBe("Now · 2026");
  });

  it("names the quarter that holds each month", () => {
    const quarters = Array.from({ length: 12 }, (_, month) =>
      formatNow(new Date(2026, month, 15).getTime(), 3),
    );
    expect(quarters).toEqual(
      [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4].map(
        (quarter) => `Now · Q${String(quarter)} 2026`,
      ),
    );
  });

  it("dates a viewed clock time only when it is on another day", () => {
    const now = new Date(2026, 11, 27, 7, 2).getTime();
    const viewed = new Date(2026, 11, 25, 14, 20).getTime();
    const laterToday = new Date(2026, 11, 27, 14, 20).getTime();
    expect(formatViewed(laterToday, now, 268)).toBe("14:20");
    expect(formatViewed(viewed, now, 268)).toBe("25 Dec 14:20");
    expect(formatViewed(viewed, now, 38)).toBe("25 Dec");
    expect(formatViewed(viewed, now, 9)).toBe("Dec 2026");
    expect(formatViewed(viewed, now, 3)).toBe("Q4 2026");
    expect(formatViewed(viewed, now, 0.2)).toBe("2026");
  });
});

it("lists every label the ruler can show, once per tier", () => {
  const shapes = labelShapes().map(({ tier, label }) => `${tier} ${label}`);
  expect(new Set(shapes).size).toBe(shapes.length);
  expect(shapes).toEqual(
    expect.arrayContaining([
      "standard 00:00",
      "major 00 Dec",
      "standard W00",
      "major W00 0000",
      "major Jan 0000",
      "major Q0 0000",
      "standard 0000",
    ]),
  );
});
