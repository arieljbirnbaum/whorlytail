import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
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

const POPOVER_GAP_PX = 6;

export function Popover(props: {
  readonly label: string;
  readonly anchor: HTMLElement;
  readonly className: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const { anchor, onClose } = props;
  const ref = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const node = ref.current;
    if (node === null) {
      return;
    }
    node.showPopover();
    const place = () => {
      const box = anchor.getBoundingClientRect();
      const width = node.offsetWidth;
      const height = node.offsetHeight;
      const left = Math.max(
        POPOVER_GAP_PX,
        Math.min(box.left, window.innerWidth - width - POPOVER_GAP_PX),
      );
      const ceiling =
        (document.querySelector(".wt-topbar")?.getBoundingClientRect().bottom ??
          0) + POPOVER_GAP_PX;
      const below = box.bottom + POPOVER_GAP_PX;
      const above = box.top - height - POPOVER_GAP_PX;
      const lowest = Math.max(
        ceiling,
        window.innerHeight - height - POPOVER_GAP_PX,
      );
      const top = below <= lowest ? below : above >= ceiling ? above : lowest;
      node.style.left = `${String(left)}px`;
      node.style.top = `${String(top)}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(node);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const first = node.querySelector<HTMLElement>(
      "[data-autofocus], input, button:not(:disabled)",
    );
    (first ?? node).focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      if (node.matches(":popover-open")) {
        node.hidePopover();
      }
    };
  }, [anchor]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const { target } = event;
      if (
        target instanceof Node &&
        !ref.current?.contains(target) &&
        !anchor.contains(target)
      ) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const node = ref.current;
      if (
        event.key === "Escape" &&
        node !== null &&
        node.querySelector(".wt-popover") === null
      ) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        anchor.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [anchor, onClose]);

  return (
    <div
      ref={ref}
      popover="manual"
      role="dialog"
      aria-label={props.label}
      tabIndex={-1}
      className={`wt-popover ${props.className}`}
    >
      {props.children}
    </div>
  );
}

export function usePopover() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const closeRef = useRef(() => {
    setAnchor(null);
  });
  return {
    anchor,
    isOpen: anchor !== null,
    toggle: (element: HTMLElement) => {
      setAnchor((current) => (current === null ? element : null));
    },
    close: closeRef.current,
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
  readonly anchor: HTMLElement;
  readonly options: readonly MenuOption[];
  readonly emptyText: string;
  readonly onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const listId = useId();
  const needle = query.trim().toLowerCase();
  const shown = props.options.filter((option) =>
    `${option.label} ${option.detail ?? ""}`.toLowerCase().includes(needle),
  );
  return (
    <Popover
      label={props.label}
      anchor={props.anchor}
      className="wt-option-menu"
      onClose={props.onClose}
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
                props.onClose();
                props.anchor.focus();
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
        onClick={(event) => {
          popover.toggle(event.currentTarget);
        }}
      >
        {props.children}
      </button>
      {popover.anchor === null ? null : (
        <OptionMenu
          label={props.label}
          anchor={popover.anchor}
          options={props.options()}
          emptyText={props.emptyText}
          onClose={popover.close}
        />
      )}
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
