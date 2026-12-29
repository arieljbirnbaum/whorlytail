import type { Locator, Page } from "@playwright/test";
import { SEED } from "../../src/preview/seed.ts";
import { expect, test } from "../browser.ts";
import { PREVIEW_PATH } from "./builds.ts";
import { boxOf } from "./calendar-geometry.ts";

const GRID = 28;

const tray = (page: Page) => page.locator(".wt-tray");
const goal = (page: Page, id: string) =>
  tray(page).locator(`[data-goal="${id}"]`);
const titled = (page: Page, title: string) =>
  tray(page).locator("[data-goal]").filter({ hasText: title });
const input = (page: Page) =>
  tray(page).getByRole("textbox", { name: "Goal title" });
const bar = (page: Page) => tray(page).getByRole("toolbar");

async function openPreview(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PREVIEW_PATH);
  await expect(tray(page).locator("[data-goal]")).toHaveCount(17);
  await expect(page.locator(".wt-sync-pill")).toHaveCount(0);
}

async function edit(page: Page, id: string): Promise<void> {
  await goal(page, id).locator(".wt-goal-body").click();
  await expect(goal(page, id).getByRole("textbox")).toBeFocused();
}

async function outlineRows(page: Page) {
  return tray(page)
    .locator(".wt-tray-scroll")
    .evaluate((scroll) => {
      const origin = scroll.getBoundingClientRect();
      return [
        ...scroll.querySelectorAll(
          ".wt-plan-section-header, .wt-goal, .wt-goal-bar-row, .wt-new-goal",
        ),
      ].map((node) => {
        const box = node.getBoundingClientRect();
        return {
          top: box.top - origin.top + scroll.scrollTop,
          height: box.height,
        };
      });
    });
}

function expectOnGrid(rows: readonly { top: number; height: number }[]): void {
  for (const row of rows) {
    expect(row.height).toBe(GRID);
    expect(Math.abs(row.top % GRID)).toBe(0);
  }
}

async function style(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (node, name) => getComputedStyle(node).getPropertyValue(name),
    property,
  );
}

async function token(page: Page, value: string): Promise<string> {
  return page.evaluate((color) => {
    const probe = document.createElement("span");
    probe.style.color = color;
    document.body.append(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    return resolved;
  }, value);
}

test("the outliner sits on the dot grid with and without the mini-bar", async ({
  page,
}) => {
  await openPreview(page);
  const scroll = tray(page).locator(".wt-tray-scroll");
  await expect(scroll).toHaveCSS("background-size", "28px 28px");
  await expect(scroll).toHaveCSS("background-attachment", "local");
  await expect(scroll).toHaveCSS("background-position", "0px 14px");
  await expect(scroll).toHaveCSS("background-image", /radial-gradient/);
  await expect(tray(page).locator(".wt-plan-section-header")).toHaveText([
    "Studio",
    "Garden",
    "Atlas",
  ]);
  await expect(tray(page).locator(".wt-new-goal")).toHaveCount(3);
  await expect(goal(page, SEED.goals.notes)).toHaveCSS(
    "border-top-width",
    "0px",
  );

  const idle = await outlineRows(page);
  expectOnGrid(idle);
  const sections = tray(page).locator(".wt-plan-section");
  const first = await boxOf(sections.nth(0));
  const second = await boxOf(sections.nth(1));
  expect(second.y - first.bottom).toBe(GRID);

  const origin = await boxOf(scroll);
  const parent = await boxOf(
    goal(page, SEED.goals.draft).locator(".wt-goal-state"),
  );
  const child = await boxOf(
    goal(page, SEED.goals.design).locator(".wt-goal-state"),
  );
  expect(child.x - parent.x).toBe(GRID);
  expect((parent.x + parent.width / 2 - origin.x) % GRID).toBe(GRID / 2);
  const guide = await boxOf(
    goal(page, SEED.goals.design).locator(".wt-goal-guide"),
  );
  expect(guide.width).toBe(GRID);
  expect((guide.x - origin.x) % GRID).toBe(0);
  expect(guide.x).toBe(parent.x);
  const sibling = await boxOf(
    goal(page, SEED.goals.calendar).locator(".wt-goal-state"),
  );
  expect(sibling.x).toBe(parent.x);
  const lead = await goal(page, SEED.goals.draft)
    .locator(".wt-goal-state")
    .evaluate((node) => {
      const stem = getComputedStyle(node, "::after");
      return {
        left: Number.parseFloat(stem.left),
        bottom: stem.bottom,
        width: stem.width,
        color: stem.backgroundColor,
      };
    });
  const guideColor = await token(page, "var(--wt-guide-line)");
  expect(lead).toEqual({
    left: GRID / 2 - 0.75,
    bottom: "0px",
    width: "1.5px",
    color: guideColor,
  });
  expect(
    await style(
      goal(page, SEED.goals.design).locator(".wt-goal-guide"),
      "background-image",
    ),
  ).toContain(guideColor);

  await edit(page, SEED.goals.design);
  await expect(bar(page).getByRole("button")).toHaveText(["", "", ""]);
  for (const label of ["Outdent", "Indent", "Next goal"]) {
    await expect(
      bar(page).getByRole("button", { name: label }),
    ).toHaveAttribute("title", label);
  }
  const row = await boxOf(goal(page, SEED.goals.design));
  expect((await boxOf(bar(page))).y).toBe(row.bottom);
  const open = await outlineRows(page);
  expect(open).toHaveLength(idle.length + 1);
  expectOnGrid(open);

  await input(page).press("Escape");
  await expect(bar(page)).toHaveCount(0);
  expect(await outlineRows(page)).toEqual(idle);
});

test("keyboard editing renames, sequences, indents, and outdents goals", async ({
  page,
}) => {
  await openPreview(page);
  await edit(page, SEED.goals.publish);
  await input(page).fill("Publish the notes");
  await input(page).press("Enter");
  await expect(goal(page, SEED.goals.publish)).toHaveText("Publish the notes");
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue("");
  await page.keyboard.type("Announce");
  const editing = tray(page)
    .locator("[data-goal]")
    .filter({ has: page.getByRole("textbox") });
  await expect(editing).toHaveAttribute("data-depth", "0");
  await input(page).press("Tab");
  await expect(editing).toHaveAttribute("data-depth", "1");
  await expect(input(page)).toBeFocused();
  await input(page).press("Escape");
  await expect(titled(page, "Announce").locator(".wt-goal-body")).toBeFocused();

  await edit(page, SEED.goals.build);
  await input(page).press("Tab");
  await expect(goal(page, SEED.goals.build)).toHaveAttribute("data-depth", "2");
  await expect(input(page)).toBeFocused();
  await input(page).press("Shift+Tab");
  await expect(goal(page, SEED.goals.build)).toHaveAttribute("data-depth", "1");
  await expect(input(page)).toBeFocused();
  await input(page).press("Shift+Tab");
  await expect(goal(page, SEED.goals.build)).toHaveAttribute("data-depth", "0");
  await input(page).press("Escape");

  await expect(page.locator(".wt-sync-pill")).toHaveCount(0);
  await page.reload();
  await expect(goal(page, SEED.goals.publish)).toHaveText("Publish the notes");
  await expect(titled(page, "Announce")).toHaveAttribute("data-depth", "1");
  await expect(goal(page, SEED.goals.build)).toHaveAttribute("data-depth", "0");
});

test("an untitled new goal is dropped when editing ends", async ({ page }) => {
  await openPreview(page);
  await tray(page).getByRole("button", { name: "New goal in Atlas" }).click();
  await expect(input(page)).toBeFocused();
  await expect(tray(page).locator("[data-goal]")).toHaveCount(18);
  await tray(page).getByRole("searchbox").click();
  await expect(input(page)).toHaveCount(0);
  await expect(tray(page).locator("[data-goal]")).toHaveCount(17);
});

test("clicking another goal saves the current title and edits the next", async ({
  page,
}) => {
  await openPreview(page);
  await edit(page, SEED.goals.notes);
  await input(page).fill("Write the notes");
  await edit(page, SEED.goals.review);
  await expect(input(page)).toHaveValue("Run review pass");
  await expect(goal(page, SEED.goals.notes)).toHaveText("Write the notes");
  await tray(page).getByRole("button", { name: "New goal in Studio" }).click();
  await expect(input(page)).toHaveValue("");
  await expect(input(page)).toBeFocused();
});

test("disclosure folds and unfolds subgoals", async ({ page }) => {
  await openPreview(page);
  await tray(page)
    .getByRole("button", { name: "Collapse Prepare release" })
    .click();
  await expect(goal(page, SEED.goals.design)).toHaveCount(0);
  await expect(goal(page, SEED.goals.publish)).toBeVisible();
  await tray(page)
    .getByRole("button", { name: "Expand Prepare release" })
    .click();
  await expect(goal(page, SEED.goals.design)).toBeVisible();
});

test("the mobile mini-bar edits the outline with single taps", async ({
  page,
}) => {
  await openPreview(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Open Backlog" }).click();
  await edit(page, SEED.goals.map);
  await expect(
    bar(page).getByRole("button", { name: "Outdent" }),
  ).toBeDisabled();
  await bar(page).getByRole("button", { name: "Indent" }).click();
  await expect(goal(page, SEED.goals.map)).toHaveAttribute("data-depth", "1");
  await expect(input(page)).toBeFocused();
  expectOnGrid(await outlineRows(page));
  await bar(page).getByRole("button", { name: "Outdent" }).click();
  await expect(goal(page, SEED.goals.map)).toHaveAttribute("data-depth", "0");
  await bar(page).getByRole("button", { name: "Next goal" }).click();
  await expect(input(page)).toHaveValue("");
  await expect(input(page)).toBeFocused();
  await input(page).fill("Frame the map");
  await input(page).press("Escape");
  await expect(titled(page, "Frame the map")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Backlog" })).toBeVisible();
});

test("visibility pills use each plan's accent", async ({ page }) => {
  await openPreview(page);
  await page.getByRole("button", { name: "Plans", exact: true }).click();
  const menu = page.getByRole("dialog", { name: "Plans", exact: true });
  const pill = (plan: string, state: string) =>
    menu
      .getByRole("group", { name: plan, exact: true })
      .getByRole("button", { name: state, exact: true });

  const show = pill("Atlas", "Show");
  await expect(show).toHaveCSS(
    "background-color",
    await token(page, "var(--wt-plan-cobalt-solid)"),
  );
  await expect(show).toHaveCSS(
    "color",
    await token(page, "var(--wt-primary-on-fill)"),
  );

  const dim = pill("Garden", "Dim");
  await dim.click();
  await expect(dim).toHaveCSS(
    "background-color",
    await token(
      page,
      "color-mix(in srgb, var(--wt-plan-emerald-solid) 15%, transparent)",
    ),
  );

  const hide = pill("Studio", "Hide");
  await hide.click();
  await expect(hide).toHaveCSS(
    "background-color",
    await token(page, "var(--wt-surface-subtle)"),
  );
  await expect(hide).toHaveCSS(
    "color",
    await token(page, "var(--wt-ink-muted)"),
  );
  expect(await style(hide, "text-decoration-line")).toBe("none");

  await pill("Garden", "Hide").click();
  await expect(page.locator(".wt-now-hud")).toBeVisible();
  await pill("Atlas", "Hide").click();
  await expect(page.locator(".wt-calendar-hidden")).toBeVisible();
  await expect(page.locator(".wt-now-hud")).toBeHidden();
  await expect(page.locator(".wt-caliper")).toBeHidden();
  await pill("Studio", "Show").click();
  await expect(page.locator(".wt-now-hud")).toBeVisible();
});

test("plan sections collapse and expand", async ({ page }) => {
  await openPreview(page);
  const collapse = tray(page).getByRole("button", { name: "Collapse Studio" });
  const header = tray(page).locator(".wt-plan-section-header").first();
  const chevron = await boxOf(collapse);
  const goalChevron = await boxOf(
    goal(page, SEED.goals.draft).locator(".wt-goal-disclosure"),
  );
  expect(chevron.x).toBe(goalChevron.x);
  expect((await boxOf(header.locator(".wt-plan-section-mark"))).right).toBe(
    chevron.x,
  );
  const parentGlyph = await boxOf(
    goal(page, SEED.goals.draft).locator(".wt-goal-state"),
  );
  expect(goalChevron.x).toBe(parentGlyph.right);
  const parentTitle = await boxOf(
    goal(page, SEED.goals.draft).locator(".wt-goal-title"),
  );
  expect(parentTitle.x).toBe(goalChevron.right);
  await collapse.click();
  await expect(goal(page, SEED.goals.notes)).toHaveCount(0);
  await expect(
    tray(page).getByRole("button", { name: "New goal in Studio" }),
  ).toHaveCount(0);
  expectOnGrid(await outlineRows(page));
  await tray(page).getByRole("button", { name: "Expand Studio" }).click();
  await expect(goal(page, SEED.goals.notes)).toBeVisible();
});

test("step connectors join sequential siblings only", async ({ page }) => {
  await openPreview(page);
  const step = goal(page, SEED.goals.build).locator("[data-step]");
  await expect(step).toHaveCount(1);
  await expect(step).toHaveCSS("width", "1.5px");
  await expect(
    goal(page, SEED.goals.survey).locator("[data-step]"),
  ).toHaveCount(0);
  const glyph = await boxOf(
    goal(page, SEED.goals.build).locator(".wt-goal-state"),
  );
  const stem = await boxOf(step);
  expect(stem.x + stem.width / 2).toBeCloseTo(glyph.x + glyph.width / 2, 0);

  await page.getByRole("button", { name: "Whorlytail", exact: true }).click();
  for (const theme of [
    { label: "Peacock", guide: "rgb(207, 202, 192)" },
    { label: "Bamboo", guide: "rgb(198, 212, 202)" },
    { label: "Cobalt", guide: "rgb(197, 207, 224)" },
  ]) {
    await page.getByRole("button", { name: theme.label, exact: true }).click();
    await expect(step).toHaveCSS("background-color", theme.guide);
  }
});

test("arcs start beside the title and tint the connected goal", async ({
  page,
}) => {
  await openPreview(page);
  await edit(page, SEED.goals.build);
  await input(page).press("Escape");
  const peer = goal(page, SEED.goals.calendar);
  await expect(peer).toHaveCSS(
    "background-color",
    await token(page, "var(--wt-spark-soft)"),
  );
  await expect(goal(page, SEED.goals.build)).toHaveCSS(
    "background-color",
    await token(page, "var(--wt-primary-soft)"),
  );
  await expect(tray(page).locator('[data-peer="true"]')).toHaveCount(1);
  const list = await boxOf(tray(page).locator(".wt-goal-list"));
  const title = await boxOf(peer.locator(".wt-goal-title"));
  const path = await tray(page)
    .locator("[data-block-arc] path")
    .getAttribute("d");
  const startX = Number(path?.split(" ")[1]);
  expect(list.x + startX - title.right).toBeCloseTo(10, 0);
});

test("Backspace on an empty title removes a leaf goal", async ({ page }) => {
  await openPreview(page);
  const goals = tray(page).locator("[data-goal]");
  await edit(page, SEED.goals.publish);
  await input(page).press("Enter");
  await expect(goals).toHaveCount(18);
  await input(page).press("Backspace");
  await expect(goals).toHaveCount(17);
  await expect(input(page)).toHaveValue("Publish release notes");
  expect(
    await input(page).evaluate((node) =>
      node instanceof HTMLInputElement ? node.selectionStart : -1,
    ),
  ).toBe("Publish release notes".length);

  await input(page).fill("");
  await input(page).press("Backspace");
  await expect(goal(page, SEED.goals.publish)).toHaveCount(0);
  await expect(input(page)).toHaveValue("Test backlog tray");

  await edit(page, SEED.goals.draft);
  await input(page).fill("");
  await input(page).press("Backspace");
  await expect(goal(page, SEED.goals.draft).getByRole("textbox")).toBeFocused();
  await input(page).press("Escape");
  await expect(goal(page, SEED.goals.draft)).toHaveText("Prepare release");

  await expect(page.locator(".wt-sync-pill")).toHaveCount(0);
  await page.reload();
  await expect(goals).toHaveCount(16);
  await expect(goal(page, SEED.goals.publish)).toHaveCount(0);
});

test("arrow keys move between visible rows and save the title", async ({
  page,
}) => {
  await openPreview(page);
  await tray(page)
    .getByRole("button", { name: "Collapse Prepare release" })
    .click();
  await edit(page, SEED.goals.draft);
  await input(page).fill("Prepare the release");
  await input(page).press("ArrowDown");
  await expect(input(page)).toHaveValue("Publish release notes");
  await expect(input(page)).toBeFocused();
  await expect(goal(page, SEED.goals.draft)).toHaveText("Prepare the release");
  await input(page).press("ArrowDown");
  await expect(input(page)).toHaveValue("Tend the beds");
  await input(page).press("ArrowUp");
  await expect(input(page)).toHaveValue("Publish release notes");

  await input(page).press("Escape");
  await page.keyboard.press("ArrowUp");
  await expect(
    goal(page, SEED.goals.draft).locator(".wt-goal-body"),
  ).toBeFocused();
  await expect(goal(page, SEED.goals.draft)).toHaveAttribute(
    "data-selected",
    "true",
  );
});
