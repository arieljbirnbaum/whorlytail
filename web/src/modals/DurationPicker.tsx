import { useEffect, useRef, useState } from "react";
import {
  durationMs,
  durationText,
  type IntervalField,
} from "../domain/cycleEditing.ts";
import {
  DURATION_UNITS,
  type DurationAmount,
  type DurationAnchor,
  durationChips,
  durationUnitLabel,
  readDuration,
  sameAmount,
} from "../domain/duration.ts";
import type { TrackScale } from "../domain/scale.ts";
import type { CycleInterval } from "../domain/types.ts";
import { Icon } from "../Icon.tsx";
import {
  anchorStyle,
  Chevron,
  Popover,
  type PopoverControl,
  usePopover,
} from "./controls.tsx";

function parseCount(text: string): number | null {
  if (!/^\d+$/.test(text)) {
    return null;
  }
  const count = Number.parseInt(text, 10);
  return count >= 1 ? count : null;
}

function DurationPicker(props: {
  readonly popover: PopoverControl;
  readonly interval: CycleInterval;
  readonly scale: TrackScale;
  readonly anchor: DurationAnchor;
  readonly onChange: (
    amount: DurationAmount,
    anchor: DurationAnchor,
  ) => string | null;
}) {
  const [amount, setAmount] = useState(
    () => readDuration(props.interval).amount,
  );
  const [anchor, setAnchor] = useState(props.anchor);
  const [draft, setDraft] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const isOpen = props.popover.isOpen;
  const intervalRef = useRef(props.interval);
  const anchorRef = useRef(props.anchor);
  intervalRef.current = props.interval;
  anchorRef.current = props.anchor;

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setAmount(readDuration(intervalRef.current).amount);
    setAnchor(anchorRef.current);
    setDraft(null);
    setRefusal(null);
  }, [isOpen]);

  const commit = (next: DurationAmount, nextAnchor: DurationAnchor) => {
    if (sameAmount(next, amount) && nextAnchor === anchor) {
      setAmount(next);
      setDraft(null);
      setRefusal(null);
      return;
    }
    const refused = props.onChange(next, nextAnchor);
    setRefusal(refused);
    if (refused === null) {
      setAmount(next);
      setAnchor(nextAnchor);
    }
    setDraft(null);
  };

  const chooseCount = (count: number) => {
    commit({ count, unit: amount.unit }, anchor);
  };

  return (
    <Popover
      label="Duration"
      popover={props.popover}
      className="wt-duration-picker"
    >
      <div className="wt-duration-stepper">
        <button
          type="button"
          className="wt-duration-step"
          aria-label="Decrease duration"
          disabled={amount.count <= 1}
          onClick={() => {
            chooseCount(amount.count - 1);
          }}
        >
          −
        </button>
        <input
          type="text"
          inputMode="numeric"
          role="spinbutton"
          aria-label="Duration count"
          aria-valuemin={1}
          aria-valuenow={amount.count}
          data-autofocus
          value={draft ?? String(amount.count)}
          onFocus={(event) => {
            event.currentTarget.select();
          }}
          onChange={(event) => {
            const text = event.currentTarget.value.replace(/\D/g, "");
            setDraft(text);
            const parsed = parseCount(text);
            if (parsed !== null && parsed !== amount.count) {
              chooseCount(parsed);
            }
          }}
          onBlur={() => {
            setDraft(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              setDraft(null);
            } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              const direction = event.key === "ArrowUp" ? 1 : -1;
              chooseCount(Math.max(1, amount.count + direction));
            }
          }}
        />
        <button
          type="button"
          className="wt-duration-step"
          aria-label="Increase duration"
          onClick={() => {
            chooseCount(amount.count + 1);
          }}
        >
          <Icon name="plus" sizePx={12} />
        </button>
      </div>
      <fieldset className="wt-duration-units">
        <legend className="wt-visually-hidden">Unit</legend>
        {DURATION_UNITS.map((unit) => (
          <button
            key={unit}
            type="button"
            className="wt-duration-unit"
            aria-pressed={amount.unit === unit}
            onClick={() => {
              commit({ count: amount.count, unit }, anchor);
            }}
          >
            {durationUnitLabel(unit)}
          </button>
        ))}
      </fieldset>
      <div className="wt-duration-chips">
        {durationChips(props.scale).map((chip) => (
          <button
            key={chip.label}
            type="button"
            className="wt-picker-shortcut"
            aria-pressed={sameAmount(amount, chip.amount)}
            onClick={() => {
              commit(chip.amount, anchor);
            }}
          >
            {chip.label}
          </button>
        ))}
      </div>
      {refusal === null ? null : (
        <p className="wt-refusal" role="alert">
          {refusal}
        </p>
      )}
      <fieldset className="wt-duration-anchor">
        <legend className="wt-visually-hidden">Anchor</legend>
        {(
          [
            ["start", "From Start"],
            ["end", "Until End"],
          ] satisfies readonly (readonly [DurationAnchor, string])[]
        ).map(([edge, label]) => (
          <button
            key={edge}
            type="button"
            className="wt-duration-anchor-edge"
            aria-pressed={anchor === edge}
            onClick={() => {
              setAnchor(edge);
            }}
          >
            {label}
          </button>
        ))}
      </fieldset>
    </Popover>
  );
}

export function DurationField(props: {
  readonly interval: CycleInterval;
  readonly scale: TrackScale;
  readonly anchor: DurationAnchor;
  readonly pulse: {
    readonly field: IntervalField;
    readonly count: number;
  } | null;
  readonly onChange: (
    amount: DurationAmount,
    anchor: DurationAnchor,
  ) => string | null;
}) {
  const picker = usePopover();
  const trigger = useRef<HTMLButtonElement | null>(null);
  const text = durationText(durationMs(props.interval));
  return (
    <div className="wt-form-cell">
      <span className="wt-label">Duration</span>
      <button
        ref={trigger}
        type="button"
        className="wt-modal-field wt-modal-field-button"
        data-field="duration"
        data-pulse={
          props.pulse?.field === "duration" ? props.pulse.count % 2 : undefined
        }
        aria-label={`Duration: ${text}`}
        aria-haspopup="dialog"
        aria-expanded={picker.isOpen}
        popoverTarget={picker.id}
        style={anchorStyle(picker.anchorName)}
      >
        <span>{text}</span>
        <Chevron isOpen={picker.isOpen} />
      </button>
      <DurationPicker
        popover={picker}
        interval={props.interval}
        scale={props.scale}
        anchor={props.anchor}
        onChange={props.onChange}
      />
      <DurationFocus isOpen={picker.isOpen} trigger={trigger} />
    </div>
  );
}

function DurationFocus(props: {
  readonly isOpen: boolean;
  readonly trigger: { readonly current: HTMLButtonElement | null };
}) {
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !props.isOpen) {
      props.trigger.current?.focus();
    }
    wasOpen.current = props.isOpen;
  }, [props.isOpen, props.trigger]);
  return null;
}
