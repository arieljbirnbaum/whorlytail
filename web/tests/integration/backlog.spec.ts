import type { Locator, Page } from "@playwright/test";
import { z } from "zod";
import { fixedDateTime } from "../../src/domain/time.ts";
import {
  type BacklogCommand,
  PlanSnapshot,
} from "../../src/protocol/schema.generated.ts";
import { expect, test } from "../browser.ts";

const USERNAME = "ada";
const DAY_MS = 86_400_000;

function uri(kind: string, serial: number, plan: string): string {
  return `${plan}/${kind}/00000000-0000-4000-8000-${String(serial).padStart(12, "0")}`;
}

const STUDIO = `whorlytail://${USERNAME}@whorlytail.test/plan/00000000-0000-4000-8000-000000000001`;
const GARDEN = `whorlytail://${USERNAME}@whorlytail.test/plan/00000000-0000-4000-8000-000000000002`;

const TRACKS = {
  studioWeek: uri("track", 11, STUDIO),
  studioDay: uri("track", 12, STUDIO),
  gardenMonth: uri("track", 21, GARDEN),
};
const CYCLES = {
  studioWeek: uri("cycle", 101, STUDIO),
  studioDay: uri("cycle", 102, STUDIO),
  gardenMonth: uri("cycle", 201, GARDEN),
};
const GOALS = {
  first: uri("goal", 1001, STUDIO),
  second: uri("goal", 1002, STUDIO),
  third: uri("goal", 1003, STUDIO),
  child: uri("goal", 1004, STUDIO),
  garden: uri("goal", 2001, GARDEN),
};

const versionSchema = z.object({ version: z.int() });

function originOf(baseURL: string | undefined): string {
  if (baseURL === undefined) {
    throw new Error("The integration project sets no baseURL");
  }
  return baseURL;
}

async function post(
  page: Page,
  origin: string,
  path: string,
  data: unknown,
): Promise<unknown> {
  const response = await page.request.post(path, {
    data,
    headers: { origin },
  });
  const body: unknown = await response.json();
  expect(response.ok(), JSON.stringify(body)).toBe(true);
  return body;
}

async function snapshot(page: Page, origin: string, plan: string) {
  return z.object({ version: z.int(), result: PlanSnapshot }).parse(
    await post(page, origin, "/query", {
      plan: { plan, query: "snapshot" },
    }),
  );
}

async function createPlan(
  page: Page,
  origin: string,
  plan: string,
  name: string,
  commands: readonly BacklogCommand[],
): Promise<void> {
  const { version } = versionSchema.parse(
    await post(page, origin, "/query", { plans: { query: "listPlans" } }),
  );
  await post(page, origin, "/rpc", {
    plans: {
      command: "createPlan",
      plan,
      name,
      idempotencyKey: crypto.randomUUID(),
      version,
    },
  });
  const current = await snapshot(page, origin, plan);
  await post(page, origin, "/rpc", {
    plan: {
      plan,
      command: "bulk",
      commands,
      idempotencyKey: crypto.randomUUID(),
      version: current.version,
    },
  });
}

function goal(id: string, title: string): BacklogCommand {
  return { command: "setGoal", goal: id, title, description: "" };
}

function track(
  trackId: string,
  cycleId: string,
  index: number,
  days: number,
): BacklogCommand[] {
  const now = Date.now();
  return [
    { command: "addTrack", track: trackId, index },
    {
      command: "addCycle",
      cycle: cycleId,
      track: trackId,
      interval: {
        startTime: fixedDateTime(now - (days * DAY_MS) / 2, "UTC"),
        endTime: fixedDateTime(now + (days * DAY_MS) / 2, "UTC"),
      },
    },
  ];
}

async function signUp(page: Page, origin: string): Promise<void> {
  const { invite } = z
    .object({ invite: z.string() })
    .parse(await post(page, origin, "/__test/reset", {}));
  await post(page, origin, "/rpc", {
    account: {
      command: "signUp",
      username: USERNAME,
      password: "correct horse battery staple",
      timeZone: "Europe/Berlin",
      invite,
      deliverSessionAs: "cookie",
    },
  });
}

async function seed(page: Page, origin: string): Promise<void> {
  await signUp(page, origin);
  await createPlan(page, origin, STUDIO, "Studio", [
    ...track(TRACKS.studioWeek, CYCLES.studioWeek, 0, 7),
    ...track(TRACKS.studioDay, CYCLES.studioDay, 1, 1),
    goal(GOALS.first, "Draft release"),
    goal(GOALS.second, "Review release"),
    goal(GOALS.third, "Publish update"),
    goal(GOALS.child, "Check release notes"),
    {
      command: "addDependencyEdge",
      edge: { blocker: GOALS.first, blocked: GOALS.second },
    },
    {
      command: "addDependencyEdge",
      edge: { blocker: GOALS.first, blocked: GOALS.third },
    },
    { command: "setParent", child: GOALS.child, parent: GOALS.second },
    {
      command: "setSchedule",
      placement: { goal: GOALS.first, cycle: CYCLES.studioDay },
    },
  ]);
  await createPlan(page, origin, GARDEN, "Garden", [
    ...track(TRACKS.gardenMonth, CYCLES.gardenMonth, 0, 30),
    goal(GOALS.garden, "Water the garden"),
  ]);
}

function tray(page: Page): Locator {
  return page.locator(".wt-tray");
}

function goalRow(page: Page, title: string): Locator {
  return tray(page).locator("[data-goal]").filter({ hasText: title });
}

function goalById(page: Page, id: string): Locator {
  return tray(page).locator(`[data-goal="${id}"]`);
}

function titleInput(page: Page): Locator {
  return tray(page).getByRole("textbox", { name: "Goal title" });
}

function newGoal(page: Page, plan: string): Locator {
  return tray(page).getByRole("button", { name: `New goal in ${plan}` });
}

async function editGoal(page: Page, title: string): Promise<Locator> {
  await goalRow(page, title).locator(".wt-goal-body").click();
  const input = titleInput(page);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(title);
  return input;
}

async function finishEditing(page: Page): Promise<void> {
  await titleInput(page).press("Escape");
  await expect(titleInput(page)).toHaveCount(0);
}

function header(page: Page, trackId: string): Locator {
  return page.locator(`[data-track-header="${trackId}"]`);
}

async function openPlans(page: Page): Promise<Locator> {
  const menu = page.getByRole("dialog", { name: "Plans", exact: true });
  if (!(await menu.isVisible())) {
    await page.getByRole("button", { name: "Plans", exact: true }).click();
  }
  await expect(menu).toBeVisible();
  return menu;
}

async function setVisibility(
  page: Page,
  plan: string,
  state: "Show" | "Dim" | "Hide",
): Promise<void> {
  const menu = await openPlans(page);
  const button = menu
    .getByRole("group", { name: plan, exact: true })
    .getByRole("button", { name: state, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

async function closePlans(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Plans", exact: true }),
  ).toBeHidden();
}

async function openApp(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/");
  await expect(goalRow(page, "Draft release")).toBeVisible();
  await expect(page.locator(".wt-sync-pill")).toHaveCount(0);
}

async function box(locator: Locator) {
  const result = await locator.boundingBox();
  if (result === null) {
    throw new Error("Element has no bounding box");
  }
  return result;
}

test.beforeEach(async ({ page, baseURL }) => {
  await seed(page, originOf(baseURL));
});

test("plans show, dim, and hide tracks and goals, and persist", async ({
  page,
}) => {
  await openApp(page);
  const menu = await openPlans(page);
  await expect(menu.locator(".wt-plans-row")).toHaveCount(2);
  await expect(menu.locator(".wt-plans-row").first()).toContainText("2 tracks");
  await expect(menu.locator(".wt-plans-row").last()).toContainText("1 track");
  await expect(
    page.getByRole("button", { name: "Plans", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(
    page
      .getByRole("button", { name: "Plans", exact: true })
      .locator(".wt-chevron"),
  ).toHaveCSS("transform", "matrix(-1, 0, 0, -1, 0, 0)");

  const gardenCard = page.locator(`[data-cycle-card="${CYCLES.gardenMonth}"]`);
  const studioCard = page.locator(`[data-cycle-card="${CYCLES.studioDay}"]`);
  const studioWidth = (await box(studioCard)).width;

  await setVisibility(page, "Studio", "Dim");
  await expect(header(page, TRACKS.studioDay)).toHaveCSS("opacity", "0.45");
  await expect(studioCard).toHaveCSS("opacity", "0.45");
  await expect(goalRow(page, "Draft release")).toHaveCSS("opacity", "0.45");
  await expect(goalRow(page, "Water the garden")).toHaveCSS("opacity", "1");

  await setVisibility(page, "Studio", "Hide");
  await expect(header(page, TRACKS.studioDay)).toHaveCount(0);
  await expect(header(page, TRACKS.studioWeek)).toHaveCount(0);
  await expect(studioCard).toHaveCount(0);
  await expect(goalRow(page, "Draft release")).toHaveCount(0);
  await expect(goalRow(page, "Water the garden")).toBeVisible();
  await expect
    .poll(async () => (await box(gardenCard)).width)
    .toBeCloseTo(studioWidth, 0);
  await expect(
    menu
      .getByRole("group", { name: "Studio" })
      .getByRole("button", { name: "Hide" }),
  ).toHaveCSS("text-decoration-line", "none");

  await setVisibility(page, "Garden", "Dim");
  await page.reload();
  await expect(goalRow(page, "Water the garden")).toHaveAttribute(
    "data-visibility",
    "dim",
  );
  await expect(header(page, TRACKS.studioDay)).toHaveCount(0);

  await setVisibility(page, "Studio", "Show");
  await setVisibility(page, "Garden", "Show");
  await expect(header(page, TRACKS.studioDay)).toHaveCSS("opacity", "1");
  await expect(goalRow(page, "Draft release")).toBeVisible();
});

test("hiding every plan lights the Plans beacon", async ({ page }) => {
  await openApp(page);
  const trigger = page.getByRole("button", { name: "Plans", exact: true });
  await setVisibility(page, "Studio", "Hide");
  await setVisibility(page, "Garden", "Hide");
  await expect(page.locator(".wt-calendar-hidden")).toHaveText(
    "All plans hidden",
  );
  await expect(tray(page).getByText("All plans hidden")).toBeVisible();
  await expect(page.locator("[data-track-header]")).toHaveCount(0);
  await expect(page.locator(".wt-now-hud")).toBeHidden();
  await expect(page.locator(".wt-caliper")).toBeHidden();
  await expect(page.locator(".wt-crosshair")).toBeHidden();
  await expect(trigger).toHaveClass(/wt-beacon/);
  await expect(trigger).toHaveCSS("animation-name", "wt-beacon-pulse");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(trigger).toHaveCSS("animation-name", "none");
  await expect(trigger).not.toHaveCSS("box-shadow", "none");

  await closePlans(page);
  await page.mouse.click(300, 400);
  await openPlans(page);
  await expect(trigger).not.toHaveClass(/wt-beacon/);
  await setVisibility(page, "Garden", "Show");
  await expect(header(page, TRACKS.gardenMonth)).toBeVisible();
  await expect(page.locator(".wt-calendar-hidden")).toHaveCount(0);
  await expect(page.locator(".wt-now-hud")).toBeVisible();
  await expect(page.locator(".wt-now-pill")).toHaveText(/^Now · /);
});

test("the account menu switches and persists all three themes", async ({
  page,
}) => {
  await openApp(page);
  const account = page.getByRole("button", { name: "Whorlytail" });
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "peacock");
  const backgrounds = new Set<string>();

  for (const theme of [
    { label: "Bamboo", id: "bamboo" },
    { label: "Cobalt", id: "cobalt" },
    { label: "Peacock", id: "peacock" },
  ]) {
    await account.click();
    const swatch = page.getByRole("button", { name: theme.label, exact: true });
    await swatch.click();
    await expect(html).toHaveAttribute("data-theme", theme.id);
    await expect(swatch).toHaveAttribute("aria-pressed", "true");
    backgrounds.add(
      await page.locator("body").evaluate((body) => {
        return getComputedStyle(body).backgroundColor;
      }),
    );
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(goalRow(page, "Draft release")).toBeVisible();
    await expect(html).toHaveAttribute("data-theme", theme.id);
  }
  expect(backgrounds.size).toBe(3);
});

test("tray search filters goals and highlights every match", async ({
  page,
}) => {
  await openApp(page);
  const search = tray(page).getByRole("searchbox", { name: "Search Backlog" });
  await search.fill("RELEASE");
  await expect(tray(page).locator(".wt-search-count")).toHaveText("3");
  await expect(tray(page).locator("mark")).toHaveText([
    "release",
    "release",
    "release",
  ]);
  await expect(goalRow(page, "Publish update")).toHaveCount(0);

  await search.fill("notes");
  await expect(tray(page).locator(".wt-search-count")).toHaveText("1");
  await expect(goalRow(page, "Check release notes")).toHaveAttribute(
    "data-depth",
    "1",
  );

  await search.fill("nothing matches this");
  await expect(tray(page).getByText("No matching goals")).toBeVisible();
  await expect(tray(page).locator(".wt-search-count")).toHaveText("0");

  await tray(page).getByRole("button", { name: "Clear search" }).click();
  await expect(tray(page).locator("[data-goal]")).toHaveCount(5);
});

test("dependency arcs appear only for a focused or selected goal", async ({
  page,
}) => {
  await openApp(page);
  const arcs = tray(page).locator("[data-block-arc]");
  await expect(arcs).toHaveCount(0);
  await expect(goalRow(page, "Review release")).toHaveAttribute(
    "data-depth",
    "0",
  );
  await expect(
    tray(page)
      .locator("li")
      .filter({ has: page.locator(`[data-goal="${GOALS.second}"]`) }),
  ).toHaveAttribute("data-sequence", "true");

  await goalRow(page, "Publish update").getByRole("button").focus();
  await expect(arcs).toHaveCount(1);
  await expect(arcs).toHaveAttribute(
    "data-block-arc",
    `${GOALS.first}->${GOALS.third}`,
  );
  await expect(arcs.locator("path")).toHaveAttribute("d", / C /);
  await expect(arcs.locator("path")).toHaveCSS("stroke-dasharray", /4px/);

  await tray(page).getByRole("searchbox").focus();
  await expect(arcs).toHaveCount(0);

  await goalRow(page, "Draft release").click();
  await expect(titleInput(page)).toBeFocused();
  await tray(page).getByRole("searchbox").focus();
  await expect(arcs).toHaveCount(1);

  await page.keyboard.press("Escape");
  await expect(arcs).toHaveCount(0);
});

test("desktop tray resizes and collapses while the calendar keeps its time", async ({
  page,
}) => {
  await openApp(page);
  const calendar = page.locator(".wt-calendar");
  await page.locator(".wt-now-hud").click();
  await expect(page.locator(".wt-caliper")).toHaveAttribute(
    "data-latch",
    "latched",
  );
  const initialTray = await box(tray(page));
  const initialCalendar = await box(calendar);
  const divider = page.getByRole("separator", { name: "Resize Backlog" });
  const handle = await box(divider);

  await page.mouse.move(handle.x + handle.width / 2, handle.y + 200);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 - 120, handle.y + 200, {
    steps: 6,
  });
  await page.mouse.up();

  await expect
    .poll(async () => Math.round((await box(tray(page))).width))
    .toBe(Math.round(initialTray.width + 120));
  await expect
    .poll(async () => Math.round((await box(calendar)).width))
    .toBe(Math.round(initialCalendar.width - 120));
  await expect(page.locator(".wt-caliper")).toHaveAttribute(
    "data-latch",
    "latched",
  );
  await expect
    .poll(async () => {
      const pill = await box(page.locator(".wt-now-pill"));
      const host = await box(calendar);
      return Math.round(host.x + host.width - pill.x - pill.width);
    })
    .toBe(12);

  await divider.focus();
  await page.keyboard.press("ArrowRight");
  const resized = Math.round(initialTray.width + 120 - 16);
  await expect
    .poll(async () => Math.round((await box(tray(page))).width))
    .toBe(resized);

  await page.getByRole("button", { name: "Collapse Backlog" }).click();
  await expect(tray(page)).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Expand Backlog" }),
  ).toBeFocused();

  await page.reload();
  await expect(
    page.getByRole("button", { name: "Expand Backlog" }),
  ).toBeVisible();
  await expect(tray(page)).toBeHidden();
  await page.getByRole("button", { name: "Expand Backlog" }).click();
  await expect
    .poll(async () => Math.round((await box(tray(page))).width))
    .toBe(resized);
});

test("tablet and mobile drawers manage focus and dismiss", async ({ page }) => {
  await openApp(page);
  for (const viewport of [
    { width: 1024, height: 768 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(viewport);
    const handle = page.getByRole("button", { name: "Open Backlog" });
    await expect(handle).toBeVisible();
    await expect(tray(page)).toBeHidden();
    const handleBox = await box(handle);
    expect(handleBox.width).toBeGreaterThanOrEqual(44);
    expect(handleBox.height).toBeGreaterThanOrEqual(44);
    expect(
      viewport.width - handleBox.x - handleBox.width,
    ).toBeGreaterThanOrEqual(8);
    expect((await box(page.locator(".wt-calendar"))).width).toBe(
      viewport.width,
    );

    await handle.click();
    const drawer = page.getByRole("dialog", { name: "Backlog" });
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveJSProperty("open", true);
    expect(await drawer.evaluate((node) => node.matches(":modal"))).toBe(true);
    await expect(drawer).toBeFocused();

    for (const key of ["Shift+Tab", "Shift+Tab", "Tab", "Tab", "Tab"]) {
      await page.keyboard.press(key);
      expect(
        await drawer.evaluate(
          (node) =>
            document.activeElement === document.body ||
            node.contains(document.activeElement),
        ),
      ).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(handle).toBeFocused();

    await handle.click();
    await expect(drawer).toBeVisible();
    await page.mouse.click(8, 200);
    await expect(drawer).toBeHidden();
    await expect(handle).toBeFocused();
  }
});

test("the outliner creates, sequences, nests, and renames goals on the server", async ({
  page,
  baseURL,
}) => {
  const origin = originOf(baseURL);
  await openApp(page);
  const input = titleInput(page);

  await newGoal(page, "Garden").click();
  await expect(input).toBeFocused();
  await input.fill("Plant tomatoes");
  await input.press("Enter");
  await expect(input).toHaveValue("");
  await expect(input).toBeFocused();
  await input.fill("Buy tomato seeds");
  await input.press("Tab");
  const editing = tray(page)
    .locator("[data-goal]")
    .filter({ has: page.getByRole("textbox", { name: "Goal title" }) });
  await expect(editing).toHaveAttribute("data-depth", "1");
  await expect(input).toBeFocused();
  await finishEditing(page);

  await editGoal(page, "Plant tomatoes");
  await input.press("Enter");
  await expect(input).toHaveValue("");
  await input.fill("Pick tomatoes");
  await finishEditing(page);

  await editGoal(page, "Water the garden");
  await input.fill("Water the beds");
  await tray(page).getByRole("searchbox").focus();
  await expect(goalRow(page, "Water the beds")).toBeVisible();

  await expect
    .poll(async () => {
      const { result } = await snapshot(page, origin, GARDEN);
      return result.goals.map((entry) => entry.title).sort();
    })
    .toEqual([
      "Buy tomato seeds",
      "Pick tomatoes",
      "Plant tomatoes",
      "Water the beds",
    ]);

  const { result } = await snapshot(page, origin, GARDEN);
  const idOf = (title: string) =>
    result.goals.find((entry) => entry.title === title)?.goal;
  expect(result.parents).toEqual([
    { child: idOf("Buy tomato seeds"), parent: idOf("Plant tomatoes") },
  ]);
  expect(result.blocks).toContainEqual({
    blocker: idOf("Plant tomatoes"),
    blocked: idOf("Pick tomatoes"),
  });
  expect(result.blocks).not.toContainEqual({
    blocker: idOf("Plant tomatoes"),
    blocked: idOf("Buy tomato seeds"),
  });

  await page.reload();
  await expect(goalRow(page, "Plant tomatoes")).toHaveAttribute(
    "data-depth",
    "0",
  );
  await expect(goalRow(page, "Buy tomato seeds")).toHaveAttribute(
    "data-depth",
    "1",
  );
  await expect(goalRow(page, "Pick tomatoes")).toHaveAttribute(
    "data-plan",
    GARDEN,
  );
});

test("indent and outdent rewrite nesting and edges atomically", async ({
  page,
  baseURL,
}) => {
  const origin = originOf(baseURL);
  await openApp(page);
  const input = await editGoal(page, "Review release");
  await input.press("Tab");
  await expect(goalById(page, GOALS.second)).toHaveAttribute("data-depth", "1");
  await expect(goalById(page, GOALS.child)).toHaveAttribute("data-depth", "2");
  await expect(input).toBeFocused();
  await expect
    .poll(async () => (await snapshot(page, origin, STUDIO)).result.parents)
    .toContainEqual({ child: GOALS.second, parent: GOALS.first });
  const nested = (await snapshot(page, origin, STUDIO)).result;
  expect(nested.blocks).not.toContainEqual({
    blocker: GOALS.first,
    blocked: GOALS.second,
  });

  await editGoal(page, "Check release notes");
  await input.press("Shift+Tab");
  await expect(goalById(page, GOALS.child)).toHaveAttribute("data-depth", "1");
  await expect
    .poll(async () => (await snapshot(page, origin, STUDIO)).result.parents)
    .toContainEqual({ child: GOALS.child, parent: GOALS.first });
  await expect(input).toBeFocused();
  await input.press("Shift+Tab");
  await expect(goalById(page, GOALS.child)).toHaveAttribute("data-depth", "0");
  await expect
    .poll(async () => (await snapshot(page, origin, STUDIO)).result.parents)
    .toEqual([{ child: GOALS.second, parent: GOALS.first }]);
});

test("Backspace on an emptied leaf removes the goal on the server", async ({
  page,
  baseURL,
}) => {
  const origin = originOf(baseURL);
  await openApp(page);
  const input = await editGoal(page, "Check release notes");
  await input.fill("");
  await input.press("Backspace");
  await expect(goalById(page, GOALS.child)).toHaveCount(0);
  await expect(input).toHaveValue("Review release");
  await expect
    .poll(async () =>
      (await snapshot(page, origin, STUDIO)).result.goals.map(
        (entry) => entry.goal,
      ),
    )
    .not.toContain(GOALS.child);
});

test("a goal created offline reaches the server when the connection returns", async ({
  page,
  baseURL,
}) => {
  const origin = originOf(baseURL);
  await openApp(page);
  const api = /\/(query|rpc)$/;
  await page.route(api, (route) => route.abort());
  await newGoal(page, "Studio").click();
  await titleInput(page).fill("Offline goal");
  await finishEditing(page);
  await expect(goalRow(page, "Offline goal")).toBeVisible();
  await expect(page.locator(".wt-sync-pill")).toContainText("Offline");

  await page.reload();
  await expect(goalRow(page, "Offline goal")).toBeVisible();
  expect(
    (await snapshot(page, origin, STUDIO)).result.goals.map(
      (entry) => entry.title,
    ),
  ).not.toContain("Offline goal");

  await page.unroute(api);
  await page.reload();
  await expect(goalRow(page, "Offline goal")).toBeVisible();
  await expect
    .poll(async () =>
      (await snapshot(page, origin, STUDIO)).result.goals.map(
        (entry) => entry.title,
      ),
    )
    .toContain("Offline goal");
});

test("an empty backlog lights the new goal row until it is used", async ({
  page,
  baseURL,
}) => {
  const origin = originOf(baseURL);
  for (const plan of [STUDIO, GARDEN]) {
    const current = await snapshot(page, origin, plan);
    await post(page, origin, "/rpc", {
      plan: {
        plan,
        command: "bulk",
        commands: current.result.goals.map((entry) => ({
          command: "removeGoal",
          goal: entry.goal,
        })),
        idempotencyKey: crypto.randomUUID(),
        version: current.version,
      },
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/");
  await expect(tray(page).getByText("No goals yet")).toBeVisible();
  const add = newGoal(page, "Studio");
  await expect(add).toHaveClass(/wt-beacon/);
  await expect(add).toHaveCSS("animation-name", "wt-beacon-pulse");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(add).toHaveCSS("animation-name", "none");
  await expect(add).not.toHaveCSS("box-shadow", "none");

  await add.click();
  await expect(add).not.toHaveClass(/wt-beacon/);
  await expect(titleInput(page)).toBeFocused();
  await finishEditing(page);
  await page.reload();
  await expect(tray(page).getByText("No goals yet")).toBeVisible();
  await expect(add).not.toHaveClass(/wt-beacon/);
});
