import { createEntityAdapter, createSlice } from "@reduxjs/toolkit";
import type { Dependency } from "../domain/types.ts";

export const dependenciesAdapter = createEntityAdapter<Dependency>();

export const dependenciesSlice = createSlice({
  name: "dependencies",
  initialState: dependenciesAdapter.getInitialState(),
  reducers: {
    dependenciesHydrated: dependenciesAdapter.setAll,
  },
});

export const { dependenciesHydrated } = dependenciesSlice.actions;

export const dependencySelectors = dependenciesAdapter.getSelectors();
