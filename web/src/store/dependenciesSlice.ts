import { createEntityAdapter, createSlice } from "@reduxjs/toolkit";
import type { DependencyEdge } from "../domain/types.ts";

export type StoredDependency = {
  readonly id: string;
  readonly edge: DependencyEdge;
};

export function dependencyId(edge: DependencyEdge): string {
  return `${edge.blocker}->${edge.blocked}`;
}

export const dependenciesAdapter = createEntityAdapter<StoredDependency>();

export const dependenciesSlice = createSlice({
  name: "dependencies",
  initialState: dependenciesAdapter.getInitialState(),
  reducers: {
    dependenciesHydrated: dependenciesAdapter.setAll,
  },
});

export const { dependenciesHydrated } = dependenciesSlice.actions;

export const dependencySelectors = dependenciesAdapter.getSelectors();
