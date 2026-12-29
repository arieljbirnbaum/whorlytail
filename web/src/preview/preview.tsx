import type { ReactNode } from "react";
import { z } from "zod";
import { WEEK_MS } from "../domain/scale.ts";
import { fixedDateTime, instantMs } from "../domain/time.ts";
import type { BacklogCommand, CycleInterval } from "../domain/types.ts";
import type { Connection } from "../protocol/transport.ts";
import { type AccountLink, linkSearch } from "../session/accountLink.ts";
import type { WorkspaceRepository } from "../sync/workspaceRepository.ts";
import { FaultSwitcher } from "./FaultSwitcher.tsx";
import { createFaultyTransport, type Fault, faultSchema } from "./faults.ts";
import {
  SEED,
  SEED_EMAIL,
  SEED_INVITE,
  SEED_PASSWORD,
  SEED_SERVER_NAME,
  SEED_TIME_ZONE,
  SEED_USERNAME,
  seededPlans,
} from "./seed.ts";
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
  readonly emptyBacklog: () => void;
  readonly causeConflict: () => void;
  readonly causeRejection: () => void;
  readonly clearDeviceAndReload: () => void;
  readonly expireSession: () => void;
  /** Opens the newest mailed link, or one for the seed account. */
  readonly openMailedLink: (kind: AccountLink["kind"]) => void;
  readonly startOver: () => void;
  readonly isPanelOpen: () => boolean;
  readonly setPanelOpen: (isOpen: boolean) => void;
};

export type Preview = {
  readonly connection: Connection;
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
        {
          username: SEED_USERNAME,
          timeZone: SEED_TIME_ZONE,
          email: { address: SEED_EMAIL, verified: true },
        },
        SEED_PASSWORD,
        seededPlans(nowMs),
      );
}

export function createPreview(name: string): Preview {
  const serverKey = `${name}:simulated-server`;
  const faultKey = `${name}:fault`;
  const coldBootKey = `${name}:cold-boot`;

  let serverDiscarded = false;
  const server = createSimulatedServer({
    initial: initialServerState(serverKey),
    invite: SEED_INVITE,
    now: () => Date.now(),
    newToken: () => crypto.randomUUID(),
    persist: (state) => {
      if (!serverDiscarded) {
        localStorage.setItem(serverKey, JSON.stringify(state));
      }
    },
  });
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

  let isPanelOpen =
    new URLSearchParams(window.location.search).get("debug") === "sync";

  const { studio } = SEED.plans;

  const retitled = (suffix: string): BacklogCommand => ({
    command: "setGoal",
    goal: SEED.goals.calendar,
    title: `Land calendar preview · ${suffix}`,
    description: "Ship the calendar preview.",
  });

  const freeWeek = (): CycleInterval => {
    const cycles = Object.values(
      server.state().accounts[SEED_USERNAME]?.plans[studio]?.tables.cycles ??
        {},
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

  const clearDevice = (
    repository: WorkspaceRepository,
    onCleared: () => void,
  ): void => {
    void repository.stop().then(() => {
      const deletion = indexedDB.deleteDatabase(name);
      deletion.onsuccess = onCleared;
      deletion.onerror = onCleared;
    });
  };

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
      emptyBacklog: () => {
        const plans = server.state().accounts[SEED_USERNAME]?.plans ?? {};
        for (const [plan, record] of Object.entries(plans)) {
          const goals = Object.keys(record.tables.goals);
          if (goals.length > 0) {
            void repository.enqueue({
              scope: "plan",
              plan,
              command: {
                command: "bulk",
                commands: goals.map((goal) => ({
                  command: "removeGoal",
                  goal,
                })),
              },
            });
          }
        }
      },
      queueSampleEdit: () => {
        send(retitled(timeOfDay()));
      },
      causeConflict: () => {
        server.editElsewhere(
          SEED_USERNAME,
          studio,
          retitled(`other device ${timeOfDay()}`),
        );
        send(retitled(`this device ${timeOfDay()}`));
      },
      causeRejection: () => {
        const interval = freeWeek();
        server.editElsewhere(SEED_USERNAME, studio, newCycle(interval));
        send(newCycle(interval));
      },
      clearDeviceAndReload: () => {
        sessionStorage.setItem(coldBootKey, "true");
        clearDevice(repository, () => {
          window.location.reload();
        });
      },
      expireSession: () => {
        server.expireSession();
        repository.retry();
      },
      openMailedLink: (kind) => {
        const newest = server
          .state()
          .mail.findLast((mail) => mail.kind === kind);
        window.location.search = linkSearch(window.location.search, {
          kind,
          token:
            newest?.token ?? server.mailLink(kind, SEED_USERNAME, SEED_EMAIL),
        });
      },
      startOver: () => {
        clearDevice(repository, () => {
          serverDiscarded = true;
          sessionStorage.removeItem(faultKey);
          localStorage.removeItem(serverKey);
          window.location.search = linkSearch(window.location.search, null);
        });
      },
      isPanelOpen: () => isPanelOpen,
      setPanelOpen: (isOpen) => {
        isPanelOpen = isOpen;
      },
    };
  };

  return {
    connection: { transport, serverName: () => SEED_SERVER_NAME },
    controls: (repository) => (
      <FaultSwitcher scenarios={scenariosFor(repository)} />
    ),
  };
}
