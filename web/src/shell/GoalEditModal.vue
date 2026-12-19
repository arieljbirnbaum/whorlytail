<script setup lang="ts">
import type { Editor, JSONContent } from "@tiptap/core";
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  useTemplateRef,
  watch,
} from "vue";
import type { WireDateTime } from "../domain/datetime.ts";
import { resolveInstantMs } from "../domain/datetime.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import {
  type GoalRecord,
  type GoalState,
  goalStates,
} from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import type { ViewActions } from "../ui/contract.ts";
import {
  cyclePlaceLabel,
  goalStateLabel,
  goalTitleIsUntitled,
  goalTitleLabel,
} from "../ui/labels.ts";
import type { GoalEditTarget } from "../ui/model.ts";

const props = defineProps<{
  target: GoalEditTarget;
  plan: string;
  timeZone: string;
  goals: ReadonlyMap<string, GoalRecord>;
  blocks: readonly DependencyEdge[];
  parents: readonly ParentLink[];
  tracks: readonly WireTrackRow[];
  schedule: readonly SchedulePlacement[];
  dues: readonly DueRow[];
  actions: ViewActions | null;
}>();

const emit = defineEmits<{
  close: [];
  created: [goal: string];
}>();

const bodyHost = useTemplateRef<HTMLElement>("bodyHost");
const editor = ref<Editor | null>(null);
const title = ref("");
let editorReady: Promise<void> | null = null;
let suppress = false;
let description = "";
const draftGoalId = ref<string | null>(null);

const editingGoalId = computed((): string | null => {
  if (props.target.kind === "edit") return props.target.goal;
  return draftGoalId.value;
});

const record = computed((): GoalRecord | null => {
  const id = editingGoalId.value;
  if (id === null) return null;
  const found = props.goals.get(id);
  return found === undefined ? null : found;
});

const parentId = computed((): string | null => {
  const id = editingGoalId.value;
  if (id === null) return null;
  const link = props.parents.find((row) => row.child === id);
  return link === undefined ? null : link.parent;
});

const blockedBy = computed((): readonly string[] => {
  const id = editingGoalId.value;
  if (id === null) return [];
  return props.blocks
    .filter((edge) => edge.blocked === id)
    .map((edge) => edge.blocker);
});

const blocksGoals = computed((): readonly string[] => {
  const id = editingGoalId.value;
  if (id === null) return [];
  return props.blocks
    .filter((edge) => edge.blocker === id)
    .map((edge) => edge.blocked);
});

const scheduleCycle = computed((): string | null => {
  const id = editingGoalId.value;
  if (id === null) return null;
  const row = props.schedule.find((item) => item.goal === id);
  return row === undefined ? null : row.cycle;
});

const dueLocal = computed((): string => {
  const id = editingGoalId.value;
  if (id === null) return "";
  const row = props.dues.find((item) => item.goal === id);
  if (row === undefined) return "";
  const ms = resolveInstantMs(row.due);
  if (ms === null) return "";
  return toDatetimeLocalValue(ms, props.timeZone);
});

const otherGoals = computed((): readonly GoalRecord[] => {
  const id = editingGoalId.value;
  const rows: GoalRecord[] = [];
  for (const goal of props.goals.values()) {
    if (id !== null && goal.id === id) continue;
    rows.push(goal);
  }
  rows.sort((left, right) => left.title.localeCompare(right.title));
  return rows;
});

const cycleOptions = computed((): readonly { id: string; label: string }[] => {
  const rows: { id: string; label: string }[] = [];
  for (const track of props.tracks) {
    for (const cycle of track.cycles) {
      rows.push({
        id: cycle.cycle,
        label: cyclePlaceLabel({
          tracks: props.tracks,
          cycle: cycle.cycle,
          timeZone: props.timeZone,
        }),
      });
    }
  }
  return rows;
});

watch(
  () => props.target,
  (target) => {
    draftGoalId.value = null;
    suppress = true;
    if (target.kind === "create") {
      description = "";
      title.value = "";
      destroyEditor();
      void ensureEditor().then(() => {
        editor.value?.commands.setContent(descriptionDocument(""), {
          emitUpdate: false,
        });
        suppress = false;
      });
      return;
    }
    const found = props.goals.get(target.goal);
    description = found === undefined ? "" : found.description;
    title.value = found === undefined ? "" : found.title;
    void ensureEditor().then(() => {
      editor.value?.commands.setContent(
        descriptionDocument(description),
        { emitUpdate: false },
      );
      suppress = false;
    });
  },
  { immediate: true, flush: "post" },
);

watch(
  record,
  (next) => {
    if (next === null || props.target.kind === "create") return;
    if (suppress) return;
    suppress = true;
    if (title.value !== next.title) title.value = next.title;
    if (description !== next.description) {
      description = next.description;
      editor.value?.commands.setContent(descriptionDocument(next.description), {
        emitUpdate: false,
      });
    }
    suppress = false;
  },
);

onMounted(() => {
  void ensureEditor();
});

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
        // Create mode: draft stays local until Close (or structure CRUD).
        if (props.target.kind === "create") return;
        persistText();
      },
      editorProps: {
        attributes: {
          class: "goal-edit-prose",
          "aria-label": "Goal description",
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

function persistText(): void {
  if (props.actions === null) return;
  const nextTitle = title.value;
  const body = editor.value?.getText({ blockSeparator: "\n" }) ?? description;
  const existing = editingGoalId.value;
  if (existing === null) {
    if (nextTitle.trim().length === 0 && body.trim().length === 0) return;
    const created = props.actions.addGoal(props.plan, nextTitle, body);
    draftGoalId.value = created;
    emit("created", created);
    return;
  }
  props.actions.editGoal(props.plan, existing, nextTitle, body);
}

function onTitleBlur(): void {
  // Create mode: one addGoal on Close with title+description together.
  if (props.target.kind === "create") return;
  persistText();
}

function onClose(): void {
  persistText();
  emit("close");
}

function onParentChange(event: Event): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  const select = event.target;
  if (!(select instanceof HTMLSelectElement)) return;
  if (select.value.length === 0) {
    props.actions.unsetParent(props.plan, id);
    return;
  }
  props.actions.setParent(props.plan, id, select.value);
}

function onAddBlockedBy(event: Event): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  const select = event.target;
  if (!(select instanceof HTMLSelectElement)) return;
  if (select.value.length === 0) return;
  props.actions.addRequirement(props.plan, select.value, id);
  select.value = "";
}

function onAddBlocks(event: Event): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  const select = event.target;
  if (!(select instanceof HTMLSelectElement)) return;
  if (select.value.length === 0) return;
  props.actions.addRequirement(props.plan, id, select.value);
  select.value = "";
}

function onRemoveBlockedBy(blocker: string): void {
  if (props.actions === null) return;
  const id = editingGoalId.value;
  if (id === null) return;
  props.actions.removeRequirement(props.plan, blocker, id);
}

function onRemoveBlocks(blocked: string): void {
  if (props.actions === null) return;
  const id = editingGoalId.value;
  if (id === null) return;
  props.actions.removeRequirement(props.plan, id, blocked);
}

function onStateChange(event: Event): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  const select = event.target;
  if (!(select instanceof HTMLSelectElement)) return;
  if (!isGoalState(select.value)) return;
  props.actions.setGoalState(props.plan, id, select.value);
}

function onScheduleChange(event: Event): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  const select = event.target;
  if (!(select instanceof HTMLSelectElement)) return;
  if (select.value.length === 0) {
    props.actions.unsetSchedule(props.plan, id);
    return;
  }
  props.actions.setSchedule(props.plan, id, select.value);
}

function onDueChange(event: Event): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  const field = event.target;
  if (!(field instanceof HTMLInputElement)) return;
  if (field.value.length === 0) {
    props.actions.unsetDue(props.plan, id);
    return;
  }
  const due = wallDueFromLocal(field.value, props.timeZone);
  if (due === null) return;
  props.actions.setDue(props.plan, id, due);
}

function onDelete(): void {
  if (props.actions === null) return;
  const id = editingGoalId.value;
  if (id === null) {
    emit("close");
    return;
  }
  props.actions.removeGoal(props.plan, id);
  emit("close");
}

function ensurePersistedGoal(): string | null {
  if (props.actions === null) return null;
  const existing = editingGoalId.value;
  if (existing !== null) return existing;
  const nextTitle = title.value;
  const body = editor.value?.getText({ blockSeparator: "\n" }) ?? description;
  const created = props.actions.addGoal(props.plan, nextTitle, body);
  draftGoalId.value = created;
  emit("created", created);
  return created;
}

function goalLabel(id: string): string {
  const found = props.goals.get(id);
  if (found === undefined) return goalTitleLabel("");
  return goalTitleLabel(found.title);
}

function goalLabelUntitled(id: string): boolean {
  const found = props.goals.get(id);
  if (found === undefined) return true;
  return goalTitleIsUntitled(found.title);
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

function isGoalState(value: string): value is GoalState {
  for (const state of goalStates) {
    if (state === value) return true;
  }
  return false;
}

function wallDueFromLocal(
  localValue: string,
  timeZone: string,
): WireDateTime | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localValue)) return null;
  return {
    wall: {
      local: `${localValue}:00`,
      timeZone,
    },
  };
}

function toDatetimeLocalValue(ms: number, timeZone: string): string {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const parts = formatter.formatToParts(new Date(ms));
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    const hour = parts.find((part) => part.type === "hour")?.value;
    const minute = parts.find((part) => part.type === "minute")?.value;
    if (
      year === undefined ||
      month === undefined ||
      day === undefined ||
      hour === undefined ||
      minute === undefined
    )
      return "";
    return `${year}-${month}-${day}T${hour}:${minute}`;
  } catch {
    return "";
  }
}
</script>

<template>
  <div
    class="goal-edit-backdrop"
    id="goal-edit-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="goal-edit-title"
  >
    <section class="goal-edit-panel">
      <header class="goal-edit-header">
        <h2 id="goal-edit-title">
          {{ target.kind === "create" ? "New goal" : "Edit goal" }}
        </h2>
        <button type="button" class="ghost" id="goal-edit-close" @click="onClose">
          Close
        </button>
      </header>

      <div class="goal-edit-body">
        <label
          >Title
          <input
            id="goal-edit-title-input"
            name="title"
            aria-label="Goal title"
            v-model="title"
            @blur="onTitleBlur"
        /></label>

        <fieldset class="goal-edit-description">
          <legend>Description</legend>
          <div ref="bodyHost" class="goal-edit-body-host"></div>
        </fieldset>

        <label
          >Parent
          <select
            id="goal-edit-parent"
            aria-label="Parent goal"
            :value="parentId ?? ''"
            @change="onParentChange"
          >
            <option value="">No parent</option>
            <option
              v-for="goal in otherGoals"
              :key="goal.id"
              :value="goal.id"
              :class="{
                'goal-title-untitled': goalTitleIsUntitled(goal.title),
              }"
            >
              <span
                :class="{
                  'goal-title-untitled': goalTitleIsUntitled(goal.title),
                }"
                >{{ goalTitleLabel(goal.title) }}</span
              >
            </option>
          </select>
        </label>

        <fieldset class="goal-edit-edge-list">
          <legend>Blocked by</legend>
          <ul>
            <li v-for="blocker in blockedBy" :key="blocker">
              <span
                :class="{ 'goal-title-untitled': goalLabelUntitled(blocker) }"
                >{{ goalLabel(blocker) }}</span
              >
              <button
                type="button"
                class="ghost"
                @click="onRemoveBlockedBy(blocker)"
              >
                Remove
              </button>
            </li>
          </ul>
          <label
            >Add blocker
            <select aria-label="Add blocker" value="" @change="onAddBlockedBy">
              <option value="">Choose…</option>
              <option
                v-for="goal in otherGoals"
                :key="goal.id"
                :value="goal.id"
                :class="{
                  'goal-title-untitled': goalTitleIsUntitled(goal.title),
                }"
              >
                <span
                  :class="{
                    'goal-title-untitled': goalTitleIsUntitled(goal.title),
                  }"
                  >{{ goalTitleLabel(goal.title) }}</span
                >
              </option>
            </select>
          </label>
        </fieldset>

        <fieldset class="goal-edit-edge-list">
          <legend>Blocks</legend>
          <ul>
            <li v-for="blocked in blocksGoals" :key="blocked">
              <span
                :class="{ 'goal-title-untitled': goalLabelUntitled(blocked) }"
                >{{ goalLabel(blocked) }}</span
              >
              <button
                type="button"
                class="ghost"
                @click="onRemoveBlocks(blocked)"
              >
                Remove
              </button>
            </li>
          </ul>
          <label
            >Add blocked goal
            <select
              aria-label="Add blocked goal"
              value=""
              @change="onAddBlocks"
            >
              <option value="">Choose…</option>
              <option
                v-for="goal in otherGoals"
                :key="goal.id"
                :value="goal.id"
                :class="{
                  'goal-title-untitled': goalTitleIsUntitled(goal.title),
                }"
              >
                <span
                  :class="{
                    'goal-title-untitled': goalTitleIsUntitled(goal.title),
                  }"
                  >{{ goalTitleLabel(goal.title) }}</span
                >
              </option>
            </select>
          </label>
        </fieldset>

        <label
          >Schedule
          <select
            id="goal-edit-schedule"
            aria-label="Schedule cycle"
            :value="scheduleCycle ?? ''"
            @change="onScheduleChange"
          >
            <option value="">On tray (unscheduled)</option>
            <option
              v-for="cycle in cycleOptions"
              :key="cycle.id"
              :value="cycle.id"
            >
              {{ cycle.label }}
            </option>
          </select>
        </label>

        <label
          >Due
          <input
            id="goal-edit-due"
            type="datetime-local"
            aria-label="Due"
            :value="dueLocal"
            @change="onDueChange"
        /></label>

        <label
          >Status
          <select
            id="goal-edit-state"
            aria-label="Goal status"
            :value="record?.state ?? 'needsAction'"
            @change="onStateChange"
          >
            <option
              v-for="state in goalStates"
              :key="state"
              :value="state"
            >
              {{ goalStateLabel(state) }}
            </option>
          </select>
        </label>

        <button
          type="button"
          id="goal-edit-delete"
          class="danger-act"
          @click="onDelete"
        >
          Delete goal
        </button>
      </div>
    </section>
  </div>
</template>
