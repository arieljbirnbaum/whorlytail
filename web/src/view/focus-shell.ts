import type { IntentBus } from "../intent/bus.ts";
import { loadFocusOpen, saveFocusOpen } from "../persist/focus.ts";
import type { PlanBoard } from "../scene/board.ts";

/** DOM continuum: Focus open (Do) ↔ Focus closed (Plan board + tray). */
export class FocusShell {
  private plan: string | null = null;
  private open = true;
  private reviewCycle: string | null = null;

  constructor(
    private readonly workspace: HTMLElement,
    private readonly modeLabel: HTMLElement,
    private readonly focusToggle: HTMLButtonElement,
    private readonly boardHost: HTMLElement,
    private readonly focusPanel: HTMLElement,
    private readonly trayChrome: HTMLElement,
    private readonly reviewPanel: HTMLElement,
    private readonly reviewHeading: HTMLElement,
    private readonly bus: IntentBus,
    private readonly board: PlanBoard,
  ) {
    this.focusToggle.addEventListener("click", () => {
      this.bus.publish({ kind: "toggleFocus" });
    });
    this.bus.subscribe("toggleFocus", () => {
      this.setOpen(!this.open);
    });
    this.bus.subscribe("setFocus", (intent) => {
      this.setOpen(intent.open);
    });
    this.bus.subscribe("openCycleReview", (intent) => {
      this.openReview(intent.cycle);
    });
    this.bus.subscribe("closeReview", () => {
      this.closeReview();
    });
    this.apply();
  }

  setPlan(plan: string | null): void {
    this.plan = plan;
    if (plan === null) {
      this.open = true;
      this.reviewCycle = null;
    } else {
      this.open = loadFocusOpen(plan);
    }
    this.apply();
  }

  isOpen(): boolean {
    return this.open;
  }

  reviewCycleId(): string | null {
    return this.reviewCycle;
  }

  private setOpen(open: boolean): void {
    this.open = open;
    if (this.plan !== null) saveFocusOpen(this.plan, open);
    this.apply();
  }

  private openReview(cycle: string): void {
    this.reviewCycle = cycle;
    this.apply();
  }

  private closeReview(): void {
    this.reviewCycle = null;
    this.apply();
  }

  private apply(): void {
    this.workspace.dataset.focus = this.open ? "open" : "closed";
    this.modeLabel.textContent = this.open ? "Focus" : "Plan";
    this.focusToggle.textContent = this.open ? "Close Focus" : "Open Focus";
    this.focusToggle.setAttribute("aria-pressed", this.open ? "true" : "false");
    setHidden(this.focusPanel, !this.open);
    setHidden(this.trayChrome, this.open);
    this.boardHost.dataset.mode = this.open ? "chronometer" : "calendar";
    // Force a layout read so chronometer↔calendar width is settled before Pixi paints.
    void this.boardHost.offsetWidth;
    this.board.setFocusOpen(this.open);
    const reviewing = this.reviewCycle !== null;
    setHidden(this.reviewPanel, !reviewing);
    if (reviewing && this.reviewCycle !== null) {
      this.reviewHeading.textContent = `Review · ${shortCycle(this.reviewCycle)}`;
      this.reviewPanel.dataset.cycle = this.reviewCycle;
    } else {
      delete this.reviewPanel.dataset.cycle;
    }
  }
}

function shortCycle(cycle: string): string {
  const slash = cycle.lastIndexOf("/");
  return slash >= 0 ? cycle.slice(slash + 1).slice(0, 12) : cycle.slice(0, 12);
}

function setHidden(element: HTMLElement, hidden: boolean): void {
  if (hidden) element.setAttribute("hidden", "");
  else element.removeAttribute("hidden");
}
