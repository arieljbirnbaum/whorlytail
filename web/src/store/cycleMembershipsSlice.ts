import { createEntityAdapter } from "@reduxjs/toolkit";
import type { CycleMembership } from "../domain/types.ts";
import { hydratedReducer } from "./hydration.ts";

const cycleMembershipsAdapter = createEntityAdapter<CycleMembership, string>({
  selectId: (entry) => entry.cycle,
});

export const cycleMembershipsReducer = hydratedReducer(
  cycleMembershipsAdapter,
  (workspace) => workspace.cycleMemberships,
);

export const cycleMembershipSelectors = cycleMembershipsAdapter.getSelectors();
