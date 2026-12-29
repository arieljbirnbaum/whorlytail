import { createEntityAdapter } from "@reduxjs/toolkit";
import type { ParentEdge } from "../domain/types.ts";
import { hydratedReducer } from "./hydration.ts";

const parentsAdapter = createEntityAdapter<ParentEdge, string>({
  selectId: (entry) => entry.child,
});

export const parentsReducer = hydratedReducer(
  parentsAdapter,
  (workspace) => workspace.parents,
);

export const parentSelectors = parentsAdapter.getSelectors();
