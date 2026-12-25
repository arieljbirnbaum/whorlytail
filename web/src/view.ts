import { createApp, shallowRef } from "vue";
import { IntentBus } from "./intent/bus.ts";
import App from "./ui/App.vue";
import type { View, ViewActions } from "./ui/contract.ts";
import { intentBusKey, uiModelKey, viewActionsKey } from "./ui/keys.ts";
import { createUiModel } from "./ui/model.ts";
import { wrapViewActionsForUndo } from "./ui/undo-actions.ts";

export type { SignUpInput, View, ViewActions } from "./ui/contract.ts";

export function createView(document: Document): View {
  const model = createUiModel();
  const bus = new IntentBus();
  const actionsRef = shallowRef<ViewActions | null>(null);

  bus.subscribe({
    kind: "toggleFocus",
    listener: () => {
      model.toggleFocus();
    },
  });
  bus.subscribe({
    kind: "setFocus",
    listener: (intent) => {
      model.setFocusOpen(intent.open);
    },
  });
  bus.subscribe({
    kind: "selectGoal",
    listener: (intent) => {
      model.selectedGoal.value = intent.goal;
    },
  });
  bus.subscribe({
    kind: "openGoalEdit",
    listener: (intent) => {
      if (model.focusOpen.value) return;
      model.openGoalEdit(intent.goal);
    },
  });
  bus.subscribe({
    kind: "closeGoalEdit",
    listener: () => {
      model.closeGoalEdit();
    },
  });
  bus.subscribe({
    kind: "openCycleReview",
    listener: (intent) => {
      model.openReview(intent.cycle);
    },
  });
  bus.subscribe({
    kind: "closeReview",
    listener: () => {
      model.closeReview();
    },
  });
  const root = document.createElement("div");
  root.id = "app-root";
  document.body.replaceChildren(root);

  const app = createApp(App);
  app.provide(uiModelKey, model);
  app.provide(intentBusKey, bus);
  app.provide(viewActionsKey, actionsRef);
  app.mount(root);

  return {
    bind(actions) {
      actionsRef.value = wrapViewActionsForUndo({
        actions,
        stack: model.undoStack,
        snapshot: {
          goal: (id) => {
            const found = model.goals.value.get(id);
            return found === undefined ? null : found;
          },
          parentOf: (child) => {
            const link = model.parents.value.find((row) => row.child === child);
            return link === undefined ? null : link.parent;
          },
          scheduleOf: (goal) => {
            const row = model.schedule.value.find((item) => item.goal === goal);
            return row === undefined ? null : row.cycle;
          },
          dueOf: (goal) => {
            const row = model.dues.value.find((item) => item.goal === goal);
            return row === undefined ? null : row.due;
          },
          edgesTouching: (goal) =>
            model.blocks.value.filter(
              (edge) => edge.blocker === goal || edge.blocked === goal,
            ),
          notes: () => model.reviewNotes.value,
          tracks: () => model.tracks.value,
          schedule: () => model.schedule.value,
          planName: (plan) => {
            const found = model.plans.value.find((row) => row.plan === plan);
            return found === undefined ? null : found.name;
          },
        },
        hint: (label) => {
          model.flashUndoHint(label);
        },
      });
    },
    setMode(mode) {
      model.mode.value = mode;
      if (mode !== "workspace") model.clearPlanAccents();
    },
    setRetryVisible(visible) {
      model.retryVisible.value = visible;
    },
    setNotice(text, tone) {
      model.noticeText.value = text;
      model.noticeTone.value = tone;
      model.noticeUndo.value = false;
    },
    setWho(username) {
      model.who.value = username;
      if (username === null) model.verifiedEmail.value = null;
    },
    setVerifiedEmail(email) {
      model.verifiedEmail.value = email;
    },
    clearAuthFields() {
      model.authClearToken.value += 1;
    },
    clearUndoHistory() {
      model.clearUndoHistory();
    },
    setPlansVersion(version) {
      model.plansVersion.value = version;
    },
    setBacklogVersion(version) {
      model.backlogVersion.value = version;
    },
    setQueuedWrites(count) {
      model.queuedWrites.value = count;
    },
    setQueuedGoals(goals) {
      model.queuedGoals.value = goals;
    },
    paintPlans(listed, openPlan) {
      model.plans.value = listed;
      model.openPlanId.value = openPlan;
      model.hydratePlanAccents(listed);
    },
    showPlan(plan, phase) {
      if (plan === null) {
        model.setOpenPlan(null, null);
        return;
      }
      model.setOpenPlan(plan, phase);
    },
    paintCalendarBoards(boards) {
      model.setCalendarBoards(boards);
    },
    paintGoals(
      listed,
      blocks,
      parents,
      tracks,
      schedule,
      dues,
      notes,
      timeZone,
    ) {
      model.goals.value = listed;
      model.blocks.value = blocks;
      model.parents.value = parents;
      model.tracks.value = tracks;
      model.schedule.value = schedule;
      model.dues.value = dues;
      model.reviewNotes.value = notes;
      model.timeZone.value = timeZone;
      const selected = model.selectedGoal.value;
      if (selected !== null && !listed.has(selected)) {
        model.selectedGoal.value = null;
      }
      const edit = model.goalEdit.value;
      if (edit !== null && edit.kind === "edit" && !listed.has(edit.goal)) {
        model.closeGoalEdit();
      }
    },
  };
}
