import type { CycleId, DependencyId, ItemId, PlanId, TrackId } from "./ids.ts";
import type { PlanAccentId } from "./planAccent.ts";
import type { TrackScale } from "./scale.ts";

export type Plan = {
  readonly id: PlanId;
  readonly name: string;
  readonly accent: PlanAccentId;
};

export type Track = {
  readonly id: TrackId;
  readonly planId: PlanId;
  readonly title: string;
  readonly scale: TrackScale;
  readonly order: number;
};

export type Cycle = {
  readonly id: CycleId;
  readonly trackId: TrackId;
  readonly title: string;
  readonly startMs: number;
  readonly endMs: number;
};

export type Item = {
  readonly id: ItemId;
  readonly planId: PlanId;
  readonly cycleId: CycleId;
  readonly title: string;
};

export type DependencyEdge = {
  readonly blocker: ItemId;
  readonly blocked: ItemId;
};

export type Dependency = {
  readonly id: DependencyId;
  readonly edge: DependencyEdge;
};
