import type { Cycle, Dependency, Item, Plan, Track } from "../domain/types.ts";

export type WorkspaceSnapshot = {
  readonly nowMs: number;
  readonly plans: readonly Plan[];
  readonly tracks: readonly Track[];
  readonly cycles: readonly Cycle[];
  readonly items: readonly Item[];
  readonly dependencies: readonly Dependency[];
};

export type WorkspaceRepository = {
  readonly read: () => WorkspaceSnapshot;
};
