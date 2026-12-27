import { useId } from "react";
import type { ConflictView, FieldValue } from "../../replica/describe.ts";
import type { ConflictChoice } from "../workspaceRepository.ts";

function ConflictVersion(props: {
  readonly heading: string;
  readonly side: ConflictChoice;
  readonly fields: readonly FieldValue[];
}) {
  return (
    <section className="wt-conflict-version" data-side={props.side}>
      <h3>{props.heading}</h3>
      <dl>
        {props.fields.map((field) => (
          <div key={`${field.label}:${field.value}`}>
            {field.label === "" ? null : <dt>{field.label}</dt>}
            <dd>{field.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function ConflictCard(props: {
  readonly id: string;
  readonly conflict: ConflictView;
  readonly count: number;
  readonly onResolve: (id: string, choice: ConflictChoice) => void;
}) {
  const { conflict } = props;
  const headingId = useId();
  return (
    <article
      id={props.id}
      className="wt-conflict-card"
      aria-labelledby={headingId}
    >
      <header>
        <h2 id={headingId}>{conflict.subject}</h2>
        <span className="wt-conflict-count">1 of {props.count}</span>
      </header>
      <ConflictVersion
        heading="Your change"
        side="mine"
        fields={conflict.mine}
      />
      <ConflictVersion
        heading="Server version"
        side="server"
        fields={conflict.server}
      />
      <footer>
        <button
          type="button"
          className="wt-conflict-choice"
          data-choice="server"
          onClick={() => {
            props.onResolve(conflict.id, "server");
          }}
        >
          Use server's
        </button>
        <button
          type="button"
          className="wt-conflict-choice"
          data-choice="mine"
          onClick={() => {
            props.onResolve(conflict.id, "mine");
          }}
        >
          Keep mine
        </button>
      </footer>
    </article>
  );
}
