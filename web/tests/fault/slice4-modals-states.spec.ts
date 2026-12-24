import { expect, type Page, test } from "@playwright/test";
import { resolveInstantMs } from "../../src/domain/datetime.ts";
import {
  addFirstTrack,
  addGoal,
  calendarSurface,
  chooseAddGoalFromFab,
  createPlan,
  deleteDatabase,
  dragTrayGoalToCanvasCenter,
  focusSurface,
  openFocus,
  openGoalEdit,
  openSettings,
  openTracks,
  queryGoals,
  redoButton,
  resetHarness,
  retryLoad,
  signUp,
  undoButton,
  waitForSignedOutShell,
} from "../helpers/harness.ts";

let invite = "";
const password = "long-enough-password";
const zone = "Europe/Berlin";

test.beforeEach(async ({ page, request }) => {
  invite = await resetHarness(request);
  await page.context().clearCookies();
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("auth screen stays on the light-first sign-in surface", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole("heading", { name: "Whorlytail" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
  await expect(page.locator(".wt-topbar")).toHaveCount(0);
});

test("empty calendar beacons Plans and extinguishes on first open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await expect(page.locator("#board-empty")).toBeVisible();
  await expect(page.locator("#add-track")).toHaveCount(0);
  await expect(page.locator("#plans-drawer-handle")).toHaveCount(0);
  await expect(page.locator(".wt-topbar .wt-beacon")).toBeVisible();
  await page.getByRole("button", { name: "Plans", exact: true }).click();
  await expect(page.locator(".wt-topbar .wt-beacon")).toHaveCount(0);
});

test("calendar tray goal modal autosaves and undo stays above the modal", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await addGoal(page, "Write brief", "");
  await openGoalEdit(page, "Write brief");
  const modal = page.locator("#goal-edit-modal");
  await expect(modal).toBeVisible();
  await expect(page.locator("#goal-edit-modal-close")).toBeVisible();
  await expect(modal.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(page.locator(".wt-topbar")).toBeVisible();
  await expect(undoButton(page)).toBeVisible();
  await modal.getByLabel("Goal title").fill("Write the brief");
  await modal.getByLabel("Goal title").press("Enter");
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
  await expect(
    page
      .locator("#backlog-tray .wt-goal")
      .filter({ hasText: "Write the brief" }),
  ).toBeVisible();
  await undoButton(page).click();
  await expect(
    page.locator("#backlog-tray .wt-goal").filter({ hasText: "Write brief" }),
  ).toBeVisible();
});

test("plan editor, settings themes, and cycle editor use the shared shell", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await openTracks(page);
  const planModal = page.locator("#tracks-panel");
  await expect(planModal).toBeVisible();
  await expect(planModal.getByLabel("Plan title")).toHaveValue("Home");
  await expect(
    planModal.getByRole("button", { name: "Peacock Teal" }),
  ).toBeVisible();
  await planModal.getByRole("button", { name: "Close" }).click();
  await openTracks(page);
  await undoButton(page).click();
  await expect(page.locator("#tracks-panel")).toBeVisible();
  await redoButton(page).click();
  await expect(page.locator("#tracks-panel")).toBeVisible();
  await page
    .locator("#tracks-panel")
    .getByRole("button", { name: "Close" })
    .click();

  await openSettings(page);
  await expect(page.locator("#settings-modal")).toBeVisible();
  await expect(page.locator(".wt-topbar")).toBeVisible();
  await page.getByRole("button", { name: "Bamboo Canopy" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "bamboo");
  await page.getByRole("button", { name: "Cobalt & Sunburst" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "cobalt");
  await page.getByRole("button", { name: "Peacock Teal Studio" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "peacock");
  await page
    .locator("#settings-modal")
    .getByRole("button", { name: "Close" })
    .click();

  await page.locator("canvas.plan-board-canvas").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("#cycle-card")).toBeVisible();
  await expect(page.locator("#cycle-card-range")).toBeVisible();
  await expect(
    page.locator("#cycle-card").getByRole("button", { name: "Save" }),
  ).toHaveCount(0);
  await page
    .locator("#cycle-card")
    .getByRole("button", { name: "Close" })
    .click();
});

test("focus review path keeps Create follow-up and empty Focus beacons Calendar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await openFocus(page);
  await expect(page.locator("#goal-empty")).toBeVisible();
  await expect(page.locator(".wt-topbar-center .wt-beacon")).toBeVisible();
  await calendarSurface(page).click();
  await expect(calendarSurface(page)).toHaveAttribute("aria-pressed", "true");
  await addFirstTrack(page);
  await addGoal(page, "Ship notes", "");
  await dragTrayGoalToCanvasCenter(page, "Ship notes");
  await page.locator("canvas.plan-board-canvas").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page
    .locator("#cycle-card")
    .getByRole("button", { name: "Review cycle" })
    .click();
  await expect(
    page.getByRole("button", { name: "Create follow-up…" }),
  ).toBeVisible();
  await openFocus(page);
  await expect(focusSurface(page)).toHaveAttribute("aria-pressed", "true");
});

test("offline pill and retry banner appear over live workspace state", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await page.context().setOffline(true);
  await expect(page.locator(".wt-offline").first()).toContainText(
    "Offline · 0 queued",
  );
  await page.context().setOffline(false);
  await expect(page.locator("#plan-detail")).toBeVisible();

  await page.route("**/query", (route) => route.abort());
  await page.getByRole("button", { name: "Plans", exact: true }).click();
  await page.getByRole("button", { name: "Home" }).click();
  await expect(page.locator("#plan-detail")).toBeVisible();
  await expect(retryLoad(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".wt-topbar")).toBeVisible();
  await page.unroute("**/query");
  await retryLoad(page).click();
  await expect(retryLoad(page)).toHaveCount(0);
});

test("plan rename, accent, track delete confirm, cycle resize, and goal outcome persist", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await openTracks(page);
  const planModal = page.locator("#tracks-panel");
  await planModal.getByLabel("Plan title").fill("Studio");
  await planModal.getByLabel("Plan title").blur();
  await planModal.getByRole("button", { name: "Bamboo Green" }).click();
  await expect(
    planModal.getByRole("button", { name: "Bamboo Green" }),
  ).toHaveAttribute("aria-pressed", "true");
  await planModal.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Plans", exact: true }).click();
  await expect(page.getByRole("button", { name: "Studio" })).toBeVisible();
  await page.keyboard.press("Escape");
  await openTracks(page);
  await expect(
    page.locator("#tracks-panel").getByRole("button", { name: "Bamboo Green" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .locator("#tracks-panel")
    .getByRole("button", { name: "Close" })
    .click();

  await openTracks(page);
  await page
    .locator("#tracks-panel")
    .getByRole("button", { name: /Remove/ })
    .first()
    .click();
  await expect(page.locator("#confirm-delete")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#confirm-delete")).toHaveCount(0);
  await expect(page.locator("#tracks-panel")).toBeVisible();
  await page
    .locator("#tracks-panel")
    .getByRole("button", { name: /Remove/ })
    .first()
    .click();
  await page
    .locator("#confirm-delete")
    .getByRole("button", { name: "Delete track" })
    .click();
  await expect(page.locator("#confirm-delete")).toHaveCount(0);
  await expect(page.locator("#tracks-panel")).toBeVisible();
  await expect(page.locator("#tracks-panel .tracks-row")).toHaveCount(0);
  await page
    .locator("#tracks-panel")
    .getByRole("button", { name: "Close" })
    .click();

  await addFirstTrack(page);
  await page.locator("canvas.plan-board-canvas").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const cycle = page.locator("#cycle-card");
  const start = cycle.getByLabel("Cycle start");
  const before = await start.inputValue();
  await start.blur();
  await expect(page.getByText("Resized cycle")).toHaveCount(0);
  await start.fill(before);
  await start.fill("25 Oct 2026 · 02:30");
  await start.blur();
  await expect(cycle.getByRole("button", { name: /1st$/ })).toBeVisible();
  await expect(cycle.getByRole("button", { name: /2nd$/ })).toBeVisible();
  await cycle.getByRole("button", { name: /2nd$/ }).click();
  await expect(start).toHaveValue("25 Oct 2026 · 02:30");
  await expect
    .poll(async () => queryCycleStartMs(page))
    .toBe(Date.parse("2026-10-25T01:30:00.000Z"));
  const duration = cycle.getByLabel("Cycle duration");
  await duration.click();
  await duration.press("ControlOrMeta+A");
  await duration.pressSequentially("2 days");
  await duration.blur();
  await expect(cycle.getByLabel("Cycle end")).toHaveValue(
    "27 Oct 2026 · 02:30",
  );
  await expect(undoButton(page)).toBeEnabled();
  await expect
    .poll(async () => queryCycleStartMs(page))
    .toBe(Date.parse("2026-10-25T01:30:00.000Z"));
  const end = cycle.getByLabel("Cycle end");
  await end.fill("27 Oct 2026 · 09:00");
  await end.blur();
  await expect
    .poll(async () => queryCycleStartMs(page))
    .toBe(Date.parse("2026-10-25T01:30:00.000Z"));
  await cycle.getByRole("button", { name: "Close" }).click();
  await openTracks(page);
  const tracksEnd = page
    .locator("#tracks-panel")
    .getByLabel(/Cycle end /)
    .first();
  const versionBeforeBlur = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  await tracksEnd.focus();
  await tracksEnd.blur();
  await expect
    .poll(async () => queryCycleStartMs(page))
    .toBe(Date.parse("2026-10-25T01:30:00.000Z"));
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    versionBeforeBlur ?? "",
  );
  await page
    .locator("#tracks-panel")
    .getByRole("button", { name: "Close" })
    .click();

  await chooseAddGoalFromFab(page);
  const draft = page.locator("#goal-edit-modal");
  await draft.getByLabel("Goal outcome").fill("Ship the draft.");
  await draft.getByRole("button", { name: "Close" }).click();
  await expect(draft).toBeHidden();
  await expect
    .poll(async () => {
      const listed = await queryGoals(page);
      return listed.some((goal) => goal.title.trim().length === 0);
    })
    .toBe(true);
  await openGoalEdit(page, "");
  await expect(
    page.locator("#goal-edit-modal").getByLabel("Goal outcome"),
  ).toHaveValue("Ship the draft.");
  await page
    .locator("#goal-edit-modal")
    .getByRole("button", { name: "Close" })
    .click();

  await addGoal(page, "Write brief", "");
  await openGoalEdit(page, "Write brief");
  const modal = page.locator("#goal-edit-modal");
  await modal.getByLabel("Goal outcome").fill("Ship the brief.");
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
  await openGoalEdit(page, "Write brief");
  await expect(
    page.locator("#goal-edit-modal").getByLabel("Goal outcome"),
  ).toHaveValue("Ship the brief.");
});

test("mobile auth and empty board keep the same guidance grammar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await expect(page.locator("#board-empty")).toBeVisible();
  await expect(page.locator("#plans-drawer-handle")).toHaveCount(0);
  await expect(page.locator("#tray-drawer-handle")).toBeVisible();
  await chooseAddGoalFromFab(page);
  await expect(page.locator("#goal-edit-modal")).toBeVisible();
  await page
    .locator("#goal-edit-modal")
    .getByRole("button", { name: "Close" })
    .click();
});

async function queryCycleStartMs(page: Page): Promise<number | null> {
  const plan = await page.locator("#plan-detail").getAttribute("data-plan");
  if (plan === null) return null;
  const body: unknown = await page.evaluate(async (planId) => {
    const response = await fetch("/query", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ plan: { plan: planId, query: "snapshot" } }),
    });
    return response.json();
  }, plan);
  if (
    body === null ||
    typeof body !== "object" ||
    !("result" in body) ||
    body.result === null ||
    typeof body.result !== "object" ||
    !("tracks" in body.result) ||
    !Array.isArray(body.result.tracks)
  )
    return null;
  for (const track of body.result.tracks) {
    if (
      track === null ||
      typeof track !== "object" ||
      !("cycles" in track) ||
      !Array.isArray(track.cycles)
    )
      continue;
    const cycle = track.cycles[0];
    if (
      cycle === undefined ||
      cycle === null ||
      typeof cycle !== "object" ||
      !("interval" in cycle) ||
      cycle.interval === null ||
      typeof cycle.interval !== "object" ||
      !("startTime" in cycle.interval)
    )
      continue;
    const startTime = cycle.interval.startTime;
    if (startTime === null || typeof startTime !== "object") continue;
    if (
      "fixed" in startTime &&
      startTime.fixed !== null &&
      typeof startTime.fixed === "object" &&
      "instant" in startTime.fixed &&
      typeof startTime.fixed.instant === "string"
    ) {
      const ms = Date.parse(startTime.fixed.instant);
      return Number.isFinite(ms) ? ms : null;
    }
    if (
      "wall" in startTime &&
      startTime.wall !== null &&
      typeof startTime.wall === "object" &&
      "local" in startTime.wall &&
      "timeZone" in startTime.wall &&
      typeof startTime.wall.local === "string" &&
      typeof startTime.wall.timeZone === "string"
    ) {
      return resolveInstantMs({
        wall: {
          local: startTime.wall.local,
          timeZone: startTime.wall.timeZone,
        },
      });
    }
  }
  return null;
}

test.afterEach(async ({ page }) => {
  await deleteDatabase(page);
});
