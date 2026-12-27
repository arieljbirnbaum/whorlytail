import { createEntityAdapter, createSlice } from "@reduxjs/toolkit";
import type { CycleMembership } from "../domain/types.ts";

export const cycleMembershipsAdapter = createEntityAdapter<
  CycleMembership,
  string
>({
  selectId: (entry) => entry.cycle,
});

export const cycleMembershipsSlice = createSlice({
  name: "cycleMemberships",
  initialState: cycleMembershipsAdapter.getInitialState(),
  reducers: {
    cycleMembershipsHydrated: cycleMembershipsAdapter.setAll,
  },
});

export const { cycleMembershipsHydrated } = cycleMembershipsSlice.actions;

export const cycleMembershipSelectors = cycleMembershipsAdapter.getSelectors();
