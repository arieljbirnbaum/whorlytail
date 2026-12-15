import { createApp, shallowRef } from "vue";
import { IntentBus } from "./intent/bus.ts";
import App from "./ui/App.vue";
import type { View, ViewActions } from "./ui/contract.ts";
import { intentBusKey, uiModelKey, viewActionsKey } from "./ui/keys.ts";
import { createUiModel } from "./ui/model.ts";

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
  bus.subscribe({
    kind: "trayDock",
    listener: (intent) => {
      model.setTrayDock(intent.dock);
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
      actionsRef.value = actions;
    },
    setMode(mode) {
      model.mode.value = mode;
      if (mode !== "workspace") model.passwordOpen.value = false;
    },
    setNotice(text, tone) {
      model.noticeText.value = text;
      model.noticeTone.value = tone;
    },
    setWho(username) {
      model.who.value = username;
    },
    clearAuthFields() {
      model.authClearToken.value += 1;
    },
    setPlansVersion(version) {
      model.plansVersion.value = version;
    },
    setBacklogVersion(version) {
      model.backlogVersion.value = version;
    },
    paintPlans(listed, openPlan) {
      model.plans.value = listed;
      model.openPlanId.value = openPlan;
    },
    showPlan(plan, phase) {
      if (plan === null) {
        model.setOpenPlan(null, null);
        return;
      }
      model.setOpenPlan(plan, phase);
    },
    paintGoals(listed, blocks, parents, tracks, schedule, dues, timeZone) {
      model.goals.value = listed;
      model.blocks.value = blocks;
      model.parents.value = parents;
      model.tracks.value = tracks;
      model.schedule.value = schedule;
      model.dues.value = dues;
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
