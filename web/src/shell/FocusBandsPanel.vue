<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from "vue";
import { type DependencyEdge, goalIsBlocked } from "../domain/dependencies.ts";
import {
  bandKey,
  type DoBandId,
  type DoExperiments,
  type DoPlacement,
  initialDoExperiments,
  layoutDo,
} from "../domain/do.ts";
import {
  type GoalRecord,
  type GoalState,
  type GoalStateMap,
  isGoalState,
} from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import FocusBandSection from "./FocusBandSection.vue";

/** Ignore mobile browser-chrome height wobble while scrolling. */
const VIEWPORT_RESIZE_SLACK_PX = 120;
const VIEWPORT_RESIZE_DEBOUNCE_MS = 200;

function readLayoutViewportHeight(): number {
  // Prefer the large viewport (100lvh) so URL-bar show/hide does not
  // recompute band budgets mid-scroll.
  if (CSS.supports("height", "100lvh")) {
    const probe = document.createElement("div");
    probe.style.cssText =
      "position:fixed;left:0;top:0;height:100lvh;width:0;overflow:hidden;visibility:hidden;pointer-events:none";
    document.documentElement.append(probe);
    const height = probe.offsetHeight;
    probe.remove();
    if (height > 0) return height;
  }
  return Math.max(window.innerHeight, document.documentElement.clientHeight);
}

export type DoPaintInput = {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly timeZone: string;
};

const emit = defineEmits<{
  editGoal: [
    plan: string,
    goal: string,
    title: string,
    description: string,
  ];
  setGoalState: [plan: string, goal: string, state: GoalState];
  removeGoal: [plan: string, goal: string];
  addRequirement: [plan: string, blocker: string, blocked: string];
  removeRequirement: [plan: string, blocker: string, blocked: string];
  setParent: [plan: string, child: string, parent: string];
  unsetParent: [plan: string, goal: string];
}>();

const plan = ref<string | null>(null);
const experiments = ref<DoExperiments>(initialDoExperiments());
const expandedBandKeys = ref(new Set<string>());
const paintInput = ref<DoPaintInput | null>(null);
const viewportHeightPx = ref(readLayoutViewportHeight());
const focusedField = ref<string | null>(null);
const drafts = reactive(
  new Map<string, { title: string; description: string }>(),
);
const requirementPick = reactive(new Map<string, string>());
const parentPick = reactive(new Map<string, string>());

const rowHeightPx = 72;
const shortPastCount = 5;

let viewportResizeTimer: ReturnType<typeof setTimeout> | undefined;

function syncViewportHeight(): void {
  const next = readLayoutViewportHeight();
  if (Math.abs(next - viewportHeightPx.value) < VIEWPORT_RESIZE_SLACK_PX) {
    return;
  }
  viewportHeightPx.value = next;
}

function scheduleViewportSync(): void {
  if (viewportResizeTimer !== undefined) clearTimeout(viewportResizeTimer);
  viewportResizeTimer = setTimeout(() => {
    viewportResizeTimer = undefined;
    syncViewportHeight();
  }, VIEWPORT_RESIZE_DEBOUNCE_MS);
}

onMounted(() => {
  window.addEventListener("resize", scheduleViewportSync);
  window.visualViewport?.addEventListener("resize", scheduleViewportSync);
});

onUnmounted(() => {
  window.removeEventListener("resize", scheduleViewportSync);
  window.visualViewport?.removeEventListener("resize", scheduleViewportSync);
  if (viewportResizeTimer !== undefined) clearTimeout(viewportResizeTimer);
});

const layout = computed(() => {
  const input = paintInput.value;
  if (input === null || input.goals.size === 0) return null;
  return layoutDo({
    goals: input.goals,
    blocks: input.blocks,
    parents: input.parents,
    tracks: input.tracks,
    schedule: input.schedule,
    dues: input.dues,
    nowMs: Date.now(),
    timeZone: input.timeZone,
    viewportHeightPx: viewportHeightPx.value,
    rowHeightPx,
    shortPastCount,
    experiments: experiments.value,
    expandedBandKeys: expandedBandKeys.value,
  });
});

const pastBands = computed(
  () => layout.value?.bands.filter((band) => band.band.kind === "past") ?? [],
);
const futureBands = computed(
  () => layout.value?.bands.filter((band) => band.band.kind !== "past") ?? [],
);

const goalStates = computed((): GoalStateMap => {
  const input = paintInput.value;
  const states = new Map<string, GoalState>();
  if (input === null) return states;
  for (const [id, record] of input.goals) states.set(id, record.state);
  return states;
});

function setPlan(next: string | null): void {
  plan.value = next;
}

function getExperiments(): DoExperiments {
  return experiments.value;
}

function setExperiments(next: DoExperiments): void {
  experiments.value = next;
  expandedBandKeys.value = new Set();
}

function paint(input: DoPaintInput): void {
  paintInput.value = input;
  for (const [id, record] of input.goals) {
    const titleKey = `${id}:title`;
    const descriptionKey = `${id}:description`;
    const existing = drafts.get(id);
    if (existing === undefined) {
      drafts.set(id, { title: record.title, description: record.description });
      continue;
    }
    if (focusedField.value !== titleKey) existing.title = record.title;
    if (focusedField.value !== descriptionKey)
      existing.description = record.description;
  }
  for (const id of [...drafts.keys()]) {
    if (!input.goals.has(id)) drafts.delete(id);
  }
}

function recordOf(goalId: string): GoalRecord | undefined {
  return paintInput.value?.goals.get(goalId);
}

function draftOf(goalId: string): { title: string; description: string } {
  const existing = drafts.get(goalId);
  if (existing !== undefined) return existing;
  const record = recordOf(goalId);
  const created = {
    title: record?.title ?? "",
    description: record?.description ?? "",
  };
  drafts.set(goalId, created);
  return created;
}

function bandHeading(band: DoBandId, currentCycleCount: number): string {
  if (band.kind === "past") return "Past";
  if (band.kind === "now") {
    return currentCycleCount === 0
      ? "Now"
      : `Now · ${String(currentCycleCount)} current cycle${currentCycleCount === 1 ? "" : "s"}`;
  }
  if (band.kind === "next") return "Next";
  return `Further · depth ${String(band.depth)}`;
}

function markerTextOf(placement: DoPlacement): string {
  const bits: string[] = [];
  if (placement.inCurrentCycle) bits.push("Current cycle");
  if (placement.overdue) bits.push("Overdue");
  if (placement.rowKind === "closeOut") bits.push("Close-out");
  if (placement.rowKind === "inProgressBlocked")
    bits.push("Still requires unfinished work");
  if (placement.rowKind === "actionableInNext")
    bits.push("Could be acted on now");
  if (placement.prominence === "quiet" && placement.band.kind === "now")
    bits.push("Outside current cycle");
  return bits.join(" · ");
}

function requirementsFor(goalId: string): readonly DependencyEdge[] {
  const input = paintInput.value;
  if (input === null) return [];
  return input.blocks.filter((edge) => edge.blocked === goalId);
}

function requirementRows(
  goalId: string,
): readonly { blocker: string; title: string }[] {
  const input = paintInput.value;
  if (input === null) return [];
  return requirementsFor(goalId).map((edge) => ({
    blocker: edge.blocker,
    title: input.goals.get(edge.blocker)?.title ?? edge.blocker,
  }));
}

function requirementCandidates(goalId: string): readonly GoalRecord[] {
  const input = paintInput.value;
  if (input === null) return [];
  const requiredIds = new Set(
    requirementsFor(goalId).map((edge) => edge.blocker),
  );
  return [...input.goals.values()]
    .filter((goal) => goal.id !== goalId && !requiredIds.has(goal.id))
    .sort((left, right) => left.title.localeCompare(right.title));
}

function parentLinkOf(goalId: string): ParentLink | undefined {
  return paintInput.value?.parents.find((item) => item.child === goalId);
}

function parentSummaryOf(goalId: string): string {
  const link = parentLinkOf(goalId);
  if (link === undefined) return "";
  const parentGoal = paintInput.value?.goals.get(link.parent);
  return parentGoal === undefined ? link.parent : `Parent: ${parentGoal.title}`;
}

function parentCandidatesOf(goalId: string): readonly GoalRecord[] {
  const input = paintInput.value;
  if (input === null) return [];
  return [...input.goals.values()]
    .filter((goal) => goal.id !== goalId)
    .sort((left, right) => left.title.localeCompare(right.title));
}

function requirementPickOf(goalId: string): string {
  const candidates = requirementCandidates(goalId);
  const stored = requirementPick.get(goalId);
  if (stored !== undefined && candidates.some((goal) => goal.id === stored))
    return stored;
  return candidates[0]?.id ?? "";
}

function parentPickOf(goalId: string): string {
  const candidates = parentCandidatesOf(goalId);
  const link = parentLinkOf(goalId);
  if (link !== undefined && candidates.some((goal) => goal.id === link.parent))
    return link.parent;
  const stored = parentPick.get(goalId);
  if (stored !== undefined && candidates.some((goal) => goal.id === stored))
    return stored;
  return candidates[0]?.id ?? "";
}

function isBlocked(goalId: string): boolean {
  const input = paintInput.value;
  if (input === null) return false;
  return goalIsBlocked(goalId, input.blocks, goalStates.value);
}

function expandBand(key: string): void {
  const next = new Set(expandedBandKeys.value);
  next.add(key);
  expandedBandKeys.value = next;
}

function setDraftTitle(goalId: string, value: string): void {
  draftOf(goalId).title = value;
}

function setDraftDescription(goalId: string, value: string): void {
  draftOf(goalId).description = value;
}

function publishText(goalId: string): void {
  if (plan.value === null) return;
  const draft = draftOf(goalId);
  emit("editGoal", plan.value, goalId, draft.title, draft.description);
}

function onStateChange(goalId: string, state: GoalState): void {
  if (plan.value === null) return;
  if (!isGoalState(state)) return;
  emit("setGoalState", plan.value, goalId, state);
}

function onAddRequirement(goalId: string): void {
  if (plan.value === null) return;
  const blocker = requirementPickOf(goalId);
  if (blocker.length === 0) return;
  emit("addRequirement", plan.value, blocker, goalId);
}

function onRemoveRequirement(blocker: string, goalId: string): void {
  if (plan.value === null) return;
  emit("removeRequirement", plan.value, blocker, goalId);
}

function onSetParent(goalId: string): void {
  if (plan.value === null) return;
  const parentId = parentPickOf(goalId);
  if (parentId.length === 0) return;
  emit("setParent", plan.value, goalId, parentId);
}

function onUnsetParent(goalId: string): void {
  if (plan.value === null) return;
  emit("unsetParent", plan.value, goalId);
}

function onRemove(goalId: string): void {
  if (plan.value === null) return;
  emit("removeGoal", plan.value, goalId);
}

function setRequirementPick(goalId: string, value: string): void {
  requirementPick.set(goalId, value);
}

function setParentPick(goalId: string, value: string): void {
  parentPick.set(goalId, value);
}

defineExpose({
  paint,
  setPlan,
  getExperiments,
  setExperiments,
});
</script>

<template>
  <template v-if="layout !== null">
    <FocusBandSection
      v-for="bandView in pastBands"
      :key="bandKey(bandView.band)"
      :band-view="bandView"
      :heading="bandHeading(bandView.band, layout.currentCycles.length)"
      :record-of="recordOf"
      :draft-of="draftOf"
      :is-blocked="isBlocked"
      :requirement-rows="requirementRows"
      :requirement-candidates="requirementCandidates"
      :requirement-pick-of="requirementPickOf"
      :parent-link-of="parentLinkOf"
      :parent-summary-of="parentSummaryOf"
      :parent-candidates-of="parentCandidatesOf"
      :parent-pick-of="parentPickOf"
      :marker-text-of="markerTextOf"
      @expand="expandBand"
      @update:draft-title="setDraftTitle"
      @update:draft-description="setDraftDescription"
      @focus-title="focusedField = `${$event}:title`"
      @focus-description="focusedField = `${$event}:description`"
      @blur-title="
        focusedField = null;
        publishText($event);
      "
      @blur-description="
        focusedField = null;
        publishText($event);
      "
      @state-change="onStateChange"
      @update:requirement-pick="setRequirementPick"
      @add-requirement="onAddRequirement"
      @remove-requirement="onRemoveRequirement"
      @update:parent-pick="setParentPick"
      @set-parent="onSetParent"
      @unset-parent="onUnsetParent"
      @remove="onRemove"
    />

    <p class="do-anchor" id="do-now-anchor">Now</p>

    <FocusBandSection
      v-for="bandView in futureBands"
      :key="bandKey(bandView.band)"
      :band-view="bandView"
      :heading="bandHeading(bandView.band, layout.currentCycles.length)"
      :record-of="recordOf"
      :draft-of="draftOf"
      :is-blocked="isBlocked"
      :requirement-rows="requirementRows"
      :requirement-candidates="requirementCandidates"
      :requirement-pick-of="requirementPickOf"
      :parent-link-of="parentLinkOf"
      :parent-summary-of="parentSummaryOf"
      :parent-candidates-of="parentCandidatesOf"
      :parent-pick-of="parentPickOf"
      :marker-text-of="markerTextOf"
      @expand="expandBand"
      @update:draft-title="setDraftTitle"
      @update:draft-description="setDraftDescription"
      @focus-title="focusedField = `${$event}:title`"
      @focus-description="focusedField = `${$event}:description`"
      @blur-title="
        focusedField = null;
        publishText($event);
      "
      @blur-description="
        focusedField = null;
        publishText($event);
      "
      @state-change="onStateChange"
      @update:requirement-pick="setRequirementPick"
      @add-requirement="onAddRequirement"
      @remove-requirement="onRemoveRequirement"
      @update:parent-pick="setParentPick"
      @set-parent="onSetParent"
      @unset-parent="onUnsetParent"
      @remove="onRemove"
    />
  </template>
  <p v-else class="do-anchor" id="do-now-anchor" hidden>Now</p>
</template>
