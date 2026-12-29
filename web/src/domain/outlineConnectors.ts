import type { GoalRow } from "./goalTree.ts";
import type { GoalId } from "./ids.ts";

export type OutlineNode = {
  readonly goal: GoalId;
  readonly row: number;
};

export type ContainmentGuide = {
  readonly parent: OutlineNode;
  readonly column: number;
  readonly turns: readonly OutlineNode[];
};

export type SequenceArrow = {
  readonly from: OutlineNode;
  readonly to: OutlineNode;
  readonly column: number;
};

export type OutlineConnectors = {
  readonly guides: readonly ContainmentGuide[];
  readonly arrows: readonly SequenceArrow[];
};

export function outlineConnectors(rows: readonly GoalRow[]): OutlineConnectors {
  const guides: ContainmentGuide[] = [];
  const arrows: SequenceArrow[] = [];
  const lastAtDepth: OutlineNode[] = [];
  const childrenOf = new Map<GoalId, OutlineNode[]>();
  const parents: { readonly node: OutlineNode; readonly column: number }[] = [];

  rows.forEach((row, index) => {
    const node = { goal: row.goal.goal, row: index };
    const before = lastAtDepth[row.depth];
    if (row.followsPrevious && before !== undefined) {
      arrows.push({ from: before, to: node, column: row.depth });
    }
    lastAtDepth.length = row.depth;
    lastAtDepth.push(node);

    const parent = row.depth > 0 ? lastAtDepth[row.depth - 1] : undefined;
    if (parent !== undefined && !row.followsPrevious) {
      const turns = childrenOf.get(parent.goal);
      if (turns === undefined) {
        childrenOf.set(parent.goal, [node]);
        parents.push({ node: parent, column: row.depth - 1 });
      } else {
        turns.push(node);
      }
    }
  });

  for (const parent of parents) {
    guides.push({
      parent: parent.node,
      column: parent.column,
      turns: childrenOf.get(parent.node.goal) ?? [],
    });
  }
  return { guides, arrows };
}
