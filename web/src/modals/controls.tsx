import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { IconName } from "../../../design/src/icons.ts";
import { Icon } from "../Icon.tsx";

export function IconButton(props: {
  readonly icon: IconName;
  readonly label: string;
  readonly className: string;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`wt-icon-button ${props.className}`}
      aria-label={props.label}
      title={props.label}
      onClick={props.onClick}
    >
      <Icon name={props.icon} sizePx={15} />
    </button>
  );
}

export function Chevron(props: { readonly isOpen: boolean }) {
  return (
    <span className="wt-chevron" data-open={props.isOpen}>
      <Icon name="chevron" sizePx={11} />
    </span>
  );
}

type Draft = { readonly text: string } | null;

/**
 * Saves on blur and on Enter. While the field holds no unsaved text it follows
 * the stored value, so undo shows through.
 */
export function SavedField(props: {
  readonly label: string;
  readonly value: string;
  readonly placeholder: string;
  readonly className: string;
  readonly multiline: boolean;
  readonly onSave: (text: string) => void;
}) {
  const [draft, setDraft] = useState<Draft>(null);
  const draftRef = useRef<Draft>(null);
  const saveRef = useRef(props.onSave);
  saveRef.current = props.onSave;

  const commit = () => {
    const pending = draftRef.current;
    draftRef.current = null;
    setDraft(null);
    if (pending !== null) {
      saveRef.current(pending.text);
    }
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;

  useEffect(
    () => () => {
      const pending = draftRef.current;
      draftRef.current = null;
      if (pending !== null) {
        saveRef.current(pending.text);
      }
    },
    [],
  );

  const change = (text: string) => {
    const next = { text };
    draftRef.current = next;
    setDraft(next);
  };

  const shared = {
    "aria-label": props.label,
    className: props.className,
    placeholder: props.placeholder,
    value: draft?.text ?? props.value,
    "data-saved": draft === null,
    onBlur: () => {
      commitRef.current();
    },
  };

  return props.multiline ? (
    <textarea
      {...shared}
      rows={2}
      onChange={(event) => {
        change(event.currentTarget.value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          commitRef.current();
        }
      }}
    />
  ) : (
    <input
      {...shared}
      type="text"
      onChange={(event) => {
        change(event.currentTarget.value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commitRef.current();
        }
      }}
    />
  );
}

export type PopoverControl = {
  readonly id: string;
  readonly anchorName: string;
  readonly isOpen: boolean;
  readonly setOpen: (isOpen: boolean) => void;
  readonly hide: () => void;
};

export function anchorStyle(anchorName: string): CSSProperties {
  return { anchorName };
}

function popoverStyle(positionAnchor: string): CSSProperties {
  return { positionAnchor };
}

function hidePopover(id: string): void {
  const node = document.getElementById(id);
  if (node instanceof HTMLElement && node.matches(":popover-open")) {
    node.hidePopover();
  }
}

export function Popover(props: {
  readonly label: string;
  readonly popover: PopoverControl;
  readonly className: string;
  readonly onBeforeToggle: ((opening: boolean) => void) | null;
  readonly children: ReactNode;
}) {
  const { popover } = props;
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!popover.isOpen) {
      return;
    }
    const node = ref.current;
    if (node === null) {
      return;
    }
    const first = node.querySelector<HTMLElement>(
      "[data-autofocus], input, button:not(:disabled)",
    );
    (first ?? node).focus({ preventScroll: true });
  }, [popover.isOpen]);

  return (
    <div
      ref={ref}
      id={popover.id}
      popover="auto"
      role="dialog"
      aria-label={props.label}
      tabIndex={-1}
      className={`wt-popover ${props.className}`}
      style={popoverStyle(popover.anchorName)}
      onBeforeToggle={(event) => {
        if (
          props.onBeforeToggle !== null &&
          event.target === event.currentTarget
        ) {
          props.onBeforeToggle(event.newState === "open");
        }
      }}
      onToggle={(event) => {
        popover.setOpen(event.currentTarget.matches(":popover-open"));
      }}
    >
      {props.children}
    </div>
  );
}

export function usePopover(): PopoverControl {
  const rawId = useId();
  const [isOpen, setOpen] = useState(false);
  const id = `wt-popover-${rawId.replace(/:/g, "")}`;
  return {
    id,
    anchorName: `--${id}`,
    isOpen,
    setOpen,
    hide: () => {
      hidePopover(id);
    },
  };
}
export type MenuOption = {
  readonly id: string;
  readonly label: string;
  readonly detail: string | null;
  readonly icon: IconName | null;
  readonly isSelected: boolean;
  readonly onChoose: () => void;
};

const SEARCH_THRESHOLD = 8;

export function OptionMenu(props: {
  readonly label: string;
  readonly popover: PopoverControl;
  readonly options: readonly MenuOption[];
  readonly emptyText: string;
}) {
  const [query, setQuery] = useState("");
  const listId = useId();
  const needle = query.trim().toLowerCase();
  const shown = props.options.filter((option) =>
    `${option.label} ${option.detail ?? ""}`.toLowerCase().includes(needle),
  );
  useEffect(() => {
    if (!props.popover.isOpen) {
      setQuery("");
    }
  }, [props.popover.isOpen]);
  return (
    <Popover
      label={props.label}
      popover={props.popover}
      className="wt-option-menu"
      onBeforeToggle={null}
    >
      {props.options.length > SEARCH_THRESHOLD ? (
        <input
          type="search"
          className="wt-menu-search"
          aria-label={`Search ${props.label.toLowerCase()}`}
          aria-controls={listId}
          value={query}
          data-autofocus
          onChange={(event) => {
            setQuery(event.currentTarget.value);
          }}
        />
      ) : null}
      <ul id={listId} className="wt-option-list">
        {shown.map((option) => (
          <li key={option.id}>
            <button
              type="button"
              className="wt-option"
              aria-pressed={option.isSelected}
              onClick={() => {
                props.popover.hide();
                option.onChoose();
              }}
            >
              {option.icon === null ? null : (
                <Icon name={option.icon} sizePx={13} />
              )}
              <span className="wt-option-label">{option.label}</span>
              {option.detail === null ? null : (
                <span className="wt-option-detail">{option.detail}</span>
              )}
              {option.isSelected ? <Icon name="check" sizePx={12} /> : null}
            </button>
          </li>
        ))}
      </ul>
      {shown.length === 0 ? (
        <p className="wt-menu-empty">{props.emptyText}</p>
      ) : null}
    </Popover>
  );
}

export function MenuButton(props: {
  readonly label: string;
  readonly className: string;
  readonly options: () => readonly MenuOption[];
  readonly emptyText: string;
  readonly children: ReactNode;
}) {
  const popover = usePopover();
  return (
    <>
      <button
        type="button"
        className={props.className}
        aria-label={props.label}
        aria-haspopup="dialog"
        aria-expanded={popover.isOpen}
        popoverTarget={popover.id}
        style={anchorStyle(popover.anchorName)}
      >
        {props.children}
      </button>
      <OptionMenu
        label={props.label}
        popover={popover}
        options={props.options()}
        emptyText={props.emptyText}
      />
    </>
  );
}

export function InlineCreate(props: {
  readonly label: string;
  readonly onCreate: (title: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const draftRef = useRef<string | null>(null);
  const update = (next: string | null) => {
    draftRef.current = next;
    setDraft(next);
  };
  const finish = () => {
    const title = draftRef.current?.trim() ?? "";
    update(null);
    if (title.length > 0) {
      props.onCreate(title);
    }
  };
  return draft === null ? (
    <button
      type="button"
      className="wt-inline-add"
      onClick={() => {
        update("");
      }}
    >
      <Icon name="plus" sizePx={11} />
      {props.label}
    </button>
  ) : (
    <input
      type="text"
      className="wt-modal-field wt-inline-create"
      aria-label={props.label}
      value={draft}
      ref={focusOnMount}
      onChange={(event) => {
        update(event.currentTarget.value);
      }}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          finish();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          update(null);
        }
      }}
    />
  );
}

export function focusOnMount(node: HTMLElement | null): void {
  node?.focus();
}
