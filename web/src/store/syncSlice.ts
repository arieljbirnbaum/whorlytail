import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { INITIAL_SYNC_STATE, type SyncState } from "../sync/syncState.ts";

export const syncSlice = createSlice({
  name: "sync",
  initialState: INITIAL_SYNC_STATE,
  reducers: {
    syncChanged: (_state, action: PayloadAction<SyncState>) => action.payload,
  },
});

export const { syncChanged } = syncSlice.actions;
