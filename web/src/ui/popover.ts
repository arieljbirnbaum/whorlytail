import {
  consumeEscape,
  focusFirst,
  rememberFocus,
  restoreFocus,
  trapTabKey,
} from "./overlay-a11y.ts";

export type PopoverBinding = {
  readonly open: () => boolean;
  readonly panel: () => HTMLElement | null;
  readonly trigger: () => HTMLElement | null;
  readonly close: () => void;
};

export type PopoverFocus = {
  current: HTMLElement | null;
};

export function bindPopover(binding: PopoverBinding): () => void {
  const onKey = (event: KeyboardEvent): void => {
    if (!binding.open()) return;
    const host = binding.panel();
    if (host !== null) trapTabKey(event, host);
    if (!consumeEscape(event)) return;
    binding.close();
  };

  const onPointer = (event: PointerEvent): void => {
    if (!binding.open()) return;
    const target = event.target;
    if (!(target instanceof Node)) return;
    const host = binding.panel();
    const trigger = binding.trigger();
    if (host?.contains(target) === true) return;
    if (trigger?.contains(target) === true) return;
    binding.close();
  };

  window.addEventListener("keydown", onKey);
  window.addEventListener("pointerdown", onPointer);
  return () => {
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("pointerdown", onPointer);
  };
}

export function rememberPopoverFocus(state: PopoverFocus): void {
  state.current = rememberFocus();
}

export async function focusPopover(panel: HTMLElement | null): Promise<void> {
  if (panel === null) return;
  focusFirst(panel);
}

export function restorePopoverFocus(state: PopoverFocus): void {
  restoreFocus(state.current);
  state.current = null;
}
