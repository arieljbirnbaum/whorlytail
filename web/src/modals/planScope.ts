import { useState } from "react";
import { applyBacklogCommand } from "../domain/applyBacklogCommand.ts";
import type { PlanId } from "../domain/ids.ts";
import type { PlanAccent } from "../domain/planAccent.ts";
import type { PlanTables } from "../domain/planTables.ts";
import type { BacklogStep, PlanListing } from "../domain/types.ts";
import { planChange } from "../domain/undo.ts";
import { planAccentOf } from "../domain/workspace.ts";
import { rejectionReason } from "../replica/describe.ts";
import { tablesOf } from "../replica/optimistic.ts";
import { useWorkspaceEditor } from "./WorkspaceEditor.tsx";

export function usePlanAccent(listing: PlanListing): PlanAccent {
  return planAccentOf(useWorkspaceEditor().contents.plans, listing);
}

export function usePlanScope(plan: PlanId) {
  const editor = useWorkspaceEditor();
  const [refusal, setRefusal] = useState<string | null>(null);
  const tables = tablesOf(editor.contents, plan);
  const latest = (): PlanTables => tablesOf(editor.current(), plan);
  const apply = (steps: readonly BacklogStep[]): string | null => {
    if (steps.length === 0) {
      return null;
    }
    const refused = editor.edit([planChange(plan, steps)]);
    setRefusal(refused);
    return refused;
  };
  const refusalOf = (step: BacklogStep): string | null => {
    const result = applyBacklogCommand(latest(), step);
    return result.kind === "rejected"
      ? rejectionReason(result.rejection)
      : null;
  };
  const remove = (title: string, steps: readonly BacklogStep[]) => {
    const refused = editor.remove(title, [planChange(plan, steps)]);
    setRefusal(refused);
    return refused;
  };
  return {
    editor,
    tables,
    latest,
    apply,
    refusalOf,
    remove,
    refusal,
    setRefusal,
  };
}
