<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from "vue";
import type { ThemeId } from "../design/tokens.ts";
import type { IntentBus } from "../intent/bus.ts";
import {
  type BoardHudState,
  type BoardPaintInput,
  PlanBoard,
} from "../scene/board.ts";
import type { TrackColumnLayout } from "../scene/projection.ts";

export type BoardColumnRect = {
  readonly track: string;
  readonly x: number;
  readonly width: number;
  readonly visible: boolean;
  readonly rhythmMs: number;
};

const props = defineProps<{
  bus: IntentBus;
  focusOpen: boolean;
  overlayOpen: boolean;
  paint: BoardPaintInput | null;
  theme: ThemeId;
}>();

const emit = defineEmits<{
  columns: [columns: readonly BoardColumnRect[]];
  hud: [hud: BoardHudState];
}>();

const host = useTemplateRef<HTMLElement>("host");
let board: PlanBoard | null = null;
let mountToken = 0;

function publishColumns(columns: readonly TrackColumnLayout[]): void {
  emit(
    "columns",
    columns.map((column) => ({
      track: column.track,
      x: column.x,
      width: column.width,
      visible: column.visible,
      rhythmMs: column.scale.rhythmMs,
    })),
  );
}

function publishHud(hud: BoardHudState): void {
  emit("hud", hud);
}

onMounted(() => {
  const element = host.value;
  if (element === null) return;
  const token = ++mountToken;
  const next = new PlanBoard(element, props.bus);
  board = next;
  next.setColumnListener(publishColumns);
  next.setHudListener(publishHud);
  void next.mount().then(() => {
    if (token !== mountToken || board !== next) {
      next.destroy();
      return;
    }
    next.setFocusOpen(props.focusOpen);
    next.setOverlayOpen(props.overlayOpen);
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
  () => props.overlayOpen,
  (open) => {
    board?.setOverlayOpen(open);
  },
);

watch(
  () => props.paint,
  (input) => {
    if (input !== null) board?.paint(input);
  },
);

watch(
  () => props.theme,
  () => {
    board?.repaint();
  },
);

onBeforeUnmount(() => {
  mountToken += 1;
  board?.setColumnListener(null);
  board?.setHudListener(null);
  board?.destroy();
  board = null;
});

defineExpose({
  ensureGoalVisible(goal: string): void {
    board?.ensureGoalVisible(goal);
  },
  dropGoalFromClient(goal: string, clientX: number, clientY: number): void {
    board?.dropGoalFromClient(goal, clientX, clientY);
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
