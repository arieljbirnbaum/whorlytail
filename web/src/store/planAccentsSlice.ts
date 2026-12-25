import { createEntityAdapter, createSlice } from "@reduxjs/toolkit";
import type { PlanAccentAssignment } from "../domain/types.ts";

export const planAccentsAdapter = createEntityAdapter<
  PlanAccentAssignment,
  string
>({
  selectId: (entry) => entry.plan,
});

export const planAccentsSlice = createSlice({
  name: "planAccents",
  initialState: planAccentsAdapter.getInitialState(),
  reducers: {
    planAccentsHydrated: planAccentsAdapter.setAll,
  },
});

export const { planAccentsHydrated } = planAccentsSlice.actions;

export const planAccentSelectors = planAccentsAdapter.getSelectors();
