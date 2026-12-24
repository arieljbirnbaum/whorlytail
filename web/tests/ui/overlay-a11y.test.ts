import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Window } from "happy-dom";
import {
  consumeEscape,
  focusableElements,
  focusFirst,
  pointerInsideId,
  rememberFocus,
  restoreFocus,
  topModalHoldsPointer,
  topModalOpen,
  trapTabKey,
} from "../../src/design/ui/overlay-a11y.ts";

let happy: Window | null = null;

beforeEach(() => {
  happy = new Window({ url: "https://whorlytail.test/" });
  Object.assign(globalThis, {
    window: happy,
    document: happy.document,
    HTMLElement: happy.HTMLElement,
    KeyboardEvent: happy.KeyboardEvent,
    Node: happy.Node,
  });
});

afterEach(() => {
  happy = null;
});

function requireDocument(): Document {
  const doc = globalThis.document;
  if (doc === undefined) throw new Error("document missing");
  return doc;
}

function mountOverlay(): {
  readonly root: HTMLElement;
  readonly first: HTMLButtonElement;
  readonly last: HTMLButtonElement;
  readonly outside: HTMLButtonElement;
} {
  const doc = requireDocument();
  doc.body.replaceChildren();
  const outside = doc.createElement("button");
  outside.id = "outside";
  outside.textContent = "Outside";
  const root = doc.createElement("div");
  root.id = "overlay";
  const first = doc.createElement("button");
  first.id = "first";
  first.textContent = "First";
  const hidden = doc.createElement("button");
  hidden.hidden = true;
  hidden.textContent = "Hidden";
  const last = doc.createElement("button");
  last.id = "last";
  last.textContent = "Last";
  root.append(first, hidden, last);
  doc.body.append(outside, root);
  return { root, first, last, outside };
}

test("rememberFocus and restoreFocus return to the previously focused control", () => {
  const nodes = mountOverlay();
  nodes.outside.focus();
  const previous = rememberFocus();
  nodes.first.focus();
  restoreFocus(previous);
  assert.equal(requireDocument().activeElement, nodes.outside);
});

test("restoreFocus skips a disconnected node", () => {
  const nodes = mountOverlay();
  nodes.outside.focus();
  const previous = rememberFocus();
  nodes.outside.remove();
  nodes.first.focus();
  restoreFocus(previous);
  assert.equal(requireDocument().activeElement, nodes.first);
});

test("focusableElements skips hidden controls", () => {
  const nodes = mountOverlay();
  const found = focusableElements(nodes.root);
  assert.deepEqual(
    found.map((node) => node.id),
    ["first", "last"],
  );
});

test("focusFirst focuses the first enabled control", () => {
  const nodes = mountOverlay();
  focusFirst(nodes.root);
  assert.equal(requireDocument().activeElement, nodes.first);
});

test("trapTabKey wraps from the last control back to the first", () => {
  const nodes = mountOverlay();
  nodes.last.focus();
  const event = new KeyboardEvent("keydown", { key: "Tab", cancelable: true });
  trapTabKey(event, nodes.root);
  assert.equal(event.defaultPrevented, true);
  assert.equal(requireDocument().activeElement, nodes.first);
});

test("trapTabKey wraps Shift+Tab from the first control to the last", () => {
  const nodes = mountOverlay();
  nodes.first.focus();
  const event = new KeyboardEvent("keydown", {
    key: "Tab",
    shiftKey: true,
    cancelable: true,
  });
  trapTabKey(event, nodes.root);
  assert.equal(event.defaultPrevented, true);
  assert.equal(requireDocument().activeElement, nodes.last);
});

test("consumeEscape stops Escape from reaching window listeners", () => {
  const doc = requireDocument();
  let windowSawEscape = false;
  const onWindow = (event: Event): void => {
    if (event instanceof KeyboardEvent && event.key === "Escape")
      windowSawEscape = true;
  };
  doc.defaultView?.addEventListener("keydown", onWindow);
  const root = doc.createElement("div");
  root.addEventListener("keydown", (event) => {
    consumeEscape(event);
  });
  doc.body.append(root);
  root.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  doc.defaultView?.removeEventListener("keydown", onWindow);
  assert.equal(windowSawEscape, false);
});

test("top modal helpers detect teleported dialogs", () => {
  const doc = requireDocument();
  doc.body.replaceChildren();
  const modal = doc.createElement("div");
  modal.id = "goal-edit-modal";
  modal.className = "wt-modal";
  modal.setAttribute("aria-modal", "true");
  const inner = doc.createElement("button");
  modal.append(inner);
  doc.body.append(modal);
  assert.equal(topModalOpen(), true);
  assert.equal(topModalHoldsPointer(inner), true);
  assert.equal(pointerInsideId("goal-edit-modal", inner), true);
  assert.equal(pointerInsideId("review-panel", inner), false);

  doc.body.replaceChildren();
  const confirm = doc.createElement("div");
  confirm.id = "confirm-delete";
  confirm.className = "wt-modal";
  confirm.setAttribute("aria-modal", "true");
  const confirmInner = doc.createElement("button");
  confirm.append(confirmInner);
  doc.body.append(confirm);
  assert.equal(topModalOpen(), true);
  assert.equal(topModalHoldsPointer(confirmInner), true);
});
