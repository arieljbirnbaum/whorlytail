import assert from "node:assert/strict";
import { test } from "node:test";
import { trayBand } from "../../src/scene/board-paint-helpers.ts";

test("tray height follows content until the user resizes", () => {
  const compact = trayBand({
    dock: "bottom",
    viewportHeight: 800,
    contentHeight: 40,
    userHeight: null,
    collapsed: false,
  });
  const deep = trayBand({
    dock: "bottom",
    viewportHeight: 800,
    contentHeight: 280,
    userHeight: null,
    collapsed: false,
  });
  assert.equal(compact.height < deep.height, true);
  const resized = trayBand({
    dock: "bottom",
    viewportHeight: 800,
    contentHeight: 40,
    userHeight: 240,
    collapsed: false,
  });
  assert.equal(resized.height, 240);
  const collapsed = trayBand({
    dock: "bottom",
    viewportHeight: 800,
    contentHeight: 280,
    userHeight: 240,
    collapsed: true,
  });
  assert.equal(collapsed.height, 28);
  assert.equal(collapsed.top, 772);
});
