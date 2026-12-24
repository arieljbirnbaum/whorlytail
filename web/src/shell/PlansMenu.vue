<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { planAccentSolidVar } from "../design/plan-accent.ts";
import type { PlanRecord } from "../domain/plans.ts";
import type { PlanVisibility } from "../persist/plan-visibility.ts";
import {
  consumeEscape,
  focusFirst,
  rememberFocus,
  restoreFocus,
  trapTabKey,
} from "../ui/overlay-a11y.ts";

const props = defineProps<{
  plans: readonly PlanRecord[];
  openPlanId: string | null;
  menuOpen: boolean;
  visibilityOf: (plan: string) => PlanVisibility;
  tracksAvailable: boolean;
}>();

const emit = defineEmits<{
  openPlan: [plan: string];
  createPlan: [name: string];
  setVisibility: [plan: string, visibility: PlanVisibility];
  openTracks: [];
  "update:menuOpen": [open: boolean];
}>();

const createForm = ref<HTMLFormElement | null>(null);
const panel = ref<HTMLElement | null>(null);
let returnFocus: HTMLElement | null = null;

const orderedPlans = computed(() => [...props.plans].sort(comparePlans));
const showEmpty = computed(() => orderedPlans.value.length === 0);

function onCreatePlan(event: Event): void {
  event.preventDefault();
  const form = createForm.value;
  if (form === null) return;
  const name = fieldValue(form, "name");
  form.reset();
  if (name.length === 0) return;
  emit("createPlan", name);
  emit("update:menuOpen", false);
}

function onOpenPlan(plan: string): void {
  emit("openPlan", plan);
  emit("update:menuOpen", false);
}

function onKey(event: KeyboardEvent): void {
  if (!props.menuOpen) return;
  const host = panel.value;
  if (host !== null) trapTabKey(event, host);
  if (!consumeEscape(event)) return;
  emit("update:menuOpen", false);
}

watch(
  () => props.menuOpen,
  async (open) => {
    if (open) {
      returnFocus = rememberFocus();
      await nextTick();
      const host = panel.value;
      if (host !== null) focusFirst(host);
      return;
    }
    restoreFocus(returnFocus);
    returnFocus = null;
  },
);

function onPointer(event: PointerEvent): void {
  if (!props.menuOpen) return;
  const target = event.target;
  if (!(target instanceof Node)) return;
  const host = panel.value;
  const trigger = document.getElementById("plans-trigger");
  if (host?.contains(target)) return;
  if (trigger?.contains(target)) return;
  emit("update:menuOpen", false);
}

onMounted(() => {
  window.addEventListener("keydown", onKey);
  window.addEventListener("pointerdown", onPointer);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKey);
  window.removeEventListener("pointerdown", onPointer);
});

function fieldValue(form: HTMLFormElement, name: string): string {
  const element = form.elements.namedItem(name);
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
  )
    return element.value;
  return "";
}

function comparePlans(left: PlanRecord, right: PlanRecord): number {
  if (left.createdAt < right.createdAt) return -1;
  if (left.createdAt > right.createdAt) return 1;
  if (left.plan < right.plan) return -1;
  if (left.plan > right.plan) return 1;
  return 0;
}

function visPressed(
  plan: string,
  visibility: PlanVisibility,
): "true" | "false" {
  return props.visibilityOf(plan) === visibility ? "true" : "false";
}
</script>

<template>
  <div
    v-if="menuOpen"
    id="plans-menu-panel"
    ref="panel"
    class="wt-menu wt-plans-menu"
    role="dialog"
    aria-label="Plans"
  >
    <p v-show="showEmpty" class="empty">No plans yet.</p>
    <div
      v-for="plan in orderedPlans"
      :key="plan.plan"
      class="wt-plan-row"
    >
      <button
        type="button"
        class="wt-plan-open"
        :aria-current="plan.plan === openPlanId ? 'true' : undefined"
        @click="onOpenPlan(plan.plan)"
      >
        <span
          class="wt-plan-swatch"
          :style="{ background: planAccentSolidVar(plan.plan) }"
        />
        <span class="plan-name">{{ plan.name }}</span>
      </button>
      <span class="wt-vis">
        <button
          type="button"
          :aria-pressed="visPressed(plan.plan, 'show')"
          @click="emit('setVisibility', plan.plan, 'show')"
        >
          Show
        </button>
        <button
          type="button"
          :aria-pressed="visPressed(plan.plan, 'dim')"
          @click="emit('setVisibility', plan.plan, 'dim')"
        >
          Dim
        </button>
        <button
          type="button"
          :aria-pressed="visPressed(plan.plan, 'hide')"
          @click="emit('setVisibility', plan.plan, 'hide')"
        >
          Hide
        </button>
      </span>
    </div>
    <button
      v-if="tracksAvailable"
      type="button"
      class="wt-menu-row"
      id="show-tracks"
      @click="emit('openTracks')"
    >
      Tracks
    </button>
    <form
      id="create-plan-form"
      ref="createForm"
      aria-label="Create plan"
      @submit="onCreatePlan"
    >
      <label>Name <input name="name" required /></label>
      <button type="submit" class="wt-btn" data-kind="primary">Create plan</button>
    </form>
  </div>
</template>
