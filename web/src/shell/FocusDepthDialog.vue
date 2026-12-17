<script setup lang="ts">
import type { Editor, JSONContent } from "@tiptap/core";
import { computed, onBeforeUnmount, useTemplateRef, watch } from "vue";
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

const titleInput = useTemplateRef<HTMLInputElement>("titleInput");
const bodyHost = useTemplateRef<HTMLElement>("bodyHost");
let editor: Editor | null = null;
let editorReady: Promise<void> | null = null;
let suppress = false;
let description = "";

const selected = computed((): GoalRecord | null => {
  const record = props.goals.get(props.goalId);
  if (record === undefined) return null;
  return record;
});

watch(
  selected,
  (record) => {
    if (record === null) {
      destroyEditor();
      description = "";
      emit("close");
      return;
    }
    description = record.description;
    suppress = true;
    if (titleInput.value !== null) titleInput.value.value = record.title;
    void ensureEditor().then(() => {
      editor?.commands.setContent(descriptionDocument(record.description), {
        emitUpdate: false,
      });
      suppress = false;
    });
  },
  { flush: "post", immediate: true },
);

watch(
  () => props.goalId,
  () => {
    const record = props.goals.get(props.goalId);
    if (record === undefined) return;
    description = record.description;
    suppress = true;
    if (titleInput.value !== null) titleInput.value.value = record.title;
    void ensureEditor().then(() => {
      editor?.commands.setContent(descriptionDocument(record.description), {
        emitUpdate: false,
      });
      suppress = false;
    });
  },
);

onBeforeUnmount(() => {
  destroyEditor();
});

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
      content: "",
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
  const title = titleInput.value?.value ?? record.title;
  const body = editor?.getText({ blockSeparator: "\n" }) ?? description;
  props.actions.editGoal(props.plan, props.goalId, title, body);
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
            ref="titleInput"
            class="editor-dock-title"
            aria-label="Depth title"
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
