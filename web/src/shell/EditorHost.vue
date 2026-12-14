<script setup lang="ts">
import type { Editor, JSONContent } from "@tiptap/core";
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from "vue";
import type { GoalRecord } from "../domain/goals.ts";
import type { ViewActions } from "../ui/contract.ts";

const props = defineProps<{
  plan: string | null;
  goalId: string | null;
  goals: ReadonlyMap<string, GoalRecord>;
  actions: ViewActions | null;
}>();

const titleInput = useTemplateRef<HTMLInputElement>("titleInput");
const bodyHost = useTemplateRef<HTMLElement>("bodyHost");
const editor = ref<Editor | null>(null);
let editorReady: Promise<void> | null = null;
let suppress = false;
let description = "";

const selected = computed((): GoalRecord | null => {
  if (props.goalId === null) return null;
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
      return;
    }
    description = record.description;
    suppress = true;
    if (titleInput.value !== null) titleInput.value.value = record.title;
    void ensureEditor().then(() => {
      editor.value?.commands.setContent(
        descriptionDocument(record.description),
        { emitUpdate: false },
      );
      suppress = false;
    });
  },
  { flush: "post" },
);

onBeforeUnmount(() => {
  destroyEditor();
});

function ensureEditor(): Promise<void> {
  if (editor.value !== null) return Promise.resolve();
  if (editorReady !== null) return editorReady;
  const host = bodyHost.value;
  if (host === null) return Promise.resolve();
  editorReady = (async () => {
    const [{ Editor: TipTapEditor }, { default: StarterKit }] =
      await Promise.all([
        import("@tiptap/core"),
        import("@tiptap/starter-kit"),
      ]);
    editor.value = new TipTapEditor({
      element: host,
      extensions: [StarterKit.configure({ heading: false, codeBlock: false })],
      content: "",
      onUpdate: () => {
        if (suppress) return;
        description = editor.value?.getText({ blockSeparator: "\n" }) ?? "";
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
  editor.value?.destroy();
  editor.value = null;
  editorReady = null;
  bodyHost.value?.replaceChildren();
}

function publish(): void {
  if (props.actions === null || props.plan === null || props.goalId === null)
    return;
  const title = titleInput.value?.value ?? "";
  const body = editor.value?.getText({ blockSeparator: "\n" }) ?? description;
  props.actions.editGoal(props.plan, props.goalId, title, body);
}

function onTitleBlur(): void {
  publish();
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
  <aside class="editor-dock" id="editor-dock" aria-label="Goal depth">
    <p v-if="selected === null" class="editor-dock-empty">
      Depth editor host (TipTap). Select a goal when Focus bands land.
    </p>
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
</template>
