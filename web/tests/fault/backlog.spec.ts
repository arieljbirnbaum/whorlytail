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
  const sibling = await boxOf(
    goal(page, SEED.goals.calendar).locator(".wt-goal-state"),
  );
  expect(sibling.x).toBe(parent.x);
  const leafTitle = await boxOf(
    goal(page, SEED.goals.calendar).locator(".wt-goal-title"),
  );
  const parentTitle = await boxOf(
    goal(page, SEED.goals.draft).locator(".wt-goal-title"),
  );
  expect(leafTitle.x).toBe(sibling.right);
  expect(parentTitle.x).toBe(leafTitle.x);
  await expect(
    goal(page, SEED.goals.calendar).locator(".wt-goal-disclosure"),
  ).toHaveCount(0);

  await edit(page, SEED.goals.design);
  await expect(bar(page).getByRole("button")).toHaveText(["", "", "", ""]);
  for (const [label, icon] of [
    ["Outdent", "arrow-left"],
    ["Indent", "arrow-right"],
    ["Next goal", "plus"],
    ["Goal details", "edit"],
  ] as const) {
    const button = bar(page).getByRole("button", { name: label });
    await expect(button).toHaveAttribute("title", label);
    await expect(button.locator("use")).toHaveCount(1);
    await expect(button.locator("use")).toHaveAttribute(
      "href",
      new RegExp(`#wt-icon-${icon}$`),
    );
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
  await expect(
    page.getByRole("complementary", { name: "Backlog" }),
  ).toBeVisible();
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
  const name = await boxOf(header.locator(".wt-plan-section-name"));
  const mark = await boxOf(header.locator(".wt-plan-section-mark"));
  expect(name.x).toBe(mark.right);
  expect(chevron.x).toBe(name.right);
  const parentTitle = await boxOf(
    goal(page, SEED.goals.draft).locator(".wt-goal-title"),
  );
  expect(goalChevron.x).toBe(parentTitle.right);
  await collapse.click();
  await expect(goal(page, SEED.goals.notes)).toHaveCount(0);
  await expect(
    tray(page).getByRole("button", { name: "New goal in Studio" }),
  ).toHaveCount(0);
  expectOnGrid(await outlineRows(page));
  await tray(page).getByRole("button", { name: "Expand Studio" }).click();
  await expect(goal(page, SEED.goals.notes)).toBeVisible();
});

const guideOf = (page: Page, id: string) =>
  tray(page).locator(`[data-guide="${id}"]`);
const stepInto = (page: Page, id: string) =>
  tray(page).locator(`[data-step="${id}"]`);

async function pathBox(path: Locator) {
  return path.evaluate((node) => {
    if (!(node instanceof SVGPathElement) || node.ownerSVGElement === null) {
      throw new Error("no path");
    }
    const origin = node.ownerSVGElement.getBoundingClientRect();
    const box = node.getBBox();
    const x = origin.left + box.x;
    const y = origin.top + box.y;
    return {
      x,
      y,
      width: box.width,
      right: x + box.width,
      bottom: y + box.height,
    };
  });
}

async function glyphCenter(page: Page, id: string) {
  const glyph = await boxOf(goal(page, id).locator(".wt-goal-state"));
  return { x: glyph.x + glyph.width / 2, y: glyph.centerY };
}

test("guides turn into the first child and arrows join sequential siblings", async ({
  page,
}) => {
  await openPreview(page);
  const guide = guideOf(page, SEED.goals.draft);
  const parent = await glyphCenter(page, SEED.goals.draft);
  const child = await glyphCenter(page, SEED.goals.design);
  const turn = await pathBox(guide);
  expect(turn.x).toBeCloseTo(parent.x, 0);
  expect(turn.y).toBeCloseTo(parent.y + 7, 0);
  expect(turn.right).toBeCloseTo(child.x - 7, 0);
  expect(turn.bottom).toBeCloseTo(child.y, 0);

  const step = stepInto(page, SEED.goals.build);
  await expect(step).toHaveCount(1);
  await expect(stepInto(page, SEED.goals.survey)).toHaveCount(0);
  await expect(stepInto(page, SEED.goals.publish)).toHaveCount(0);
  const arrow = await pathBox(step);
  const next = await glyphCenter(page, SEED.goals.build);
  expect(arrow.x + arrow.width / 2).toBeCloseTo(next.x, 0);
  expect(arrow.bottom).toBeCloseTo(next.y - 7, 0);

  await page.getByRole("button", { name: "Whorlytail", exact: true }).click();
  for (const theme of [
    {
      label: "Peacock",
      guide: "rgb(200, 195, 184)",
      arrow: "rgb(143, 139, 130)",
    },
    {
      label: "Bamboo",
      guide: "rgb(190, 204, 194)",
      arrow: "rgb(132, 145, 137)",
    },
    {
      label: "Cobalt",
      guide: "rgb(189, 199, 216)",
      arrow: "rgb(131, 140, 157)",
    },
  ]) {
    await page.getByRole("button", { name: theme.label, exact: true }).click();
    await expect(guide).toHaveCSS("stroke", theme.guide);
    await expect(step).toHaveCSS("stroke", theme.arrow);
  }
});

async function idOf(page: Page, title: string): Promise<string> {
  const id = await titled(page, title).getAttribute("data-goal");
  if (id === null) {
    throw new Error(`missing ${title}`);
  }
  return id;
}

test("a sequence arrow passes the subgoals of its earlier step", async ({
  page,
}) => {
  await openPreview(page);
  await edit(page, SEED.goals.publish);
  await input(page).press("Enter");
  await input(page).fill("Inner one");
  await input(page).press("Tab");
  await input(page).press("Enter");
  await input(page).fill("Inner two");
  await input(page).press("Escape");
  await edit(page, SEED.goals.publish);
  await input(page).press("Enter");
  await input(page).fill("After release");
  await input(page).press("Escape");

  const inner = await idOf(page, "Inner one");
  const after = await idOf(page, "After release");
  const parent = await glyphCenter(page, SEED.goals.publish);
  const child = await glyphCenter(page, inner);
  const next = await glyphCenter(page, after);
  const turn = await pathBox(guideOf(page, SEED.goals.publish));
  expect(turn.x).toBeCloseTo(parent.x, 0);
  expect(turn.bottom).toBeCloseTo(child.y, 0);
  const arrow = await pathBox(stepInto(page, after));
  expect(arrow.x + arrow.width / 2).toBeCloseTo(parent.x, 0);
  expect(arrow.y).toBeCloseTo(parent.y + 7, 0);
  expect(arrow.bottom).toBeCloseTo(next.y - 7, 0);
  await expect(stepInto(page, await idOf(page, "Inner two"))).toHaveCount(1);
});

test("indenting a goal added mid-sequence keeps the sequence joined", async ({
  page,
}) => {
  await openPreview(page);
  await edit(page, SEED.goals.build);
  await input(page).press("Enter");
  await input(page).fill("Between");
  await input(page).press("Tab");
  await input(page).press("Escape");

  const between = await idOf(page, "Between");
  await expect(goal(page, between)).toHaveAttribute("data-depth", "2");
  await expect(guideOf(page, SEED.goals.build)).toHaveCount(1);
  const parent = await glyphCenter(page, SEED.goals.build);
  const next = await glyphCenter(page, SEED.goals.test);
  const arrow = await pathBox(stepInto(page, SEED.goals.test));
  expect(arrow.y).toBeCloseTo(parent.y + 7, 0);
  expect(arrow.bottom).toBeCloseTo(next.y - 7, 0);
  await expect(tray(page).locator("[data-block-arc]")).toHaveCount(0);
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

test("arcs leave a parent goal past its disclosure chevron", async ({
  page,
}) => {
  await openPreview(page);
  await edit(page, SEED.goals.calendar);
  await input(page).press("Enter");
  await input(page).fill("Under calendar");
  await input(page).press("Tab");
  await input(page).press("Escape");
  await edit(page, SEED.goals.build);
  await input(page).press("Escape");
  const list = await boxOf(tray(page).locator(".wt-goal-list"));
  const chevron = await boxOf(
    goal(page, SEED.goals.calendar).locator(".wt-goal-disclosure"),
  );
  const path = await tray(page)
    .locator(`[data-block-arc^="${SEED.goals.calendar}"] path`)
    .getAttribute("d");
  expect(list.x + Number(path?.split(" ")[1]) - chevron.right).toBeCloseTo(
    10,
    0,
  );
});

test("every New goal row keeps the same muted ink", async ({ page }) => {
  await openPreview(page);
  const ink = await token(page, "var(--wt-ink-subtle)");
  const rows = tray(page).locator(".wt-new-goal");
  await rows.nth(1).hover();
  for (const row of await rows.all()) {
    await expect(row).toHaveCSS("color", ink);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Open Backlog" }).click();
  await rows.nth(1).hover();
  for (const row of await rows.all()) {
    await expect(row).toHaveCSS("color", ink);
  }
});

test("the pull-tab rides the desktop tray's left edge", async ({ page }) => {
  await openPreview(page);
  const tab = page.locator(".wt-tray-tab");
  await expect(tab).toHaveCount(1);
  await expect(tray(page).locator(".wt-tray-header button")).toHaveCount(1);
  const open = await boxOf(tab);
  expect([open.width, open.height]).toEqual([32, 58]);
  expect(open.right).toBe((await boxOf(tray(page))).x);
  await expect(tab).toHaveCSS(
    "background-color",
    await token(page, "var(--wt-primary)"),
  );
  await expect(tab).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(tab.locator(".wt-tray-tab-chevron")).toHaveCSS(
    "transform",
    "matrix(0, -1, 1, 0, 0, 0)",
  );

  const divider = page.getByRole("separator", { name: "Resize Backlog" });
  await divider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await boxOf(tab)).right).toBe(open.right - 16);
  expect((await boxOf(tab)).right).toBe((await boxOf(tray(page))).x);

  await tab.click();
  await expect(tab).toHaveAccessibleName("Expand Backlog");
  await expect.poll(async () => (await boxOf(tab)).right).toBe(1440);
  await expect(tray(page)).toBeHidden();
  await expect(tab.locator(".wt-tray-tab-chevron")).toHaveCSS(
    "transform",
    "matrix(0, 1, -1, 0, 0, 0)",
  );
  expect((await boxOf(page.locator(".wt-calendar"))).width).toBe(1440);
  await tab.click();
  await expect(tray(page)).toBeVisible();
});

test("the mobile drawer opens beneath the top bar with its pull-tab in reach", async ({
  page,
}) => {
  await openPreview(page);
  await page.setViewportSize({ width: 375, height: 812 });
  const tab = page.locator(".wt-tray-tab");
  await expect(tab).toHaveAccessibleName("Open Backlog");
  expect((await boxOf(tab)).right).toBe(375);
  await tab.click();
  await expect(tab).toHaveAccessibleName("Close Backlog");
  await expect
    .poll(async () => {
      const drawer = await boxOf(tray(page));
      return drawer.right;
    })
    .toBe(375);
  const drawer = await boxOf(tray(page));
  const opened = await boxOf(tab);
  expect(opened.right).toBe(drawer.x);
  expect(opened.x).toBeGreaterThan(0);

  const medallion = page.getByRole("button", { name: "Whorlytail" });
  const disc = await boxOf(medallion);
  const onTop = await medallion.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.left + box.width / 2,
      box.bottom - 3,
    );
    return hit !== null && node.contains(hit);
  });
  expect(onTop).toBe(true);
  expect((await boxOf(page.locator(".wt-tray-scrim"))).y).toBe(48);
  expect(disc.bottom).toBeGreaterThan(48);

  await tab.click();
  await expect(tray(page)).toBeHidden();
  await expect(tab).toBeFocused();
});
