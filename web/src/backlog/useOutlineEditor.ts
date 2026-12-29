import { useCallback, useMemo, useRef, useState } from "react";
import { match } from "ts-pattern";
import {
  indentEdit,
  type NewGoal,
  nextGoal,
  type OutlineEdit,
  outdentEdit,
  outlineCommand,
  projectOutline,
  removeLeafEdit,
  renameSteps,
  titledSteps,
  topLevelGoal,
} from "../domain/goalOutline.ts";
import type { GoalGraph, GoalRow } from "../domain/goalTree.ts";
import type { GoalId, PlanId } from "../domain/ids.ts";
import { dependencySelectors } from "../store/dependenciesSlice.ts";
import { goalPlanSelectors } from "../store/goalPlansSlice.ts";
import { goalSelectors } from "../store/goalsSlice.ts";
import { useAppSelector, useAppStore } from "../store/hooks.ts";
import { parentSelectors } from "../store/parentsSlice.ts";
import { planSelectors } from "../store/plansSlice.ts";
import type { RootState } from "../store/store.ts";
import type { WorkspaceRepository } from "../sync/workspaceRepository.ts";

type GoalSlices = Pick<
  RootState,
  "plans" | "goals" | "goalPlans" | "dependencies" | "parents"
>;

function goalGraphOf(state: GoalSlices): GoalGraph {
  return {
    plans: planSelectors.selectAll(state.plans),
    goals: goalSelectors.selectAll(state.goals),
    goalPlans: goalPlanSelectors.selectAll(state.goalPlans),
    blocks: dependencySelectors
      .selectAll(state.dependencies)
      .map((entry) => entry.edge),
    parents: parentSelectors.selectAll(state.parents),
  };
}

function useGoalGraph(): GoalGraph {
  const plans = useAppSelector((state) => state.plans);
  const goals = useAppSelector((state) => state.goals);
  const goalPlans = useAppSelector((state) => state.goalPlans);
  const dependencies = useAppSelector((state) => state.dependencies);
  const parents = useAppSelector((state) => state.parents);
  return useMemo(
    () => goalGraphOf({ plans, goals, goalPlans, dependencies, parents }),
    [plans, goals, goalPlans, dependencies, parents],
  );
}

export type OutlineAction = "outdent" | "indent" | "next";

export type ActiveEdit = {
  readonly goal: GoalId;
  readonly plan: PlanId;
  readonly title: string;
};

type EditorState = {
  readonly active: ActiveEdit | null;
  readonly draft: NewGoal | null;
  readonly saving: readonly OutlineEdit[];
};

const IDLE: EditorState = { active: null, draft: null, saving: [] };

function projectedGraph(graph: GoalGraph, state: EditorState): GoalGraph {
  const edits =
    state.draft === null ? state.saving : [...state.saving, state.draft.edit];
  return edits.length === 0 ? graph : projectOutline(graph, edits);
}

function pendingEdit(graph: GoalGraph, state: EditorState): OutlineEdit | null {
  const { active, draft } = state;
  if (active === null) {
    return null;
  }
  const title = active.title.trim();
  if (draft !== null) {
    return title.length === 0
      ? null
      : {
          plan: draft.edit.plan,
          steps: titledSteps(draft.edit.steps, draft.goal, title),
        };
  }
  const goal = graph.goals.find((entry) => entry.goal === active.goal);
  const steps = goal === undefined ? [] : renameSteps(goal, title);
  return steps.length === 0 ? null : { plan: active.plan, steps };
}

function moveEdit(
  graph: GoalGraph,
  goal: GoalId,
  action: "outdent" | "indent",
): OutlineEdit | null {
  return match(action)
    .with("outdent", () => outdentEdit(graph, goal))
    .with("indent", () => indentEdit(graph, goal))
    .exhaustive();
}

export function useOutlineEditor(repository: WorkspaceRepository) {
  const store = useAppStore();
  const stored = useGoalGraph();
  const [state, setState] = useState<EditorState>(IDLE);
  const stateRef = useRef(state);

  const update = useCallback((next: EditorState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const save = useCallback(
    (edit: OutlineEdit) => {
      const current = stateRef.current;
      update({ ...current, saving: [...current.saving, edit] });
      void repository
        .enqueue({
          scope: "plan",
          plan: edit.plan,
          command: outlineCommand(edit.steps),
        })
        .finally(() => {
          const latest = stateRef.current;
          update({
            ...latest,
            saving: latest.saving.filter((entry) => entry !== edit),
          });
        });
    },
    [repository, update],
  );

  const commitActive = useCallback((): boolean => {
    const current = stateRef.current;
    const graph = projectedGraph(goalGraphOf(store.getState()), current);
    const edit = pendingEdit(graph, current);
    update({ ...current, draft: null });
    if (edit !== null) {
      save(edit);
    }
    return current.active !== null && current.active.title.trim().length > 0;
  }, [save, store, update]);

  const finish = useCallback(() => {
    if (stateRef.current.active === null) {
      return;
    }
    commitActive();
    update({ ...stateRef.current, active: null });
  }, [commitActive, update]);

  const begin = useCallback(
    (row: GoalRow) => {
      if (stateRef.current.active?.goal === row.goal.goal) {
        return;
      }
      finish();
      update({
        ...stateRef.current,
        active: { goal: row.goal.goal, plan: row.plan, title: row.goal.title },
      });
    },
    [finish, update],
  );

  const removeActive = useCallback((): boolean => {
    const current = stateRef.current;
    const { active, draft } = current;
    if (active === null || active.title.length > 0) {
      return false;
    }
    if (draft !== null) {
      update({ ...current, active: null, draft: null });
      return true;
    }
    const removal = removeLeafEdit(
      projectedGraph(goalGraphOf(store.getState()), current),
      active.goal,
    );
    if (removal === null) {
      return false;
    }
    update({ ...current, active: null });
    save(removal);
    return true;
  }, [save, store, update]);

  const startDraft = useCallback(
    (draft: NewGoal) => {
      update({
        ...stateRef.current,
        draft,
        active: { goal: draft.goal, plan: draft.edit.plan, title: "" },
      });
    },
    [update],
  );

  const createIn = useCallback(
    (plan: PlanId): GoalId => {
      finish();
      const created = topLevelGoal(plan, crypto.randomUUID(), "");
      startDraft(created);
      return created.goal;
    },
    [finish, startDraft],
  );

  const setTitle = useCallback(
    (title: string) => {
      const current = stateRef.current;
      if (current.active !== null) {
        update({ ...current, active: { ...current.active, title } });
      }
    },
    [update],
  );

  const perform = useCallback(
    (action: OutlineAction): GoalId | null => {
      const current = stateRef.current;
      const { active, draft } = current;
      if (active === null) {
        return null;
      }
      return match(action)
        .returnType<GoalId | null>()
        .with("next", () => {
          if (active.title.trim().length === 0) {
            finish();
            return null;
          }
          commitActive();
          const created = nextGoal(
            projectedGraph(goalGraphOf(store.getState()), stateRef.current),
            active.goal,
            crypto.randomUUID(),
            "",
          );
          if (created === null) {
            finish();
            return null;
          }
          startDraft(created);
          return created.goal;
        })
        .with("outdent", "indent", (move) => {
          const graph = projectedGraph(goalGraphOf(store.getState()), current);
          const moved = moveEdit(graph, active.goal, move);
          if (moved === null) {
            return active.goal;
          }
          if (draft !== null) {
            update({
              ...current,
              draft: {
                goal: draft.goal,
                edit: {
                  plan: draft.edit.plan,
                  steps: [...draft.edit.steps, ...moved.steps],
                },
              },
            });
            return active.goal;
          }
          const renamed = pendingEdit(graph, current);
          save({
            plan: moved.plan,
            steps: [...(renamed?.steps ?? []), ...moved.steps],
          });
          return active.goal;
        })
        .exhaustive();
    },
    [commitActive, finish, save, startDraft, store, update],
  );

  const graph = useMemo(
    () =>
      projectedGraph(stored, {
        active: null,
        draft: state.draft,
        saving: state.saving,
      }),
    [stored, state.draft, state.saving],
  );

  const activeGoal = state.active?.goal ?? null;
  const available = useMemo(
    () => ({
      outdent: activeGoal !== null && outdentEdit(graph, activeGoal) !== null,
      indent: activeGoal !== null && indentEdit(graph, activeGoal) !== null,
    }),
    [graph, activeGoal],
  );

  return {
    graph,
    active: state.active,
    available,
    begin,
    finish,
    removeActive,
    createIn,
    setTitle,
    perform,
  };
}

export type OutlineEditor = ReturnType<typeof useOutlineEditor>;
