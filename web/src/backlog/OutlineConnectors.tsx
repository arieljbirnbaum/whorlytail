import type { GoalRow } from "../domain/goalTree.ts";
import type { GoalId } from "../domain/ids.ts";
import {
  type ContainmentGuide,
  type OutlineNode,
  outlineConnectors,
  type SequenceArrow,
} from "../domain/outlineConnectors.ts";
import type { PlanVisibility } from "../preferences/visibility.ts";

const STEP_PX = 28;
const GLYPH_CLEARANCE_PX = 7;
const TURN_RADIUS_PX = 4;
const ARROWHEAD_PX = 3;

type Placement = {
  readonly x: (column: number) => number;
  readonly y: (node: OutlineNode) => number;
};

function placement(rows: readonly GoalRow[], edited: GoalId | null): Placement {
  const editedRow = rows.findIndex((row) => row.goal.goal === edited);
  return {
    x: (column) => (column + 0.5) * STEP_PX,
    y: (node) => {
      const barRows = editedRow >= 0 && node.row > editedRow ? 1 : 0;
      return (node.row + barRows + 0.5) * STEP_PX;
    },
  };
}

function point(x: number, y: number): string {
  return `${String(x)} ${String(y)}`;
}

function guidePath(guide: ContainmentGuide, at: Placement): string {
  const last = guide.turns.at(-1);
  if (last === undefined) {
    return "";
  }
  const trunk = at.x(guide.column);
  const end = at.x(guide.column + 1) - GLYPH_CLEARANCE_PX;
  const top = at.y(guide.parent) + GLYPH_CLEARANCE_PX;
  const bottom = at.y(last);
  const corner = `M ${point(trunk, top)} V ${String(bottom - TURN_RADIUS_PX)} Q ${point(trunk, bottom)} ${point(trunk + TURN_RADIUS_PX, bottom)} H ${String(end)}`;
  const branches = guide.turns
    .slice(0, -1)
    .map((turn) => `M ${point(trunk, at.y(turn))} H ${String(end)}`);
  return [corner, ...branches].join(" ");
}

function arrowPath(arrow: SequenceArrow, at: Placement): string {
  const x = at.x(arrow.column);
  const top = at.y(arrow.from) + GLYPH_CLEARANCE_PX;
  const tip = at.y(arrow.to) - GLYPH_CLEARANCE_PX;
  const wing = tip - ARROWHEAD_PX;
  return `M ${point(x, top)} V ${String(tip)} M ${point(x - ARROWHEAD_PX, wing)} L ${point(x, tip)} L ${point(x + ARROWHEAD_PX, wing)}`;
}

export function OutlineConnectors(props: {
  readonly rows: readonly GoalRow[];
  readonly edited: GoalId | null;
  readonly visibility: PlanVisibility;
}) {
  const { guides, arrows } = outlineConnectors(props.rows);
  const at = placement(props.rows, props.edited);
  return (
    <svg
      className="wt-outline-connectors"
      data-visibility={props.visibility}
      aria-hidden="true"
    >
      {guides.map((guide) => (
        <path
          key={guide.parent.goal}
          className="wt-outline-guide"
          data-guide={guide.parent.goal}
          d={guidePath(guide, at)}
        />
      ))}
      {arrows.map((arrow) => (
        <path
          key={arrow.to.goal}
          className="wt-outline-arrow"
          data-step={arrow.to.goal}
          d={arrowPath(arrow, at)}
        />
      ))}
    </svg>
  );
}
