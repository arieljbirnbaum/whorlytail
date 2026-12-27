import { createEntityAdapter, createSlice } from "@reduxjs/toolkit";
import type { TrackLayout } from "../domain/types.ts";

export const tracksAdapter = createEntityAdapter<TrackLayout, string>({
  selectId: (track) => track.track,
  sortComparer: (left, right) => left.order - right.order,
});

export const tracksSlice = createSlice({
  name: "tracks",
  initialState: tracksAdapter.getInitialState(),
  reducers: {
    tracksHydrated: tracksAdapter.setAll,
  },
});

export const { tracksHydrated } = tracksSlice.actions;

export const trackSelectors = tracksAdapter.getSelectors();
