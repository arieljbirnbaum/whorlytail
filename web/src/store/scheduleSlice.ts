import { createEntityAdapter, createSlice } from "@reduxjs/toolkit";
import type { SchedulePlacement } from "../domain/types.ts";

export const scheduleAdapter = createEntityAdapter<SchedulePlacement, string>({
  selectId: (entry) => entry.goal,
});

export const scheduleSlice = createSlice({
  name: "schedule",
  initialState: scheduleAdapter.getInitialState(),
  reducers: {
    scheduleHydrated: scheduleAdapter.setAll,
  },
});

export const { scheduleHydrated } = scheduleSlice.actions;

export const scheduleSelectors = scheduleAdapter.getSelectors();
