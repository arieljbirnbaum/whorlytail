import { match, P } from "ts-pattern";
import type { PlanTables } from "../domain/planTables.ts";
import { sameValue } from "../domain/rows.ts";
import { scaleLabel } from "../domain/scale.ts";
import { type DateTime, instantMs } from "../domain/time.ts";
import type {
  BacklogCommand,
  CycleInterval,
  GoalState,
} from "../domain/types.ts";
import type { Rejection, UnsendableFailure } from "../protocol/client.ts";
import type { RejectionName } from "../protocol/schema.generated.ts";
import { applyChange, type Contents } from "./optimistic.ts";
import { PLAN_LIST_TABLE, TRACK_ORDER_TABLE } from "./reconcile.ts";
import type {
  ParkedConflict,
  RowReference,
  WorkspaceChange,
} from "./replica.ts";

export type FieldValue = { readonly label: string; readonly value: string };

export type ConflictView = {
  readonly id: string;
  readonly subject: string;
  readonly mine: readonly FieldValue[];
  readonly server: readonly FieldValue[];
};

const ABSENT = "Deleted";
const EMPTY = "None";

const STATE_LABELS: Readonly<Record<GoalState, string>> = {
  needsAction: "To do",
  inProgress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

function dateText(value: DateTime): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(instantMs(value));
}

function intervalText(interval: CycleInterval): string {
  return `${dateText(interval.startTime)} – ${dateText(interval.endTime)}`;
}

function goalTitle(tables: PlanTables, goal: string): string {
  return tables.goals[goal]?.title ?? "Goal";
}

function cycleText(tables: PlanTables, cycle: string): string {
  const row = tables.cycles[cycle];
  return row === undefined ? "Cycle" : intervalText(row.interval);
}

function field(label: string, value: string): FieldValue {
  return { label, value: value === "" ? EMPTY : value };
}

function planRowFields(
  contents: Contents,
  plan: string,
): readonly FieldValue[] | null {
  const listing = contents.plans[plan];
  return listing === undefined
    ? null
    : [
        field("Name", listing.name),
        field("Time zone", listing.effectiveTimeZone),
        field("Accent", listing.accent ?? ""),
      ];
}

function rowFields(
  tables: PlanTables,
  row: RowReference,
): readonly FieldValue[] | null {
  const { id } = row;
  return match(row.table)
    .returnType<readonly FieldValue[] | null>()
    .with("goals", () => {
      const goal = tables.goals[id];
      return goal === undefined
        ? null
        : [
            field("Title", goal.title),
            field("Description", goal.description),
            field("State", STATE_LABELS[goal.state]),
          ];
    })
    .with("cycles", () => {
      const cycle = tables.cycles[id];
      return cycle === undefined
        ? null
        : [
            field("Cycle", intervalText(cycle.interval)),
            field("Track", String(tables.trackOrder.indexOf(cycle.track) + 1)),
          ];
    })
    .with("schedule", () => {
      const placement = tables.schedule[id];
      return [
        field(
          "Scheduled",
          placement === undefined ? "" : cycleText(tables, placement.cycle),
        ),
      ];
    })
    .with("dues", () => {
      const due = tables.dues[id];
      return [field("Due", due === undefined ? "" : dateText(due.due))];
    })
    .with("goalOutcomes", () => [
      field("Outcome", tables.goalOutcomes[id]?.outcome ?? ""),
    ])
    .with("cycleReviews", () => {
      const review = tables.cycleReviews[id];
      return [
        field("Outcome", review?.outcome ?? ""),
        field(
          "Remarks",
          (review?.remarks ?? []).map(({ text }) => text).join("; "),
        ),
        field("Finished", review?.finished === true ? "Yes" : "No"),
      ];
    })
    .with("parents", () => {
      const edge = tables.parents[id];
      return [
        field(
          "Parent",
          edge === undefined ? "" : goalTitle(tables, edge.parent),
        ),
      ];
    })
    .with("blocks", () => {
      const edge = tables.blocks[id];
      return [
        field(
          "Waits on",
          edge === undefined ? "" : goalTitle(tables, edge.blocker),
        ),
      ];
    })
    .with("trackScales", () => {
      const chosen = tables.trackScales[id];
      return [
        field("Scale", chosen === undefined ? "" : scaleLabel(chosen.scale)),
      ];
    })
    .with(TRACK_ORDER_TABLE, () => [
      field("Tracks", String(tables.trackOrder.length)),
    ])
    .otherwise(() => null);
}

function fieldsOf(
  contents: Contents,
  plan: string | null,
  row: RowReference,
): readonly FieldValue[] | null {
  if (row.table === PLAN_LIST_TABLE) {
    return planRowFields(contents, row.id);
  }
  const tables = plan === null ? undefined : contents.tables[plan];
  return tables === undefined ? null : rowFields(tables, row);
}

function backlogSubject(
  command: BacklogCommand,
  tables: PlanTables | undefined,
): string {
  const title = (goal: string): string =>
    tables === undefined ? "Goal" : goalTitle(tables, goal);
  const cycleName = (cycle: string): string =>
    tables === undefined ? "Cycle" : cycleText(tables, cycle);
  return match(command)
    .returnType<string>()
    .with(
      { command: "setGoal" },
      (edit) => tables?.goals[edit.goal]?.title ?? edit.title,
    )
    .with(
      { command: "removeGoal" },
      { command: "setState" },
      { command: "unsetParent" },
      { command: "unsetSchedule" },
      { command: "setDue" },
      { command: "unsetDue" },
      { command: "setGoalOutcome" },
      ({ goal }) => title(goal),
    )
    .with({ command: "setSchedule" }, ({ placement }) => title(placement.goal))
    .with(
      { command: "addDependencyEdge" },
      { command: "removeDependencyEdge" },
      ({ edge }) => title(edge.blocked),
    )
    .with({ command: "setParent" }, ({ child }) => title(child))
    .with(
      { command: "addTrack" },
      { command: "removeTrack" },
      { command: "moveTrack" },
      { command: "setTrackScale" },
      { command: "unsetTrackScale" },
      () => "Track",
    )
    .with({ command: "addCycle" }, ({ interval }) => intervalText(interval))
    .with(
      { command: "removeCycle" },
      { command: "setCycleInterval" },
      { command: "moveCycle" },
      { command: "setCycleOutcome" },
      { command: "appendCycleRemark" },
      { command: "removeCycleRemark" },
      { command: "finishCycle" },
      { command: "unfinishCycle" },
      ({ cycle }) => cycleName(cycle),
    )
    .with({ command: "bulk" }, ({ commands }) => `${commands.length} edits`)
    .exhaustive();
}

/** What an edit is about, as the user knows it. */
export function changeSubject(
  change: WorkspaceChange,
  contents: Contents,
): string {
  if (change.scope === "plan") {
    return backlogSubject(change.command, contents.tables[change.plan]);
  }
  const name = contents.plans[change.command.plan]?.name;
  return name ?? ("name" in change.command ? change.command.name : "Plan");
}

export function describeConflict(
  conflict: ParkedConflict,
  server: Contents,
): ConflictView {
  const mine = conflict.changes.reduce((contents, change) => {
    const result = applyChange(contents, change, conflict.parkedAtMs);
    return result.kind === "applied" ? result.contents : contents;
  }, server);
  const [first] = conflict.changes;
  const plan = first?.scope === "plan" ? first.plan : null;
  const subject = first === undefined ? "Edit" : changeSubject(first, server);

  const differing = conflict.rows.flatMap((row) => {
    const mineFields = fieldsOf(mine, plan, row);
    const serverFields = fieldsOf(server, plan, row);
    if (sameValue(mineFields, serverFields)) {
      return [];
    }
    if (mineFields === null || serverFields === null) {
      return [
        {
          mine: mineFields ?? [field("", ABSENT)],
          server: serverFields ?? [field("", ABSENT)],
        },
      ];
    }
    const changed = mineFields.filter(
      (mineField, index) => !sameValue(mineField, serverFields[index]),
    );
    return [
      {
        mine: changed,
        server: serverFields.filter(({ label }) =>
          changed.some((mineField) => mineField.label === label),
        ),
      },
    ];
  });

  return {
    id: conflict.id,
    subject,
    mine:
      differing.length === 0
        ? [field("", subject)]
        : differing.flatMap((row) => row.mine),
    server:
      differing.length === 0
        ? [field("", ABSENT)]
        : differing.flatMap((row) => row.server),
  };
}

function namedRejection(name: RejectionName): string {
  return match(name)
    .with("planIdTaken", () => "A plan with this identity already exists")
    .with("unknownPlan", () => "The plan no longer exists")
    .with("timeZoneInvalid", () => "Unknown time zone")
    .with(
      "currentPasswordWrong",
      "emailAddressTaken",
      "emailMalformed",
      "emailTokenInvalid",
      "emailTooLong",
      "inviteInvalid",
      "invalidCredentials",
      "passwordTooLong",
      "passwordTooShort",
      "resetTokenInvalid",
      "usernameInvalid",
      "usernameTaken",
      () => "The server refused it",
    )
    .exhaustive();
}

type KeyedRejection = Exclude<Rejection, RejectionName>;

export function rejectionReason(rejection: Rejection): string {
  if (typeof rejection === "string") {
    return namedRejection(rejection);
  }
  return match<KeyedRejection>(rejection)
    .returnType<string>()
    .with(
      { goalNotFound: P._ },
      { unknownGoal: P._ },
      () => "The goal no longer exists",
    )
    .with({ dependencyCycle: P._ }, () => "It would make a dependency loop")
    .with(
      { emptyBlockSet: P._ },
      { parentWithoutBlock: P._ },
      { invalidBacklog: P._ },
      () => "It would break the plan's dependencies",
    )
    .with({ trackNotFound: P._ }, () => "The track no longer exists")
    .with({ cycleNotFound: P._ }, () => "The cycle no longer exists")
    .with(
      { cycleIntervalInvalid: P._ },
      () => "The cycle ends before it starts",
    )
    .with({ cycleAlreadyExists: P._ }, () => "The cycle already exists")
    .with({ trackIndexInvalid: P._ }, () => "The track order has changed")
    .with({ trackNotEmpty: P._ }, () => "The track still has cycles")
    .with({ timeZoneInvalid: P._ }, () => "Unknown time zone")
    .with({ cycleOverlap: P._ }, () => "It overlaps another cycle")
    .with({ commandFailed: P._ }, () => "One of its edits was refused")
    .exhaustive();
}

/** Why an edit that the server never judged is given up. */
export function unsendableReason(failure: UnsendableFailure): string {
  return match(failure)
    .returnType<string>()
    .with({ kind: "planGone" }, () => "The plan no longer exists")
    .with({ problem: "tooLarge" }, () => "It is too large")
    .with({ problem: "malformed" }, () => "The server could not read it")
    .exhaustive();
}
