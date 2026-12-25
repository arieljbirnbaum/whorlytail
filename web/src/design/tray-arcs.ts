import type { DependencyEdge } from "../domain/dependencies.ts";

export type TrayCardBox = {
  readonly right: number;
  readonly midY: number;
};

export type TrayArc = {
  readonly key: string;
  readonly d: string;
};

export function trayArcs(input: {
  readonly edges: readonly DependencyEdge[];
  readonly cards: ReadonlyMap<string, TrayCardBox>;
  readonly gutterX: number;
  readonly maxX: number;
}): TrayArc[] {
  const gutterX = Math.min(input.gutterX, input.maxX);
  const arcs: TrayArc[] = [];
  for (const edge of input.edges) {
    const from = input.cards.get(edge.blocker);
    const to = input.cards.get(edge.blocked);
    if (from === undefined || to === undefined) continue;
    const startX = Math.min(from.right, gutterX);
    const endX = Math.min(to.right, gutterX);
    arcs.push({
      key: `${edge.blocker}\0${edge.blocked}`,
      d: `M ${startX} ${from.midY} C ${gutterX} ${from.midY}, ${gutterX} ${to.midY}, ${endX} ${to.midY}`,
    });
  }
  return arcs;
}
