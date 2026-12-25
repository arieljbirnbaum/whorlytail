import { createEntityAdapter, createSlice } from "@reduxjs/toolkit";
import type { Plan } from "../domain/types.ts";

export const plansAdapter = createEntityAdapter<Plan>();

export const plansSlice = createSlice({
  name: "plans",
  initialState: plansAdapter.getInitialState(),
  reducers: {
    plansHydrated: plansAdapter.setAll,
  },
});

export const { plansHydrated } = plansSlice.actions;

export const planSelectors = plansAdapter.getSelectors();
