<script setup lang="ts">
import {
  bandOrders,
  type DoExperiments,
  detailBudgetScales,
  finishedParentPlacements,
  pastWindows,
} from "../domain/do.ts";

const experiments = defineModel<DoExperiments>({ required: true });

function onDetailBudget(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  if (!detailBudgetScales.includes(value as DoExperiments["detailBudget"]))
    return;
  experiments.value = {
    ...experiments.value,
    detailBudget: value as DoExperiments["detailBudget"],
  };
}

function onPastWindow(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  if (!pastWindows.includes(value as DoExperiments["pastWindow"])) return;
  experiments.value = {
    ...experiments.value,
    pastWindow: value as DoExperiments["pastWindow"],
  };
}

function onFinishedParent(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  if (
    !finishedParentPlacements.includes(
      value as DoExperiments["finishedParent"],
    )
  )
    return;
  experiments.value = {
    ...experiments.value,
    finishedParent: value as DoExperiments["finishedParent"],
  };
}

function onBandOrder(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  if (!bandOrders.includes(value as DoExperiments["bandOrder"])) return;
  experiments.value = {
    ...experiments.value,
    bandOrder: value as DoExperiments["bandOrder"],
  };
}
</script>

<template>
  <h3>Experiments</h3>
  <form class="experiments-form" aria-label="Do experiments" @submit.prevent>
    <label
      >Detail budget
      <select
        name="detailBudget"
        :value="experiments.detailBudget"
        @change="onDetailBudget"
      >
        <option v-for="value in detailBudgetScales" :key="value" :value="value">
          {{ value }}
        </option>
      </select>
    </label>
    <label
      >Past window
      <select
        name="pastWindow"
        :value="experiments.pastWindow"
        @change="onPastWindow"
      >
        <option v-for="value in pastWindows" :key="value" :value="value">
          {{ value }}
        </option>
      </select>
    </label>
    <label
      >Finished parent
      <select
        name="finishedParent"
        :value="experiments.finishedParent"
        @change="onFinishedParent"
      >
        <option
          v-for="value in finishedParentPlacements"
          :key="value"
          :value="value"
        >
          {{ value }}
        </option>
      </select>
    </label>
    <label
      >Band order
      <select
        name="bandOrder"
        :value="experiments.bandOrder"
        @change="onBandOrder"
      >
        <option v-for="value in bandOrders" :key="value" :value="value">
          {{ value }}
        </option>
      </select>
    </label>
  </form>
</template>