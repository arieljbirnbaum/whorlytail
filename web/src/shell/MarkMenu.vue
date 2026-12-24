<script setup lang="ts">
import {
  nextTick,
  onBeforeUnmount,
  onMounted,
  useTemplateRef,
  watch,
} from "vue";
import { THEMES, type ThemeId } from "../design/tokens.ts";
import WtIcon from "../design/ui/WtIcon.vue";
import {
  bindPopover,
  focusPopover,
  type PopoverFocus,
  rememberPopoverFocus,
  restorePopoverFocus,
} from "../ui/popover.ts";

const props = defineProps<{
  open: boolean;
  who: string | null;
  theme: ThemeId;
  trigger: HTMLElement | null;
}>();

const emit = defineEmits<{
  close: [];
  openSettings: [];
  chooseTheme: [theme: ThemeId];
  signOut: [];
}>();

const panel = useTemplateRef<HTMLElement>("panel");
const focusState: PopoverFocus = { current: null };
let stopPopover: (() => void) | null = null;

watch(
  () => props.open,
  async (open) => {
    if (open) {
      rememberPopoverFocus(focusState);
      await nextTick();
      await focusPopover(panel.value);
      return;
    }
    restorePopoverFocus(focusState);
  },
);

onMounted(() => {
  stopPopover = bindPopover({
    open: () => props.open,
    panel: () => panel.value,
    trigger: () => props.trigger,
    close: () => emit("close"),
  });
});

onBeforeUnmount(() => {
  stopPopover?.();
  stopPopover = null;
});
</script>

<template>
  <div
    v-if="open"
    id="mark-menu"
    ref="panel"
    class="wt-menu"
    role="dialog"
    aria-label="App menu"
  >
    <p v-if="who !== null" id="who" class="wt-account">{{ who }}</p>
    <button
      type="button"
      class="wt-menu-row"
      id="show-settings"
      @click="emit('openSettings')"
    >
      Settings
      <WtIcon name="settings" :size-px="14" />
    </button>
    <div class="wt-menu-row">
      Theme
      <span class="wt-theme-dots">
        <button
          v-for="entry in THEMES"
          :key="entry.id"
          type="button"
          :aria-label="entry.label"
          :aria-pressed="theme === entry.id ? 'true' : 'false'"
          :data-theme="entry.id"
          :data-theme-pick="entry.id"
          @click="emit('chooseTheme', entry.id)"
        />
      </span>
    </div>
    <button
      type="button"
      class="wt-menu-row wt-signout"
      id="logout"
      @click="emit('signOut')"
    >
      Sign out
    </button>
  </div>
</template>
