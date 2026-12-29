import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { CycleId, GoalId, PlanId } from "../domain/ids.ts";
import type { Contents } from "../replica/optimistic.ts";
import {
  createEditHistory,
  type EditHistory,
  type HistoryState,
} from "../sync/editHistory.ts";
import type { WorkspaceRepository } from "../sync/workspaceRepository.ts";

export type ModalTarget =
  | { readonly kind: "goal"; readonly plan: PlanId; readonly goal: GoalId }
  | { readonly kind: "cycle"; readonly plan: PlanId; readonly cycle: CycleId }
  | { readonly kind: "plan"; readonly plan: PlanId };

export type WorkspaceEditor = Omit<EditHistory, "state" | "subscribe"> &
  HistoryState & {
    readonly contents: Contents;
    readonly current: () => Contents;
    readonly newId: () => string;
    readonly target: ModalTarget | null;
    readonly open: (target: ModalTarget) => void;
    readonly close: () => void;
  };

const EditorContext = createContext<WorkspaceEditor | null>(null);

export function useWorkspaceEditor(): WorkspaceEditor {
  const editor = useContext(EditorContext);
  if (editor === null) {
    throw new Error("useWorkspaceEditor needs a WorkspaceEditorProvider");
  }
  return editor;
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
  const history = useMemo(() => createEditHistory(repository), [repository]);
  const contents = useSyncExternalStore(
    repository.subscribe,
    repository.contents,
  );
  const historyState = useSyncExternalStore(history.subscribe, history.state);
  const [target, setTarget] = useState<ModalTarget | null>(null);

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
        history.redo();
      } else {
        history.undo();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [history]);

  const close = useCallback(() => {
    setTarget(null);
  }, []);

  const editor = useMemo<WorkspaceEditor>(
    () => ({
      ...history,
      ...historyState,
      contents,
      current: repository.contents,
      newId: repository.newId,
      target,
      open: setTarget,
      close,
    }),
    [history, historyState, contents, repository, target, close],
  );

  return <EditorContext value={editor}>{props.children}</EditorContext>;
}
