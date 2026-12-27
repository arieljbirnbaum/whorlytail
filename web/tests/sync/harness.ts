import "fake-indexeddb/auto";
import type { BacklogCommand } from "../../src/domain/types.ts";
import type { WorkspaceSnapshot } from "../../src/domain/workspace.ts";
import { SEED, SEED_TIME_ZONE, seededPlans } from "../../src/preview/seed.ts";
import {
  createSimulatedServer,
  type SimulatedServer,
  seededServerState,
} from "../../src/preview/simulatedServer.ts";
import { createProtocolClient } from "../../src/protocol/client.ts";
import type { WireRequest } from "../../src/protocol/requests.ts";
import type { WireReply } from "../../src/protocol/transport.ts";
import { createIndexedDbReplicaStore } from "../../src/replica/indexedDbReplicaStore.ts";
import {
  INITIAL_SYNC_STATE,
  type SyncState,
} from "../../src/sync/syncState.ts";
import {
  createWorkspaceRepository,
  type WorkspaceRepository,
} from "../../src/sync/workspaceRepository.ts";

export const NOW = Date.UTC(2026, 6, 15, 10);
export const GOAL = SEED.goals.calendar;

export type Exchange = {
  readonly request: WireRequest;
  readonly reply: WireReply;
};

/** What the network does with one request; `null` lets the server answer. */
export type Interference = (
  request: WireRequest,
  answer: () => WireReply,
) => WireReply | null;

export type World = {
  readonly server: SimulatedServer;
  readonly exchanges: Exchange[];
  readonly databaseName: string;
  interfere: Interference;
  now: number;
};

export type Tab = {
  readonly repository: WorkspaceRepository;
  readonly sync: () => SyncState;
  readonly workspace: () => WorkspaceSnapshot | null;
  readonly title: (goal: string) => string | undefined;
  readonly timers: { readonly delayMs: number; readonly run: () => void }[];
  readonly emit: (event: "online" | "offline" | "focus" | "elsewhere") => void;
};

let worlds = 0;

export function createWorld(username: string): World {
  worlds += 1;
  return {
    server: createSimulatedServer(
      seededServerState(
        NOW,
        { username, timeZone: SEED_TIME_ZONE, email: null },
        seededPlans(NOW),
      ),
      () => NOW,
      () => undefined,
    ),
    exchanges: [],
    databaseName: `world-${worlds}`,
    interfere: () => null,
    now: NOW,
  };
}

let ids = 0;

export function openTab(world: World): Tab {
  let sync = INITIAL_SYNC_STATE;
  let workspace: WorkspaceSnapshot | null = null;
  const timers: { delayMs: number; run: () => void }[] = [];
  const listeners = new Map<string, () => void>();
  const listen = (event: string) => (run: () => void) => {
    listeners.set(event, run);
    return () => {
      listeners.delete(event);
    };
  };
  const repository = createWorkspaceRepository({
    client: createProtocolClient(async (_path, request) => {
      await Promise.resolve();
      const answer = () => world.server.answer(request);
      const reply = world.interfere(request, answer) ?? answer();
      world.exchanges.push({ request, reply });
      return reply;
    }),
    store: createIndexedDbReplicaStore(world.databaseName),
    environment: {
      now: () => world.now,
      random: () => 0,
      newId: () => {
        ids += 1;
        return `id-${ids}`;
      },
      setTimer: (delayMs, run) => {
        const timer = { delayMs, run };
        timers.push(timer);
        return () => {
          timers.splice(timers.indexOf(timer), 1);
        };
      },
      withSyncLock: (run) => run(),
      announceChange: () => undefined,
      onChangeElsewhere: listen("elsewhere"),
      onOnline: listen("online"),
      onOffline: listen("offline"),
      onFocus: listen("focus"),
    },
    publishWorkspace: (next) => {
      workspace = next;
    },
    publishSync: (next) => {
      sync = next;
    },
  });
  return {
    repository,
    sync: () => sync,
    workspace: () => workspace,
    title: (goal) =>
      workspace?.goals.find((candidate) => candidate.goal === goal)?.title,
    timers,
    emit: (event) => {
      listeners.get(event)?.();
    },
  };
}

export function retitle(title: string): BacklogCommand {
  return { command: "setGoal", goal: GOAL, title, description: "" };
}

export function serverTitle(world: World): string | undefined {
  return world.server.state().plans[SEED.plans.studio]?.tables.goals[GOAL]
    ?.title;
}

export function isWrite({ request }: Exchange): boolean {
  return "plan" in request && "command" in request.plan;
}
