import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { z } from "zod";
import { useSurface } from "../focus/surface.tsx";
import { goalSelectors } from "../store/goalsSlice.ts";
import { useAppSelector } from "../store/hooks.ts";
import { planSelectors } from "../store/plansSlice.ts";
import { scheduleSelectors } from "../store/scheduleSlice.ts";
import {
  createPreferenceStore,
  type PreferenceUpdate,
  usePreference,
} from "./preferenceStore.ts";
import { type PlanVisibility, visibilitySchema } from "./visibility.ts";

export type { PlanVisibility } from "./visibility.ts";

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
  calendar: z.boolean(),
});
type Beacons = z.infer<typeof beaconSchema>;
const NO_BEACONS_SEEN: Beacons = {
  plans: false,
  addGoal: false,
  calendar: false,
};

export type BeaconTarget = keyof Beacons;

export function clampTrayWidth(width: number): number {
  return Math.round(Math.min(TRAY_MAX_WIDTH, Math.max(TRAY_MIN_WIDTH, width)));
}

type PlanPreferences = {
  readonly visibilityOf: (plan: string) => PlanVisibility;
  readonly setVisibility: (plan: string, visibility: PlanVisibility) => void;
  readonly allPlansHidden: boolean;
};

type TrayPreferences = {
  readonly tray: TrayLayout;
  readonly setTray: PreferenceUpdate<TrayLayout>;
  readonly previewTray: PreferenceUpdate<TrayLayout>;
};

type BeaconPreferences = {
  readonly beacon: BeaconTarget | null;
  readonly dismissBeacon: (target: BeaconTarget) => void;
};

const PlansContext = createContext<PlanPreferences | null>(null);
const TrayContext = createContext<TrayPreferences | null>(null);
const BeaconContext = createContext<BeaconPreferences | null>(null);

function required<Value>(value: Value | null): Value {
  if (value === null) {
    throw new Error("View preferences are missing");
  }
  return value;
}

export function usePlanPreferences(): PlanPreferences {
  return required(useContext(PlansContext));
}

export function useTrayPreferences(): TrayPreferences {
  return required(useContext(TrayContext));
}

export function useBeaconPreferences(): BeaconPreferences {
  return required(useContext(BeaconContext));
}

export function ViewPreferencesProvider(props: {
  readonly deployment: string;
  readonly username: string;
  readonly children: ReactNode;
}) {
  const [stores] = useState(() => {
    const account = `${props.deployment}:account:${encodeURIComponent(props.username)}`;
    return {
      visibility: createPreferenceStore<
        Readonly<Record<string, PlanVisibility>>
      >(`${account}:plan-visibility`, planVisibilitySchema, NO_VISIBILITY),
      tray: createPreferenceStore<TrayLayout>(
        `${account}:backlog-tray`,
        trayLayoutSchema,
        DEFAULT_TRAY,
      ),
      beacons: createPreferenceStore<Beacons>(
        `${account}:beacons`,
        beaconSchema,
        NO_BEACONS_SEEN,
      ),
    };
  });

  const plans = useAppSelector((state) => planSelectors.selectAll(state.plans));
  const goalCount = useAppSelector((state) => state.goals.ids.length);
  const scheduledCount = useAppSelector((state) => {
    const goals = new Set(
      goalSelectors.selectAll(state.goals).map((goal) => goal.goal),
    );
    return scheduleSelectors
      .selectAll(state.schedule)
      .filter((placement) => goals.has(placement.goal)).length;
  });
  const isKnown = useAppSelector((state) => state.sync.isWorkspaceKnown);
  const { surface } = useSurface();
  const visibility = usePreference(stores.visibility);
  const tray = usePreference(stores.tray);
  const seen = usePreference(stores.beacons);

  const visibilityOf = useCallback(
    (plan: string): PlanVisibility => visibility[plan] ?? "show",
    [visibility],
  );
  const setVisibility = useCallback(
    (plan: string, next: PlanVisibility) => {
      stores.visibility.set((current) => ({ ...current, [plan]: next }));
    },
    [stores],
  );
  const dismissBeacon = useCallback(
    (target: BeaconTarget) => {
      stores.beacons.set((current) =>
        current[target] ? current : { ...current, [target]: true },
      );
    },
    [stores],
  );

  const allPlansHidden =
    plans.length > 0 &&
    plans.every((plan) => visibilityOf(plan.plan) === "hide");

  let beacon: BeaconTarget | null = null;
  if (
    surface === "focus" &&
    isKnown &&
    scheduledCount === 0 &&
    !seen.calendar
  ) {
    beacon = "calendar";
  } else if (allPlansHidden) {
    beacon = seen.plans ? null : "plans";
  } else if (isKnown && goalCount === 0 && plans.length > 0 && !seen.addGoal) {
    beacon = "addGoal";
  }

  const planValue = useMemo(
    () => ({ visibilityOf, setVisibility, allPlansHidden }),
    [visibilityOf, setVisibility, allPlansHidden],
  );
  const trayValue = useMemo(
    () => ({
      tray,
      setTray: stores.tray.set,
      previewTray: stores.tray.preview,
    }),
    [tray, stores],
  );
  const beaconValue = useMemo(
    () => ({ beacon, dismissBeacon }),
    [beacon, dismissBeacon],
  );

  return (
    <PlansContext.Provider value={planValue}>
      <TrayContext.Provider value={trayValue}>
        <BeaconContext.Provider value={beaconValue}>
          {props.children}
        </BeaconContext.Provider>
      </TrayContext.Provider>
    </PlansContext.Provider>
  );
}
