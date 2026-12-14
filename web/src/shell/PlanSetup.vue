<script setup lang="ts">
import { computed, ref } from "vue";
import type { PlanRecord } from "../domain/plans.ts";

const props = defineProps<{
  plans: readonly PlanRecord[];
}>();

const emit = defineEmits<{
  openPlan: [plan: string];
  createPlan: [name: string];
}>();

const createForm = ref<HTMLFormElement | null>(null);
const orderedPlans = computed(() => [...props.plans].sort(comparePlans));
const showEmpty = computed(() => orderedPlans.value.length === 0);

function onCreatePlan(event: Event): void {
  event.preventDefault();
  const form = createForm.value;
  if (form === null) return;
  const name = fieldValue(form, "name");
  form.reset();
  if (name.length > 0) emit("createPlan", name);
}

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
  <section class="plan-setup" aria-label="Choose a plan">
    <h2>Plans</h2>
    <p class="plan-setup-copy">
      Open a plan to enter the calendar scene, or create one to start.
    </p>
    <p v-show="showEmpty" class="empty">No plans yet.</p>
    <ul id="plan-list-setup" class="plan-list">
      <li v-for="plan in orderedPlans" :key="plan.plan">
        <button
          type="button"
          class="plan-button"
          @click="emit('openPlan', plan.plan)"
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
  </section>
</template>
