import { type ReactNode, useMemo } from "react";
import { useSharedFocusModel } from "../focus/useFocusModel.tsx";
import {
  BeaconContext,
  useBeaconPreferences,
} from "../preferences/ViewPreferences.tsx";
import { useSurface } from "./surface.tsx";

export function BeaconPolicy(props: { readonly children: ReactNode }) {
  const { surface } = useSurface();
  const model = useSharedFocusModel();
  const preferences = useBeaconPreferences();
  const beacon =
    surface === "focus" && model.board.empty && !preferences.calendarSeen
      ? "calendar"
      : preferences.beacon;
  const value = useMemo(
    () => ({
      beacon,
      dismissBeacon: preferences.dismissBeacon,
      calendarSeen: preferences.calendarSeen,
    }),
    [beacon, preferences.calendarSeen, preferences.dismissBeacon],
  );
  return (
    <BeaconContext.Provider value={value}>
      {props.children}
    </BeaconContext.Provider>
  );
}
