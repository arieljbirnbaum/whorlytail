import { useState } from "react";
import {
  counted,
  cycleLabel,
  cycleScale,
  durationMs,
  durationText,
  type IntervalEdit,
  type IntervalField,
  keepingScales,
  namedTracks,
  parseDuration,
  propagateInterval,
  rangeText,
  trackOf,
} from "../domain/cycleEditing.ts";
import { goalIdIn } from "../domain/ids.ts";
import { planAccentSolidVar } from "../domain/planAccent.ts";
import type { PlacedCycle } from "../domain/planTables.ts";
import type { TrackScale } from "../domain/scale.ts";
import type { BacklogStep, DateTime, PlanListing } from "../domain/types.ts";
import { dateTimeText } from "../domain/wallClock.ts";
import { stateIcon } from "../goalState.ts";
import { Icon } from "../Icon.tsx";
import {
  Chevron,
  IconButton,
  InlineCreate,
  MenuButton,
  SavedField,
  usePopover,
} from "./controls.tsx";
import { DateTimePicker } from "./DateTimePicker.tsx";
import { goalOption, goalTitle } from "./GoalModal.tsx";
import { type DeleteAction, ModalShell } from "./ModalShell.tsx";
import { usePlanAccent, usePlanScope } from "./planScope.ts";

type Pulse = { readonly field: IntervalField; readonly count: number };

function BoundField(props: {
  readonly label: string;
  readonly field: "start" | "end";
  readonly value: DateTime;
  readonly scale: TrackScale;
  readonly pulse: Pulse | null;
  readonly onChange: (value: DateTime) => string | null;
}) {
  const picker = usePopover();
  return (
    <div className="wt-form-cell">
      <span className="wt-label">{props.label}</span>
      <button
        type="button"
        className="wt-modal-field wt-modal-field-button"
        data-field={props.field}
        data-pulse={
          props.pulse?.field === props.field ? props.pulse.count % 2 : undefined
        }
        aria-label={`${props.label}: ${dateTimeText(props.value)}`}
        aria-haspopup="dialog"
        aria-expanded={picker.isOpen}
        onClick={(event) => {
          picker.toggle(event.currentTarget);
        }}
      >
        <span>{dateTimeText(props.value)}</span>
        <Chevron isOpen={picker.isOpen} />
      </button>
      {picker.anchor === null ? null : (
        <DateTimePicker
          label={`${props.label} date`}
          anchor={picker.anchor}
          value={props.value}
          fallback={props.value}
          scale={props.scale}
          onChange={props.onChange}
          onClear={null}
          onClose={picker.close}
        />
      )}
    </div>
  );
}

export function CycleModal(props: {
  readonly listing: PlanListing;
  readonly cycle: PlacedCycle;
}) {
  const { listing, cycle } = props;
  const plan = listing.plan;
  const id = cycle.cycle;
  const scope = usePlanScope(plan);
  const { editor, tables, latest, apply } = scope;
  const accent = usePlanAccent(listing);
  const [pulse, setPulse] = useState<Pulse | null>(null);
  const track = trackOf(tables, cycle.track);
  const scale = cycleScale(tables, cycle);
  const label = cycleLabel(tables, cycle);

  const applyKeepingScales = (
    tracks: readonly string[],
    step: BacklogStep,
  ): string | null => {
    const refused = scope.refusalOf(step);
    if (refused !== null) {
      scope.setRefusal(refused);
      return refused;
    }
    return apply(keepingScales(latest(), tracks, [step]));
  };

  const changeInterval = (edit: IntervalEdit): string | null => {
    const stored = latest().cycles[id];
    if (stored === undefined) {
      return null;
    }
    const { interval, moved } = propagateInterval(stored.interval, edit);
    const refused = applyKeepingScales([stored.track], {
      command: "setCycleInterval",
      cycle: id,
      interval,
    });
    if (refused === null) {
      setPulse((previous) => ({
        field: moved,
        count: (previous?.count ?? 0) + 1,
      }));
    }
    return refused;
  };

  const goals = Object.values(tables.schedule)
    .filter((placement) => placement.cycle === id)
    .flatMap(({ goal }) => {
      const found = tables.goals[goal];
      return found === undefined ? [] : [found];
    });

  const removeCycle = () => {
    if (
      scope.remove(
        label,
        keepingScales(
          latest(),
          [cycle.track],
          [{ command: "removeCycle", cycle: id }],
        ),
      ) === null
    ) {
      editor.close();
    }
  };
  const deletion: DeleteAction =
    goals.length === 0
      ? { tier: "instant", label: "Delete cycle", onDelete: removeCycle }
      : {
          tier: "cascading",
          label: "Delete cycle",
          confirmation: {
            title: `Delete ${label}?`,
            blastRadius: `Unschedules ${counted(goals.length, "goal")} in this cycle.`,
            action: "Delete cycle",
            onConfirm: removeCycle,
          },
        };

  return (
    <ModalShell
      label={label}
      size="regular"
      confirmation={null}
      onConfirmationCancel={editor.close}
      onClose={editor.close}
      deletion={deletion}
      header={
        <h2 className="wt-modal-title">
          <span
            className="wt-plan-dot"
            style={{ background: planAccentSolidVar(accent) }}
          />
          {track?.name ?? "Cycle"} · {rangeText(cycle.interval)}
        </h2>
      }
    >
      <div className="wt-form-cell">
        <span className="wt-label">Track</span>
        <MenuButton
          label="Track"
          className="wt-modal-field wt-modal-field-button"
          emptyText=""
          options={() =>
            namedTracks(tables).map((candidate) => ({
              id: candidate.track,
              label: `${listing.name} · ${candidate.name}`,
              detail: null,
              icon: null,
              isSelected: candidate.track === cycle.track,
              onChoose: () => {
                if (candidate.track !== cycle.track) {
                  applyKeepingScales([cycle.track, candidate.track], {
                    command: "moveCycle",
                    cycle: id,
                    track: candidate.track,
                  });
                }
              },
            }))
          }
        >
          <span>
            {listing.name} · {track?.name}
          </span>
          <Chevron isOpen={false} />
        </MenuButton>
      </div>
      <div className="wt-interval">
        <BoundField
          label="Start"
          field="start"
          value={cycle.interval.startTime}
          scale={scale}
          pulse={pulse}
          onChange={(value) => changeInterval({ field: "start", value })}
        />
        <BoundField
          label="End"
          field="end"
          value={cycle.interval.endTime}
          scale={scale}
          pulse={pulse}
          onChange={(value) => changeInterval({ field: "end", value })}
        />
        <div
          className="wt-form-cell"
          data-field="duration"
          data-pulse={pulse?.field === "duration" ? pulse.count % 2 : undefined}
        >
          <span className="wt-label">Duration</span>
          <SavedField
            label="Duration"
            value={durationText(durationMs(cycle.interval))}
            placeholder="Duration"
            className="wt-modal-field"
            multiline={false}
            onSave={(text) => {
              const parsed = parseDuration(text);
              if (parsed === null) {
                scope.setRefusal("Unreadable duration");
                return;
              }
              if (parsed !== durationMs(cycle.interval)) {
                changeInterval({ field: "duration", durationMs: parsed });
              }
            }}
          />
        </div>
      </div>
      {scope.refusal === null ? null : (
        <p className="wt-refusal" role="alert">
          {scope.refusal}
        </p>
      )}
      <section className="wt-cycle-goals" aria-label="Goals">
        <ul className="wt-link-list">
          {goals.map((goal) => (
            <li key={goal.goal} className="wt-link-row">
              <span className="wt-state-icon" data-state={goal.state}>
                <Icon name={stateIcon(goal.state)} sizePx={13} />
              </span>
              <button
                type="button"
                className="wt-link-title"
                onClick={() => {
                  editor.open({ kind: "goal", plan, goal: goal.goal });
                }}
              >
                {goalTitle(goal)}
              </button>
              <IconButton
                icon="close"
                label={`Remove ${goalTitle(goal)}`}
                className="wt-link-remove"
                onClick={() => {
                  apply([{ command: "unsetSchedule", goal: goal.goal }]);
                }}
              />
            </li>
          ))}
        </ul>
        <div className="wt-inline-actions">
          <MenuButton
            label="Add goal to cycle"
            className="wt-inline-add"
            emptyText="No goals available"
            options={() =>
              Object.values(tables.goals)
                .filter((goal) => tables.schedule[goal.goal]?.cycle !== id)
                .map((goal) =>
                  goalOption(goal, () => {
                    apply([
                      {
                        command: "setSchedule",
                        placement: { goal: goal.goal, cycle: id },
                      },
                    ]);
                  }),
                )
            }
          >
            <Icon name="plus" sizePx={11} />
            Add goal to cycle
          </MenuButton>
          <InlineCreate
            label="New goal"
            onCreate={(title) => {
              const goal = goalIdIn(plan, editor.newId());
              apply([
                { command: "setGoal", goal, title, description: "" },
                { command: "setSchedule", placement: { goal, cycle: id } },
              ]);
            }}
          />
        </div>
      </section>
    </ModalShell>
  );
}
