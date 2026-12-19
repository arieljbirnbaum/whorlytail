import { match } from "ts-pattern";

/** Intent port between the Pixi board leaf and Vue HUD. */

export type Intent =
  | { readonly kind: "toggleFocus" }
  | { readonly kind: "setFocus"; readonly open: boolean }
  | { readonly kind: "jumpToNow" }
  | { readonly kind: "jumpToCycle"; readonly cycle: string }
  | { readonly kind: "selectGoal"; readonly goal: string | null }
  | { readonly kind: "openGoalEdit"; readonly goal: string | null }
  | { readonly kind: "closeGoalEdit" }
  | { readonly kind: "openCycleReview"; readonly cycle: string }
  | { readonly kind: "inspectCycle"; readonly cycle: string }
  | { readonly kind: "closeReview" }
  | { readonly kind: "trayDock"; readonly dock: "top" | "bottom" };

type ToggleFocusListener = (
  intent: Extract<Intent, { kind: "toggleFocus" }>,
) => void;
type SetFocusListener = (intent: Extract<Intent, { kind: "setFocus" }>) => void;
type JumpToNowListener = (
  intent: Extract<Intent, { kind: "jumpToNow" }>,
) => void;
type JumpToCycleListener = (
  intent: Extract<Intent, { kind: "jumpToCycle" }>,
) => void;
type SelectGoalListener = (
  intent: Extract<Intent, { kind: "selectGoal" }>,
) => void;
type OpenGoalEditListener = (
  intent: Extract<Intent, { kind: "openGoalEdit" }>,
) => void;
type CloseGoalEditListener = (
  intent: Extract<Intent, { kind: "closeGoalEdit" }>,
) => void;
type OpenCycleReviewListener = (
  intent: Extract<Intent, { kind: "openCycleReview" }>,
) => void;
type InspectCycleListener = (
  intent: Extract<Intent, { kind: "inspectCycle" }>,
) => void;
type CloseReviewListener = (
  intent: Extract<Intent, { kind: "closeReview" }>,
) => void;
type TrayDockListener = (intent: Extract<Intent, { kind: "trayDock" }>) => void;

export type IntentSubscription =
  | { readonly kind: "toggleFocus"; readonly listener: ToggleFocusListener }
  | { readonly kind: "setFocus"; readonly listener: SetFocusListener }
  | { readonly kind: "jumpToNow"; readonly listener: JumpToNowListener }
  | { readonly kind: "jumpToCycle"; readonly listener: JumpToCycleListener }
  | { readonly kind: "selectGoal"; readonly listener: SelectGoalListener }
  | { readonly kind: "openGoalEdit"; readonly listener: OpenGoalEditListener }
  | { readonly kind: "closeGoalEdit"; readonly listener: CloseGoalEditListener }
  | {
      readonly kind: "openCycleReview";
      readonly listener: OpenCycleReviewListener;
    }
  | { readonly kind: "inspectCycle"; readonly listener: InspectCycleListener }
  | { readonly kind: "closeReview"; readonly listener: CloseReviewListener }
  | { readonly kind: "trayDock"; readonly listener: TrayDockListener };

export class IntentBus {
  private readonly toggleFocus = new Set<ToggleFocusListener>();
  private readonly setFocus = new Set<SetFocusListener>();
  private readonly jumpToNow = new Set<JumpToNowListener>();
  private readonly jumpToCycle = new Set<JumpToCycleListener>();
  private readonly selectGoal = new Set<SelectGoalListener>();
  private readonly openGoalEdit = new Set<OpenGoalEditListener>();
  private readonly closeGoalEdit = new Set<CloseGoalEditListener>();
  private readonly openCycleReview = new Set<OpenCycleReviewListener>();
  private readonly inspectCycle = new Set<InspectCycleListener>();
  private readonly closeReview = new Set<CloseReviewListener>();
  private readonly trayDock = new Set<TrayDockListener>();

  publish(intent: Intent): void {
    match(intent)
      .with({ kind: "toggleFocus" }, (narrowed) => {
        for (const listener of this.toggleFocus) listener(narrowed);
      })
      .with({ kind: "setFocus" }, (narrowed) => {
        for (const listener of this.setFocus) listener(narrowed);
      })
      .with({ kind: "jumpToNow" }, (narrowed) => {
        for (const listener of this.jumpToNow) listener(narrowed);
      })
      .with({ kind: "jumpToCycle" }, (narrowed) => {
        for (const listener of this.jumpToCycle) listener(narrowed);
      })
      .with({ kind: "selectGoal" }, (narrowed) => {
        for (const listener of this.selectGoal) listener(narrowed);
      })
      .with({ kind: "openGoalEdit" }, (narrowed) => {
        for (const listener of this.openGoalEdit) listener(narrowed);
      })
      .with({ kind: "closeGoalEdit" }, (narrowed) => {
        for (const listener of this.closeGoalEdit) listener(narrowed);
      })
      .with({ kind: "openCycleReview" }, (narrowed) => {
        for (const listener of this.openCycleReview) listener(narrowed);
      })
      .with({ kind: "inspectCycle" }, (narrowed) => {
        for (const listener of this.inspectCycle) listener(narrowed);
      })
      .with({ kind: "closeReview" }, (narrowed) => {
        for (const listener of this.closeReview) listener(narrowed);
      })
      .with({ kind: "trayDock" }, (narrowed) => {
        for (const listener of this.trayDock) listener(narrowed);
      })
      .exhaustive();
  }

  subscribe(subscription: IntentSubscription): () => void {
    return match(subscription)
      .with({ kind: "toggleFocus" }, ({ listener }) =>
        addListener(this.toggleFocus, listener),
      )
      .with({ kind: "setFocus" }, ({ listener }) =>
        addListener(this.setFocus, listener),
      )
      .with({ kind: "jumpToNow" }, ({ listener }) =>
        addListener(this.jumpToNow, listener),
      )
      .with({ kind: "jumpToCycle" }, ({ listener }) =>
        addListener(this.jumpToCycle, listener),
      )
      .with({ kind: "selectGoal" }, ({ listener }) =>
        addListener(this.selectGoal, listener),
      )
      .with({ kind: "openGoalEdit" }, ({ listener }) =>
        addListener(this.openGoalEdit, listener),
      )
      .with({ kind: "closeGoalEdit" }, ({ listener }) =>
        addListener(this.closeGoalEdit, listener),
      )
      .with({ kind: "openCycleReview" }, ({ listener }) =>
        addListener(this.openCycleReview, listener),
      )
      .with({ kind: "inspectCycle" }, ({ listener }) =>
        addListener(this.inspectCycle, listener),
      )
      .with({ kind: "closeReview" }, ({ listener }) =>
        addListener(this.closeReview, listener),
      )
      .with({ kind: "trayDock" }, ({ listener }) =>
        addListener(this.trayDock, listener),
      )
      .exhaustive();
  }
}

function addListener<L>(set: Set<L>, listener: L): () => void {
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}
