export type UndoEntry = {
  readonly label: string;
  readonly undo: () => void;
  readonly redo: () => void;
};

export type UndoStackListener = () => void;

/** Memory-only app-wide undo/redo for one workspace. */
export class UndoStack {
  private past: UndoEntry[] = [];
  private future: UndoEntry[] = [];
  private coalesceKey: string | null = null;
  private coalesceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<UndoStackListener>();

  subscribe(listener: UndoStackListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  push(entry: UndoEntry): void {
    this.clearCoalesceTimer();
    this.coalesceKey = null;
    this.past = [...this.past, entry];
    this.future = [];
    this.notify();
  }

  /** Merge successive edits that share `key` into one stack step. */
  pushCoalesced(input: {
    readonly key: string;
    readonly entry: UndoEntry;
    readonly windowMs: number;
  }): void {
    const open =
      this.coalesceKey === input.key &&
      this.coalesceTimer !== null &&
      this.past.length > 0;
    if (open) {
      const head = this.past[this.past.length - 1];
      if (head !== undefined) {
        this.past = [
          ...this.past.slice(0, -1),
          {
            label: input.entry.label,
            undo: head.undo,
            redo: input.entry.redo,
          },
        ];
        this.future = [];
        this.armCoalesce(input.key, input.windowMs);
        this.notify();
        return;
      }
    }
    this.clearCoalesceTimer();
    this.coalesceKey = input.key;
    this.past = [...this.past, input.entry];
    this.future = [];
    this.armCoalesce(input.key, input.windowMs);
    this.notify();
  }

  undo(): boolean {
    this.clearCoalesceTimer();
    this.coalesceKey = null;
    const entry = this.past[this.past.length - 1];
    if (entry === undefined) return false;
    this.past = this.past.slice(0, -1);
    entry.undo();
    this.future = [...this.future, entry];
    this.notify();
    return true;
  }

  redo(): boolean {
    this.clearCoalesceTimer();
    this.coalesceKey = null;
    const entry = this.future[this.future.length - 1];
    if (entry === undefined) return false;
    this.future = this.future.slice(0, -1);
    entry.redo();
    this.past = [...this.past, entry];
    this.notify();
    return true;
  }

  clear(): void {
    this.clearCoalesceTimer();
    this.coalesceKey = null;
    if (this.past.length === 0 && this.future.length === 0) return;
    this.past = [];
    this.future = [];
    this.notify();
  }

  private armCoalesce(key: string, windowMs: number): void {
    this.clearCoalesceTimer();
    this.coalesceKey = key;
    this.coalesceTimer = setTimeout(() => {
      this.coalesceTimer = null;
      this.coalesceKey = null;
    }, windowMs);
  }

  private clearCoalesceTimer(): void {
    if (this.coalesceTimer === null) return;
    clearTimeout(this.coalesceTimer);
    this.coalesceTimer = null;
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
