<script setup lang="ts">
import type { Editor, JSONContent } from "@tiptap/core";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  Teleport,
  useTemplateRef,
  watch,
} from "vue";
import { resolveInstantMs } from "../domain/datetime.ts";
import {
  blockedByGoals,
  type DependencyEdge,
} from "../domain/dependencies.ts";
import {
  type GoalRecord,
  type GoalState,
  goalStates,
  isGoalState,
} from "../domain/goals.ts";
import {
  downstreamBlocks,
  type ParentLink,
  parentChain,
  parentOf,
} from "../domain/parents.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import type { ViewActions } from "../ui/contract.ts";
import {
  addCivilDays,
  blockedByPickerExclude,
  blocksPickerExclude,
  type CivilDate,
  type CivilTime,
  civilToday,
  cycleRangeLabelFor,
  dueHumanLabel,
  dueParts,
  dueTimeLabel,
  goalDisplayTitle,
  linkQueryFromNotes,
  matchingGoals,
  mondayFirstCalendar,
  monthHeading,
  parentPickerExclude,
  parseNaturalDue,
  sameCivilDate,
  shiftMonth,
  wallDue,
} from "../ui/goal-edit.ts";
import {
  goalStateLabel,
  goalTitleIsUntitled,
  UNTITLED_GOAL,
} from "../ui/labels.ts";
import type { GoalEditTarget } from "../ui/model.ts";
import {
  focusFirst,
  rememberFocus,
  restoreFocus,
  trapTabKey,
} from "../ui/overlay-a11y.ts";

const DEFAULT_DUE_TIME: CivilTime = { hour: 9, minute: 0 };
const PERSIST_DELAY_MS = 400;

type CardPopover =
  | "status"
  | "parent"
  | "blockedBy"
  | "blocks"
  | "due"
  | "schedule"
  | "link";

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
const editor = shallowRef<Editor | null>(null);
const title = ref("");
const saved = ref(false);
const popover = ref<CardPopover | null>(null);
const popoverStyle = ref({ top: "4.6rem", left: "1.1rem", right: "1.1rem" });
const previousFocus = rememberFocus();
const cardPanel = useTemplateRef<HTMLElement>("cardPanel");
const linkQuery = ref("");
const dueDraft = ref("");
const dueError = ref("");
const dueHour = ref(DEFAULT_DUE_TIME.hour);
const dueMinute = ref(DEFAULT_DUE_TIME.minute);
const nowMs = ref(Date.now());
const initialDay = civilToday(nowMs.value, props.timeZone);
const calendarYear = ref(initialDay === null ? 2026 : initialDay.year);
const calendarMonth = ref(initialDay === null ? 1 : initialDay.month);

let editorReady: Promise<void> | null = null;
let suppress = false;
let description = "";
let persistTimer: number | null = null;
let loadGeneration = 0;
let discarded = false;
const draftGoalId = ref<string | null>(null);
const sessionGoalId = ref<string | null>(null);

const editingGoalId = computed((): string | null => {
  if (sessionGoalId.value !== null) return sessionGoalId.value;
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

const dueValue = computed((): string => {
  const row = dueRow.value;
  if (row === null) return "Add due date";
  const ms = resolveInstantMs(row.due);
  if (ms === null) return "Add due date";
  return dueHumanLabel(ms, props.timeZone, nowMs.value);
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
  return cycleRangeLabelFor(props.tracks, cycle, props.timeZone);
});

const parentCandidates = computed((): readonly GoalRecord[] => {
  return matchingGoals(
    props.goals,
    "",
    parentPickerExclude(editingGoalId.value, props.parents),
  );
});

const blockedByCandidates = computed((): readonly GoalRecord[] => {
  return matchingGoals(
    props.goals,
    "",
    blockedByPickerExclude(editingGoalId.value, props.blocks),
  );
});

const blocksCandidates = computed((): readonly GoalRecord[] => {
  return matchingGoals(
    props.goals,
    "",
    blocksPickerExclude(editingGoalId.value, props.blocks, props.parents),
  );
});

const pickerCandidates = computed((): readonly GoalRecord[] => {
  if (popover.value === "blockedBy") return blockedByCandidates.value;
  if (popover.value === "blocks") return blocksCandidates.value;
  return [];
});

const linkMatches = computed((): readonly GoalRecord[] => {
  const exclude = new Set<string>();
  const id = editingGoalId.value;
  if (id !== null) exclude.add(id);
  return matchingGoals(props.goals, linkQuery.value, exclude);
});

const cycleOptions = computed(
  (): readonly { id: string; label: string }[] => {
    const rows: { id: string; label: string }[] = [];
    for (const track of props.tracks) {
      for (const cycle of track.cycles) {
        rows.push({
          id: cycle.cycle,
          label: cycleRangeLabelFor(props.tracks, cycle.cycle, props.timeZone),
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
    if (promoted) {
      sessionGoalId.value = target.goal;
      return;
    }
    flushPersist();
    discarded = false;
    draftGoalId.value = null;
    saved.value = false;
    closePopovers();
    const generation = loadGeneration + 1;
    loadGeneration = generation;
    suppress = true;
    if (target.kind === "create") {
      sessionGoalId.value = null;
      description = "";
      title.value = "";
      destroyEditor();
      void ensureEditor().then(() => {
        if (generation !== loadGeneration) return;
        editor.value?.commands.setContent(descriptionDocument(""), {
          emitUpdate: false,
        });
        suppress = false;
        void focusTitle();
      });
      return;
    }
    sessionGoalId.value = target.goal;
    const found = props.goals.get(target.goal);
    description = found === undefined ? "" : found.description;
    title.value = found === undefined ? "" : found.title;
    void ensureEditor().then(() => {
      if (generation !== loadGeneration) return;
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
  if (persistTimer !== null) return;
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
  const panel = cardPanel.value;
  if (panel !== null) focusFirst(panel);
});

onBeforeUnmount(() => {
  flushPersist();
  destroyEditor();
  restoreFocus(previousFocus);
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
        if (editingGoalId.value === null) return;
        schedulePersist();
      },
      onBlur: () => {
        if (editingGoalId.value === null) return;
        flushPersist();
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
  if (discarded) return;
  if (props.actions === null) return;
  const nextTitle = title.value;
  const body = editor.value?.getText({ blockSeparator: "\n" }) ?? description;
  const existing = editingGoalId.value;
  if (existing === null) {
    if (nextTitle.trim().length === 0 && body.trim().length === 0) return;
    const created = props.actions.addGoal(props.plan, nextTitle, body);
    draftGoalId.value = created;
    sessionGoalId.value = created;
    saved.value = true;
    emit("created", created);
    return;
  }
  if (
    record.value !== null &&
    record.value.title === nextTitle &&
    record.value.description === body
  ) {
    saved.value = true;
    return;
  }
  props.actions.editGoal(props.plan, existing, nextTitle, body);
  saved.value = true;
}

function schedulePersist(): void {
  if (discarded) return;
  saved.value = false;
  if (persistTimer !== null) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    persistText();
  }, PERSIST_DELAY_MS);
}

function flushPersist(): void {
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (discarded) return;
  persistText();
}

function onTitleInput(): void {
  if (editingGoalId.value === null) return;
  schedulePersist();
}

function onTitleKey(event: KeyboardEvent): void {
  if (event.key !== "Enter") return;
  event.preventDefault();
  flushPersist();
  void nextTick().then(() => {
    focusNotes();
  });
}

function onTitleBlur(): void {
  if (editingGoalId.value === null) return;
  flushPersist();
}

function onClose(): void {
  flushPersist();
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
  popover.value = null;
  saved.value = true;
}

function onUnsetParent(): void {
  if (props.actions === null) return;
  const id = editingGoalId.value;
  if (id === null) return;
  props.actions.unsetParent(props.plan, id);
  popover.value = null;
  saved.value = true;
}

function onOpenCrumb(goal: string): void {
  flushPersist();
  emit("openGoal", goal);
}

function onAddBlockedBy(blocker: string): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  props.actions.addRequirement(props.plan, blocker, id);
  popover.value = null;
  saved.value = true;
}

function onAddBlocks(blocked: string): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  props.actions.addRequirement(props.plan, id, blocked);
  popover.value = null;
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
  popover.value = null;
  saved.value = true;
}

function onPickSchedule(cycle: string): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  if (cycle.length === 0) props.actions.unsetSchedule(props.plan, id);
  else props.actions.setSchedule(props.plan, id, cycle);
  popover.value = null;
  saved.value = true;
}

function applyDue(date: CivilDate, time: CivilTime): void {
  if (props.actions === null) return;
  const id = ensurePersistedGoal();
  if (id === null) return;
  props.actions.setDue(props.plan, id, wallDue(date, time, props.timeZone));
  dueHour.value = time.hour;
  dueMinute.value = time.minute;
  dueError.value = "";
  saved.value = true;
}

function onClearDue(): void {
  if (props.actions === null) return;
  const id = editingGoalId.value;
  if (id === null) return;
  props.actions.unsetDue(props.plan, id);
  popover.value = null;
  dueError.value = "";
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
  if (parsed === null) {
    dueError.value = "Could not read that date";
    return;
  }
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
  discarded = true;
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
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
  flushPersist();
  const existing = editingGoalId.value;
  if (existing !== null) return existing;
  const nextTitle = title.value;
  const body = editor.value?.getText({ blockSeparator: "\n" }) ?? description;
  const created = props.actions.addGoal(props.plan, nextTitle, body);
  draftGoalId.value = created;
  sessionGoalId.value = created;
  saved.value = true;
  emit("created", created);
  return created;
}

function goalLabel(id: string): string {
  return goalDisplayTitle(props.goals.get(id));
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

function closePopovers(): void {
  popover.value = null;
}

function placePopover(trigger: EventTarget | null): void {
  if (!(trigger instanceof HTMLElement)) return;
  const panel = cardPanel.value;
  if (panel === null) return;
  const panelRect = panel.getBoundingClientRect();
  const triggerRect = trigger.getBoundingClientRect();
  const top = Math.max(8, triggerRect.bottom - panelRect.top + 6);
  popoverStyle.value = {
    top: `${String(top)}px`,
    left: "1.1rem",
    right: "1.1rem",
  };
}

function togglePopover(kind: CardPopover, event: Event): void {
  const opening = popover.value !== kind;
  popover.value = opening ? kind : null;
  if (opening) placePopover(event.currentTarget);
}

function toggleDue(event: Event): void {
  const opening = popover.value !== "due";
  popover.value = opening ? "due" : null;
  if (opening) placePopover(event.currentTarget);
  if (!opening) return;
  dueError.value = "";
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

function notesBeforeCaret(): string {
  const current = editor.value;
  if (current === null) return description;
  return current.state.doc.textBetween(0, current.state.selection.from, "\n");
}

function refreshLinkPicker(): void {
  const found = linkQueryFromNotes(notesBeforeCaret());
  if (found === null) {
    if (popover.value === "link") popover.value = null;
    linkQuery.value = "";
    return;
  }
  popover.value = "link";
  linkQuery.value = found.query;
}

function onPickLink(goal: string, direction: "blockedBy" | "blocks"): void {
  if (direction === "blockedBy") onAddBlockedBy(goal);
  else onAddBlocks(goal);
  stripLinkQuery();
  popover.value = null;
}

function stripLinkQuery(): void {
  const current = editor.value;
  if (current === null) return;
  const before = notesBeforeCaret();
  const found = linkQueryFromNotes(before);
  if (found === null) return;
  const from = current.state.selection.from;
  const cut = found.query.length + 1;
  current
    .chain()
    .deleteRange({ from: Math.max(1, from - cut), to: from })
    .run();
  description = current.getText({ blockSeparator: "\n" });
  flushPersist();
}

function onBackdropKey(event: KeyboardEvent): void {
  const root = event.currentTarget;
  if (root instanceof HTMLElement) trapTabKey(event, root);
  if (event.key !== "Escape") return;
  event.preventDefault();
  if (popover.value !== null) {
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

function linkBlockedByDisabled(goal: string): boolean {
  return blockedByPickerExclude(editingGoalId.value, props.blocks).has(goal);
}

function linkBlocksDisabled(goal: string): boolean {
  return blocksPickerExclude(
    editingGoalId.value,
    props.blocks,
    props.parents,
  ).has(goal);
}
</script>

<template>
  <Teleport to="body">
  <div
    class="goal-edit-backdrop"
    id="goal-edit-modal"
    role="dialog"
    aria-modal="true"
    aria-label="Goal card"
    @click="onBackdrop"
    @keydown="onBackdropKey"
  >
    <section ref="cardPanel" class="goal-edit-panel goal-card">
      <header class="goal-card-top">
        <nav class="goal-card-crumbs" aria-label="Parent">
          <template v-for="crumb in crumbs" :key="crumb">
            <button
              type="button"
              class="goal-card-crumb"
              :class="{ 'goal-title-untitled': goalLabelUntitled(crumb) }"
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
            @click="togglePopover('parent', $event)"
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
        v-if="popover === 'parent'"
        class="goal-card-popover"
        role="listbox"
        aria-label="Choose parent"
        :style="popoverStyle"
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
          v-for="goal in parentCandidates"
          :key="goal.id"
          type="button"
          class="goal-card-option"
          role="option"
          :class="{ 'goal-title-untitled': goalTitleIsUntitled(goal.title) }"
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
          :aria-expanded="popover === 'status'"
          @click="togglePopover('status', $event)"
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
              <circle cx="10" cy="10" r="8" fill="currentColor" />
              <path
                class="goal-status-check"
                d="M6 10.2 8.6 13 14 7.4"
                fill="none"
                stroke="currentColor"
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
          :placeholder="UNTITLED_GOAL"
          v-model="title"
          @input="onTitleInput"
          @keydown="onTitleKey"
          @blur="onTitleBlur"
        />
      </div>
      <p class="goal-card-title-hint">Enter captures the title</p>

      <div
        v-if="popover === 'status'"
        class="goal-card-popover"
        role="listbox"
        aria-label="Goal status"
        :style="popoverStyle"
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
          Type @ or / to link a goal
        </p>
      </div>

      <section
        v-if="popover === 'link'"
        class="goal-card-popover"
        aria-label="Link a goal"
        :style="popoverStyle"
      >
        <p class="goal-card-popover-label">Link a goal</p>
        <div
          v-for="goal in linkMatches"
          :key="goal.id"
          class="goal-card-link-row"
        >
          <span
            :class="{ 'goal-title-untitled': goalTitleIsUntitled(goal.title) }"
            >{{ goalDisplayTitle(goal) }}</span
          >
          <button
            type="button"
            class="goal-card-link-act"
            :disabled="linkBlockedByDisabled(goal.id)"
            @click="onPickLink(goal.id, 'blockedBy')"
          >
            Blocked by
          </button>
          <button
            type="button"
            class="goal-card-link-act"
            :disabled="linkBlocksDisabled(goal.id)"
            @click="onPickLink(goal.id, 'blocks')"
          >
            Blocks
          </button>
        </div>
      </section>

      <fieldset class="goal-card-flow">
        <legend class="visually-hidden">Dependencies</legend>
        <div class="goal-card-flow-side">
          <p class="goal-card-flow-label">Blocked by →</p>
          <ul>
            <li v-for="blocker in blockedBy" :key="blocker">
              <span
                :class="{ 'goal-title-untitled': goalLabelUntitled(blocker) }"
                >{{ goalLabel(blocker) }}</span
              >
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
            @click="togglePopover('blockedBy', $event)"
          >
            + Blocker
          </button>
        </div>
        <p class="goal-card-this">This goal</p>
        <div class="goal-card-flow-side">
          <p class="goal-card-flow-label">→ Blocks</p>
          <ul>
            <li v-for="row in blocksGoals" :key="row.goal">
              <span
                :class="{
                  'goal-title-untitled': goalLabelUntitled(row.goal),
                }"
              >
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
            @click="togglePopover('blocks', $event)"
          >
            + Blocks
          </button>
        </div>
      </fieldset>

      <div
        v-if="popover === 'blockedBy' || popover === 'blocks'"
        class="goal-card-popover"
        role="listbox"
        :aria-label="popover === 'blockedBy' ? 'Add blocker' : 'Add blocked goal'"
        :style="popoverStyle"
      >
        <button
          v-for="goal in pickerCandidates"
          :key="goal.id"
          type="button"
          class="goal-card-option"
          role="option"
          :class="{ 'goal-title-untitled': goalTitleIsUntitled(goal.title) }"
          @click="
            popover === 'blockedBy'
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
          @click="togglePopover('schedule', $event)"
        >
          <span class="goal-card-chip-label">Schedule</span>
          <span class="goal-card-chip-value">{{ scheduleLabel }}</span>
        </button>
        <button
          type="button"
          class="goal-card-chip goal-card-due"
          id="goal-edit-due"
          aria-label="Due"
          @click="toggleDue($event)"
        >
          <span class="goal-card-chip-label">Due</span>
          <span class="goal-card-chip-value">{{ dueValue }}</span>
          <span v-if="dueTime.length > 0" class="goal-card-chip-value">{{
            dueTime
          }}</span>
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
        v-if="popover === 'schedule'"
        class="goal-card-popover goal-card-popover-foot"
        role="listbox"
        aria-label="Schedule cycle"
        :style="popoverStyle"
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

      <div v-if="popover === 'due'" class="goal-due-popover" :style="popoverStyle">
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
        <p v-if="dueError.length > 0" class="goal-due-error" role="alert">
          {{ dueError }}
        </p>
        <div class="goal-due-month">
          <button
            type="button"
            class="ghost"
            aria-label="Previous month"
            @click="onShiftCalendar(-1)"
          >
            ‹
          </button>
          <p>{{ monthHeading(calendarYear, calendarMonth) }}</p>
          <button
            type="button"
            class="ghost"
            aria-label="Next month"
            @click="onShiftCalendar(1)"
          >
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
  </Teleport>
</template>
