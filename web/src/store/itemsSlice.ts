import { createEntityAdapter, createSlice } from "@reduxjs/toolkit";
import type { Item } from "../domain/types.ts";

export const itemsAdapter = createEntityAdapter<Item>();

export const itemsSlice = createSlice({
  name: "items",
  initialState: itemsAdapter.getInitialState(),
  reducers: {
    itemsHydrated: itemsAdapter.setAll,
  },
});

export const { itemsHydrated } = itemsSlice.actions;

export const itemSelectors = itemsAdapter.getSelectors();
