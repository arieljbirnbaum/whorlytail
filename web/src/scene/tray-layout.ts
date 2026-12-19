import type { DependencyEdge } from "../domain/dependencies.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { SchedulePlacement } from "../domain/schedule.ts";

export const TRAY_NODE_WIDTH = 216;
export const TRAY_NODE_HEIGHT = 34;
export const TRAY_LEVEL_GAP = 28;
export const TRAY_ROW_GAP = 16;
export const TRAY_COMPONENT_GAP = 18;
export const TRAY_PAD = 12;
export const TRAY_HANDLE_INSET = 6;
export const TRAY_HANDLE_THICKNESS = 8;
export const TRAY_HANDLE_CLEARANCE = 6;

export function trayHandleContentInset(): number {
  return TRAY_HANDLE_INSET + TRAY_HANDLE_THICKNESS + TRAY_HANDLE_CLEARANCE;
}

export type TrayNodeLayout = {
  readonly goal: string;
  readonly level: number;
  readonly row: number;
};

export type TrayComponentLayout = {
  readonly id: string;
  readonly goals: readonly string[];
  readonly nodes: readonly TrayNodeLayout[];
  readonly levelCount: number;
  readonly rowCount: number;
};

export type TrayGraphLayout = {
  readonly components: readonly TrayComponentLayout[];
};

export type TrayNodeRect = {
  readonly goal: string;
  readonly componentId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type TrayComponentBand = {
  readonly id: string;
  readonly top: number;
  readonly height: number;
};

/**
 * Unscheduled goals as connected components (parents + blocks).
 * Comprises ancestry is left→right; components stack for vertical scroll.
 */
export function layoutTrayGraph(input: {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly parents: readonly ParentLink[];
  readonly blocks: readonly DependencyEdge[];
  readonly schedule: readonly SchedulePlacement[];
}): TrayGraphLayout {
  const scheduled = new Set(input.schedule.map((row) => row.goal));
  const trayIds: string[] = [];
  for (const id of input.goals.keys()) {
    if (!scheduled.has(id)) trayIds.push(id);
  }
  trayIds.sort((left, right) => compareGoalTitles(left, right, input.goals));

  if (trayIds.length === 0) {
    return { components: [] };
  }

  const traySet = new Set(trayIds);
  const adjacency = buildAdjacency({
    traySet,
    parents: input.parents,
    blocks: input.blocks,
  });
  const components = connectedComponents(trayIds, adjacency);
  const parentOf = new Map(
    input.parents
      .filter((link) => traySet.has(link.child))
      .map((link) => [link.child, link.parent] as const),
  );

  const laid = components.map((memberIds) =>
    layoutComponent({
      memberIds,
      parentOf,
      blocks: input.blocks,
      goals: input.goals,
    }),
  );

  laid.sort((left, right) => {
    const leftKey = componentSortKey(left, input.goals);
    const rightKey = componentSortKey(right, input.goals);
    return leftKey.localeCompare(rightKey);
  });

  return { components: laid };
}

export function componentPixelSize(component: TrayComponentLayout): {
  readonly width: number;
  readonly height: number;
} {
  const width =
    component.levelCount * TRAY_NODE_WIDTH +
    Math.max(0, component.levelCount - 1) * TRAY_LEVEL_GAP;
  const height =
    component.rowCount * TRAY_NODE_HEIGHT +
    Math.max(0, component.rowCount - 1) * TRAY_ROW_GAP;
  return { width, height };
}

export function stackHeight(input: {
  readonly components: readonly TrayComponentLayout[];
  readonly trayWidth: number;
}): number {
  return blockMetrics(input.components, input.trayWidth).height;
}

export function stackComponents(input: {
  readonly components: readonly TrayComponentLayout[];
  readonly dock: "top" | "bottom";
  readonly trayTop: number;
  readonly trayHeight: number;
  readonly scrollY: number;
  readonly scrollXByComponent: ReadonlyMap<string, number>;
  readonly trayWidth: number;
}): readonly TrayNodeRect[] {
  const metrics = blockMetrics(input.components, input.trayWidth);
  const contentTop = trayContentTop({
    dock: input.dock,
    trayTop: input.trayTop,
    trayHeight: input.trayHeight,
    scrollY: input.scrollY,
    contentHeight: metrics.height,
  });

  const rects: TrayNodeRect[] = [];
  const chip = trayChipWidth(input.trayWidth);
  const columns = flowColumnCount(input.trayWidth);
  for (const block of metrics.blocks) {
    const originY = contentTop + block.top;
    if (block.kind === "flow") {
      for (const [offset, item] of block.items.entries()) {
        const node = item.component.nodes[0];
        if (node === undefined) continue;
        const column = offset % columns;
        const row = Math.floor(offset / columns);
        const scrollX = input.scrollXByComponent.get(item.component.id) ?? 0;
        rects.push({
          goal: node.goal,
          componentId: item.component.id,
          x: TRAY_PAD + column * (chip + TRAY_ROW_GAP) - scrollX,
          y: originY + row * (TRAY_NODE_HEIGHT + TRAY_ROW_GAP),
          width: chip,
          height: TRAY_NODE_HEIGHT,
        });
      }
      continue;
    }
    const scrollX = input.scrollXByComponent.get(block.component.id) ?? 0;
    for (const node of block.component.nodes) {
      rects.push({
        goal: node.goal,
        componentId: block.component.id,
        x: TRAY_PAD + node.level * (TRAY_NODE_WIDTH + TRAY_LEVEL_GAP) - scrollX,
        y: originY + node.row * (TRAY_NODE_HEIGHT + TRAY_ROW_GAP),
        width: TRAY_NODE_WIDTH,
        height: TRAY_NODE_HEIGHT,
      });
    }
  }
  return rects;
}

export function stackComponentBands(input: {
  readonly components: readonly TrayComponentLayout[];
  readonly dock: "top" | "bottom";
  readonly trayTop: number;
  readonly trayHeight: number;
  readonly scrollY: number;
  readonly trayWidth: number;
}): readonly TrayComponentBand[] {
  const metrics = blockMetrics(input.components, input.trayWidth);
  const contentTop = trayContentTop({
    dock: input.dock,
    trayTop: input.trayTop,
    trayHeight: input.trayHeight,
    scrollY: input.scrollY,
    contentHeight: metrics.height,
  });
  const bands: TrayComponentBand[] = [];
  for (const block of metrics.blocks) {
    const top = contentTop + block.top;
    if (block.kind === "flow") {
      for (const item of block.items) {
        bands.push({
          id: item.component.id,
          top,
          height: block.height,
        });
      }
      continue;
    }
    bands.push({
      id: block.component.id,
      top,
      height: block.height,
    });
  }
  return bands;
}

export function trayContentHeight(input: {
  readonly components: readonly TrayComponentLayout[];
  readonly trayWidth: number;
}): number {
  if (input.components.length === 0) return 0;
  return stackHeight(input) + TRAY_PAD + trayHandleContentInset();
}

export function trayComponentIdAt(input: {
  readonly components: readonly TrayComponentLayout[];
  readonly dock: "top" | "bottom";
  readonly trayTop: number;
  readonly trayHeight: number;
  readonly scrollY: number;
  readonly scrollXByComponent: ReadonlyMap<string, number>;
  readonly trayWidth: number;
  readonly x: number;
  readonly y: number;
}): string | null {
  if (input.components.length === 0) return null;
  const rects = stackComponents({
    components: input.components,
    dock: input.dock,
    trayTop: input.trayTop,
    trayHeight: input.trayHeight,
    scrollY: input.scrollY,
    scrollXByComponent: input.scrollXByComponent,
    trayWidth: input.trayWidth,
  });
  const hit = rects.find(
    (rect) =>
      input.y >= rect.y &&
      input.y <= rect.y + rect.height &&
      input.x >= rect.x &&
      input.x <= rect.x + rect.width,
  );
  if (hit !== undefined) return hit.componentId;
  const bands = stackComponentBands({
    components: input.components,
    dock: input.dock,
    trayTop: input.trayTop,
    trayHeight: input.trayHeight,
    scrollY: input.scrollY,
    trayWidth: input.trayWidth,
  });
  const band = bands.find(
    (item) => input.y >= item.top && input.y <= item.top + item.height,
  );
  if (band === undefined) return null;
  return band.id;
}

type FlowItem = {
  readonly component: TrayComponentLayout;
};

type BlockMetric =
  | {
      readonly kind: "flow";
      readonly top: number;
      readonly height: number;
      readonly items: readonly FlowItem[];
    }
  | {
      readonly kind: "graph";
      readonly top: number;
      readonly height: number;
      readonly component: TrayComponentLayout;
    };

function blockMetrics(
  components: readonly TrayComponentLayout[],
  trayWidth: number,
): { readonly height: number; readonly blocks: readonly BlockMetric[] } {
  const columns = flowColumnCount(trayWidth);
  const blocks: BlockMetric[] = [];
  let cursor = 0;
  let pending: FlowItem[] = [];

  const flush = (): void => {
    if (pending.length === 0) return;
    const rows = Math.ceil(pending.length / columns);
    const height =
      rows * TRAY_NODE_HEIGHT + Math.max(0, rows - 1) * TRAY_ROW_GAP;
    if (cursor > 0) cursor += TRAY_COMPONENT_GAP;
    blocks.push({
      kind: "flow",
      top: cursor,
      height,
      items: pending,
    });
    cursor += height;
    pending = [];
  };

  for (const component of components) {
    if (isTraySingleton(component)) {
      pending.push({ component });
      continue;
    }
    flush();
    const height = componentPixelSize(component).height;
    if (cursor > 0) cursor += TRAY_COMPONENT_GAP;
    blocks.push({
      kind: "graph",
      top: cursor,
      height,
      component,
    });
    cursor += height;
  }
  flush();
  return { height: cursor, blocks };
}

function isTraySingleton(component: TrayComponentLayout): boolean {
  return component.levelCount === 1 && component.nodes.length <= 1;
}

function trayChipWidth(trayWidth: number): number {
  const available = Math.max(1, trayWidth - TRAY_PAD * 2);
  return Math.min(TRAY_NODE_WIDTH, available);
}

function flowColumnCount(trayWidth: number): number {
  const chip = trayChipWidth(trayWidth);
  const available = Math.max(chip, trayWidth - TRAY_PAD * 2);
  const stride = chip + TRAY_ROW_GAP;
  return Math.max(1, Math.floor((available + TRAY_ROW_GAP) / stride));
}

export function clampTrayScrollY(input: {
  readonly scrollY: number;
  readonly contentHeight: number;
  readonly trayHeight: number;
}): number {
  const maxScroll = Math.max(0, input.contentHeight - input.trayHeight);
  if (input.scrollY < 0) return 0;
  if (input.scrollY > maxScroll) return maxScroll;
  return input.scrollY;
}

export function clampComponentScrollX(input: {
  readonly scrollX: number;
  readonly component: TrayComponentLayout;
  readonly trayWidth: number;
}): number {
  const contentWidth = componentPixelSize(input.component).width + TRAY_PAD * 2;
  const maxScroll = Math.max(0, contentWidth - input.trayWidth);
  if (input.scrollX < 0) return 0;
  if (input.scrollX > maxScroll) return maxScroll;
  return input.scrollX;
}

export function componentScrollCues(input: {
  readonly scrollX: number;
  readonly component: TrayComponentLayout;
  readonly trayWidth: number;
}): {
  readonly canScrollLeft: boolean;
  readonly canScrollRight: boolean;
} {
  const maxScroll = clampComponentScrollX({
    scrollX: Number.POSITIVE_INFINITY,
    component: input.component,
    trayWidth: input.trayWidth,
  });
  const scrollX = clampComponentScrollX({
    scrollX: input.scrollX,
    component: input.component,
    trayWidth: input.trayWidth,
  });
  return {
    canScrollLeft: scrollX > 0.5,
    canScrollRight: scrollX < maxScroll - 0.5,
  };
}

export function matchingGoalIds(input: {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly schedule: readonly SchedulePlacement[];
  readonly query: string;
}): readonly string[] {
  const needle = input.query.trim().toLowerCase();
  if (needle.length === 0) return [];
  const scheduled = new Set(input.schedule.map((row) => row.goal));
  const matches: string[] = [];
  for (const [id, record] of input.goals) {
    if (scheduled.has(id)) continue;
    const title = record.title.toLowerCase();
    const description = record.description.toLowerCase();
    if (title.includes(needle) || description.includes(needle)) {
      matches.push(id);
    }
  }
  matches.sort((left, right) => compareGoalTitles(left, right, input.goals));
  return matches;
}

function layoutComponent(input: {
  readonly memberIds: readonly string[];
  readonly parentOf: ReadonlyMap<string, string>;
  readonly blocks: readonly DependencyEdge[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
}): TrayComponentLayout {
  const memberSet = new Set(input.memberIds);
  const depthByGoal = new Map<string, number>();
  for (const id of input.memberIds) {
    depthByGoal.set(
      id,
      ancestryDepth({
        goal: id,
        memberSet,
        parentOf: input.parentOf,
        seen: new Set(),
      }),
    );
  }

  const byLevel = new Map<number, string[]>();
  let maxLevel = 0;
  for (const id of input.memberIds) {
    const level = depthByGoal.get(id) ?? 0;
    maxLevel = Math.max(maxLevel, level);
    const bucket = byLevel.get(level);
    if (bucket === undefined) byLevel.set(level, [id]);
    else bucket.push(id);
  }

  const rankByGoal = blockedDepths({
    memberIds: input.memberIds,
    memberSet,
    blocks: input.blocks,
  });

  const nodes: TrayNodeLayout[] = [];
  let maxRow = 0;
  for (let level = 0; level <= maxLevel; level += 1) {
    const bucket = byLevel.get(level);
    if (bucket === undefined) continue;
    bucket.sort((left, right) => {
      const leftParent = input.parentOf.get(left) ?? "";
      const rightParent = input.parentOf.get(right) ?? "";
      if (leftParent !== rightParent)
        return leftParent.localeCompare(rightParent);
      const leftRank = rankByGoal.get(left) ?? 0;
      const rightRank = rankByGoal.get(right) ?? 0;
      if (leftRank !== rightRank) return leftRank - rightRank;
      return compareGoalTitles(left, right, input.goals);
    });
    for (const [row, goal] of bucket.entries()) {
      maxRow = Math.max(maxRow, row);
      nodes.push({ goal, level, row });
    }
  }

  return {
    id: trayComponentId(input.memberIds),
    goals: input.memberIds,
    nodes,
    levelCount: maxLevel + 1,
    rowCount: maxRow + 1,
  };
}

export function trayComponentId(goals: readonly string[]): string {
  let smallest: string | null = null;
  for (const id of goals) {
    if (smallest === null || id < smallest) smallest = id;
  }
  return smallest === null ? "" : smallest;
}

function trayContentTop(input: {
  readonly dock: "top" | "bottom";
  readonly trayTop: number;
  readonly trayHeight: number;
  readonly scrollY: number;
  readonly contentHeight: number;
}): number {
  if (input.dock === "bottom") {
    return input.trayTop + trayHandleContentInset() - input.scrollY;
  }
  return (
    input.trayTop +
    input.trayHeight -
    trayHandleContentInset() -
    input.contentHeight +
    input.scrollY
  );
}

function blockedDepths(input: {
  readonly memberIds: readonly string[];
  readonly memberSet: ReadonlySet<string>;
  readonly blocks: readonly DependencyEdge[];
}): Map<string, number> {
  const depths = new Map<string, number>();
  const inProgress = new Set<string>();
  const visit = (goal: string): number => {
    const cached = depths.get(goal);
    if (cached !== undefined) return cached;
    if (inProgress.has(goal)) return 0;
    inProgress.add(goal);
    let deepest = 0;
    for (const edge of input.blocks) {
      if (edge.blocked !== goal) continue;
      if (!input.memberSet.has(edge.blocker)) continue;
      deepest = Math.max(deepest, 1 + visit(edge.blocker));
    }
    inProgress.delete(goal);
    depths.set(goal, deepest);
    return deepest;
  };
  for (const id of input.memberIds) visit(id);
  return depths;
}

function ancestryDepth(input: {
  readonly goal: string;
  readonly memberSet: ReadonlySet<string>;
  readonly parentOf: ReadonlyMap<string, string>;
  readonly seen: Set<string>;
}): number {
  if (input.seen.has(input.goal)) return 0;
  input.seen.add(input.goal);
  const parent = input.parentOf.get(input.goal);
  if (parent === undefined || !input.memberSet.has(parent)) return 0;
  return (
    1 +
    ancestryDepth({
      goal: parent,
      memberSet: input.memberSet,
      parentOf: input.parentOf,
      seen: input.seen,
    })
  );
}

function buildAdjacency(input: {
  readonly traySet: ReadonlySet<string>;
  readonly parents: readonly ParentLink[];
  readonly blocks: readonly DependencyEdge[];
}): Map<string, Set<string>> {
  const adjacency = new Map<string, Set<string>>();
  for (const id of input.traySet) adjacency.set(id, new Set());

  const link = (left: string, right: string): void => {
    if (!input.traySet.has(left) || !input.traySet.has(right)) return;
    adjacency.get(left)?.add(right);
    adjacency.get(right)?.add(left);
  };

  for (const edge of input.parents) link(edge.child, edge.parent);
  for (const edge of input.blocks) link(edge.blocker, edge.blocked);
  return adjacency;
}

function connectedComponents(
  ids: readonly string[],
  adjacency: ReadonlyMap<string, ReadonlySet<string>>,
): readonly (readonly string[])[] {
  const remaining = new Set(ids);
  const components: string[][] = [];
  for (const start of ids) {
    if (!remaining.has(start)) continue;
    const stack = [start];
    remaining.delete(start);
    const members: string[] = [];
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined) break;
      members.push(current);
      const neighbors = adjacency.get(current);
      if (neighbors === undefined) continue;
      for (const next of neighbors) {
        if (!remaining.has(next)) continue;
        remaining.delete(next);
        stack.push(next);
      }
    }
    members.sort((left, right) => left.localeCompare(right));
    components.push(members);
  }
  return components;
}

function componentSortKey(
  component: TrayComponentLayout,
  goals: ReadonlyMap<string, GoalRecord>,
): string {
  const roots = component.nodes
    .filter((node) => node.level === 0)
    .map((node) => node.goal);
  const sample = roots.length > 0 ? roots : [...component.goals];
  sample.sort((left, right) => compareGoalTitles(left, right, goals));
  const first = sample[0];
  if (first === undefined) return "";
  const record = goals.get(first);
  const title = record === undefined ? first : record.title;
  return `${title}\0${first}`;
}

function compareGoalTitles(
  left: string,
  right: string,
  goals: ReadonlyMap<string, GoalRecord>,
): number {
  const leftRecord = goals.get(left);
  const rightRecord = goals.get(right);
  const leftTitle = leftRecord === undefined ? left : leftRecord.title;
  const rightTitle = rightRecord === undefined ? right : rightRecord.title;
  const byTitle = leftTitle.localeCompare(rightTitle);
  if (byTitle !== 0) return byTitle;
  return left.localeCompare(right);
}
