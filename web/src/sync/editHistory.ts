import { trackIdIn } from "../domain/ids.ts";
import { NEW_TRACK_SCALE } from "../domain/scale.ts";
import {
  inversePlanChanges,
  planChange,
  plansChange,
  transitionSteps,
} from "../domain/undo.ts";
import { rejectionReason } from "../replica/describe.ts";
import { type Contents, tablesOf } from "../replica/optimistic.ts";
import { isUntouched } from "../replica/reconcile.ts";
import type { WorkspaceChange } from "../replica/replica.ts";
import type { WorkspaceRepository } from "./workspaceRepository.ts";

type HistoryEntry = {
  readonly forward: readonly WorkspaceChange[];
  readonly backward: readonly WorkspaceChange[];
  readonly before: Contents;
  readonly after: Contents;
};

export type Deletion = {
  readonly id: string;
  readonly title: string;
  readonly entry: HistoryEntry;
};

export type HistoryState = {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly deletion: Deletion | null;
};

export type NewPlan =
  | { readonly kind: "created"; readonly plan: string }
  | { readonly kind: "refused"; readonly reason: string };

export type EditHistory = {
  readonly state: () => HistoryState;
  readonly subscribe: (listener: () => void) => () => void;
  /** Applies all changes or none, and answers with the reason for a refusal. */
  readonly edit: (changes: readonly WorkspaceChange[]) => string | null;
  readonly remove: (
    title: string,
    changes: readonly WorkspaceChange[],
  ) => string | null;
  /** Like `edit`, for callers that show refusals among the sync notices. */
  readonly record: (change: WorkspaceChange) => Promise<void>;
  readonly createPlan: () => NewPlan;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly undoDeletion: () => void;
  readonly dismissDeletion: () => void;
};

const HISTORY_LIMIT = 100;
const NEW_PLAN_NAME = "New plan";
const OVERTAKEN = "It was changed elsewhere since.";
const NO_SERVER = "The server has not been reached yet.";

function inverseOf(
  before: Contents,
  after: Contents,
  change: WorkspaceChange,
): readonly WorkspaceChange[] {
  if (change.scope === "plans") {
    return inversePlanChanges(
      change.command,
      before.plans[change.command.plan],
      tablesOf(before, change.command.plan),
    );
  }
  const steps = transitionSteps(
    tablesOf(after, change.plan),
    tablesOf(before, change.plan),
  );
  return steps.length === 0 ? [] : [planChange(change.plan, steps)];
}

type Attempt =
  | { readonly kind: "applied"; readonly entry: HistoryEntry }
  | {
      readonly kind: "refused";
      readonly change: WorkspaceChange;
      readonly reason: string;
    };

function attempt(
  tryChange: WorkspaceRepository["tryChange"],
  start: Contents,
  changes: readonly WorkspaceChange[],
): Attempt {
  let contents = start;
  const backward: WorkspaceChange[] = [];
  for (const change of changes) {
    const result = tryChange(contents, change);
    if (result.kind === "rejected") {
      return {
        kind: "refused",
        change,
        reason: rejectionReason(result.rejection),
      };
    }
    backward.unshift(...inverseOf(contents, result.contents, change));
    contents = result.contents;
  }
  return {
    kind: "applied",
    entry: { forward: changes, backward, before: start, after: contents },
  };
}

/** Replays changes only while the rows they write are as they were left. */
function replay(
  tryChange: WorkspaceRepository["tryChange"],
  expected: Contents,
  current: Contents,
  changes: readonly WorkspaceChange[],
): Attempt {
  const tried = attempt(tryChange, current, changes);
  const [first] = changes;
  if (
    tried.kind === "applied" &&
    first !== undefined &&
    !isUntouched(expected, current, tried.entry.after)
  ) {
    return { kind: "refused", change: first, reason: OVERTAKEN };
  }
  return tried;
}

export function createEditHistory(
  repository: WorkspaceRepository,
): EditHistory {
  let done: readonly HistoryEntry[] = [];
  let undone: readonly HistoryEntry[] = [];
  let deletion: Deletion | null = null;
  let state: HistoryState = { canUndo: false, canRedo: false, deletion };
  const listeners = new Set<() => void>();

  const update = (
    nextDone: readonly HistoryEntry[],
    nextUndone: readonly HistoryEntry[],
    nextDeletion: Deletion | null,
  ): void => {
    done = nextDone.slice(-HISTORY_LIMIT);
    undone = nextUndone;
    deletion = nextDeletion;
    state = {
      canUndo: done.length > 0,
      canRedo: undone.length > 0,
      deletion,
    };
    for (const listener of listeners) {
      listener();
    }
  };

  const send = (changes: readonly WorkspaceChange[]): Promise<void> =>
    Promise.all(changes.map((change) => repository.enqueue(change))).then(
      () => undefined,
    );

  const remember = (entry: HistoryEntry): Promise<void> => {
    const sent = send(entry.forward);
    if (entry.backward.length > 0) {
      update([...done, entry], [], deletion);
    }
    return sent;
  };

  const edit = (changes: readonly WorkspaceChange[]): string | null => {
    const tried = attempt(repository.tryChange, repository.contents(), changes);
    if (tried.kind === "refused") {
      return tried.reason;
    }
    void remember(tried.entry);
    return null;
  };

  const undo = (): void => {
    const entry = done.at(-1);
    if (entry === undefined) {
      return;
    }
    const rest = done.slice(0, -1);
    const shown = deletion?.entry === entry ? null : deletion;
    const tried = replay(
      repository.tryChange,
      entry.after,
      repository.contents(),
      entry.backward,
    );
    if (tried.kind === "refused") {
      repository.reportRefusal(tried.change, tried.reason);
      update(rest, undone, shown);
      return;
    }
    void send(entry.backward);
    update(rest, [...undone, { ...entry, before: tried.entry.after }], shown);
  };

  const redo = (): void => {
    const entry = undone.at(-1);
    if (entry === undefined) {
      return;
    }
    const rest = undone.slice(0, -1);
    const tried = replay(
      repository.tryChange,
      entry.before,
      repository.contents(),
      entry.forward,
    );
    if (tried.kind === "refused") {
      repository.reportRefusal(tried.change, tried.reason);
      update(done, rest, deletion);
      return;
    }
    void send(entry.forward);
    update([...done, tried.entry], rest, deletion);
  };

  return {
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    edit,
    remove: (title, changes) => {
      const tried = attempt(
        repository.tryChange,
        repository.contents(),
        changes,
      );
      if (tried.kind === "refused") {
        return tried.reason;
      }
      void remember(tried.entry);
      update(done, undone, {
        id: repository.newId(),
        title,
        entry: tried.entry,
      });
      return null;
    },
    record: (change) => {
      const tried = attempt(repository.tryChange, repository.contents(), [
        change,
      ]);
      if (tried.kind === "refused") {
        repository.reportRefusal(change, tried.reason);
        return Promise.resolve();
      }
      return remember(tried.entry);
    },
    createPlan: () => {
      const plan = repository.newPlanId();
      if (plan === null) {
        return { kind: "refused", reason: NO_SERVER };
      }
      const track = trackIdIn(plan, repository.newId());
      const refused = edit([
        plansChange({ command: "createPlan", plan, name: NEW_PLAN_NAME }),
        planChange(plan, [
          { command: "addTrack", track, index: 0 },
          { command: "setTrackScale", track, scale: NEW_TRACK_SCALE },
        ]),
      ]);
      return refused === null
        ? { kind: "created", plan }
        : { kind: "refused", reason: refused };
    },
    undo,
    redo,
    undoDeletion: () => {
      if (deletion === null) {
        return;
      }
      const { entry } = deletion;
      if (done.at(-1) === entry) {
        undo();
        return;
      }
      const tried = replay(
        repository.tryChange,
        entry.after,
        repository.contents(),
        entry.backward,
      );
      if (tried.kind === "refused") {
        repository.reportRefusal(tried.change, tried.reason);
      } else {
        void send(entry.backward);
      }
      update(
        done.filter((other) => other !== entry),
        undone,
        null,
      );
    },
    dismissDeletion: () => {
      if (deletion !== null) {
        update(done, undone, null);
      }
    },
  };
}
