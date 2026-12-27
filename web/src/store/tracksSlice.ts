import { createEntityAdapter } from "@reduxjs/toolkit";
import type { TrackLayout } from "../domain/types.ts";
import { hydratedReducer } from "./hydration.ts";

const tracksAdapter = createEntityAdapter<TrackLayout, string>({
  selectId: (track) => track.track,
  sortComparer: (left, right) => left.order - right.order,
});

export const tracksReducer = hydratedReducer(
  tracksAdapter,
  (workspace) => workspace.tracks,
);

export const trackSelectors = tracksAdapter.getSelectors();
