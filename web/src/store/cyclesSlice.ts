import { createEntityAdapter, createSlice } from "@reduxjs/toolkit";
import type { Cycle } from "../domain/types.ts";

export const cyclesAdapter = createEntityAdapter<Cycle>();

export const cyclesSlice = createSlice({
  name: "cycles",
  initialState: cyclesAdapter.getInitialState(),
  reducers: {
    cyclesHydrated: cyclesAdapter.setAll,
  },
});

export const { cyclesHydrated } = cyclesSlice.actions;

export const cycleSelectors = cyclesAdapter.getSelectors();
