import { useId, useState } from "react";
import { Icon } from "../../Icon.tsx";
import { useAppSelector } from "../../store/hooks.ts";

export function AccountMenu(props: {
  /** False beside a control that shows the mark already. */
  readonly hasMark: boolean;
  readonly onSignOut: () => void;
}) {
  const menuId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const account = useAppSelector((state) => state.sync.account);
  return (
    <>
      <button
        type="button"
        className="wt-account-trigger"
        aria-expanded={isOpen}
        popoverTarget={menuId}
      >
        {props.hasMark ? <Icon name="mark" sizePx={22} /> : null}
        <span className="wt-wordmark">Whorlytail</span>
        <span className="wt-chevron" data-open={isOpen}>
          <Icon name="chevron" sizePx={12} />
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
