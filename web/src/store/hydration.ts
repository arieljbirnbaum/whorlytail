import {
  createAction,
  type EntityAdapter,
  type EntityState,
  type UnknownAction,
} from "@reduxjs/toolkit";
import { sameValue } from "../domain/rows.ts";
import type { WorkspaceSnapshot } from "../domain/workspace.ts";

export const workspaceHydrated =
  createAction<WorkspaceSnapshot>("workspace/hydrated");

/**
 * A reducer that takes its rows from the workspace. Rows and tables that did
 * not change keep their identity, so nothing on the canvas is rebuilt for them.
 */
export function hydratedReducer<Row>(
  adapter: EntityAdapter<Row, string>,
  selectRows: (workspace: WorkspaceSnapshot) => readonly Row[],
) {
  const initialState = adapter.getInitialState();
  return (
    state: EntityState<Row, string> | undefined,
    action: UnknownAction,
  ): EntityState<Row, string> => {
    const current = state ?? initialState;
    if (!workspaceHydrated.match(action)) {
      return current;
    }
    const known = current.entities;
    const next = adapter.setAll(
      initialState,
      selectRows(action.payload).map((row) => {
        const existing = known[adapter.selectId(row)];
        return existing !== undefined && sameValue(existing, row)
          ? existing
          : row;
      }),
    );
    const isUnchanged =
      sameValue(current.ids, next.ids) &&
      next.ids.every((id) => known[id] === next.entities[id]);
    return isUnchanged ? current : next;
  };
}
