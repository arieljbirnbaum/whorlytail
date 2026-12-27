import { createEntityAdapter } from "@reduxjs/toolkit";
import { dependencyId } from "../domain/planTables.ts";
import type { DependencyEdge } from "../domain/types.ts";
import { hydratedReducer } from "./hydration.ts";

export type StoredDependency = {
  readonly id: string;
  readonly edge: DependencyEdge;
};

const dependenciesAdapter = createEntityAdapter<StoredDependency>();

export const dependenciesReducer = hydratedReducer(
  dependenciesAdapter,
  (workspace) =>
    workspace.blocks.map((edge) => ({ id: dependencyId(edge), edge })),
);

export const dependencySelectors = dependenciesAdapter.getSelectors();
