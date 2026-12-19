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
import { resolveInstantMs } from "../domain/datetime.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import {
  type GoalRecord,
  type GoalState,
  goalStates,
  isGoalState,
} from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import type { ViewActions } from "../ui/contract.ts";
import {
  addCivilDays,
  blockedByGoals,
  type CivilDate,
  type CivilTime,
  civilToday,
  downstreamBlocks,
  dueHumanLabel,
  dueParts,
  dueTimeLabel,
  goalDisplayTitle,
  linkQueryFromNotes,
  matchingGoals,
  mondayFirstCalendar,
  monthHeading,
  parentChain,
  parentOf,
  parseNaturalDue,
  sameCivilDate,
  shiftMonth,
  wallDue,
} from "../ui/goal-edit.ts";
import { cycleSpanLabel, goalStateLabel } from "../ui/labels.ts";
import type { GoalEditTarget } from "../ui/model.ts";

const DEFAULT_DUE_TIME: CivilTime = { hour: 9, minute: 0 };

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
  openGoal: [goal: string];
}>();

const bodyHost = useTemplateRef<HTMLElement>("bodyHost");
const titleInput = useTemplateRef<HTMLInputElement>("titleInput");
const editor = ref<Editor | null>(null);
const title = ref("");
const saved = ref(false);
const statusOpen = ref(false);
const parentOpen = ref(false);
const picker = ref<"blockedBy" | "blocks" | null>(null);
const dueOpen = ref(false);
const scheduleOpen = ref(false);
const linkOpen = ref(false);
const linkQuery = ref("");
const dueDraft = ref("");
const dueHour = ref(DEFAULT_DUE_TIME.hour);
const dueMinute = ref(DEFAULT_DUE_TIME.minute);
const calendarYear = ref(2026);
const calendarMonth = ref(12);
const nowMs = ref(Date.now());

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

const state = computed((): GoalState => {
  const current = record.value;
  return current === null ? "needsAction" : current.state;
});

const parentId = computed((): string | null => {
  const id = editingGoalId.value;
  if (id === null) return null;
  return parentOf(id, props.parents);
});

const crumbs = computed((): readonly string[] => {
  const id = editingGoalId.value;
  if (id === null) return [];
  return parentChain(id, props.parents);
});

const blockedBy = computed((): readonly string[] => {
  const id = editingGoalId.value;
  if (id === null) return [];
  return blockedByGoals(id, props.blocks);
});

const blocksGoals = computed(() => {
  const id = editingGoalId.value;
  if (id === null) return [];
  return downstreamBlocks(id, props.blocks, props.parents);
});

const scheduleCycle = computed((): string | null => {
  const id = editingGoalId.value;
  if (id === null) return null;
  const row = props.schedule.find((item) => item.goal === id);
  return row === undefined ? null : row.cycle;
});

const dueRow = computed((): DueRow | null => {
  const id = editingGoalId.value;
  if (id === null) return null;
  const row = props.dues.find((item) => item.goal === id);
  return row === undefined ? null : row;
});

const dueLabel = computed((): string => {
  const row = dueRow.value;
  if (row === null) return "Add due date";
  const ms = resolveInstantMs(row.due);
  if (ms === null) return "Add due date";
  return `Due ${dueHumanLabel(ms, props.timeZone)}`;
});

const dueTime = computed((): string => {
  const row = dueRow.value;
  if (row === null) return "";
  const ms = resolveInstantMs(row.due);
  if (ms === null) return "";
  return dueTimeLabel(ms, props.timeZone);
});

const scheduleLabel = computed((): string => {
  const cycle = scheduleCycle.value;
  if (cycle === null) return "On tray";
  for (const track of props.tracks) {
    for (const item of track.cycles) {
      if (item.cycle !== cycle) continue;
      return cycleSpanLabel({
        startMs: resolveInstantMs(item.interval.startTime),
        endMs: resolveInstantMs(item.interval.endTime),
        timeZone: props.timeZone,
      });
    }
  }
  return "Scheduled";
});

const otherGoals = computed((): readonly GoalRecord[] => {
  return matchingGoals(props.goals, "", editingGoalId.value);
});

const linkMatches = computed((): readonly GoalRecord[] => {
  return matchingGoals(props.goals, linkQuery.value, editingGoalId.value);
});

const cycleOptions = computed(
  (): readonly { id: string; label: string }[] => {
    const rows: { id: string; label: string }[] = [];
    for (const track of props.tracks) {
      for (const cycle of track.cycles) {
        rows.push({
          id: cycle.cycle,
          label: cycleSpanLabel({
            startMs: resolveInstantMs(cycle.interval.startTime),
            endMs: resolveInstantMs(cycle.interval.endTime),
            timeZone: props.timeZone,
          }),
        });
      }
    }
    return rows;
  },
);

const calendarCells = computed(() =>
  mondayFirstCalendar(calendarYear.value, calendarMonth.value),
);

const today = computed((): CivilDate | null =>
  civilToday(nowMs.value, props.timeZone),
);

const selectedDueDate = computed((): CivilDate | null => {
  const row = dueRow.value;
  if (row === null) return null;
  const parts = dueParts(row.due, props.timeZone);
  return parts === null ? null : parts.date;
});

watch(
  () => props.target,
  (target) => {
    const promoted =
      target.kind === "edit" && draftGoalId.value === target.goal;
    if (promoted) return;
    draftGoalId.value = null;
    saved.value = false;
    closePopovers();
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
        void focusTitle();
      });
      return;
    }
    const found = props.goals.get(target.goal);
    description = found === undefined ? "" : found.description;
    title.value = found === undefined ? "" : found.title;
    void ensureEditor().then(() => {
      editor.value?.commands.setContent(descriptionDocument(description), {
        emitUpdate: false,
      });
      suppress = false;
      void focusTitle();
    });
  },
  { immediate: true, flush: "post" },
);

watch(record, (next) => {
  if (next === null || props.target.kind === "create") return;
  if (suppress) return;
  if (title.value === next.title && description === next.description) return;
  suppress = true;
  if (title.value !== next.title) title.value = next.title;
  if (description !== next.description) {
    description = next.description;
    editor.value?.commands.setContent(descriptionDocument(next.description), {
      emitUpdate: false,
    });
  }
  suppress = false;
});

onMounted(() => {
  nowMs.value = Date.now();
  const day = civilToday(nowMs.value, props.timeZone);
  if (day !== null) {
    calendarYear.value = day.year;
    calendarMonth.value = day.month;
  }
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
        refreshLinkPicker();
        if (props.target.kind === "create" && draftGoalId.value === null) {
          return;
        }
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
    saved.value = true;
    emit("created", created);
    return;
  }
  props.actions.editGoal(props.plan, existing, nextTitle, body);
  saved.value = true;
}

function onTitleInput(): void {
  if (props.target.kind === "create" && draftGoalId.value === null) return;
  persistText();
}

function onTitleKey(event: KeyboardEvent): void {
  if (event.key !== "Enter") return;
  event.preventDefault();
  persistText();
  void nextTick().then(() => {
    focusNotes();
  });
}

function onClose(): void {
  persistText();
  emit("close");
}

function onBackdrop(event: MouseEvent): void {
  if (event.target !== event.currentTarget) return;
  onClose();
}

function onParentPick(parent: string): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  props.actions.setParent(props.plan, id, parent);
  parentOpen.value = false;
  saved.value = true;
}

function onUnsetParent(): void {
  if (props.actions === null) return;
  const id = editingGoalId.value;
  if (id === null) return;
  props.actions.unsetParent(props.plan, id);
  parentOpen.value = false;
  saved.value = true;
}

function onOpenCrumb(goal: string): void {
  persistText();
  emit("openGoal", goal);
}

function onAddBlockedBy(blocker: string): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  props.actions.addRequirement(props.plan, blocker, id);
  picker.value = null;
  saved.value = true;
}

function onAddBlocks(blocked: string): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  props.actions.addRequirement(props.plan, id, blocked);
  picker.value = null;
  saved.value = true;
}

function onRemoveBlockedBy(blocker: string): void {
  if (props.actions === null) return;
  const id = editingGoalId.value;
  if (id === null) return;
  props.actions.removeRequirement(props.plan, blocker, id);
  saved.value = true;
}

function onRemoveBlocks(blocked: string): void {
  if (props.actions === null) return;
  const id = editingGoalId.value;
  if (id === null) return;
  props.actions.removeRequirement(props.plan, id, blocked);
  saved.value = true;
}

function onPickState(next: GoalState): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  props.actions.setGoalState(props.plan, id, next);
  statusOpen.value = false;
  saved.value = true;
}

function onPickSchedule(cycle: string): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  if (cycle.length === 0) props.actions.unsetSchedule(props.plan, id);
  else props.actions.setSchedule(props.plan, id, cycle);
  scheduleOpen.value = false;
  saved.value = true;
}

function applyDue(date: CivilDate, time: CivilTime): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  props.actions.setDue(props.plan, id, wallDue(date, time, props.timeZone));
  dueHour.value = time.hour;
  dueMinute.value = time.minute;
  saved.value = true;
}

function onClearDue(): void {
  if (props.actions === null) return;
  const id = editingGoalId.value;
  if (id === null) return;
  props.actions.unsetDue(props.plan, id);
  dueOpen.value = false;
  saved.value = true;
}

function onPickCalendarDay(cell: CivilDate): void {
  applyDue(cell, { hour: dueHour.value, minute: dueMinute.value });
  calendarYear.value = cell.year;
  calendarMonth.value = cell.month;
}

function onDueDraft(): void {
  const parsed = parseNaturalDue(
    dueDraft.value,
    nowMs.value,
    props.timeZone,
    { hour: dueHour.value, minute: dueMinute.value },
  );
  if (parsed === null) return;
  if (parsed.kind === "clear") {
    onClearDue();
    return;
  }
  applyDue(
    { year: parsed.year, month: parsed.month, day: parsed.day },
    { hour: parsed.hour, minute: parsed.minute },
  );
  calendarYear.value = parsed.year;
  calendarMonth.value = parsed.month;
  dueDraft.value = "";
}

function onDueTimeChange(): void {
  const selected = selectedDueDate.value;
  if (selected === null) return;
  applyDue(selected, { hour: dueHour.value, minute: dueMinute.value });
}

function onQuickDue(days: number): void {
  const day = today.value;
  if (day === null) return;
  onPickCalendarDay(addCivilDays(day, days));
}

function onNextMonday(): void {
  const day = today.value;
  if (day === null) return;
  const parsed = parseNaturalDue("next mon", nowMs.value, props.timeZone, {
    hour: dueHour.value,
    minute: dueMinute.value,
  });
  if (parsed === null || parsed.kind !== "when") return;
  onPickCalendarDay({
    year: parsed.year,
    month: parsed.month,
    day: parsed.day,
  });
}

function onShiftCalendar(delta: number): void {
  const next = shiftMonth(calendarYear.value, calendarMonth.value, delta);
  calendarYear.value = next.year;
  calendarMonth.value = next.month;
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
  saved.value = true;
  emit("created", created);
  return created;
}

function goalLabel(id: string): string {
  return goalDisplayTitle(props.goals.get(id));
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

function closePopovers(): void {
  statusOpen.value = false;
  parentOpen.value = false;
  picker.value = null;
  dueOpen.value = false;
  scheduleOpen.value = false;
  linkOpen.value = false;
}

function toggleStatus(): void {
  const next = !statusOpen.value;
  closePopovers();
  statusOpen.value = next;
}

function toggleParent(): void {
  const next = !parentOpen.value;
  closePopovers();
  parentOpen.value = next;
}

function togglePicker(kind: "blockedBy" | "blocks"): void {
  const next = picker.value === kind ? null : kind;
  closePopovers();
  picker.value = next;
}

function toggleDue(): void {
  const next = !dueOpen.value;
  closePopovers();
  dueOpen.value = next;
  if (!next) return;
  nowMs.value = Date.now();
  const selected = selectedDueDate.value;
  if (selected !== null) {
    calendarYear.value = selected.year;
    calendarMonth.value = selected.month;
    const row = dueRow.value;
    if (row !== null) {
      const parts = dueParts(row.due, props.timeZone);
      if (parts !== null) {
        dueHour.value = parts.time.hour;
        dueMinute.value = parts.time.minute;
      }
    }
    return;
  }
  const day = civilToday(nowMs.value, props.timeZone);
  if (day === null) return;
  calendarYear.value = day.year;
  calendarMonth.value = day.month;
}

function toggleSchedule(): void {
  const next = !scheduleOpen.value;
  closePopovers();
  scheduleOpen.value = next;
}

function refreshLinkPicker(): void {
  const found = linkQueryFromNotes(description);
  if (found === null) {
    linkOpen.value = false;
    linkQuery.value = "";
    return;
  }
  linkOpen.value = true;
  linkQuery.value = found.query;
}

function onPickLink(goal: string, direction: "blockedBy" | "blocks"): void {
  if (direction === "blockedBy") onAddBlockedBy(goal);
  else onAddBlocks(goal);
  stripLinkQuery();
  linkOpen.value = false;
}

function stripLinkQuery(): void {
  const found = linkQueryFromNotes(description);
  if (found === null) return;
  const cut = description.length - found.query.length - 1;
  const next = description.slice(0, Math.max(0, cut)).trimEnd();
  description = next;
  suppress = true;
  editor.value?.commands.setContent(descriptionDocument(next), {
    emitUpdate: false,
  });
  suppress = false;
  persistText();
}

function onBackdropKey(event: KeyboardEvent): void {
  if (event.key !== "Escape") return;
  event.preventDefault();
  if (
    statusOpen.value ||
    parentOpen.value ||
    picker.value !== null ||
    dueOpen.value ||
    scheduleOpen.value ||
    linkOpen.value
  ) {
    closePopovers();
    return;
  }
  onClose();
}

async function focusTitle(): Promise<void> {
  await nextTick();
  titleInput.value?.focus();
}

function focusNotes(): void {
  const prose = bodyHost.value?.querySelector(".ProseMirror");
  if (!(prose instanceof HTMLElement)) return;
  prose.focus();
}

function padClock(value: number): string {
  return String(value).padStart(2, "0");
}

function pickState(value: string): void {
  if (!isGoalState(value)) return;
  onPickState(value);
}

function onDueHourInput(event: Event): void {
  const field = event.target;
  if (!(field instanceof HTMLInputElement)) return;
  const hour = Number(field.value);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return;
  dueHour.value = hour;
  onDueTimeChange();
}

function onDueMinuteInput(event: Event): void {
  const field = event.target;
  if (!(field instanceof HTMLInputElement)) return;
  const minute = Number(field.value);
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return;
  dueMinute.value = minute;
  onDueTimeChange();
}
</script>

<template>
  <div
    class="goal-edit-backdrop"
    id="goal-edit-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="goal-edit-title-input"
    @click="onBackdrop"
    @keydown="onBackdropKey"
  >
    <section class="goal-edit-panel goal-card">
      <header class="goal-card-top">
        <nav class="goal-card-crumbs" aria-label="Parent">
          <template v-for="crumb in crumbs" :key="crumb">
            <button
              type="button"
              class="goal-card-crumb"
              @click="onOpenCrumb(crumb)"
            >
              {{ goalLabel(crumb) }}
            </button>
            <span class="goal-card-crumb-sep" aria-hidden="true">›</span>
          </template>
          <button
            type="button"
            class="goal-card-crumb goal-card-crumb-set"
            aria-label="Parent goal"
            @click="toggleParent"
          >
            {{ parentId === null ? "Add parent" : "Change" }}
          </button>
        </nav>
        <div class="goal-card-top-actions">
          <p v-if="saved" class="goal-card-saved" data-saved="true">✓ Saved</p>
          <button
            type="button"
            class="ghost"
            id="goal-edit-close"
            @click="onClose"
          >
            Close
          </button>
        </div>
      </header>

      <div
        v-if="parentOpen"
        class="goal-card-popover"
        role="listbox"
        aria-label="Choose parent"
      >
        <button
          type="button"
          class="goal-card-option"
          role="option"
          @click="onUnsetParent"
        >
          No parent
        </button>
        <button
          v-for="goal in otherGoals"
          :key="goal.id"
          type="button"
          class="goal-card-option"
          role="option"
          @click="onParentPick(goal.id)"
        >
          {{ goalDisplayTitle(goal) }}
        </button>
      </div>

      <div class="goal-card-title-row">
        <button
          type="button"
          class="goal-status-icon"
          id="goal-edit-state"
          aria-label="Goal status"
          :data-state="state"
          :aria-expanded="statusOpen"
          @click="toggleStatus"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <circle
              v-if="state === 'needsAction'"
              cx="10"
              cy="10"
              r="7"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
            />
            <g v-else-if="state === 'inProgress'">
              <circle
                cx="10"
                cy="10"
                r="7"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
              />
              <path
                d="M10 3 A7 7 0 0 1 10 17 Z"
                fill="currentColor"
              />
            </g>
            <g v-else-if="state === 'completed'">
              <circle cx="10" cy="10" r="8" fill="#6f8f71" />
              <path
                d="M6 10.2 8.6 13 14 7.4"
                fill="none"
                stroke="#fffdf8"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </g>
            <g v-else>
              <circle
                cx="10"
                cy="10"
                r="7"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
              />
              <path
                d="M6 14 14 6"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
              />
            </g>
          </svg>
        </button>
        <input
          id="goal-edit-title-input"
          ref="titleInput"
          class="goal-card-title"
          name="title"
          aria-label="Goal title"
          placeholder="Untitled"
          v-model="title"
          @input="onTitleInput"
          @keydown="onTitleKey"
        />
      </div>

      <div
        v-if="statusOpen"
        class="goal-card-popover"
        role="listbox"
        aria-label="Goal status"
      >
        <button
          v-for="item in goalStates"
          :key="item"
          type="button"
          class="goal-card-option"
          role="option"
          :data-state="item"
          @click="pickState(item)"
        >
          {{ goalStateLabel(item) }}
        </button>
      </div>

      <div class="goal-edit-body-host">
        <div ref="bodyHost"></div>
        <p class="goal-card-notes-hint">
          Enter captures the title · Shift+Enter for a newline · Type @ or / to
          link
        </p>
      </div>

      <div
        v-if="linkOpen"
        class="goal-card-popover"
        role="listbox"
        aria-label="Link a goal"
      >
        <p class="goal-card-popover-label">Link a goal</p>
        <div
          v-for="goal in linkMatches"
          :key="goal.id"
          class="goal-card-link-row"
        >
          <span>{{ goalDisplayTitle(goal) }}</span>
          <button
            type="button"
            class="goal-card-link-act"
            @click="onPickLink(goal.id, 'blockedBy')"
          >
            Blocked by
          </button>
          <button
            type="button"
            class="goal-card-link-act"
            @click="onPickLink(goal.id, 'blocks')"
          >
            Blocks
          </button>
        </div>
      </div>

      <fieldset class="goal-card-flow">
        <legend class="visually-hidden">Dependencies</legend>
        <div class="goal-card-flow-side">
          <p class="goal-card-flow-label">Blocked by →</p>
          <ul>
            <li v-for="blocker in blockedBy" :key="blocker">
              <span>{{ goalLabel(blocker) }}</span>
              <button
                type="button"
                class="ghost"
                :aria-label="`Remove blocker ${goalLabel(blocker)}`"
                @click="onRemoveBlockedBy(blocker)"
              >
                ×
              </button>
            </li>
          </ul>
          <button
            type="button"
            class="goal-card-add"
            aria-label="Add blocker"
            @click="togglePicker('blockedBy')"
          >
            + Blocker
          </button>
        </div>
        <p class="goal-card-this">This goal</p>
        <div class="goal-card-flow-side">
          <p class="goal-card-flow-label">→ Blocks</p>
          <ul>
            <li v-for="row in blocksGoals" :key="row.goal">
              <span>
                {{ goalLabel(row.goal) }}
                <em v-if="row.viaParent">via parent</em>
              </span>
              <button
                v-if="!row.viaParent"
                type="button"
                class="ghost"
                :aria-label="`Remove blocked ${goalLabel(row.goal)}`"
                @click="onRemoveBlocks(row.goal)"
              >
                ×
              </button>
            </li>
          </ul>
          <button
            type="button"
            class="goal-card-add"
            aria-label="Add blocked goal"
            @click="togglePicker('blocks')"
          >
            + Blocks
          </button>
        </div>
      </fieldset>

      <div
        v-if="picker !== null"
        class="goal-card-popover"
        role="listbox"
        :aria-label="picker === 'blockedBy' ? 'Add blocker' : 'Add blocked goal'"
      >
        <button
          v-for="goal in otherGoals"
          :key="goal.id"
          type="button"
          class="goal-card-option"
          role="option"
          @click="
            picker === 'blockedBy'
              ? onAddBlockedBy(goal.id)
              : onAddBlocks(goal.id)
          "
        >
          {{ goalDisplayTitle(goal) }}
        </button>
      </div>

      <footer class="goal-card-footer">
        <button
          type="button"
          class="goal-card-chip"
          id="goal-edit-schedule"
          aria-label="Schedule cycle"
          @click="toggleSchedule"
        >
          Schedule {{ scheduleLabel }}
        </button>
        <button
          type="button"
          class="goal-card-chip goal-card-due"
          id="goal-edit-due"
          aria-label="Due"
          @click="toggleDue"
        >
          {{ dueLabel }}
          <span v-if="dueTime.length > 0">{{ dueTime }}</span>
        </button>
        <button
          type="button"
          id="goal-edit-delete"
          class="goal-card-delete"
          @click="onDelete"
        >
          Delete · Undoable
        </button>
      </footer>

      <div
        v-if="scheduleOpen"
        class="goal-card-popover"
        role="listbox"
        aria-label="Schedule cycle"
      >
        <button
          type="button"
          class="goal-card-option"
          role="option"
          @click="onPickSchedule('')"
        >
          On tray (unscheduled)
        </button>
        <button
          v-for="cycle in cycleOptions"
          :key="cycle.id"
          type="button"
          class="goal-card-option"
          role="option"
          @click="onPickSchedule(cycle.id)"
        >
          {{ cycle.label }}
        </button>
      </div>

      <div v-if="dueOpen" class="goal-due-popover">
        <header class="goal-due-head">
          <input
            class="goal-due-natural"
            aria-label="Natural date"
            placeholder="Fri 19 Dec"
            v-model="dueDraft"
            @keydown.enter.prevent="onDueDraft"
          />
          <span>Natural date</span>
        </header>
        <div class="goal-due-month">
          <button type="button" class="ghost" @click="onShiftCalendar(-1)">
            ‹
          </button>
          <p>{{ monthHeading(calendarYear, calendarMonth) }}</p>
          <button type="button" class="ghost" @click="onShiftCalendar(1)">
            ›
          </button>
        </div>
        <div class="goal-due-weekdays" aria-hidden="true">
          <span>Mo</span><span>Tu</span><span>We</span><span>Th</span
          ><span>Fr</span><span>Sa</span><span>Su</span>
        </div>
        <div class="goal-due-grid">
          <button
            v-for="cell in calendarCells"
            :key="`${String(cell.year)}-${String(cell.month)}-${String(cell.day)}`"
            type="button"
            class="goal-due-day"
            :class="{
              muted: !cell.inMonth,
              today: today !== null && sameCivilDate(cell, today),
              selected:
                selectedDueDate !== null && sameCivilDate(cell, selectedDueDate),
            }"
            @click="onPickCalendarDay(cell)"
          >
            {{ cell.day }}
          </button>
        </div>
        <div class="goal-due-time">
          <label
            >Time
            <input
              type="number"
              min="0"
              max="23"
              aria-label="Due hour"
              :value="padClock(dueHour)"
              @change="onDueHourInput"
          /></label>
          <label
            >Min
            <input
              type="number"
              min="0"
              max="59"
              aria-label="Due minute"
              :value="padClock(dueMinute)"
              @change="onDueMinuteInput"
          /></label>
        </div>
        <div class="goal-due-quick">
          <button type="button" class="goal-due-quick-act" @click="onQuickDue(0)">
            Today
          </button>
          <button type="button" class="goal-due-quick-act" @click="onQuickDue(1)">
            Tomorrow
          </button>
          <button
            type="button"
            class="goal-due-quick-act"
            @click="onNextMonday"
          >
            Next Mon
          </button>
          <button
            type="button"
            class="goal-due-quick-act"
            @click="onClearDue"
          >
            Clear
          </button>
        </div>
      </div>
    </section>
  </div>
</template>
