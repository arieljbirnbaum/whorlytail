<script setup lang="ts">
import {
  planAccentOverride,
  planAccentSolidVar,
} from "../design/plan-accent.ts";
import type { PlanAccentId } from "../design/tokens.ts";
import type { PlanRecord } from "../domain/plans.ts";

defineProps<{
  plans: readonly PlanRecord[];
  openPlanId: string | null;
  open: boolean;
  planAccents: ReadonlyMap<string, PlanAccentId>;
}>();

const emit = defineEmits<{
  openPlan: [plan: string];
}>();
</script>

<template>
  <aside
    class="wt-plans-drawer"
    id="plans-drawer"
    :data-open="open ? 'true' : 'false'"
  >
    <header class="wt-plans-drawer-head">
      <h2>Plans</h2>
    </header>
    <div class="wt-plans-drawer-body">
      <button
        v-for="plan in plans"
        :key="plan.plan"
        type="button"
        class="wt-plans-drawer-row"
        :data-open="plan.plan === openPlanId ? 'true' : 'false'"
        @click="emit('openPlan', plan.plan)"
      >
        <span
          class="wt-dot"
          :style="{
            background: planAccentSolidVar(
              plan.plan,
              planAccentOverride(plan.plan, planAccents),
            ),
          }"
        />
        {{ plan.name }}
      </button>
    </div>
  </aside>
</template>
