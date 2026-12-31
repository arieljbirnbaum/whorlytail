import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../Icon.tsx";
import { useWorkspaceEditor } from "../modals/WorkspaceEditor.tsx";
import { useEscapeWhile } from "../ui/useEscape.ts";
import {
  activeCycle,
  appendRemarkChange,
  type CycleLogChoice,
  cycleChoices,
  remarksForChoice,
  removeRemarkChange,
  sameCycleChoice,
} from "./cycleLog.ts";

function stamp(atMs: number): string {
  return new Date(atMs).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CycleLog(props: {
  readonly nowMs: number;
  readonly mobile: boolean;
  readonly open: boolean;
  readonly composerFocus: boolean;
  readonly onOpen: () => void;
  readonly onClose: () => void;
}) {
  const editor = useWorkspaceEditor();
  const choices = useMemo(
    () => cycleChoices(editor.contents),
    [editor.contents],
  );
  const fallback = activeCycle(editor.contents, props.nowMs);
  const [selected, setSelected] = useState<CycleLogChoice | null>(null);
  const current =
    (selected === null
      ? undefined
      : choices.find((choice) => sameCycleChoice(choice, selected))) ??
    fallback;
  const [draft, setDraft] = useState("");
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const remarks =
    current === null ? [] : remarksForChoice(editor.contents, current);

  useEscapeWhile(props.mobile && props.open, props.onClose);

  useEffect(() => {
    if (props.open && props.composerFocus) {
      composerRef.current?.focus();
    }
  }, [props.open, props.composerFocus]);

  useEffect(() => {
    if (fallback !== null && selected === null) {
      setSelected(fallback);
    }
  }, [fallback, selected]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (current === null || text.length === 0) {
      return;
    }
    const refused = editor.edit([
      appendRemarkChange(current.plan, current.cycle, {
        atMs: Date.now(),
        text,
      }),
    ]);
    if (refused === null) {
      setDraft("");
    }
  };

  const body = (
    <div className="wt-cycle-log-body">
      <header className="wt-cycle-log-header">
        <h2>Cycle Log</h2>
        <button
          type="button"
          className="wt-cycle-log-collapse"
          aria-label={props.open ? "Collapse Cycle Log" : "Expand Cycle Log"}
          onClick={props.open ? props.onClose : props.onOpen}
        >
          <Icon name="chevron" sizePx={12} />
        </button>
      </header>
      {current === null ? (
        <p className="wt-cycle-log-empty">No cycles yet</p>
      ) : (
        <>
          <label className="wt-cycle-log-cycle">
            <span className="wt-visually-hidden">Cycle</span>
            <select
              value={current.key}
              onChange={(event) => {
                const next = choices.find(
                  (choice) => choice.key === event.target.value,
                );
                if (next !== undefined) {
                  setSelected(next);
                }
              }}
            >
              {choices.map((choice) => (
                <option key={choice.key} value={choice.key}>
                  {choice.title}
                </option>
              ))}
            </select>
          </label>
          <form className="wt-cycle-log-composer" onSubmit={submit}>
            <textarea
              ref={composerRef}
              value={draft}
              rows={2}
              aria-label="Cycle note"
              placeholder="Note"
              onChange={(event) => {
                setDraft(event.target.value);
              }}
            />
            <button type="submit" className="wt-cycle-log-add">
              <Icon name="plus" sizePx={12} />
              Log note
            </button>
          </form>
          <ol className="wt-cycle-log-list">
            {remarks.map((remark) => (
              <li
                key={`${current.cycle}:${String(remark.atMs)}:${remark.text}`}
                className="wt-cycle-log-entry"
              >
                <p>{remark.text}</p>
                <div className="wt-cycle-log-meta">
                  <time dateTime={new Date(remark.atMs).toISOString()}>
                    {stamp(remark.atMs)}
                  </time>
                  <button
                    type="button"
                    className="wt-cycle-log-delete"
                    aria-label="Delete note"
                    onClick={() => {
                      editor.edit([
                        removeRemarkChange(current.plan, current.cycle, remark),
                      ]);
                    }}
                  >
                    <Icon name="trash" sizePx={12} />
                  </button>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );

  if (props.mobile) {
    return (
      <>
        {props.open ? (
          <div
            className="wt-cycle-log-scrim"
            aria-hidden="true"
            onClick={props.onClose}
          />
        ) : null}
        <aside
          className="wt-cycle-log wt-cycle-log-drawer"
          data-open={props.open}
          aria-label="Cycle Log"
          inert={!props.open}
        >
          {body}
        </aside>
      </>
    );
  }

  return (
    <aside
      className="wt-cycle-log"
      data-open={props.open}
      aria-label="Cycle Log"
    >
      {props.open ? body : null}
    </aside>
  );
}
