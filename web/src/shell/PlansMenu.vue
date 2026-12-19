<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import type { PlanRecord } from "../domain/plans.ts";
import {
  focusFirst,
  rememberFocus,
  restoreFocus,
  trapTabKey,
} from "../ui/overlay-a11y.ts";

const props = defineProps<{
  plans: readonly PlanRecord[];
  openPlanId: string | null;
  menuOpen: boolean;
}>();

const emit = defineEmits<{
  openPlan: [plan: string];
  createPlan: [name: string];
  "update:menuOpen": [open: boolean];
}>();

const createForm = ref<HTMLFormElement | null>(null);
const root = ref<HTMLElement | null>(null);
const panel = ref<HTMLElement | null>(null);
let returnFocus: HTMLElement | null = null;

const orderedPlans = computed(() => [...props.plans].sort(comparePlans));
const showEmpty = computed(() => orderedPlans.value.length === 0);
const openPlan = computed(
  () => orderedPlans.value.find((plan) => plan.plan === props.openPlanId) ?? null,
);
const triggerLabel = computed(() => openPlan.value?.name ?? "Plans");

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

function toggleMenu(): void {
  emit("update:menuOpen", !props.menuOpen);
}

function onKey(event: KeyboardEvent): void {
  if (!props.menuOpen) return;
  const host = panel.value;
  if (host !== null) trapTabKey(event, host);
  if (event.key !== "Escape") return;
  event.stopPropagation();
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
  const host = root.value;
  if (!(target instanceof Node) || host === null) return;
  if (host.contains(target)) return;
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
</script>

<template>
  <div ref="root" class="plans-menu" id="plans-pane">
    <button
      type="button"
      class="ghost plans-trigger"
      id="plans-trigger"
      :aria-expanded="menuOpen ? 'true' : 'false'"
      aria-controls="plans-menu-panel"
      @click="toggleMenu"
    >
      <span class="plans-trigger-name">{{ triggerLabel }}</span>
      <span class="plans-chevron" aria-hidden="true">▾</span>
    </button>
    <div
      id="plans-menu-panel"
      ref="panel"
      class="plans-menu-panel"
      :hidden="!menuOpen"
      role="dialog"
      aria-modal="true"
      aria-label="Plans"
      @keydown="onKey"
    >
      <h2>Plans</h2>
      <p v-show="showEmpty" class="empty">No plans yet.</p>
      <ul id="plan-list" class="plan-list">
        <li v-for="plan in orderedPlans" :key="plan.plan">
          <button
            type="button"
            class="plan-button"
            :aria-current="plan.plan === openPlanId ? 'true' : undefined"
            @click="onOpenPlan(plan.plan)"
          >
            <span class="plan-name">{{ plan.name }}</span>
            <span class="plan-zone">{{ plan.effectiveTimeZone }}</span>
          </button>
        </li>
      </ul>
      <form
        id="create-plan-form"
        ref="createForm"
        aria-label="Create plan"
        @submit="onCreatePlan"
      >
        <label>Name <input name="name" required /></label>
        <button type="submit" class="primary-act">Create plan</button>
      </form>
    </div>
  </div>
</template>
