import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
} from "react";
import { z } from "zod";
import { useAppSelector } from "../store/hooks.ts";
import { planSelectors } from "../store/plansSlice.ts";
import { useStoredPreference } from "./useStoredPreference.ts";

export const visibilitySchema = z.enum(["show", "dim", "hide"]);
export type PlanVisibility = z.infer<typeof visibilitySchema>;

const planVisibilitySchema = z.record(z.string(), visibilitySchema);
const NO_VISIBILITY: Readonly<Record<string, PlanVisibility>> = {};

export const TRAY_MIN_WIDTH = 280;
export const TRAY_MAX_WIDTH = 720;

export type TrayLayout = {
  readonly width: number;
  readonly collapsed: boolean;
};

const trayLayoutSchema = z.strictObject({
  width: z.number().min(TRAY_MIN_WIDTH).max(TRAY_MAX_WIDTH),
  collapsed: z.boolean(),
});
const DEFAULT_TRAY: TrayLayout = { width: 380, collapsed: false };

const beaconSchema = z.strictObject({
  plans: z.boolean(),
  addGoal: z.boolean(),
});
type Beacons = z.infer<typeof beaconSchema>;
const NO_BEACONS_SEEN: Beacons = { plans: false, addGoal: false };

export type BeaconTarget = keyof Beacons;

export function clampTrayWidth(width: number): number {
  return Math.round(Math.min(TRAY_MAX_WIDTH, Math.max(TRAY_MIN_WIDTH, width)));
}

export type ViewPreferences = {
  readonly visibilityOf: (plan: string) => PlanVisibility;
  readonly setVisibility: (plan: string, visibility: PlanVisibility) => void;
  readonly visibility: Readonly<Record<string, PlanVisibility>>;
  readonly allPlansHidden: boolean;
  readonly tray: TrayLayout;
  readonly setTray: (update: (current: TrayLayout) => TrayLayout) => void;
  readonly previewTray: (update: (current: TrayLayout) => TrayLayout) => void;
  readonly beacon: BeaconTarget | null;
  readonly dismissBeacon: (target: BeaconTarget) => void;
};

const Context = createContext<ViewPreferences | null>(null);

export function useViewPreferences(): ViewPreferences {
  const value = useContext(Context);
  if (value === null) {
    throw new Error("View preferences are missing");
  }
  return value;
}

export function ViewPreferencesProvider(props: {
  readonly deployment: string;
  readonly children: ReactNode;
}) {
  const username = useAppSelector(({ sync }) =>
    sync.account.kind === "present" ? sync.account.username : "",
  );
  const scope = `${props.deployment}:account:${encodeURIComponent(username)}`;
  const plans = useAppSelector((state) => planSelectors.selectAll(state.plans));
  const goalCount = useAppSelector((state) => state.goals.ids.length);
  const isKnown = useAppSelector((state) => state.sync.isWorkspaceKnown);
  const [visibility, setStoredVisibility] = useStoredPreference<
    Readonly<Record<string, PlanVisibility>>
  >(`${scope}:plan-visibility`, planVisibilitySchema, NO_VISIBILITY);
  const [tray, setTray, previewTray] = useStoredPreference<TrayLayout>(
    `${props.deployment}:backlog-tray`,
    trayLayoutSchema,
    DEFAULT_TRAY,
  );
  const [seen, setSeen] = useStoredPreference<Beacons>(
    `${scope}:beacons`,
    beaconSchema,
    NO_BEACONS_SEEN,
  );

  const visibilityOf = useCallback(
    (plan: string): PlanVisibility => visibility[plan] ?? "show",
    [visibility],
  );
  const setVisibility = useCallback(
    (plan: string, next: PlanVisibility) => {
      setStoredVisibility((current) => ({ ...current, [plan]: next }));
    },
    [setStoredVisibility],
  );
  const dismissBeacon = useCallback(
    (target: BeaconTarget) => {
      setSeen((current) =>
        current[target] ? current : { ...current, [target]: true },
      );
    },
    [setSeen],
  );

  const allPlansHidden =
    plans.length > 0 &&
    plans.every((plan) => visibilityOf(plan.plan) === "hide");

  let beacon: BeaconTarget | null = null;
  if (allPlansHidden) {
    beacon = seen.plans ? null : "plans";
  } else if (isKnown && goalCount === 0 && plans.length > 0 && !seen.addGoal) {
    beacon = "addGoal";
  }

  const value = useMemo<ViewPreferences>(
    () => ({
      visibilityOf,
      setVisibility,
      visibility,
      allPlansHidden,
      tray,
      setTray,
      previewTray,
      beacon,
      dismissBeacon,
    }),
    [
      visibilityOf,
      setVisibility,
      visibility,
      allPlansHidden,
      tray,
      setTray,
      previewTray,
      beacon,
      dismissBeacon,
    ],
  );
  return <Context.Provider value={value}>{props.children}</Context.Provider>;
}
