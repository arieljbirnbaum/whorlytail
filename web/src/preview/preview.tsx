import type { ReactNode } from "react";
import { z } from "zod";
import { WEEK_MS } from "../domain/scale.ts";
import { fixedDateTime, instantMs } from "../domain/time.ts";
import type { BacklogCommand, CycleInterval } from "../domain/types.ts";
import type { Transport } from "../protocol/transport.ts";
import type { WorkspaceRepository } from "../sync/workspaceRepository.ts";
import { FaultSwitcher } from "./FaultSwitcher.tsx";
import { createFaultyTransport, type Fault, faultSchema } from "./faults.ts";
import { SEED, SEED_TIME_ZONE, SEED_USERNAME, seededPlans } from "./seed.ts";
import {
  createSimulatedServer,
  type ServerState,
  seededServerState,
  serverStateSchema,
} from "./simulatedServer.ts";

const SEED_LIFETIME_MS = 86_400_000;
const COLD_BOOT_LATENCY_MS = 900;
/** One profile read, one plan list read and one snapshot read per plan. */
const COLD_BOOT_REQUESTS = 5;

export type PreviewScenarios = {
  readonly fault: () => Fault;
  readonly chooseFault: (fault: Fault) => void;
  readonly queueSampleEdit: () => void;
  readonly causeConflict: () => void;
  readonly causeRejection: () => void;
  readonly clearDeviceAndReload: () => void;
};

export type Preview = {
  readonly transport: Transport;
  readonly controls: (repository: WorkspaceRepository) => ReactNode;
};

function readStored<Value>(
  storage: Storage,
  key: string,
  schema: z.ZodType<Value>,
): Value | null {
  try {
    const parsed = schema.safeParse(JSON.parse(storage.getItem(key) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function initialServerState(key: string): ServerState {
  const stored = readStored(localStorage, key, serverStateSchema);
  const nowMs = Date.now();
  return stored !== null && nowMs - stored.seededAtMs < SEED_LIFETIME_MS
    ? stored
    : seededServerState(
        nowMs,
        { username: SEED_USERNAME, timeZone: SEED_TIME_ZONE, email: null },
        seededPlans(nowMs),
      );
}

export function createPreview(name: string): Preview {
  const serverKey = `${name}:simulated-server`;
  const faultKey = `${name}:fault`;
  const coldBootKey = `${name}:cold-boot`;

  const server = createSimulatedServer(
    initialServerState(serverKey),
    () => Date.now(),
    (state) => {
      localStorage.setItem(serverKey, JSON.stringify(state));
    },
  );
  localStorage.setItem(serverKey, JSON.stringify(server.state()));

  let fault = readStored(sessionStorage, faultKey, faultSchema) ?? "healthy";
  let slowRequests =
    readStored(sessionStorage, coldBootKey, z.literal(true)) === true
      ? COLD_BOOT_REQUESTS
      : 0;
  sessionStorage.removeItem(coldBootKey);

  const transport = createFaultyTransport(
    server,
    () => fault,
    () => {
      slowRequests -= 1;
      return slowRequests >= 0 ? COLD_BOOT_LATENCY_MS : 0;
    },
  );

  const { studio } = SEED.plans;

  const retitled = (suffix: string): BacklogCommand => ({
    command: "setGoal",
    goal: SEED.goals.calendar,
    title: `Land calendar preview · ${suffix}`,
    description: "Ship the calendar preview.",
  });

  const freeWeek = (): CycleInterval => {
    const cycles = Object.values(
      server.state().plans[studio]?.tables.cycles ?? {},
    ).filter(({ track }) => track === SEED.tracks.studioWeek);
    const startMs = Math.max(
      Date.now(),
      ...cycles.map(({ interval }) => instantMs(interval.endTime)),
    );
    return {
      startTime: fixedDateTime(startMs, SEED_TIME_ZONE),
      endTime: fixedDateTime(startMs + WEEK_MS, SEED_TIME_ZONE),
    };
  };

  const newCycle = (interval: CycleInterval): BacklogCommand => ({
    command: "addCycle",
    cycle: `${studio}/cycle/${crypto.randomUUID()}`,
    track: SEED.tracks.studioWeek,
    interval,
  });

  const scenariosFor = (repository: WorkspaceRepository): PreviewScenarios => {
    const send = (command: BacklogCommand): void => {
      void repository.enqueue({ scope: "plan", plan: studio, command });
    };
    const timeOfDay = (): string => new Date().toLocaleTimeString("en-GB");
    return {
      fault: () => fault,
      chooseFault: (next) => {
        fault = next;
        sessionStorage.setItem(faultKey, JSON.stringify(next));
        repository.retry();
      },
      queueSampleEdit: () => {
        send(retitled(timeOfDay()));
      },
      causeConflict: () => {
        server.editElsewhere(studio, retitled(`other device ${timeOfDay()}`));
        send(retitled(`this device ${timeOfDay()}`));
      },
      causeRejection: () => {
        const interval = freeWeek();
        server.editElsewhere(studio, newCycle(interval));
        send(newCycle(interval));
      },
      clearDeviceAndReload: () => {
        void repository.stop().then(() => {
          sessionStorage.setItem(coldBootKey, "true");
          const deletion = indexedDB.deleteDatabase(name);
          const reload = (): void => {
            window.location.reload();
          };
          deletion.onsuccess = reload;
          deletion.onerror = reload;
        });
      },
    };
  };

  return {
    transport,
    controls: (repository) => (
      <FaultSwitcher
        scenarios={scenariosFor(repository)}
        isInitiallyOpen={
          new URLSearchParams(window.location.search).get("debug") === "sync"
        }
      />
    ),
  };
}
