import { useCallback, useState } from "react";
import {
  counted,
  cyclesOn,
  type NamedTrack,
  namedTracks,
  removeTrackSteps,
  scaleUnit,
} from "../domain/cycleEditing.ts";
import { trackIdIn } from "../domain/ids.ts";
import { PLAN_ACCENTS, planAccentSolidVar } from "../domain/planAccent.ts";
import type { PlanTables } from "../domain/planTables.ts";
import { TRACK_SCALES } from "../domain/scale.ts";
import { instantMs } from "../domain/time.ts";
import type { PlanListing } from "../domain/types.ts";
import { dateText, wallClockOf } from "../domain/wallClock.ts";
import { Icon } from "../Icon.tsx";
import { Chevron, IconButton, MenuButton, SavedField } from "./controls.tsx";
import { type Confirmation, ModalShell } from "./ModalShell.tsx";
import { usePlanAccent, usePlanScope } from "./planScope.ts";
import { plansChange } from "./WorkspaceEditor.tsx";

const PREVIEW_COUNT = 3;

function previewCycles(tables: PlanTables, track: NamedTrack): string[] {
  const cycles = cyclesOn(tables, track.track);
  const nowMs = Date.now();
  const upcoming = cycles.findIndex(
    ({ interval }) => instantMs(interval.endTime) > nowMs,
  );
  const first = Math.max(
    0,
    Math.min(
      upcoming === -1 ? cycles.length : upcoming,
      cycles.length - PREVIEW_COUNT,
    ),
  );
  return cycles.slice(first, first + PREVIEW_COUNT).map(({ interval }) =>
    dateText(wallClockOf(interval.startTime), {
      day: "numeric",
      month: "short",
    }),
  );
}

export function planBlastRadius(tables: PlanTables): string {
  return `Removes ${counted(tables.trackOrder.length, "track")}, ${counted(Object.keys(tables.cycles).length, "cycle")}, and ${counted(Object.keys(tables.goals).length, "goal")} in this plan.`;
}

function trackBlastRadius(tables: PlanTables, track: NamedTrack): string {
  const cycles = new Set(
    cyclesOn(tables, track.track).map(({ cycle }) => cycle),
  );
  const goals = Object.values(tables.schedule).filter(({ cycle }) =>
    cycles.has(cycle),
  ).length;
  const removed = `Removes ${counted(cycles.size, "cycle")} in this track`;
  return goals === 0
    ? `${removed}.`
    : `${removed} and unschedules ${counted(goals, "goal")}.`;
}

export function PlanModal(props: { readonly listing: PlanListing }) {
  const { listing } = props;
  const plan = listing.plan;
  const scope = usePlanScope(plan);
  const { editor, tables, latest, apply } = scope;
  const accent = usePlanAccent(plan);
  const tracks = namedTracks(tables);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const cancel = useCallback(() => {
    setConfirmation(null);
  }, []);

  const removeTrack = (track: NamedTrack) => {
    setConfirmation(null);
    scope.remove(track.name, removeTrackSteps(latest(), track.track));
  };

  return (
    <ModalShell
      label={listing.name}
      kind="plan"
      confirmation={confirmation}
      onConfirmationCancel={cancel}
      onClose={editor.close}
      deletion={{
        tier: "cascading",
        label: "Delete plan",
        confirmation: {
          title: `Delete ${listing.name}?`,
          blastRadius: planBlastRadius(tables),
          action: "Delete plan",
          onConfirm: () => {
            const refused = editor.remove(listing.name, [
              plansChange({ command: "deletePlan", plan }),
            ]);
            if (refused === null) {
              editor.close();
            } else {
              scope.setRefusal(refused);
            }
          },
        },
      }}
      header={
        <h2 className="wt-modal-title">
          <span
            className="wt-plan-dot"
            style={{ background: planAccentSolidVar(accent) }}
          />
          {listing.name}
        </h2>
      }
    >
      <div className="wt-plan-top">
        <div className="wt-form-cell wt-grow">
          <span className="wt-label">Plan title</span>
          <SavedField
            label="Plan title"
            value={listing.name}
            placeholder="Plan title"
            className="wt-modal-field"
            multiline={false}
            onSave={(text) => {
              const name = text.trim();
              const stored = editor.current().plans[plan];
              if (
                stored !== undefined &&
                name.length > 0 &&
                name !== stored.name
              ) {
                scope.setRefusal(
                  editor.edit([
                    plansChange({ command: "renamePlan", plan, name }),
                  ]),
                );
              }
            }}
          />
        </div>
        <fieldset className="wt-accents">
          <legend className="wt-label">Accent color</legend>
          <div className="wt-accent-swatches">
            {PLAN_ACCENTS.map((choice) => (
              <button
                key={choice}
                type="button"
                className="wt-accent-swatch"
                aria-label={choice}
                aria-pressed={choice === accent}
                style={{ background: planAccentSolidVar(choice) }}
                onClick={() => {
                  scope.setRefusal(
                    editor.edit([
                      plansChange({
                        command: "setPlanAccent",
                        plan,
                        accent: choice,
                      }),
                    ]),
                  );
                }}
              />
            ))}
          </div>
        </fieldset>
      </div>
      <section className="wt-tracks" aria-label="Tracks">
        <h3 className="wt-label">Tracks</h3>
        <ol className="wt-track-list">
          {tracks.map((track) => {
            const cycleCount = cyclesOn(tables, track.track).length;
            return (
              <li
                key={track.track}
                className="wt-track-row"
                data-track={track.track}
              >
                <span className="wt-track-order">
                  <button
                    type="button"
                    className="wt-icon-button wt-order-up"
                    aria-label={`Move ${track.name} up`}
                    disabled={track.index === 0}
                    onClick={() => {
                      apply([
                        {
                          command: "moveTrack",
                          track: track.track,
                          index: track.index - 1,
                        },
                      ]);
                    }}
                  >
                    <Icon name="arrow-left" sizePx={12} />
                  </button>
                  <button
                    type="button"
                    className="wt-icon-button wt-order-down"
                    aria-label={`Move ${track.name} down`}
                    disabled={track.index === tracks.length - 1}
                    onClick={() => {
                      apply([
                        {
                          command: "moveTrack",
                          track: track.track,
                          index: track.index + 1,
                        },
                      ]);
                    }}
                  >
                    <Icon name="arrow-right" sizePx={12} />
                  </button>
                </span>
                <span className="wt-track-row-name">{track.name}</span>
                <span className="wt-track-preview">
                  {previewCycles(tables, track).map((text, index) => (
                    <span
                      className="wt-track-preview-item"
                      key={`${text}${String(index)}`}
                    >
                      {text}
                    </span>
                  ))}
                </span>
                <MenuButton
                  label={`Scale of ${track.name}`}
                  className="wt-scale-select"
                  emptyText=""
                  options={() =>
                    TRACK_SCALES.map((scale) => ({
                      id: scale,
                      label: scaleUnit(scale),
                      detail: null,
                      icon: null,
                      isSelected: scale === track.scale,
                      onChoose: () => {
                        apply([
                          {
                            command: "setTrackScale",
                            track: track.track,
                            scale,
                          },
                        ]);
                      },
                    }))
                  }
                >
                  {scaleUnit(track.scale)}
                  <Chevron isOpen={false} />
                </MenuButton>
                <IconButton
                  icon="trash"
                  label={`Delete ${track.name}`}
                  className="wt-track-delete"
                  onClick={() => {
                    if (cycleCount === 0) {
                      removeTrack(track);
                      return;
                    }
                    setConfirmation({
                      title: `Delete ${track.name}?`,
                      blastRadius: trackBlastRadius(tables, track),
                      action: "Delete track",
                      onConfirm: () => {
                        removeTrack(track);
                      },
                    });
                  }}
                />
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          className="wt-inline-add"
          onClick={() => {
            const current = latest();
            const track = trackIdIn(plan, crypto.randomUUID());
            const scale = namedTracks(current).at(-1)?.scale ?? "week";
            apply([
              { command: "addTrack", track, index: current.trackOrder.length },
              { command: "setTrackScale", track, scale },
            ]);
          }}
        >
          <Icon name="plus" sizePx={11} />
          Add track
        </button>
      </section>
      {scope.refusal === null ? null : (
        <p className="wt-refusal" role="alert">
          {scope.refusal}
        </p>
      )}
    </ModalShell>
  );
}
