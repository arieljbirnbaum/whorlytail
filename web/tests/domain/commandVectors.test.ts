import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { z } from "zod";
import { applyBacklogCommand } from "../../src/domain/applyBacklogCommand.ts";
import {
  snapshotFromTables,
  tablesFromSnapshot,
} from "../../src/domain/planTables.ts";
import {
  BacklogCommand,
  PlanSnapshot,
  RejectedAt,
} from "../../src/protocol/schema.generated.ts";

const vectorsSchema = z.array(
  z.strictObject({
    name: z.string(),
    before: PlanSnapshot,
    steps: z.array(
      z.strictObject({
        command: BacklogCommand,
        rejected: RejectedAt.shape.rejected.nullable(),
      }),
    ),
    after: PlanSnapshot,
  }),
);

const vectorsPath = new URL(
  "../../../wire/fixtures/backlog-commands.json",
  import.meta.url,
);
const vectors = vectorsSchema.parse(
  JSON.parse(readFileSync(vectorsPath, "utf8")),
);

test.each(vectors)("$name", ({ before, steps, after }) => {
  let tables = tablesFromSnapshot(before);
  for (const [index, { command, rejected }] of steps.entries()) {
    const result = applyBacklogCommand(tables, command);
    const rejection = result.kind === "rejected" ? result.rejection : null;
    expect({ index, command, rejection }).toEqual({
      index,
      command,
      rejection: rejected,
    });
    tables = result.kind === "applied" ? result.tables : tables;
  }
  expect(tables).toEqual(tablesFromSnapshot(after));
  expect(snapshotFromTables(tables).tracks).toEqual(after.tracks);
});
