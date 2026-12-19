import { match } from "ts-pattern";
import type { CycleInterval } from "../domain/tracks.ts";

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
  | { readonly kind: "trayDock"; readonly dock: "top" | "bottom" }
  | {
      readonly kind: "scheduleGoal";
      readonly goal: string;
      readonly cycle: string;
    }
  | { readonly kind: "unscheduleGoal"; readonly goal: string }
  | {
      readonly kind: "createCycle";
      readonly track: string;
      readonly interval: CycleInterval;
    }
  | {
      readonly kind: "placeCycle";
      readonly cycle: string;
      readonly track: string;
      readonly interval: CycleInterval;
    }
  | { readonly kind: "openCycleEndpoints"; readonly cycle: string }
  | { readonly kind: "closeCycleEndpoints" };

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
type ScheduleGoalListener = (
  intent: Extract<Intent, { kind: "scheduleGoal" }>,
) => void;
type UnscheduleGoalListener = (
  intent: Extract<Intent, { kind: "unscheduleGoal" }>,
) => void;
type CreateCycleListener = (
  intent: Extract<Intent, { kind: "createCycle" }>,
) => void;
type PlaceCycleListener = (
  intent: Extract<Intent, { kind: "placeCycle" }>,
) => void;
type OpenCycleEndpointsListener = (
  intent: Extract<Intent, { kind: "openCycleEndpoints" }>,
) => void;
type CloseCycleEndpointsListener = (
  intent: Extract<Intent, { kind: "closeCycleEndpoints" }>,
) => void;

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
  | { readonly kind: "trayDock"; readonly listener: TrayDockListener }
  | { readonly kind: "scheduleGoal"; readonly listener: ScheduleGoalListener }
  | {
      readonly kind: "unscheduleGoal";
      readonly listener: UnscheduleGoalListener;
    }
  | { readonly kind: "createCycle"; readonly listener: CreateCycleListener }
  | { readonly kind: "placeCycle"; readonly listener: PlaceCycleListener }
  | {
      readonly kind: "openCycleEndpoints";
      readonly listener: OpenCycleEndpointsListener;
    }
  | {
      readonly kind: "closeCycleEndpoints";
      readonly listener: CloseCycleEndpointsListener;
    };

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
  private readonly scheduleGoal = new Set<ScheduleGoalListener>();
  private readonly unscheduleGoal = new Set<UnscheduleGoalListener>();
  private readonly createCycle = new Set<CreateCycleListener>();
  private readonly placeCycle = new Set<PlaceCycleListener>();
  private readonly openCycleEndpoints = new Set<OpenCycleEndpointsListener>();
  private readonly closeCycleEndpoints = new Set<CloseCycleEndpointsListener>();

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
      .with({ kind: "scheduleGoal" }, (narrowed) => {
        for (const listener of this.scheduleGoal) listener(narrowed);
      })
      .with({ kind: "unscheduleGoal" }, (narrowed) => {
        for (const listener of this.unscheduleGoal) listener(narrowed);
      })
      .with({ kind: "createCycle" }, (narrowed) => {
        for (const listener of this.createCycle) listener(narrowed);
      })
      .with({ kind: "placeCycle" }, (narrowed) => {
        for (const listener of this.placeCycle) listener(narrowed);
      })
      .with({ kind: "openCycleEndpoints" }, (narrowed) => {
        for (const listener of this.openCycleEndpoints) listener(narrowed);
      })
      .with({ kind: "closeCycleEndpoints" }, (narrowed) => {
        for (const listener of this.closeCycleEndpoints) listener(narrowed);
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
      .with({ kind: "scheduleGoal" }, ({ listener }) =>
        addListener(this.scheduleGoal, listener),
      )
      .with({ kind: "unscheduleGoal" }, ({ listener }) =>
        addListener(this.unscheduleGoal, listener),
      )
      .with({ kind: "createCycle" }, ({ listener }) =>
        addListener(this.createCycle, listener),
      )
      .with({ kind: "placeCycle" }, ({ listener }) =>
        addListener(this.placeCycle, listener),
      )
      .with({ kind: "openCycleEndpoints" }, ({ listener }) =>
        addListener(this.openCycleEndpoints, listener),
      )
      .with({ kind: "closeCycleEndpoints" }, ({ listener }) =>
        addListener(this.closeCycleEndpoints, listener),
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
