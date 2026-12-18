<script setup lang="ts">
import type { Editor, JSONContent } from "@tiptap/core";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useTemplateRef,
  watch,
} from "vue";
import type { GoalRecord } from "../domain/goals.ts";
import type { ViewActions } from "../ui/contract.ts";

const props = defineProps<{
  plan: string;
  goalId: string;
  goals: ReadonlyMap<string, GoalRecord>;
  actions: ViewActions | null;
}>();

const emit = defineEmits<{
  close: [];
}>();

const bodyHost = useTemplateRef<HTMLElement>("bodyHost");
const title = ref("");
let editor: Editor | null = null;
let editorReady: Promise<void> | null = null;
let suppress = false;
let description = "";
let boundGoalId: string | null = null;

const selected = computed((): GoalRecord | null => {
  const record = props.goals.get(props.goalId);
  if (record === undefined) return null;
  return record;
});

onMounted(() => {
  void syncFromRecord(true);
});

watch(
  () => props.goalId,
  () => {
    void syncFromRecord(true);
  },
);

watch(selected, (record) => {
  if (record === null) {
    destroyEditor();
    title.value = "";
    description = "";
    boundGoalId = null;
    emit("close");
    return;
  }
  if (boundGoalId === record.id) {
    if (title.value !== record.title) title.value = record.title;
    return;
  }
  void syncFromRecord(false);
});

onBeforeUnmount(() => {
  destroyEditor();
});

async function syncFromRecord(forceEditor: boolean): Promise<void> {
  const record = selected.value;
  if (record === null) return;
  boundGoalId = record.id;
  title.value = record.title;
  description = record.description;
  await nextTick();
  suppress = true;
  await ensureEditor();
  if (forceEditor || editor !== null) {
    editor?.commands.setContent(descriptionDocument(record.description), {
      emitUpdate: false,
    });
  }
  suppress = false;
}

function ensureEditor(): Promise<void> {
  if (editor !== null) return Promise.resolve();
  if (editorReady !== null) return editorReady;
  const host = bodyHost.value;
  if (host === null) return Promise.resolve();
  editorReady = (async () => {
    const [{ Editor: TipTapEditor }, { default: StarterKit }] =
      await Promise.all([
        import("@tiptap/core"),
        import("@tiptap/starter-kit"),
      ]);
    editor = new TipTapEditor({
      element: host,
      extensions: [StarterKit.configure({ heading: false, codeBlock: false })],
      content: descriptionDocument(description),
      onUpdate: () => {
        if (suppress) return;
        description = editor?.getText({ blockSeparator: "\n" }) ?? "";
        publish();
      },
      editorProps: {
        attributes: {
          class: "editor-dock-prose",
          "aria-label": "Goal description editor",
        },
      },
    });
  })();
  return editorReady;
}

function destroyEditor(): void {
  editor?.destroy();
  editor = null;
  editorReady = null;
  bodyHost.value?.replaceChildren();
}

function publish(): void {
  if (props.actions === null) return;
  const record = selected.value;
  if (record === null) return;
  const body = editor?.getText({ blockSeparator: "\n" }) ?? description;
  props.actions.editGoal(props.plan, props.goalId, title.value, body);
}

function onTitleBlur(): void {
  publish();
}

function onClose(): void {
  publish();
  emit("close");
}

function onBackdrop(event: MouseEvent): void {
  if (event.target !== event.currentTarget) return;
  onClose();
}

function descriptionDocument(text: string): JSONContent {
  const lines = text.length === 0 ? [""] : text.split("\n");
  return {
    type: "doc",
    content: lines.map((line) =>
      line.length === 0
        ? { type: "paragraph" }
        : { type: "paragraph", content: [{ type: "text", text: line }] },
    ),
  };
}
</script>

<template>
  <div
    class="focus-depth-backdrop"
    id="focus-depth-dialog"
    role="presentation"
    @click="onBackdrop"
  >
    <aside
      class="focus-depth-panel editor-dock"
      id="editor-dock"
      role="dialog"
      aria-modal="true"
      aria-label="Goal depth"
      @click.stop
    >
      <header class="focus-depth-header">
        <h2>Depth</h2>
        <button type="button" class="ghost" @click="onClose">Close</button>
      </header>
      <p v-if="selected === null" class="editor-dock-empty">Goal missing.</p>
      <template v-else>
        <label
          >Title
          <input
            class="editor-dock-title"
            aria-label="Depth title"
            v-model="title"
            @blur="onTitleBlur"
        /></label>
        <label
          >Description
          <div
            ref="bodyHost"
            class="editor-dock-body"
            aria-label="Depth description"
          ></div>
        </label>
      </template>
    </aside>
  </div>
</template>
