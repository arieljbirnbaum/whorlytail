import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmCreate, type PlanRecord } from "../../src/domain/plans.ts";
import { mergePlans } from "../../src/model/plans.ts";
import {
  type CreatePlanCommand,
  visiblePlans,
} from "../../src/protocol/plans.ts";

test("plan merge keeps an unchanged record and create is idempotent", () => {
  const existing: PlanRecord = {
    plan: "whorlytail://ada@whorlytail.test/plan/00000000-0000-4000-8000-000000000001",
    name: "Home",
    createdAt: "2026-12-04T00:00:00.000Z",
    timeZone: null,
    effectiveTimeZone: "Europe/Berlin",
  };
  const command: CreatePlanCommand = {
    kind: "createPlan",
    idempotencyKey: "k",
    plan: existing.plan,
    name: existing.name,
    createdAt: "2026-12-04T01:00:00.000Z",
    effectiveTimeZone: "Europe/Berlin",
  };
  const merged = mergePlans([existing], [{ ...existing }]);
  assert.equal(merged[0], existing);
  const confirmed = confirmCreate([], command);
  assert.equal(confirmCreate(confirmed, command), confirmed);
  const shown = visiblePlans({ version: 0, plans: confirmed, pending: [] });
  assert.equal(shown[0], confirmed[0]);
});
