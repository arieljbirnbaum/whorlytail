import { expect, type Page } from "@playwright/test";
import { z } from "zod";
import { fixedDateTime, instantMs } from "../src/domain/time.ts";
import {
  type BacklogStep,
  PlanListing,
  PlanSnapshot,
} from "../src/protocol/schema.generated.ts";
import {
  choose,
  closeModal,
  confirmation,
  fillAndSave,
  modal,
  openCycle,
  openGoal,
  openPlan,
  openPlansMenu,
  pickDay,
  popover,
  setTime,
  undoToast,
} from "./modals.ts";

const DAY_MS = 86_400_000;
const ZONE = "Europe/Berlin";
const PLAN =
  "whorlytail://ada@whorlytail.test/plan/00000000-0000-4000-8000-0000000000a1";
const id = (kind: string, serial: number) =>
  `${PLAN}/${kind}/00000000-0000-4000-8000-${String(serial).padStart(12, "0")}`;
const WEEK = id("track", 1);
const DAY = id("track", 2);
const WEEK_CYCLE = id("cycle", 11);
const DAY_CYCLE = id("cycle", 12);
const ALPHA = id("goal", 21);
const BETA = id("goal", 22);
const GAMMA = id("goal", 23);

async function post(
  page: Page,
  origin: string,
  path: string,
  data: unknown,
): Promise<unknown> {
  const response = await page.request.post(path, { data, headers: { origin } });
  const body: unknown = await response.json();
  expect(response.ok(), JSON.stringify(body)).toBe(true);
  return body;
}

async function plans(page: Page, origin: string) {
  return z
    .object({ version: z.int(), result: z.array(PlanListing) })
    .parse(
      await post(page, origin, "/query", { plans: { query: "listPlans" } }),
    );
}

async function snapshot(page: Page, origin: string, plan: string) {
  return z
    .object({ version: z.int(), result: PlanSnapshot })
    .parse(
      await post(page, origin, "/query", { plan: { plan, query: "snapshot" } }),
    ).result;
}

function interval(days: number) {
  const now = Date.now();
  return {
    startTime: fixedDateTime(now - (days * DAY_MS) / 2, ZONE),
    endTime: fixedDateTime(now + (days * DAY_MS) / 2, ZONE),
  };
}

async function seed(page: Page, origin: string): Promise<void> {
  const { invite } = z
    .object({ invite: z.string() })
    .parse(await post(page, origin, "/__test/reset", {}));
  await post(page, origin, "/rpc", {
    account: {
      command: "signUp",
      username: "ada",
      password: "correct horse battery staple",
      timeZone: ZONE,
      invite,
      deliverSessionAs: "cookie",
    },
  });
  await post(page, origin, "/rpc", {
    plans: {
      command: "createPlan",
      plan: PLAN,
      name: "Live",
      idempotencyKey: crypto.randomUUID(),
      version: (await plans(page, origin)).version,
    },
  });
  const commands: BacklogStep[] = [
    { command: "addTrack", track: WEEK, index: 0 },
    { command: "addTrack", track: DAY, index: 1 },
    {
      command: "addCycle",
      cycle: WEEK_CYCLE,
      track: WEEK,
      interval: interval(7),
    },
    {
      command: "addCycle",
      cycle: DAY_CYCLE,
      track: DAY,
      interval: interval(1),
    },
    { command: "setGoal", goal: ALPHA, title: "Alpha", description: "" },
    { command: "setGoal", goal: BETA, title: "Beta", description: "" },
    { command: "setGoal", goal: GAMMA, title: "Gamma", description: "" },
  ];
  await post(page, origin, "/rpc", {
    plan: {
      plan: PLAN,
      command: "bulk",
      commands,
      idempotencyKey: crypto.randomUUID(),
      version: 0,
    },
  });
}

export async function liveModalsPersist(
  page: Page,
  origin: string | undefined,
  path: string,
): Promise<void> {
  if (origin === undefined) {
    throw new Error("The project sets no baseURL");
  }
  await seed(page, origin);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(path);
  await expect(page.locator(".wt-tray [data-goal]")).toHaveCount(3);
  await expect(page.locator(".wt-sync-pill")).toHaveCount(0);

  const button = (name: string) =>
    modal(page).getByRole("button", { name, exact: true });
  const field = (name: string) =>
    modal(page).getByRole("textbox", { name, exact: true });
  const stored = () => snapshot(page, origin, PLAN);
  const listing = async () =>
    (await plans(page, origin)).result.find(({ plan }) => plan === PLAN);

  await openGoal(page, BETA);
  await fillAndSave(field("Title"), "Beta two");
  await fillAndSave(field("Description"), "Details");
  await fillAndSave(field("Outcome"), "Result");
  const state = "State of Beta two: To do";
  await choose(page, button(state), state, "In progress");
  await choose(page, button("Parent"), "Parent", "Alpha");
  await choose(page, button("Add blocked by"), "Add blocked by", "Gamma");
  await button("Cycle").click();
  await popover(page, "Cycle").getByRole("button").first().click();
  await button("Due").click();
  const due = popover(page, "Due date");
  await pickDay(page, due, 2027, "October", 31);
  await setTime(due, 2, 30);
  await due
    .getByRole("group", { name: "02:30 occurs twice" })
    .getByRole("button")
    .last()
    .click();
  await page.keyboard.press("Escape");

  await expect
    .poll(async () => {
      const current = await stored();
      const dueAt = current.dues[0]?.due;
      return {
        goal: current.goals.find(({ goal }) => goal === BETA),
        outcomes: current.goalOutcomes,
        parents: current.parents,
        schedule: current.schedule,
        due:
          dueAt === undefined ? null : new Date(instantMs(dueAt)).toISOString(),
        blocks: current.blocks.some(
          ({ blocker, blocked }) => blocker === GAMMA && blocked === BETA,
        ),
      };
    })
    .toEqual({
      goal: {
        goal: BETA,
        title: "Beta two",
        description: "Details",
        state: "inProgress",
      },
      outcomes: [{ goal: BETA, outcome: "Result" }],
      parents: [{ child: BETA, parent: ALPHA }],
      schedule: [{ goal: BETA, cycle: WEEK_CYCLE }],
      due: "2027-10-31T01:30:00.000Z",
      blocks: true,
    });

  await button("Remove Gamma").click();
  await choose(page, button("Parent"), "Parent", "Unlink from parent");
  await choose(page, button("Cycle"), "Cycle", "No cycle");
  await button("Due").click();
  await popover(page, "Due date")
    .getByRole("button", { name: "Clear" })
    .click();
  await expect
    .poll(async () => {
      const current = await stored();
      return [current.blocks, current.parents, current.schedule, current.dues];
    })
    .toEqual([[], [], [], []]);

  await button("Delete goal").click();
  await expect.poll(async () => (await stored()).goals.length).toBe(2);
  await undoToast(page).getByRole("button", { name: "Undo" }).click();
  await expect
    .poll(async () => (await stored()).goalOutcomes)
    .toEqual([{ goal: BETA, outcome: "Result" }]);

  await openCycle(page, DAY_CYCLE);
  await modal(page).locator('[data-field="start"]').click();
  const start = popover(page, "Start date");
  await pickDay(page, start, 2027, "June", 1);
  await setTime(start, 6, 0);
  await page.keyboard.press("Escape");
  await modal(page).locator('[data-field="duration"]').click();
  const duration = popover(page, "Duration");
  await duration.getByRole("button", { name: "Day", exact: true }).click();
  const durationCount = duration.getByRole("spinbutton", {
    name: "Duration count",
  });
  await durationCount.fill("2");
  await durationCount.press("Enter");
  await page.keyboard.press("Escape");
  await expect(duration).toBeHidden();
  await choose(page, button("Track"), "Track", "Live · Week");
  await expect
    .poll(async () => {
      const track = (await stored()).tracks.find((entry) =>
        entry.cycles.some(({ cycle }) => cycle === DAY_CYCLE),
      );
      const moved = track?.cycles.find(({ cycle }) => cycle === DAY_CYCLE);
      return moved === undefined
        ? null
        : [
            track?.track,
            new Date(instantMs(moved.interval.startTime)).toISOString(),
            new Date(instantMs(moved.interval.endTime)).toISOString(),
          ];
    })
    .toEqual([WEEK, "2027-06-01T04:00:00.000Z", "2027-06-03T04:00:00.000Z"]);
  await button("Delete cycle").click();
  await expect
    .poll(
      async () =>
        (await stored()).tracks.flatMap(({ cycles }) => cycles).length,
    )
    .toBe(1);

  await page.locator(`[data-new-cycle="${DAY}"]`).click();
  await expect(
    modal(page).getByRole("region", { name: "Goals", exact: true }),
  ).toBeVisible();
  await expect
    .poll(
      async () =>
        (await stored()).tracks.find(({ track }) => track === DAY)?.cycles
          .length,
    )
    .toBe(1);
  await closeModal(page);

  await openPlan(page, "Live");
  await fillAndSave(field("Plan title"), "Live two");
  await button("plum").click();
  await expect
    .poll(async () => {
      const found = await listing();
      return [found?.name, found?.accent];
    })
    .toEqual(["Live two", "plum"]);

  await button("Add track").click();
  await expect.poll(async () => (await stored()).tracks.length).toBe(3);
  const added = (await stored()).tracks[2]?.track;
  await choose(page, button("Scale of Day 2"), "Scale of Day 2", "Year");
  await expect
    .poll(async () => (await stored()).trackScales)
    .toContainEqual({ track: added, scale: "year" });
  await button("Move Year up").click();
  await expect
    .poll(async () => (await stored()).tracks.map(({ track }) => track))
    .toEqual([WEEK, added, DAY]);
  await button("Delete Year").click();
  await expect.poll(async () => (await stored()).tracks.length).toBe(2);
  await button("Delete Day").click();
  await confirmation(page)
    .getByRole("button", { name: "Delete track" })
    .click();
  await expect
    .poll(async () => (await stored()).tracks.map(({ track }) => track))
    .toEqual([WEEK]);

  const before = await stored();
  await button("Delete plan").click();
  await confirmation(page).getByRole("button", { name: "Delete plan" }).click();
  await expect.poll(listing).toBeUndefined();
  await undoToast(page).getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await listing())?.accent).toBe("plum");
  await expect.poll(stored).toEqual(before);

  const menu = await openPlansMenu(page);
  await menu.getByRole("button", { name: "New plan" }).click();
  await fillAndSave(field("Plan title"), "Second");
  await expect
    .poll(async () =>
      (await plans(page, origin)).result.map(({ name }) => name),
    )
    .toContain("Second");
  const second = (await plans(page, origin)).result.find(
    ({ name }) => name === "Second",
  );
  if (second === undefined) {
    throw new Error("no second plan");
  }
  await expect
    .poll(
      async () =>
        (await snapshot(page, origin, second.plan)).trackScales.length,
    )
    .toBe(1);
  await expect(page.locator(".wt-rollback-toast")).toHaveCount(0);

  await page.reload();
  await expect(page.locator(".wt-tray [data-goal]")).toHaveCount(3);
  await openPlan(page, "Live two");
  await expect(button("plum")).toHaveAttribute("aria-pressed", "true");
}
