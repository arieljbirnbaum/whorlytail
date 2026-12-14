import type { InjectionKey, ShallowRef } from "vue";
import type { IntentBus } from "../intent/bus.ts";
import type { ViewActions } from "./contract.ts";
import type { UiModel } from "./model.ts";

export const uiModelKey: InjectionKey<UiModel> = Symbol("whorlytail.uiModel");

export const intentBusKey: InjectionKey<IntentBus> = Symbol(
  "whorlytail.intentBus",
);

export const viewActionsKey: InjectionKey<ShallowRef<ViewActions | null>> =
  Symbol("whorlytail.viewActions");
