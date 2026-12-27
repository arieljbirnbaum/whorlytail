import { createEntityAdapter, createSlice } from "@reduxjs/toolkit";
import type { Goal } from "../domain/types.ts";

export const goalsAdapter = createEntityAdapter<Goal, string>({
  selectId: (goal) => goal.goal,
});

export const goalsSlice = createSlice({
  name: "goals",
  initialState: goalsAdapter.getInitialState(),
  reducers: {
    goalsHydrated: goalsAdapter.setAll,
  },
});

export const { goalsHydrated } = goalsSlice.actions;

export const goalSelectors = goalsAdapter.getSelectors();
