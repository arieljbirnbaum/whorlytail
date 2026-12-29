import {
  cycleLabel,
  cyclesOn,
  namedTracks,
  trackOf,
} from "../domain/cycleEditing.ts";
import {
  type DependencyDirection,
  dependencyCandidates,
  dependencyEdge,
  goalLinks,
  parentCandidates,
  reparentSteps,
  unlinkParentSteps,
} from "../domain/goalLinks.ts";
import { type GoalId, goalIdIn, type PlanId } from "../domain/ids.ts";
import { planAccentSolidVar } from "../domain/planAccent.ts";
import type { PlanTables } from "../domain/planTables.ts";
import type { BacklogStep, Goal, PlanListing } from "../domain/types.ts";
import { dateTimeText, editingZone } from "../domain/wallClock.ts";
import { GOAL_STATES, stateIcon, stateLabel } from "../goalState.ts";
import { Icon } from "../Icon.tsx";
import {
  Chevron,
  IconButton,
  InlineCreate,
  MenuButton,
  type MenuOption,
  SavedField,
  usePopover,
} from "./controls.tsx";
import { DateTimePicker, defaultDue } from "./DateTimePicker.tsx";
import { ModalShell } from "./ModalShell.tsx";
import { usePlanAccent, usePlanScope } from "./planScope.ts";

export function goalTitle(goal: Goal): string {
  return goal.title.length === 0 ? "Untitled" : goal.title;
}

export function goalOption(goal: Goal, onChoose: () => void): MenuOption {
  return {
    id: goal.goal,
    label: goalTitle(goal),
    detail: null,
    icon: stateIcon(goal.state),
    isSelected: false,
    onChoose,
  };
}

function StateGlyph(props: {
  readonly goal: Goal;
  readonly showsLabel: boolean;
  readonly onChange: (state: Goal["state"]) => void;
}) {
  const { goal } = props;
  return (
    <MenuButton
      label={`State of ${goalTitle(goal)}: ${stateLabel(goal.state)}`}
      className={props.showsLabel ? "wt-state-pill" : "wt-state-glyph"}
      emptyText=""
      options={() =>
        GOAL_STATES.map((state) => ({
          id: state,
          label: stateLabel(state),
          detail: null,
          icon: stateIcon(state),
          isSelected: state === goal.state,
          onChoose: () => {
            props.onChange(state);
          },
        }))
      }
    >
      <span className="wt-state-icon" data-state={goal.state}>
        <Icon name={stateIcon(goal.state)} sizePx={14} />
      </span>
      {props.showsLabel ? (
        <>
          {stateLabel(goal.state)}
          <Chevron isOpen={false} />
        </>
      ) : null}
    </MenuButton>
  );
}

function DependencyList(props: {
  readonly label: string;
  readonly direction: DependencyDirection;
  readonly goal: GoalId;
  readonly tables: PlanTables;
  readonly linked: readonly Goal[];
  readonly onOpen: (goal: GoalId) => void;
  readonly apply: (steps: readonly BacklogStep[]) => string | null;
}) {
  const { goal, direction } = props;
  return (
    <section className="wt-link-box" aria-label={props.label}>
      <header>
        <h3 className="wt-label">
          {direction === "blockedBy" ? (
            <Icon name="arrow-left" sizePx={11} />
          ) : null}
          {props.label}
          {direction === "blocks" ? (
            <Icon name="arrow-right" sizePx={11} />
          ) : null}
        </h3>
        <MenuButton
          label={`Add ${props.label.toLowerCase()}`}
          className="wt-icon-button wt-link-add"
          emptyText="No goals available"
          options={() =>
            dependencyCandidates(props.tables, goal, direction).map(
              (candidate) =>
                goalOption(candidate, () => {
                  props.apply([
                    {
                      command: "addDependencyEdge",
                      edge: dependencyEdge(goal, candidate.goal, direction),
                    },
                  ]);
                }),
            )
          }
        >
          <Icon name="plus" sizePx={12} />
        </MenuButton>
      </header>
      <ul className="wt-link-list">
        {props.linked.map((other) => (
          <li key={other.goal} className="wt-link-row">
            <span className="wt-state-icon" data-state={other.state}>
              <Icon name={stateIcon(other.state)} sizePx={13} />
            </span>
            <button
              type="button"
              className="wt-link-title"
              onClick={() => {
                props.onOpen(other.goal);
              }}
            >
              {goalTitle(other)}
            </button>
            <IconButton
              icon="close"
              label={`Remove ${goalTitle(other)}`}
              className="wt-link-remove"
              onClick={() => {
                props.apply([
                  {
                    command: "removeDependencyEdge",
                    edge: dependencyEdge(goal, other.goal, direction),
                  },
                ]);
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function GoalModal(props: {
  readonly listing: PlanListing;
  readonly goal: Goal;
}) {
  const { listing, goal } = props;
  const plan: PlanId = listing.plan;
  const id = goal.goal;
  const scope = usePlanScope(plan);
  const { editor, tables, latest, apply } = scope;
  const accent = usePlanAccent(plan);
  const links = goalLinks(plan, tables, id);
  const duePicker = usePopover();

  const openGoal = (other: GoalId) => {
    editor.open({ kind: "goal", plan, goal: other });
  };
  const setState = (target: GoalId, state: Goal["state"]) => {
    apply([{ command: "setState", goal: target, state }]);
  };
  const saveGoal = (field: "title" | "description", text: string) => {
    const stored = latest().goals[id];
    if (stored === undefined) {
      return;
    }
    const next = { ...stored, [field]: text };
    if (
      next.title === stored.title &&
      next.description === stored.description
    ) {
      return;
    }
    apply([
      {
        command: "setGoal",
        goal: id,
        title: next.title,
        description: next.description,
      },
    ]);
  };

  const placement = tables.schedule[id];
  const cycle =
    placement === undefined ? undefined : tables.cycles[placement.cycle];
  const due = tables.dues[id]?.due ?? null;
  const outcome = tables.goalOutcomes[id]?.outcome ?? "";
  const doneSubgoals = links.subgoals.filter(
    (subgoal) => subgoal.state === "completed",
  ).length;

  const parentOptions = (): readonly MenuOption[] => [
    ...(links.parent === null
      ? []
      : [
          {
            id: "unlink",
            label: "Unlink from parent",
            detail: null,
            icon: "close",
            isSelected: false,
            onChoose: () => {
              apply(unlinkParentSteps(latest(), id));
            },
          } satisfies MenuOption,
        ]),
    ...parentCandidates(tables, id).map((candidate) =>
      goalOption(candidate, () => {
        apply(reparentSteps(latest(), id, candidate.goal));
      }),
    ),
  ];

  const cycleOptions = (): readonly MenuOption[] => [
    ...(cycle === undefined
      ? []
      : [
          {
            id: "unschedule",
            label: "No cycle",
            detail: null,
            icon: "close",
            isSelected: false,
            onChoose: () => {
              apply([{ command: "unsetSchedule", goal: id }]);
            },
          } satisfies MenuOption,
        ]),
    ...namedTracks(tables).flatMap((track) =>
      cyclesOn(tables, track.track).map((candidate) => ({
        id: candidate.cycle,
        label: cycleLabel(tables, candidate),
        detail: null,
        icon: null,
        isSelected: candidate.cycle === cycle?.cycle,
        onChoose: () => {
          apply([
            {
              command: "setSchedule",
              placement: { goal: id, cycle: candidate.cycle },
            },
          ]);
        },
      })),
    ),
  ];

  return (
    <ModalShell
      label={goalTitle(goal)}
      kind="goal"
      confirmation={null}
      onConfirmationCancel={editor.close}
      onClose={editor.close}
      deletion={{
        tier: "instant",
        label: "Delete goal",
        onDelete: () => {
          if (
            scope.remove(goalTitle(goal), [
              { command: "removeGoal", goal: id },
            ]) === null
          ) {
            editor.close();
          }
        },
      }}
      header={
        <>
          <button
            type="button"
            className="wt-crumb"
            onClick={() => {
              editor.open({ kind: "plan", plan });
            }}
          >
            <span
              className="wt-plan-dot"
              style={{ background: planAccentSolidVar(accent) }}
            />
            {listing.name}
          </button>
          <span className="wt-split-crumb">
            {links.parent === null ? null : (
              <button
                type="button"
                className="wt-split-crumb-title"
                onClick={() => {
                  if (links.parent !== null) {
                    openGoal(links.parent.goal);
                  }
                }}
              >
                {goalTitle(links.parent)}
              </button>
            )}
            <MenuButton
              label="Parent"
              className="wt-split-crumb-menu"
              emptyText="No goals available"
              options={parentOptions}
            >
              {links.parent === null ? "No parent" : null}
              <Chevron isOpen={false} />
            </MenuButton>
          </span>
          {links.previous === null && links.next === null ? null : (
            <span className="wt-sequence">
              {links.previous === null ? null : (
                <button
                  type="button"
                  className="wt-sequence-link"
                  aria-label={`Previous: ${goalTitle(links.previous)}`}
                  onClick={() => {
                    if (links.previous !== null) {
                      openGoal(links.previous.goal);
                    }
                  }}
                >
                  <Icon name="arrow-left" sizePx={11} />
                  <span className="wt-sequence-text">
                    Prev: {goalTitle(links.previous)}
                  </span>
                </button>
              )}
              {links.next === null ? null : (
                <button
                  type="button"
                  className="wt-sequence-link"
                  aria-label={`Next: ${goalTitle(links.next)}`}
                  onClick={() => {
                    if (links.next !== null) {
                      openGoal(links.next.goal);
                    }
                  }}
                >
                  <span className="wt-sequence-text">
                    Next: {goalTitle(links.next)}
                  </span>
                  <Icon name="arrow-right" sizePx={11} />
                </button>
              )}
            </span>
          )}
        </>
      }
    >
      <div className="wt-goal-heading">
        <StateGlyph
          goal={goal}
          showsLabel
          onChange={(state) => {
            setState(id, state);
          }}
        />
        <SavedField
          label="Title"
          value={goal.title}
          placeholder="Title"
          className="wt-title-field"
          multiline={false}
          onSave={(text) => {
            const title = text.trim();
            if (title.length > 0) {
              saveGoal("title", title);
            }
          }}
        />
      </div>
      <SavedField
        label="Description"
        value={goal.description}
        placeholder="Description"
        className="wt-modal-field wt-description"
        multiline
        onSave={(description) => {
          saveGoal("description", description);
        }}
      />
      <div className="wt-outcome">
        <span className="wt-label">Outcome</span>
        <SavedField
          label="Outcome"
          value={outcome}
          placeholder=""
          className="wt-outcome-field"
          multiline
          onSave={(text) => {
            if (text !== (latest().goalOutcomes[id]?.outcome ?? "")) {
              apply([{ command: "setGoalOutcome", goal: id, outcome: text }]);
            }
          }}
        />
      </div>
      <section className="wt-subgoals" aria-label="Subgoals">
        <h3 className="wt-label">
          Subgoals
          {links.subgoals.length === 0
            ? null
            : ` (${String(doneSubgoals)} / ${String(links.subgoals.length)})`}
        </h3>
        <div className="wt-subgoal-box">
          <ul className="wt-link-list">
            {links.subgoals.map((subgoal) => (
              <li key={subgoal.goal} className="wt-subgoal-row">
                <StateGlyph
                  goal={subgoal}
                  showsLabel={false}
                  onChange={(state) => {
                    setState(subgoal.goal, state);
                  }}
                />
                <button
                  type="button"
                  className="wt-link-title"
                  onClick={() => {
                    openGoal(subgoal.goal);
                  }}
                >
                  {goalTitle(subgoal)}
                </button>
              </li>
            ))}
          </ul>
          <InlineCreate
            label="Add subgoal"
            onCreate={(title) => {
              const child = goalIdIn(plan, crypto.randomUUID());
              apply([
                { command: "setGoal", goal: child, title, description: "" },
                { command: "setParent", child, parent: id },
              ]);
            }}
          />
        </div>
      </section>
      <div className="wt-pair">
        <DependencyList
          label="Blocked by"
          direction="blockedBy"
          goal={id}
          tables={tables}
          linked={links.blockedBy}
          onOpen={openGoal}
          apply={apply}
        />
        <DependencyList
          label="Blocks"
          direction="blocks"
          goal={id}
          tables={tables}
          linked={links.blocks}
          onOpen={openGoal}
          apply={apply}
        />
      </div>
      <div className="wt-pair">
        <MenuButton
          label="Cycle"
          className="wt-meta-chip wt-cycle-chip"
          emptyText="No cycles yet"
          options={cycleOptions}
        >
          <span className="wt-meta-text">
            <span className="wt-label">Cycle</span>
            <span>
              {cycle === undefined ? "None" : cycleLabel(tables, cycle)}
            </span>
          </span>
          <Chevron isOpen={false} />
        </MenuButton>
        <button
          type="button"
          className="wt-meta-chip wt-due-chip"
          aria-label="Due"
          aria-haspopup="dialog"
          aria-expanded={duePicker.isOpen}
          onClick={(event) => {
            duePicker.toggle(event.currentTarget);
          }}
        >
          <span className="wt-meta-text">
            <span className="wt-label">Due</span>
            <span>{due === null ? "None" : dateTimeText(due)}</span>
          </span>
          <Chevron isOpen={duePicker.isOpen} />
        </button>
        {duePicker.anchor === null ? null : (
          <DateTimePicker
            label="Due date"
            anchor={duePicker.anchor}
            value={due}
            fallback={defaultDue(editingZone(listing.effectiveTimeZone))}
            scale={
              cycle === undefined
                ? "day"
                : (trackOf(tables, cycle.track)?.scale ?? "day")
            }
            onChange={(value) =>
              apply([{ command: "setDue", goal: id, due: value }])
            }
            onClear={
              due === null
                ? null
                : () => {
                    apply([{ command: "unsetDue", goal: id }]);
                  }
            }
            onClose={duePicker.close}
          />
        )}
      </div>
      {scope.refusal === null ? null : (
        <p className="wt-refusal" role="alert">
          {scope.refusal}
        </p>
      )}
    </ModalShell>
  );
}
