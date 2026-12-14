/** Intent port between the Pixi board leaf and Vue HUD. */

export type Intent =
  | { readonly kind: "toggleFocus" }
  | { readonly kind: "setFocus"; readonly open: boolean }
  | { readonly kind: "jumpToNow" }
  | { readonly kind: "selectGoal"; readonly goal: string | null }
  | { readonly kind: "openCycleReview"; readonly cycle: string }
  | { readonly kind: "closeReview" }
  | { readonly kind: "trayDock"; readonly dock: "top" | "bottom" };

type IntentOf<K extends Intent["kind"]> = Extract<Intent, { kind: K }>;

export class IntentBus {
  private readonly listeners = new Map<
    Intent["kind"],
    Set<(intent: Intent) => void>
  >();

  publish(intent: Intent): void {
    const set = this.listeners.get(intent.kind);
    if (set === undefined) return;
    for (const listener of set) listener(intent);
  }

  subscribe<K extends Intent["kind"]>(
    kind: K,
    listener: (intent: IntentOf<K>) => void,
  ): () => void {
    let set = this.listeners.get(kind);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(kind, set);
    }
    const wrapped = (intent: Intent): void => {
      if (intent.kind !== kind) return;
      listener(intent);
    };
    set.add(wrapped);
    return () => {
      set.delete(wrapped);
    };
  }
}
