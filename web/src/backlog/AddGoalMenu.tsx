import { useEffect, useId, useRef, useState } from "react";
import { match } from "ts-pattern";
import type { PlanListing } from "../domain/types.ts";
import { Icon } from "../Icon.tsx";
import type { WorkspaceRepository } from "../sync/workspaceRepository.ts";
import {
  type GoalCreation,
  type GoalCreationKind,
  type GoalGraph,
  type GoalRow,
  goalCreationCommand,
} from "./goalTree.ts";

const ACTIONS: readonly {
  readonly kind: GoalCreationKind;
  readonly label: string;
}[] = [
  { kind: "topLevel", label: "Add top-level goal" },
  { kind: "subgoal", label: "Add subgoal" },
  { kind: "sequence", label: "Add next in sequence" },
];

export function AddGoalMenu(props: {
  readonly repository: WorkspaceRepository;
  readonly graph: GoalGraph;
  readonly plans: readonly PlanListing[];
  readonly anchor: GoalRow | null;
  readonly beacon: boolean;
  readonly onActivate: () => void;
  readonly onCreated: (goal: string) => void;
}) {
  const id = useId();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [kind, setKind] = useState<GoalCreationKind | null>(null);
  const [title, setTitle] = useState("");
  const [plan, setPlan] = useState("");
  const [anchor, setAnchor] = useState<GoalRow | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    if (kind !== null) {
      inputRef.current?.focus();
    } else {
      menuRef.current
        ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
        ?.focus();
    }
  }, [isOpen, kind]);

  const close = () => {
    menuRef.current?.hidePopover();
    triggerRef.current?.focus();
  };

  const position = () => {
    const menu = menuRef.current;
    const trigger = triggerRef.current;
    if (menu === null || trigger === null) {
      return;
    }
    const box = trigger.getBoundingClientRect();
    const width = Math.min(288, window.innerWidth - 16);
    menu.style.width = `${String(width)}px`;
    menu.style.top = `${String(box.bottom + 6)}px`;
    menu.style.left = `${String(
      Math.max(8, Math.min(box.right - width, window.innerWidth - width - 8)),
    )}px`;
  };

  const chosenPlan = props.plans.some((entry) => entry.plan === plan)
    ? plan
    : (props.plans[0]?.plan ?? "");
  const currentAnchor =
    anchor !== null &&
    props.graph.goals.some((goal) => goal.goal === anchor.goal.goal) &&
    props.plans.some((entry) => entry.plan === anchor.plan)
      ? anchor
      : null;

  const creationFor = (chosen: GoalCreationKind): GoalCreation | null =>
    match(chosen)
      .returnType<GoalCreation | null>()
      .with("topLevel", () =>
        chosenPlan === "" ? null : { kind: "topLevel", plan: chosenPlan },
      )
      .with("subgoal", () =>
        currentAnchor === null
          ? null
          : {
              kind: "subgoal",
              plan: currentAnchor.plan,
              anchor: currentAnchor.goal.goal,
            },
      )
      .with("sequence", () =>
        currentAnchor === null
          ? null
          : {
              kind: "sequence",
              plan: currentAnchor.plan,
              anchor: currentAnchor.goal.goal,
            },
      )
      .exhaustive();

  return (
    <div className="wt-add-goal">
      <button
        ref={triggerRef}
        type="button"
        className={
          props.beacon
            ? "wt-tray-icon wt-add-trigger wt-beacon"
            : "wt-tray-icon wt-add-trigger"
        }
        aria-label="Add goal"
        title="Add goal"
        aria-expanded={isOpen}
        aria-controls={id}
        popoverTarget={id}
        disabled={props.plans.length === 0}
        onClick={() => {
          props.onActivate();
        }}
      >
        <Icon name="plus" sizePx={16} />
      </button>
      <div
        ref={menuRef}
        id={id}
        popover="auto"
        role="dialog"
        aria-label="Add goal"
        className="wt-add-menu"
        onBeforeToggle={(event) => {
          if (event.newState === "open") {
            position();
            setAnchor(props.anchor);
            setPlan(props.anchor?.plan ?? props.plans[0]?.plan ?? "");
            setKind(null);
            setTitle("");
            setIsOpen(true);
          } else {
            setIsOpen(false);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
      >
        {kind === null ? (
          <div className="wt-add-actions">
            {currentAnchor !== null ? (
              <p className="wt-add-anchor">{currentAnchor.goal.title}</p>
            ) : null}
            {ACTIONS.map((action) => (
              <button
                key={action.kind}
                type="button"
                disabled={creationFor(action.kind) === null}
                onClick={() => {
                  setKind(action.kind);
                }}
              >
                {action.label}
              </button>
            ))}
          </div>
        ) : (
          <form
            className="wt-add-form"
            onSubmit={(event) => {
              event.preventDefault();
              const creation = creationFor(kind);
              const trimmed = title.trim();
              if (creation === null || trimmed.length === 0 || isSubmitting) {
                return;
              }
              const newId = crypto.randomUUID();
              setIsSubmitting(true);
              void props.repository
                .enqueue({
                  scope: "plan",
                  plan: creation.plan,
                  command: goalCreationCommand(
                    creation,
                    newId,
                    trimmed,
                    props.graph,
                  ),
                })
                .then(() => {
                  props.onCreated(`${creation.plan}/goal/${newId}`);
                  close();
                })
                .finally(() => {
                  setIsSubmitting(false);
                });
            }}
          >
            <label htmlFor={`${id}-title`}>
              {ACTIONS.find((action) => action.kind === kind)?.label}
            </label>
            {kind === "topLevel" && props.plans.length > 1 ? (
              <select
                aria-label="Plan"
                value={chosenPlan}
                onChange={(event) => {
                  setPlan(event.target.value);
                }}
              >
                {props.plans.map((entry) => (
                  <option key={entry.plan} value={entry.plan}>
                    {entry.name}
                  </option>
                ))}
              </select>
            ) : null}
            {kind !== "topLevel" && currentAnchor !== null ? (
              <p className="wt-add-anchor">{currentAnchor.goal.title}</p>
            ) : null}
            <input
              ref={inputRef}
              id={`${id}-title`}
              aria-label="Goal title"
              placeholder="Goal title"
              value={title}
              autoComplete="off"
              enterKeyHint="done"
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
            <button
              type="submit"
              className="wt-add-submit"
              aria-label="Create goal"
              title="Create goal"
              disabled={
                title.trim().length === 0 ||
                isSubmitting ||
                creationFor(kind) === null
              }
            >
              <Icon name="check" sizePx={16} />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
