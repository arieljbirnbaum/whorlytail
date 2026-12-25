<script setup lang="ts">
import { ref } from "vue";
import { ICON_NAMES } from "../../src/design/icons.ts";
import {
  PLAN_ACCENTS,
  type PlanAccentId,
  THEMES,
} from "../../src/design/tokens.ts";
import WtButton from "../../src/design/ui/WtButton.vue";
import WtIcon from "../../src/design/ui/WtIcon.vue";
import WtModalShell from "../../src/design/ui/WtModalShell.vue";
import WtSparkBeacon from "../../src/design/ui/WtSparkBeacon.vue";
import WtStateGlyph from "../../src/design/ui/WtStateGlyph.vue";
import WtToast from "../../src/design/ui/WtToast.vue";
import "../../src/design/ui/surfaces.css";

const planIds: ReadonlyArray<PlanAccentId> = [
  "teal",
  "emerald",
  "cobalt",
  "plum",
  "berry",
  "amber",
  "terracotta",
  "slate",
];

const beaconOn = ref(true);
const modalOpen = ref(false);
const toast = ref("");
const glyph = ref<"todo" | "active" | "done" | "unfinished">("todo");

function cycleGlyph(): void {
  if (glyph.value === "todo") glyph.value = "active";
  else if (glyph.value === "active") glyph.value = "done";
  else if (glyph.value === "done") glyph.value = "unfinished";
  else glyph.value = "todo";
}

function planSolid(id: PlanAccentId): string {
  return `var(--wt-plan-${id}-solid)`;
}

function planBg(id: PlanAccentId): string {
  return `var(--wt-plan-${id}-bg)`;
}

function planFg(id: PlanAccentId): string {
  return `var(--wt-plan-${id}-fg)`;
}
</script>

<template>
  <div class="wt-prim">
    <h1>Primitives & Tokens</h1>
    <p>Semantic tokens, closed SVG icons, and shared HUD primitives.</p>

    <h2>Themes</h2>
    <div class="wt-theme-grid">
      <article
        v-for="theme in THEMES"
        :key="theme.id"
        class="wt-theme-card"
        :data-theme="theme.id"
      >
        <strong>{{ theme.label }}</strong>
        <span>{{ theme.id }}</span>
      </article>
    </div>

    <h2>Plan accents</h2>
    <div class="wt-icon-grid">
      <div
        v-for="id in planIds"
        :key="id"
        class="wt-icon-tile"
        :style="{ background: planBg(id), color: planFg(id) }"
      >
        <span
          class="wt-dot"
          :style="{ background: planSolid(id), width: '16px', height: '16px' }"
        />
        <strong>{{ PLAN_ACCENTS[id].label }}</strong>
      </div>
    </div>

    <h2>Closed SVG icons</h2>
    <div class="wt-icon-grid">
      <div v-for="name in ICON_NAMES" :key="name" class="wt-icon-tile">
        <WtIcon :name="name" :size-px="22" />
        <span>{{ name }}</span>
      </div>
    </div>

    <h2>Buttons</h2>
    <div class="wt-topbar-left">
      <WtButton kind="primary" :disabled="false" label="Continue">
        Continue
      </WtButton>
      <WtButton kind="ghost" :disabled="false" label="Cancel">Cancel</WtButton>
      <WtButton kind="danger" :disabled="false" label="Delete plan">
        Delete plan
      </WtButton>
      <button type="button" class="wt-pill">
        Plans
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
    </div>

    <h2>State glyphs</h2>
    <div class="wt-topbar-left">
      <WtStateGlyph :state="glyph" @toggle="cycleGlyph" />
    </div>

    <h2>Pattern A Beacon</h2>
    <WtSparkBeacon :active="beaconOn">
      <button type="button" class="wt-plus" @click="beaconOn = false">
        <WtIcon name="plus" :size-px="16" />
      </button>
    </WtSparkBeacon>

    <h2>Modal</h2>
    <WtButton
      kind="ghost"
      :disabled="false"
      label="Open goal"
      @click="modalOpen = true"
    >
      Open goal
    </WtButton>
    <WtModalShell
      v-if="modalOpen"
      title="Ship Alpha 1 RC"
      :removable="true"
      dialog-id="story-goal-modal"
      @close="modalOpen = false"
      @remove="
        modalOpen = false;
        toast = 'Deleted &quot;Ship Alpha 1 RC&quot;';
      "
    >
      <label class="wt-stack">
        Description
        <textarea class="wt-area">Lock the design language.</textarea>
      </label>
    </WtModalShell>

    <h2>Toasts</h2>
    <WtButton
      kind="ghost"
      :disabled="false"
      label="Show undo toast"
      @click="toast = 'Deleted &quot;Fix email link&quot;'"
    >
      Show undo toast
    </WtButton>
    <WtToast
      v-if="toast.length > 0"
      :message="toast"
      undo-label="Undo"
      :undoable="true"
      @undo="toast = ''"
      @dismiss="toast = ''"
    />
  </div>
</template>
