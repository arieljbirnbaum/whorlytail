import { useId, useState } from "react";
import { Icon } from "../../Icon.tsx";
import { setTheme, THEMES, useTheme } from "../../preferences/theme.ts";
import { useAppSelector } from "../../store/hooks.ts";

export function AccountMenu(props: {
  /** False beside a control that shows the mark already. */
  readonly hasMark: boolean;
  readonly onSignOut: () => void;
}) {
  const menuId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const account = useAppSelector((state) => state.sync.account);
  const theme = useTheme();
  return (
    <>
      <button
        type="button"
        className="wt-account-trigger"
        data-mark={props.hasMark}
        aria-expanded={isOpen}
        popoverTarget={menuId}
      >
        {props.hasMark ? <Icon name="mark" sizePx={46} /> : null}
        <span className="wt-visually-hidden">Whorlytail</span>
        <span className="wt-account-pip">
          <span className="wt-chevron" data-open={isOpen}>
            <Icon name="chevron" sizePx={props.hasMark ? 10 : 12} />
          </span>
        </span>
      </button>
      <div
        id={menuId}
        popover="auto"
        className="wt-account-menu"
        onToggle={(event) => {
          setIsOpen(event.newState === "open");
        }}
      >
        {account.kind === "present" ? <p>{account.username}</p> : null}
        <div className="wt-theme-row">
          <span id={`${menuId}-theme`}>Theme</span>
          <fieldset
            className="wt-theme-swatches"
            aria-labelledby={`${menuId}-theme`}
          >
            {THEMES.map((option) => (
              <button
                key={option.id}
                type="button"
                className="wt-theme-swatch"
                data-theme={option.id}
                aria-label={option.label}
                title={option.label}
                aria-pressed={theme === option.id}
                onClick={() => {
                  setTheme(option.id);
                }}
              >
                <span className="wt-theme-color" />
                <span>{option.label}</span>
              </button>
            ))}
          </fieldset>
        </div>
        <button
          type="button"
          popoverTarget={menuId}
          popoverTargetAction="hide"
          onClick={props.onSignOut}
        >
          <Icon name="signout" sizePx={16} />
          Sign out
        </button>
      </div>
    </>
  );
}
