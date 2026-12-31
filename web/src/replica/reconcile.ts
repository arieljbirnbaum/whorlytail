import { EMPTY_PLAN_TABLES, type PlanTables } from "../domain/planTables.ts";
import { type Rows, sameValue } from "../domain/rows.ts";
import { applyChange, type Contents } from "./optimistic.ts";
import type { OutboxEntry, RowReference } from "./replica.ts";

export type Collision = {
  readonly entries: readonly OutboxEntry[];
  readonly rows: readonly RowReference[];
};

type RowMap = ReadonlyMap<string, RowReference>;
type Tables = Readonly<Record<string, Rows<unknown>>>;

export const PLAN_LIST_TABLE = "plans";
export const TRACK_ORDER_TABLE = "trackOrder";

/** The order of a plan's tracks is a single row that belongs to the plan. */
function comparableTables(plan: string, tables: PlanTables): Tables {
  return { ...tables, [TRACK_ORDER_TABLE]: { [plan]: tables.trackOrder } };
}

function diffTables(before: Tables, after: Tables): RowReference[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(
    (table) => {
      const beforeRows = before[table] ?? {};
      const afterRows = after[table] ?? {};
      if (beforeRows === afterRows) {
        return [];
      }
      return [
        ...new Set([...Object.keys(beforeRows), ...Object.keys(afterRows)]),
      ]
        .filter((id) => !sameValue(beforeRows[id], afterRows[id]))
        .map((id) => ({ table, id }));
    },
  );
}

function rowKey(row: RowReference): string {
  return `${row.table}:${row.id}`;
}

/** The server stamps a new plan's creation time itself. */
function editableListings(plans: Contents["plans"]): Rows<unknown> {
  return Object.fromEntries(
    Object.entries(plans).map(([plan, { createdAt: _createdAt, ...rest }]) => [
      plan,
      rest,
    ]),
  );
}

function changedRows(before: Contents, after: Contents): RowMap {
  const plans = new Set([
    ...Object.keys(before.tables),
    ...Object.keys(after.tables),
  ]);
  const rows = [
    ...diffTables(
      { [PLAN_LIST_TABLE]: editableListings(before.plans) },
      { [PLAN_LIST_TABLE]: editableListings(after.plans) },
    ),
    ...[...plans].flatMap((plan) => {
      const beforeTables = before.tables[plan] ?? EMPTY_PLAN_TABLES;
      const afterTables = after.tables[plan] ?? EMPTY_PLAN_TABLES;
      return beforeTables === afterTables
        ? []
        : diffTables(
            comparableTables(plan, beforeTables),
            comparableTables(plan, afterTables),
          );
    }),
  ];
  return new Map(rows.map((row) => [rowKey(row), row]));
}

export function hasSameRows(before: Contents, after: Contents): boolean {
  return changedRows(before, after).size === 0;
}

/** Whether `current` still holds the rows that `expected` left, where `next` would write. */
export function isUntouched(
  expected: Contents,
  current: Contents,
  next: Contents,
): boolean {
  return !intersects(
    changedRows(expected, current),
    changedRows(current, next),
  );
}

function intersects(left: RowMap, right: RowMap): boolean {
  return [...left.keys()].some((key) => right.has(key));
}

function without(rows: RowMap, removed: RowMap): RowMap {
  return new Map([...rows].filter(([key]) => !removed.has(key)));
}

/**
 * Finds the pending edits that the server's new state overtook. An edit
 * collides when it writes a row that the server also changed and would still
 * change that row again. Later edits to the same rows build on the collided
 * one, so they are parked with it.
 */
export function findCollisions(input: {
  readonly confirmed: Contents;
  readonly fresh: Contents;
  readonly outbox: readonly OutboxEntry[];
}): readonly Collision[] {
  let serverRows = changedRows(input.confirmed, input.fresh);
  if (serverRows.size === 0) {
    return [];
  }
  let local = input.confirmed;
  let rebased = input.fresh;
  const collisions: { entries: OutboxEntry[]; rows: RowMap }[] = [];

  for (const entry of input.outbox) {
    const localResult = applyChange(local, entry.change, entry.enqueuedAtMs);
    if (localResult.kind === "rejected") {
      continue;
    }
    const written = changedRows(local, localResult.contents);
    local = localResult.contents;

    const parent = collisions.find(({ rows }) => intersects(rows, written));
    if (parent !== undefined) {
      parent.entries.push(entry);
      parent.rows = new Map([...parent.rows, ...written]);
      continue;
    }

    if (intersects(written, serverRows)) {
      const stillDifferent = changedRows(local, input.fresh);
      if (!intersects(written, stillDifferent)) {
        serverRows = without(serverRows, written);
        continue;
      }
    }

    const rebasedResult = applyChange(
      rebased,
      entry.change,
      entry.enqueuedAtMs,
    );
    const changesServerState =
      rebasedResult.kind === "rejected" ||
      changedRows(rebased, rebasedResult.contents).size > 0;
    if (intersects(written, serverRows) && changesServerState) {
      collisions.push({ entries: [entry], rows: written });
    } else if (rebasedResult.kind === "applied") {
      rebased = rebasedResult.contents;
    }
  }
  return collisions.map(({ entries, rows }) => ({
    entries,
    rows: [...rows.values()],
  }));
}
