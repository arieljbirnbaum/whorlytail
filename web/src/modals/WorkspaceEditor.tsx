import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CycleId, GoalId, PlanId } from "../domain/ids.ts";
import { EMPTY_PLAN_TABLES, type PlanTables } from "../domain/planTables.ts";
import { rowsBy } from "../domain/rows.ts";
import type { BacklogStep, PlanCommand } from "../domain/types.ts";
import {
  inversePlanChanges,
  stepsCommand,
  transitionSteps,
} from "../domain/undo.ts";
import { rejectionReason } from "../replica/describe.ts";
import { applyChange, type Contents } from "../replica/optimistic.ts";
import type { WorkspaceChange } from "../replica/replica.ts";
import { useAppSelector, useAppStore } from "../store/hooks.ts";
import { planSelectors } from "../store/plansSlice.ts";
import { planTablesSelectors } from "../store/planTablesSlice.ts";
import type { RootState } from "../store/store.ts";
import type { WorkspaceRepository } from "../sync/workspaceRepository.ts";

export type ModalTarget =
  | { readonly kind: "goal"; readonly plan: PlanId; readonly goal: GoalId }
  | { readonly kind: "cycle"; readonly plan: PlanId; readonly cycle: CycleId }
  | { readonly kind: "plan"; readonly plan: PlanId };

type HistoryEntry = {
  readonly forward: readonly WorkspaceChange[];
  readonly backward: readonly WorkspaceChange[];
};

type History = {
  readonly done: readonly HistoryEntry[];
  readonly undone: readonly HistoryEntry[];
};

export type Deletion = {
  readonly id: number;
  readonly title: string;
  readonly entry: HistoryEntry;
};

export type WorkspaceEditor = {
  readonly contents: Contents;
  readonly target: ModalTarget | null;
  readonly open: (target: ModalTarget) => void;
  readonly close: () => void;
  readonly current: () => Contents;
  readonly edit: (changes: readonly WorkspaceChange[]) => string | null;
  readonly remove: (
    title: string,
    changes: readonly WorkspaceChange[],
  ) => string | null;
  readonly record: (change: WorkspaceChange) => Promise<void>;
  readonly newPlanId: () => PlanId | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly deletion: Deletion | null;
  readonly undoDeletion: () => void;
  readonly dismissDeletion: () => void;
};

const HISTORY_LIMIT = 100;

const EditorContext = createContext<WorkspaceEditor | null>(null);

export function useWorkspaceEditor(): WorkspaceEditor {
  const editor = useContext(EditorContext);
  if (editor === null) {
    throw new Error("useWorkspaceEditor needs a WorkspaceEditorProvider");
  }
  return editor;
}

export function tablesOf(contents: Contents, plan: PlanId): PlanTables {
  return contents.tables[plan] ?? EMPTY_PLAN_TABLES;
}

export function planChange(
  plan: PlanId,
  steps: readonly BacklogStep[],
): WorkspaceChange {
  return { scope: "plan", plan, command: stepsCommand(steps) };
}

export function plansChange(command: PlanCommand): WorkspaceChange {
  return { scope: "plans", command };
}

function contentsOf(
  plans: RootState["plans"],
  planTables: RootState["planTables"],
  accountTimeZone: string,
): Contents {
  return {
    accountTimeZone,
    plans: rowsBy(planSelectors.selectAll(plans), (listing) => listing.plan),
    tables: Object.fromEntries(
      planTablesSelectors
        .selectAll(planTables)
        .map(({ plan, tables }) => [plan, tables]),
    ),
  };
}

function projected(
  stored: Contents,
  saving: readonly WorkspaceChange[],
): Contents {
  return saving.reduce((contents, change) => {
    const result = applyChange(contents, change, Date.now());
    return result.kind === "applied" ? result.contents : contents;
  }, stored);
}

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

type Applied =
  | { readonly kind: "applied"; readonly entry: HistoryEntry }
  | { readonly kind: "refused"; readonly reason: string };

function entryFor(
  start: Contents,
  changes: readonly WorkspaceChange[],
): Applied {
  let contents = start;
  const backward: WorkspaceChange[] = [];
  for (const change of changes) {
    const result = applyChange(contents, change, Date.now());
    if (result.kind === "rejected") {
      return { kind: "refused", reason: rejectionReason(result.rejection) };
    }
    backward.unshift(...inverseOf(contents, result.contents, change));
    contents = result.contents;
  }
  return { kind: "applied", entry: { forward: changes, backward } };
}

function keepsNativeUndo(target: EventTarget | null): boolean {
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement
  ) {
    return target.dataset.saved !== "true";
  }
  return target instanceof HTMLElement && target.isContentEditable;
}

export function WorkspaceEditorProvider(props: {
  readonly repository: WorkspaceRepository;
  readonly children: ReactNode;
}) {
  const { repository } = props;
  const store = useAppStore();
  const plans = useAppSelector((state) => state.plans);
  const planTables = useAppSelector((state) => state.planTables);
  const [saving, setSaving] = useState<readonly WorkspaceChange[]>([]);
  const savingRef = useRef<readonly WorkspaceChange[]>([]);
  const [history, setHistory] = useState<History>({ done: [], undone: [] });
  const historyRef = useRef(history);
  const [target, setTarget] = useState<ModalTarget | null>(null);
  const [deletion, setDeletion] = useState<Deletion | null>(null);
  const deletionCount = useRef(0);

  const current = useCallback(() => {
    const state = store.getState();
    return projected(
      contentsOf(state.plans, state.planTables, repository.accountTimeZone()),
      savingRef.current,
    );
  }, [repository, store]);

  const updateHistory = useCallback((next: History) => {
    historyRef.current = next;
    setHistory(next);
  }, []);

  const send = useCallback(
    (changes: readonly WorkspaceChange[]) => {
      savingRef.current = [...savingRef.current, ...changes];
      setSaving(savingRef.current);
      return Promise.all(
        changes.map((change) =>
          repository.enqueue(change).finally(() => {
            savingRef.current = savingRef.current.filter(
              (entry) => entry !== change,
            );
            setSaving(savingRef.current);
          }),
        ),
      ).then(() => undefined);
    },
    [repository],
  );

  const remember = useCallback(
    (entry: HistoryEntry) => {
      if (entry.backward.length === 0) {
        return;
      }
      updateHistory({
        done: [...historyRef.current.done, entry].slice(-HISTORY_LIMIT),
        undone: [],
      });
    },
    [updateHistory],
  );

  const edit = useCallback(
    (changes: readonly WorkspaceChange[]) => {
      const applied = entryFor(current(), changes);
      if (applied.kind === "refused") {
        return applied.reason;
      }
      void send(changes);
      remember(applied.entry);
      return null;
    },
    [current, remember, send],
  );

  const record = useCallback(
    (change: WorkspaceChange) => {
      const applied = entryFor(current(), [change]);
      const sent = send([change]);
      if (applied.kind === "applied") {
        remember(applied.entry);
      }
      return sent;
    },
    [current, remember, send],
  );

  const remove = useCallback(
    (title: string, changes: readonly WorkspaceChange[]) => {
      const applied = entryFor(current(), changes);
      if (applied.kind === "refused") {
        return applied.reason;
      }
      void send(changes);
      remember(applied.entry);
      deletionCount.current += 1;
      setDeletion({ id: deletionCount.current, title, entry: applied.entry });
      return null;
    },
    [current, remember, send],
  );

  const undo = useCallback(() => {
    const { done, undone } = historyRef.current;
    const entry = done.at(-1);
    if (entry === undefined) {
      return;
    }
    updateHistory({ done: done.slice(0, -1), undone: [...undone, entry] });
    void send(entry.backward);
    setDeletion((shown) => (shown?.entry === entry ? null : shown));
  }, [send, updateHistory]);

  const redo = useCallback(() => {
    const { done, undone } = historyRef.current;
    const entry = undone.at(-1);
    if (entry === undefined) {
      return;
    }
    updateHistory({ done: [...done, entry], undone: undone.slice(0, -1) });
    void send(entry.forward);
  }, [send, updateHistory]);

  const undoDeletion = useCallback(() => {
    if (deletion === null) {
      return;
    }
    const { done, undone } = historyRef.current;
    if (done.at(-1) === deletion.entry) {
      undo();
      return;
    }
    updateHistory({
      done: done.filter((entry) => entry !== deletion.entry),
      undone,
    });
    void send(deletion.entry.backward);
    setDeletion(null);
  }, [deletion, send, undo, updateHistory]);

  const dismissDeletion = useCallback(() => {
    setDeletion(null);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.key.toLowerCase() !== "z" ||
        keepsNativeUndo(event.target)
      ) {
        return;
      }
      event.preventDefault();
      if (event.shiftKey) {
        redo();
      } else {
        undo();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [redo, undo]);

  const open = useCallback((next: ModalTarget) => {
    setTarget(next);
  }, []);
  const close = useCallback(() => {
    setTarget(null);
  }, []);
  const newPlanId = useCallback(() => repository.newPlanId(), [repository]);

  const accountTimeZone = repository.accountTimeZone();
  const contents = useMemo(
    () => projected(contentsOf(plans, planTables, accountTimeZone), saving),
    [plans, planTables, accountTimeZone, saving],
  );

  const editor = useMemo<WorkspaceEditor>(
    () => ({
      contents,
      target,
      open,
      close,
      current,
      edit,
      remove,
      record,
      newPlanId,
      canUndo: history.done.length > 0,
      canRedo: history.undone.length > 0,
      undo,
      redo,
      deletion,
      undoDeletion,
      dismissDeletion,
    }),
    [
      contents,
      target,
      open,
      close,
      current,
      edit,
      remove,
      record,
      newPlanId,
      history,
      undo,
      redo,
      deletion,
      undoDeletion,
      dismissDeletion,
    ],
  );

  return <EditorContext value={editor}>{props.children}</EditorContext>;
}
