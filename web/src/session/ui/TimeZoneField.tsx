import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../Icon.tsx";
import {
  availableTimeZones,
  matchingTimeZones,
  timeZoneLabel,
} from "../timeZones.ts";
import { Field } from "./fields.tsx";
import type { Submission } from "./useSubmission.ts";

type Search = {
  readonly text: string;
  readonly matches: readonly string[];
  readonly active: number;
};

export function TimeZoneField(props: {
  readonly submission: Submission;
  readonly ownZone: string;
  readonly nowMs: number;
  readonly value: string;
  readonly onChange: (timeZone: string) => void;
}) {
  const { submission, nowMs, value } = props;
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const [timeZones] = useState(() => availableTimeZones(props.ownZone));
  const [search, setSearch] = useState<Search | null>(null);

  const isOpen = search !== null;
  const active = search?.active ?? 0;
  useEffect(() => {
    if (isOpen) {
      list.current?.children.item(active)?.scrollIntoView({ block: "nearest" });
    }
  }, [isOpen, active]);

  const open = (): void => {
    setSearch({
      text: "",
      matches: timeZones,
      active: Math.max(timeZones.indexOf(value), 0),
    });
  };
  const choose = (timeZone: string | undefined): void => {
    if (timeZone !== undefined) {
      submission.forget("timeZone");
      props.onChange(timeZone);
    }
    setSearch(null);
  };
  const move = (step: 1 | -1): void => {
    if (search === null) {
      open();
    } else if (search.matches.length > 0) {
      const { length } = search.matches;
      setSearch({ ...search, active: (active + step + length) % length });
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      move(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter" && search !== null) {
      event.preventDefault();
      choose(search.matches[active]);
    } else if (event.key === "Escape" && search !== null) {
      event.preventDefault();
      setSearch(null);
    }
  };

  const optionId = (index: number): string => `${listId}-${index}`;

  return (
    <Field
      field="timeZone"
      label="Time zone"
      hint="Auto-detected · searchable"
      submission={submission}
    >
      {(links) => (
        <div className="wt-input-frame">
          <input
            {...links}
            className="wt-input"
            type="text"
            role="combobox"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-expanded={isOpen}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={
              search?.matches[active] === undefined
                ? undefined
                : optionId(active)
            }
            placeholder={timeZoneLabel(value, nowMs)}
            value={search?.text ?? timeZoneLabel(value, nowMs)}
            onClick={() => {
              if (!isOpen) {
                open();
              }
            }}
            onChange={(event) => {
              const text = event.target.value;
              setSearch({
                text,
                matches: matchingTimeZones(timeZones, text),
                active: 0,
              });
            }}
            onFocus={(event) => {
              event.target.select();
            }}
            onBlur={() => {
              setSearch(null);
            }}
            onKeyDown={onKeyDown}
          />
          <span className="wt-input-icon wt-chevron" data-open={isOpen}>
            <Icon name="chevron" sizePx={12} />
          </span>
          <div
            ref={list}
            id={listId}
            role="listbox"
            aria-label="Time zones"
            className="wt-options"
            hidden={!isOpen}
          >
            {search?.matches.map((timeZone, index) => (
              <div
                key={timeZone}
                id={optionId(index)}
                role="option"
                tabIndex={-1}
                aria-selected={timeZone === value}
                data-active={index === active}
                onPointerDown={(event) => {
                  event.preventDefault();
                }}
                onClick={() => {
                  choose(timeZone);
                }}
                onKeyDown={onKeyDown}
              >
                {timeZoneLabel(timeZone, nowMs)}
              </div>
            ))}
            {search?.matches.length === 0 ? (
              <p className="wt-options-empty">No match</p>
            ) : null}
          </div>
        </div>
      )}
    </Field>
  );
}
