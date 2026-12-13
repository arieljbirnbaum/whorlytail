/** Shared intent bus for Pixi scene and DOM chrome (WA-18). */

export type Intent =
  | { readonly kind: "toggleFocus" }
  | { readonly kind: "setFocus"; readonly open: boolean }
  | { readonly kind: "jumpToNow" }
  | { readonly kind: "selectGoal"; readonly goal: string | null }
  | { readonly kind: "openCycleReview"; readonly cycle: string }
  | { readonly kind: "closeReview" }
  | { readonly kind: "trayDock"; readonly dock: "top" | "bottom" };

type Listener = (intent: Intent) => void;

export class IntentBus {
  private readonly listeners = new Set<Listener>();

  publish(intent: Intent): void {
    for (const listener of this.listeners) listener(intent);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
