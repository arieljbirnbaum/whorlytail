import { useCombobox } from "downshift";
import { useState } from "react";
import { Icon } from "../../Icon.tsx";
import {
  availableTimeZones,
  matchingTimeZones,
  timeZoneLabel,
} from "../timeZones.ts";
import { Field, type InputLinks } from "./fields.tsx";
import type { Submission } from "./useSubmission.ts";

type ComboboxProps = {
  readonly ownZone: string;
  readonly nowMs: number;
  readonly value: string;
  readonly onChange: (timeZone: string) => void;
};

function TimeZoneCombobox(
  props: ComboboxProps & { readonly links: InputLinks },
) {
  const { links, nowMs, value } = props;
  const [timeZones] = useState(() => availableTimeZones(props.ownZone));
  const [search, setSearch] = useState("");
  const matches = matchingTimeZones(timeZones, search);
  const {
    ControlledPropUpdatedSelectedItem,
    InputChange,
    InputKeyDownEnter,
    ItemClick,
  } = useCombobox.stateChangeTypes;
  const combobox = useCombobox<string>({
    items: [...matches],
    itemToString: (timeZone) => timeZone ?? "",
    inputId: links.id,
    initialInputValue: "",
    selectedItem: value,
    // Only Enter and a click choose. Anything else that closes the list keeps the zone.
    stateReducer: (state, { type, changes }) => {
      if (
        type === ControlledPropUpdatedSelectedItem ||
        (type === InputKeyDownEnter && matches.length === 0)
      ) {
        return state;
      }
      return {
        ...changes,
        highlightedIndex: type === InputChange ? 0 : changes.highlightedIndex,
        inputValue: changes.isOpen === true ? changes.inputValue : "",
        selectedItem:
          type === InputKeyDownEnter || type === ItemClick
            ? changes.selectedItem
            : state.selectedItem,
      };
    },
    onInputValueChange: (change) => {
      setSearch(change.inputValue);
    },
    onSelectedItemChange: ({ selectedItem }) => {
      props.onChange(selectedItem ?? value);
    },
  });
  const { isOpen, highlightedIndex, inputValue } = combobox;
  const label = timeZoneLabel(value, nowMs);

  return (
    <div className="wt-input-frame">
      <input
        {...combobox.getInputProps({
          onFocus: (event) => {
            event.currentTarget.select();
          },
          onKeyDown: (event) => {
            if (event.key === "Enter" && isOpen) {
              event.preventDefault();
            }
          },
        })}
        {...links}
        aria-labelledby={undefined}
        className="wt-input"
        type="text"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder={label}
        value={isOpen ? inputValue : label}
      />
      <span className="wt-input-icon wt-chevron" data-open={isOpen}>
        <Icon name="chevron" sizePx={12} />
      </span>
      <div
        {...combobox.getMenuProps({ "aria-label": "Time zones" })}
        className="wt-options"
        hidden={!isOpen}
      >
        {isOpen
          ? matches.map((timeZone, index) => (
              <div
                key={timeZone}
                {...combobox.getItemProps({ item: timeZone, index })}
                data-chosen={timeZone === value}
                data-active={index === highlightedIndex}
              >
                {timeZoneLabel(timeZone, nowMs)}
              </div>
            ))
          : null}
        {isOpen && matches.length === 0 ? (
          <p className="wt-options-empty">No match</p>
        ) : null}
      </div>
    </div>
  );
}

export function TimeZoneField(
  props: ComboboxProps & { readonly submission: Submission },
) {
  const { submission, onChange, ...combobox } = props;
  return (
    <Field
      field="timeZone"
      label="Time zone"
      hint="Auto-detected · searchable"
      submission={submission}
    >
      {(links) => (
        <TimeZoneCombobox
          {...combobox}
          links={links}
          onChange={(timeZone) => {
            submission.forget("timeZone");
            onChange(timeZone);
          }}
        />
      )}
    </Field>
  );
}
