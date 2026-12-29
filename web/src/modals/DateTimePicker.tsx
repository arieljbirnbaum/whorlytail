import { useState } from "react";
import type { TrackScale } from "../domain/scale.ts";
import { type DateTime, instantMs } from "../domain/time.ts";
import {
  type ClockInstance,
  clockShortcuts,
  clockText,
  dateText,
  dateTimeOf,
  dateZone,
  monthDays,
  readClock,
  sameDay,
  shiftClock,
  type WallClock,
  wallClockAt,
  wallClockOf,
} from "../domain/wallClock.ts";
import { Icon } from "../Icon.tsx";
import { Chevron, MenuButton, Popover } from "./controls.tsx";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);
const MINUTE_STEP = 5;

function monthName(month: number): string {
  return dateText(
    { year: 2000, month, day: 1, hour: 0, minute: 0 },
    { month: "short" },
  );
}

function padded(value: number): string {
  return String(value).padStart(2, "0");
}

function TimeField(props: {
  readonly label: string;
  readonly value: number;
  readonly limit: number;
  readonly step: number;
  readonly onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const wrap = (value: number) => (value + props.limit) % props.limit;
  const commit = () => {
    if (draft === null) {
      return;
    }
    setDraft(null);
    const parsed = Number.parseInt(draft, 10);
    if (
      !Number.isNaN(parsed) &&
      parsed < props.limit &&
      parsed !== props.value
    ) {
      props.onChange(parsed);
    }
  };
  return (
    <div className="wt-time-field">
      <input
        type="text"
        inputMode="numeric"
        role="spinbutton"
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={props.limit - 1}
        aria-valuenow={props.value}
        maxLength={2}
        value={draft ?? padded(props.value)}
        onFocus={(event) => {
          event.currentTarget.select();
        }}
        onChange={(event) => {
          setDraft(event.currentTarget.value.replace(/\D/g, ""));
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            setDraft(null);
            const direction = event.key === "ArrowUp" ? 1 : -1;
            props.onChange(wrap(props.value + direction * props.step));
          }
        }}
      />
      <div className="wt-time-steps">
        <button
          type="button"
          tabIndex={-1}
          className="wt-time-step"
          aria-label={`Later ${props.label.toLowerCase()}`}
          onClick={() => {
            props.onChange(wrap(props.value + props.step));
          }}
        >
          <Icon name="arrow-left" sizePx={10} />
        </button>
        <button
          type="button"
          tabIndex={-1}
          className="wt-time-step"
          aria-label={`Earlier ${props.label.toLowerCase()}`}
          onClick={() => {
            props.onChange(wrap(props.value - props.step));
          }}
        >
          <Icon name="arrow-right" sizePx={10} />
        </button>
      </div>
    </div>
  );
}

function instanceText(instance: ClockInstance, isSkipped: boolean): string {
  const zone = `${instance.zoneName} (${instance.offset})`;
  return isSkipped ? `${clockText(instance.shown)} ${zone}` : zone;
}

export function DateTimePicker(props: {
  readonly label: string;
  readonly anchor: HTMLElement;
  readonly value: DateTime | null;
  readonly fallback: DateTime;
  readonly scale: TrackScale;
  readonly onChange: (value: DateTime) => string | null;
  readonly onClear: (() => void) | null;
  readonly onClose: () => void;
}) {
  const shown = props.value ?? props.fallback;
  const zone = dateZone(shown);
  const [requested, setRequested] = useState<WallClock>(() =>
    wallClockOf(shown),
  );
  const [month, setMonth] = useState({
    year: requested.year,
    month: requested.month,
  });
  const now = wallClockAt(Date.now(), zone);
  const reading = readClock(requested, zone);
  const currentMs = instantMs(shown);

  const [refusal, setRefusal] = useState<string | null>(null);

  const choose = (clock: WallClock) => {
    setMonth({ year: clock.year, month: clock.month });
    const refused = props.onChange(dateTimeOf(clock, zone, null));
    setRefusal(refused);
    if (refused === null) {
      setRequested(clock);
    }
  };

  const chooseInstance = (choice: "earlier" | "later") => {
    setRefusal(props.onChange(dateTimeOf(requested, zone, choice)));
  };

  const years = Array.from(
    { length: 11 },
    (_, index) => month.year - 5 + index,
  );
  const days = monthDays(month.year, month.month);

  return (
    <Popover
      label={props.label}
      anchor={props.anchor}
      className="wt-picker"
      onClose={props.onClose}
    >
      <div className="wt-picker-head">
        <MenuButton
          label="Month"
          className="wt-picker-select"
          emptyText=""
          options={() =>
            MONTHS.map((entry) => ({
              id: String(entry),
              label: monthName(entry),
              detail: null,
              icon: null,
              isSelected: entry === month.month,
              onChoose: () => {
                setMonth({ ...month, month: entry });
              },
            }))
          }
        >
          {monthName(month.month)}
          <Chevron isOpen={false} />
        </MenuButton>
        <MenuButton
          label="Year"
          className="wt-picker-select"
          emptyText=""
          options={() =>
            years.map((entry) => ({
              id: String(entry),
              label: String(entry),
              detail: null,
              icon: null,
              isSelected: entry === month.year,
              onChoose: () => {
                setMonth({ ...month, year: entry });
              },
            }))
          }
        >
          {month.year}
          <Chevron isOpen={false} />
        </MenuButton>
        <span className="wt-picker-zone">{zone}</span>
      </div>
      <div className="wt-picker-grid">
        {WEEKDAYS.map((weekday, index) => (
          <span
            key={`${weekday}${String(index)}`}
            className="wt-picker-weekday"
          >
            {weekday}
          </span>
        ))}
        {days.map((day) => (
          <button
            key={`${String(day.year)}-${String(day.month)}-${String(day.day)}`}
            type="button"
            className="wt-picker-day"
            data-outside={day.month !== month.month}
            data-today={sameDay(day, now)}
            aria-pressed={sameDay(day, requested)}
            aria-label={dateText(day, {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            onClick={() => {
              choose({
                ...requested,
                year: day.year,
                month: day.month,
                day: day.day,
              });
            }}
          >
            {padded(day.day)}
          </button>
        ))}
      </div>
      <fieldset className="wt-time-picker">
        <legend className="wt-visually-hidden">Time</legend>
        <TimeField
          label="Hour"
          value={requested.hour}
          limit={24}
          step={1}
          onChange={(hour) => {
            choose({ ...requested, hour });
          }}
        />
        <span aria-hidden="true">:</span>
        <TimeField
          label="Minute"
          value={requested.minute}
          limit={60}
          step={MINUTE_STEP}
          onChange={(minute) => {
            choose({ ...requested, minute });
          }}
        />
      </fieldset>
      {reading.kind === "single" ? null : (
        <fieldset className="wt-dst">
          <legend>
            {reading.kind === "repeated"
              ? `${clockText(requested)} occurs twice`
              : `${clockText(requested)} is skipped`}
          </legend>
          {(
            ["earlier", "later"] satisfies readonly ("earlier" | "later")[]
          ).map((choice, index) => (
            <button
              key={choice}
              type="button"
              className="wt-dst-instance"
              aria-pressed={reading[choice].instantMs === currentMs}
              onClick={() => {
                chooseInstance(choice);
              }}
            >
              {instanceText(reading[choice], reading.kind === "skipped")}
              {reading.kind === "repeated"
                ? index === 0
                  ? " · 1st"
                  : " · 2nd"
                : null}
            </button>
          ))}
        </fieldset>
      )}
      {refusal === null ? null : (
        <p className="wt-refusal" role="alert">
          {refusal}
        </p>
      )}
      <div className="wt-picker-foot">
        {clockShortcuts(now, props.scale).map((shortcut) => (
          <button
            key={shortcut.label}
            type="button"
            className="wt-picker-shortcut"
            onClick={() => {
              choose(shortcut.clock);
            }}
          >
            {shortcut.label}
          </button>
        ))}
        {props.onClear === null ? null : (
          <button
            type="button"
            className="wt-picker-clear"
            onClick={() => {
              props.onClear?.();
              props.onClose();
            }}
          >
            Clear
          </button>
        )}
      </div>
    </Popover>
  );
}

export function defaultDue(timeZone: string): DateTime {
  const today = wallClockAt(Date.now(), timeZone);
  return dateTimeOf(
    { ...shiftClock(today, { days: 1 }), hour: 17, minute: 0 },
    timeZone,
    null,
  );
}
