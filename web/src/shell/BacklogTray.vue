<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useTemplateRef,
  watch,
} from "vue";
import { consumeEscape } from "../design/ui/overlay-a11y.ts";
import type { GoalState as GlyphState } from "../design/ui/state.ts";
import WtIcon from "../design/ui/WtIcon.vue";
import WtSparkBeacon from "../design/ui/WtSparkBeacon.vue";
import WtStateGlyph from "../design/ui/WtStateGlyph.vue";
import { resolveInstantMs } from "../domain/datetime.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import { isFinished } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import { layoutTrayGraph } from "../scene/tray-layout.ts";
import { goalTitleLabel } from "../ui/labels.ts";
import { bindPopover } from "../ui/popover.ts";

export type TrayAddMode = "sequence" | "subgoal" | "standalone";

type TrayGoalView = {
  readonly id: string;
  readonly title: string;
  readonly state: GlyphState;
  readonly domainState: GoalState;
  readonly matched: boolean;
  readonly indent: number;
};

type TrayArc = {
  readonly id: string;
  readonly d: string;
};

const props = defineProps<{
  goals: ReadonlyMap<string, GoalRecord>;
  parents: readonly ParentLink[];
  blocks: readonly DependencyEdge[];
  schedule: readonly SchedulePlacement[];
  dues: readonly DueRow[];
  searchQuery: string;
  searchMatches: readonly string[];
  searchOpen: boolean;
  nowMs: number;
  mobile: boolean;
  open: boolean;
  beaconPlus: boolean;
  selectedGoal: string | null;
}>();

const emit = defineEmits<{
  openSearch: [];
  closeSearch: [];
  "update:searchQuery": [value: string];
  addGoal: [mode: TrayAddMode];
  openGoal: [goal: string];
  toggleState: [goal: string, state: GoalState];
  dropGoal: [goal: string, clientX: number, clientY: number];
}>();

const searchInput = useTemplateRef<HTMLInputElement>("searchInput");
const body = useTemplateRef<HTMLElement>("body");
const plusWrap = useTemplateRef<HTMLElement>("plusWrap");
const plusMenu = useTemplateRef<HTMLElement>("plusMenu");
const plusButton = useTemplateRef<HTMLButtonElement>("plusButton");
const plusOpen = ref(false);
const arcs = ref<readonly TrayArc[]>([]);
let resizeObserver: ResizeObserver | null = null;
let stopPlusPopover: (() => void) | null = null;
let arcFrame = 0;
let suppressGoalClick = false;
let drag: {
  readonly goal: string;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  moved: boolean;
} | null = null;

const scheduled = computed(() => new Set(props.schedule.map((row) => row.goal)));
const matchSet = computed(() => new Set(props.searchMatches));
const dueByGoal = computed(() => {
  const map = new Map<string, number>();
  for (const row of props.dues) {
    const ms = resolveInstantMs(row.due);
    if (ms === null) continue;
    map.set(row.goal, ms);
  }
  return map;
});

const trayGoals = computed((): readonly TrayGoalView[] => {
  const layout = layoutTrayGraph({
    goals: props.goals,
    parents: props.parents,
    blocks: props.blocks,
    schedule: props.schedule,
  });
  const views: TrayGoalView[] = [];
  for (const component of layout.components) {
    const nodes = [...component.nodes].sort((left, right) => {
      if (left.row !== right.row) return left.row - right.row;
      return left.level - right.level;
    });
    for (const node of nodes) {
      const record = props.goals.get(node.goal);
      if (record === undefined) continue;
      if (scheduled.value.has(record.id)) continue;
      views.push({
        id: record.id,
        title: goalTitleLabel(record.title),
        state: glyphState(record),
        domainState: record.state,
        matched: matchSet.value.has(record.id),
        indent: node.level,
      });
    }
  }
  return views;
});

function glyphState(record: GoalRecord): GlyphState {
  if (record.state === "completed") return "done";
  if (record.state === "cancelled") return "dropped";
  const due = dueByGoal.value.get(record.id);
  if (
    due !== undefined &&
    due < props.nowMs &&
    !isFinished(record.state)
  ) {
    return "unfinished";
  }
  if (record.state === "inProgress") return "active";
  return "todo";
}

function nextDomainState(state: GoalState): GoalState {
  if (state === "needsAction") return "inProgress";
  if (state === "inProgress") return "completed";
  if (state === "completed") return "needsAction";
  return "needsAction";
}

function onSearchInput(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  emit("update:searchQuery", target.value);
}

function onSearchKey(event: KeyboardEvent): void {
  if (!consumeEscape(event)) return;
  emit("closeSearch");
}

function onSearchBlur(): void {
  if (props.searchQuery.trim().length === 0) emit("closeSearch");
}

function togglePlus(): void {
  plusOpen.value = !plusOpen.value;
}

function onGoalPointerDown(goal: string, event: PointerEvent): void {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  const target = event.target;
  if (target instanceof Element && target.closest(".wt-glyph") !== null) return;
  suppressGoalClick = false;
  drag = {
    goal,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    moved: false,
  };
}

function onWindowPointerMove(event: PointerEvent): void {
  const session = drag;
  if (session === null || session.pointerId !== event.pointerId) return;
  const dx = event.clientX - session.startX;
  const dy = event.clientY - session.startY;
  if (dx * dx + dy * dy >= 25) session.moved = true;
}

function onWindowPointerUp(event: PointerEvent): void {
  const session = drag;
  if (session === null || session.pointerId !== event.pointerId) return;
  drag = null;
  if (!session.moved) return;
  suppressGoalClick = true;
  emit("dropGoal", session.goal, event.clientX, event.clientY);
}

function onWindowPointerCancel(event: PointerEvent): void {
  const session = drag;
  if (session === null || session.pointerId !== event.pointerId) return;
  drag = null;
  suppressGoalClick = session.moved;
}

function onGoalOpen(goal: string): void {
  if (suppressGoalClick) {
    suppressGoalClick = false;
    return;
  }
  emit("openGoal", goal);
}

function chooseAdd(mode: TrayAddMode): void {
  plusOpen.value = false;
  emit("addGoal", mode);
}

function scheduleRefreshArcs(): void {
  if (arcFrame !== 0) return;
  arcFrame = requestAnimationFrame(() => {
    arcFrame = 0;
    refreshArcs();
  });
}

function refreshArcs(): void {
  const host = body.value;
  if (host === null) {
    arcs.value = [];
    return;
  }
  const box = host.getBoundingClientRect();
  const next: TrayArc[] = [];
  for (const edge of props.blocks) {
    const from = host.querySelector(`[data-goal="${cssEscape(edge.blocker)}"]`);
    const to = host.querySelector(`[data-goal="${cssEscape(edge.blocked)}"]`);
    if (!(from instanceof HTMLElement) || !(to instanceof HTMLElement)) continue;
    const a = from.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    const x1 = a.right - box.left + host.scrollLeft - 8;
    const y1 = a.top + a.height / 2 - box.top + host.scrollTop;
    const x2 = b.right - box.left + host.scrollLeft - 8;
    const y2 = b.top + b.height / 2 - box.top + host.scrollTop;
    const mid = Math.max(x1, x2) + 18;
    next.push({
      id: `${edge.blocker}:${edge.blocked}`,
      d: `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`,
    });
  }
  arcs.value = next;
}

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replaceAll('"', '\\"');
}

function focusSearch(): void {
  searchInput.value?.focus();
}

function scrollGoalIntoView(goal: string): void {
  const host = body.value;
  if (host === null) return;
  const node = host.querySelector(`[data-goal="${cssEscape(goal)}"]`);
  if (!(node instanceof HTMLElement)) return;
  node.scrollIntoView({ block: "nearest" });
}

watch(
  () => [trayGoals.value, props.blocks, props.open],
  async () => {
    await nextTick();
    refreshArcs();
  },
);

watch(
  () => props.searchOpen,
  async (open) => {
    if (!open) return;
    await nextTick();
    focusSearch();
  },
);

onMounted(() => {
  window.addEventListener("pointermove", onWindowPointerMove);
  window.addEventListener("pointerup", onWindowPointerUp);
  window.addEventListener("pointercancel", onWindowPointerCancel);
  stopPlusPopover = bindPopover({
    open: () => plusOpen.value,
    panel: () => plusMenu.value,
    trigger: () => plusButton.value ?? plusWrap.value,
    close: () => {
      plusOpen.value = false;
    },
  });
  const host = body.value;
  if (host === null) return;
  resizeObserver = new ResizeObserver(() => {
    refreshArcs();
  });
  resizeObserver.observe(host);
  host.addEventListener("scroll", scheduleRefreshArcs, { passive: true });
  refreshArcs();
});

onBeforeUnmount(() => {
  window.removeEventListener("pointermove", onWindowPointerMove);
  window.removeEventListener("pointerup", onWindowPointerUp);
  window.removeEventListener("pointercancel", onWindowPointerCancel);
  stopPlusPopover?.();
  stopPlusPopover = null;
  const host = body.value;
  host?.removeEventListener("scroll", scheduleRefreshArcs);
  if (arcFrame !== 0) {
    cancelAnimationFrame(arcFrame);
    arcFrame = 0;
  }
  resizeObserver?.disconnect();
  resizeObserver = null;
});

defineExpose({
  focusSearch,
  scrollGoalIntoView,
});
</script>

<template>
  <aside
    class="wt-tray"
    id="backlog-tray"
    :data-open="open ? 'true' : 'false'"
    :data-mobile="mobile ? 'true' : 'false'"
  >
    <header class="wt-tray-head">
      <h2>Backlog</h2>
      <button
        v-if="!searchOpen"
        type="button"
        class="wt-search-toggle"
        id="tray-search-toggle"
        aria-label="Search goals"
        @click="emit('openSearch')"
      >
        <WtIcon name="search" :size-px="14" />
      </button>
      <label v-else class="wt-search" id="tray-search">
        <WtIcon name="search" :size-px="14" />
        <span class="wt-sr">Search goals</span>
        <input
          id="tray-search-input"
          ref="searchInput"
          :value="searchQuery"
          type="search"
          placeholder="Search"
          aria-label="Find goals"
          @input="onSearchInput"
          @keydown="onSearchKey"
          @blur="onSearchBlur"
        />
      </label>
      <div ref="plusWrap" class="wt-plus-wrap">
        <WtSparkBeacon :active="beaconPlus">
          <button
            ref="plusButton"
            type="button"
            class="wt-plus"
            id="add-goal-fab"
            aria-label="Add goal"
            aria-haspopup="menu"
            :aria-expanded="plusOpen ? 'true' : 'false'"
            @click="togglePlus"
          >
            <WtIcon name="plus" :size-px="16" />
          </button>
        </WtSparkBeacon>
        <div
          v-if="plusOpen"
          ref="plusMenu"
          class="wt-popover"
          role="menu"
        >
          <button
            type="button"
            role="menuitem"
            :disabled="selectedGoal === null"
            @click="chooseAdd('sequence')"
          >
            Add next in sequence
          </button>
          <button
            type="button"
            role="menuitem"
            :disabled="selectedGoal === null"
            @click="chooseAdd('subgoal')"
          >
            Add subgoal
          </button>
          <button type="button" role="menuitem" @click="chooseAdd('standalone')">
            Add standalone goal
          </button>
        </div>
      </div>
    </header>
    <div ref="body" class="wt-tray-body">
      <p v-if="trayGoals.length === 0" class="wt-empty">
        <strong>No goals yet</strong>
        Goals here can be dragged onto any cycle.
      </p>
      <article
        v-for="goal in trayGoals"
        :key="goal.id"
        class="wt-goal"
        :data-goal="goal.id"
        :data-matched="goal.matched ? 'true' : 'false'"
        :style="{ marginLeft: `${goal.indent * 12}px` }"
        @pointerdown="onGoalPointerDown(goal.id, $event)"
      >
        <div class="wt-goal-row">
          <WtStateGlyph
            :state="goal.state"
            @toggle="emit('toggleState', goal.id, nextDomainState(goal.domainState))"
          />
          <button
            type="button"
            class="wt-goal-open"
            @click="onGoalOpen(goal.id)"
          >
            {{ goal.title }}
          </button>
        </div>
      </article>
      <svg v-if="arcs.length > 0" class="wt-blocks" aria-hidden="true">
        <path
          v-for="arc in arcs"
          :key="arc.id"
          :d="arc.d"
          fill="none"
          stroke="currentColor"
          stroke-dasharray="3 5"
          stroke-width="1.6"
        />
      </svg>
    </div>
  </aside>
</template>
