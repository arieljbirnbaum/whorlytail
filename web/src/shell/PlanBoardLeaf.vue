<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from "vue";
import type { IntentBus } from "../intent/bus.ts";
import { type BoardPaintInput, PlanBoard } from "../scene/board.ts";

const props = defineProps<{
  bus: IntentBus;
  focusOpen: boolean;
  paint: BoardPaintInput | null;
}>();

const host = useTemplateRef<HTMLElement>("host");
let board: PlanBoard | null = null;
let mountToken = 0;

onMounted(() => {
  const element = host.value;
  if (element === null) return;
  const token = ++mountToken;
  const next = new PlanBoard(element, props.bus);
  board = next;
  void next.mount().then(() => {
    if (token !== mountToken || board !== next) {
      next.destroy();
      return;
    }
    next.setFocusOpen(props.focusOpen);
    if (props.paint !== null) next.paint(props.paint);
  });
});

watch(
  () => props.focusOpen,
  (open) => {
    board?.setFocusOpen(open);
  },
);

watch(
  () => props.paint,
  (input) => {
    if (input !== null) board?.paint(input);
  },
);

onBeforeUnmount(() => {
  mountToken += 1;
  board?.destroy();
  board = null;
});

defineExpose({
  ensureGoalVisible(goal: string): void {
    board?.ensureGoalVisible(goal);
  },
});
</script>

<template>
  <div
    ref="host"
    class="plan-board"
    id="plan-board"
    :data-mode="focusOpen ? 'chronometer' : 'calendar'"
  >
    <slot />
  </div>
</template>
