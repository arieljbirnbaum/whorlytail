import { expect, test } from "vitest";
import { EMPTY_PLAN_TABLES } from "../../src/domain/planTables.ts";
import { DAY_MS, scaleOfDuration } from "../../src/domain/scale.ts";
import { workspaceFromPlans } from "../../src/domain/workspace.ts";
import { SEED, seededPlans } from "../../src/preview/seed.ts";

const NOW = Date.UTC(2026, 6, 15, 10);

test("a scale is the nearest one by ratio", () => {
  expect(
    [0.04, 1, 2, 5, 10, 14, 28, 31, 60, 90, 180, 365].map((days) =>
      scaleOfDuration(days * DAY_MS),
    ),
  ).toEqual([
    "day",
    "day",
    "day",
    "week",
    "week",
    "week",
    "month",
    "month",
    "quarter",
    "quarter",
    "quarter",
    "year",
  ]);
});

test("tracks run coarse to fine, and ties put newer plans first", () => {
  const plans = seededPlans(NOW);
  const workspace = workspaceFromPlans(
    Object.fromEntries(plans.map(({ listing }) => [listing.plan, listing])),
    new Map(plans.map(({ listing, tables }) => [listing.plan, tables])),
  );
  expect(workspace.tracks.map(({ track, scale }) => [track, scale])).toEqual([
    [SEED.tracks.atlasQuarter, "quarter"],
    [SEED.tracks.gardenMonth, "month"],
    [SEED.tracks.gardenWeek, "week"],
    [SEED.tracks.studioWeek, "week"],
    [SEED.tracks.studioDay, "day"],
  ]);
  expect(workspace.planAccents).toEqual([
    { plan: SEED.plans.studio, accent: "teal" },
    { plan: SEED.plans.garden, accent: "emerald" },
    { plan: SEED.plans.atlas, accent: "cobalt" },
  ]);
});

test("an empty track takes the scale beside it", () => {
  const [studio] = seededPlans(NOW);
  if (studio === undefined) {
    throw new Error("The seed has no plans");
  }
  const { plan } = studio.listing;
  const scales = (trackOrder: readonly string[], cycles: boolean) =>
    workspaceFromPlans(
      { [plan]: studio.listing },
      new Map([
        [plan, { ...(cycles ? studio.tables : EMPTY_PLAN_TABLES), trackOrder }],
      ]),
    ).tracks.map(({ track, scale }) => [track, scale]);
  expect(scales(["new", SEED.tracks.studioDay], true)).toEqual([
    ["new", "day"],
    [SEED.tracks.studioDay, "day"],
  ]);
  expect(scales(["new"], false)).toEqual([["new", "week"]]);
});
