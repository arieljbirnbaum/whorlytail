<script setup lang="ts">
import { ref, watch } from "vue";
import WtIcon from "../ui/WtIcon.vue";
import WtModalShell from "../ui/WtModalShell.vue";

const props = defineProps<{
  title: string;
  trackLabel: string;
  start: string;
  end: string;
  duration: string;
}>();

const emit = defineEmits<{
  close: [];
  remove: [];
  review: [];
}>();

const title = ref(props.title);
const start = ref(props.start);
const end = ref(props.end);
const duration = ref(props.duration);
const pulsed = ref<"start" | "end" | "duration" | "">("");

watch(
  () => props.title,
  (next) => {
    title.value = next;
  },
);
watch(
  () => props.start,
  (next) => {
    start.value = next;
  },
);
watch(
  () => props.end,
  (next) => {
    end.value = next;
  },
);
watch(
  () => props.duration,
  (next) => {
    duration.value = next;
  },
);

function propagate(field: "start" | "end" | "duration"): void {
  pulsed.value = field === "start" ? "end" : field === "end" ? "duration" : "end";
}
</script>

<template>
  <WtModalShell
    :title="title"
    :removable="true"
    dialog-id="cycle-editor"
    @close="emit('close')"
    @remove="emit('remove')"
  >
    <template #header>
      <strong>{{ title }}</strong>
      <button
        type="button"
        class="wt-review-link"
        @click="emit('review')"
      >
        Review cycle
      </button>
    </template>
    <label class="wt-stack">
      Title
      <input v-model="title" class="wt-field" />
    </label>
    <label class="wt-stack">
      Track
      <button type="button" class="wt-field wt-select">
        {{ trackLabel }}
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
    </label>
    <div class="wt-chip-grid">
      <label class="wt-stack">
        Start
        <input
          v-model="start"
          class="wt-field"
          :class="{ 'wt-propagate': pulsed === 'start' }"
          @change="propagate('start')"
        />
      </label>
      <label class="wt-stack">
        End
        <input
          v-model="end"
          class="wt-field"
          :class="{ 'wt-propagate': pulsed === 'end' }"
          @change="propagate('end')"
        />
      </label>
      <label class="wt-stack">
        Duration
        <input
          v-model="duration"
          class="wt-field"
          :class="{ 'wt-propagate': pulsed === 'duration' }"
          @change="propagate('duration')"
        />
      </label>
    </div>
    <button type="button" class="wt-review-link">+ Add goal to cycle</button>
  </WtModalShell>
</template>
