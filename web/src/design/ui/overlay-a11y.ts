const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

export function rememberFocus(): HTMLElement | null {
  const active = document.activeElement;
  return active instanceof HTMLElement ? active : null;
}

export function restoreFocus(previous: HTMLElement | null): void {
  if (previous === null) return;
  if (!previous.isConnected) return;
  previous.focus();
}

export function focusableElements(root: HTMLElement): readonly HTMLElement[] {
  const found: HTMLElement[] = [];
  for (const node of root.querySelectorAll(FOCUSABLE_SELECTOR)) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.closest("[hidden]") !== null) continue;
    if (node.getAttribute("aria-hidden") === "true") continue;
    found.push(node);
  }
  return found;
}

export function trapTabKey(event: KeyboardEvent, root: HTMLElement): void {
  if (event.key !== "Tab") return;
  const items = focusableElements(root);
  const first = items[0];
  const last = items[items.length - 1];
  if (first === undefined || last === undefined) {
    event.preventDefault();
    root.focus();
    return;
  }
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || !root.contains(active)) {
      event.preventDefault();
      last.focus();
    }
    return;
  }
  if (active === last || !root.contains(active)) {
    event.preventDefault();
    first.focus();
  }
}

export function focusFirst(root: HTMLElement): void {
  const first = focusableElements(root)[0];
  if (first !== undefined) {
    first.focus();
    return;
  }
  if (!root.hasAttribute("tabindex")) root.tabIndex = -1;
  root.focus();
}

export function consumeEscape(event: KeyboardEvent): boolean {
  if (event.key !== "Escape") return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

export function pointerInsideId(id: string, target: Node): boolean {
  const node = document.getElementById(id);
  if (node === null) return false;
  return node.contains(target);
}

export function topModalHoldsPointer(target: Node): boolean {
  return (
    pointerInsideId("goal-edit-modal", target) ||
    pointerInsideId("focus-depth-dialog", target) ||
    pointerInsideId("cycle-card", target) ||
    pointerInsideId("tracks-panel", target) ||
    pointerInsideId("settings-modal", target)
  );
}

export function topModalOpen(): boolean {
  return (
    document.getElementById("goal-edit-modal") !== null ||
    document.getElementById("focus-depth-dialog") !== null ||
    document.getElementById("cycle-card") !== null ||
    document.getElementById("tracks-panel") !== null ||
    document.getElementById("settings-modal") !== null
  );
}
