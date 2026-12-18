<script setup lang="ts">
import {
  bandOrders,
  type BandOrder,
  type DetailBudgetScale,
  detailBudgetScales,
  type DoExperiments,
  type FinishedParentPlacement,
  finishedParentPlacements,
  type PastWindow,
  pastWindows,
} from "../domain/do.ts";

const experiments = defineModel<DoExperiments>({ required: true });

function parseDetailBudget(value: string): DetailBudgetScale | null {
  for (const candidate of detailBudgetScales) {
    if (candidate === value) return candidate;
  }
  return null;
}

function parsePastWindow(value: string): PastWindow | null {
  for (const candidate of pastWindows) {
    if (candidate === value) return candidate;
  }
  return null;
}

function parseFinishedParent(value: string): FinishedParentPlacement | null {
  for (const candidate of finishedParentPlacements) {
    if (candidate === value) return candidate;
  }
  return null;
}

function parseBandOrder(value: string): BandOrder | null {
  for (const candidate of bandOrders) {
    if (candidate === value) return candidate;
  }
  return null;
}

function selectValue(event: Event): string {
  const target = event.target;
  if (!(target instanceof HTMLSelectElement)) return "";
  return target.value;
}

function onDetailBudget(event: Event): void {
  const next = parseDetailBudget(selectValue(event));
  if (next === null) return;
  experiments.value = { ...experiments.value, detailBudget: next };
}

function onPastWindow(event: Event): void {
  const next = parsePastWindow(selectValue(event));
  if (next === null) return;
  experiments.value = { ...experiments.value, pastWindow: next };
}

function onFinishedParent(event: Event): void {
  const next = parseFinishedParent(selectValue(event));
  if (next === null) return;
  experiments.value = { ...experiments.value, finishedParent: next };
}

function onBandOrder(event: Event): void {
  const next = parseBandOrder(selectValue(event));
  if (next === null) return;
  experiments.value = { ...experiments.value, bandOrder: next };
}
</script>

<template>
  <h3>Developer experiments</h3>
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
