import { z } from "zod";
import type { DependencyEdge } from "./dependencies.ts";

export const parentLinkSchema = z.strictObject({
  child: z.string(),
  parent: z.string(),
});

export type ParentLink = z.infer<typeof parentLinkSchema>;

export const parentLinkListSchema = z
  .array(parentLinkSchema)
  .superRefine((links, ctx) => {
    const seen = new Set<string>();
    for (const [index, link] of links.entries()) {
      if (seen.has(link.child)) {
        ctx.addIssue({
          code: "custom",
          message: "duplicate parent child",
          path: [index],
        });
        return;
      }
      seen.add(link.child);
    }
  });

export function sameParentLink(left: ParentLink, right: ParentLink): boolean {
  return left.child === right.child && left.parent === right.parent;
}

export function siblingIds(
  goal: string,
  parents: readonly ParentLink[],
  goals: ReadonlyMap<string, unknown>,
): readonly string[] {
  const parent = parentOf(goal, parents);
  const siblings: string[] = [];
  if (parent === null) {
    for (const id of goals.keys()) {
      if (parentOf(id, parents) === null) siblings.push(id);
    }
    return siblings;
  }
  for (const link of parents) {
    if (link.parent === parent) siblings.push(link.child);
  }
  return siblings;
}

export function childIds(
  goal: string,
  parents: readonly ParentLink[],
): readonly string[] {
  const children: string[] = [];
  for (const link of parents) {
    if (link.parent === goal) children.push(link.child);
  }
  return children;
}

export function parentOf(
  goal: string,
  parents: readonly ParentLink[],
): string | null {
  const link = parents.find((row) => row.child === goal);
  return link === undefined ? null : link.parent;
}

export function parentChain(
  goal: string,
  parents: readonly ParentLink[],
): readonly string[] {
  const chain: string[] = [];
  const seen = new Set<string>([goal]);
  let current = goal;
  for (;;) {
    const parent = parentOf(current, parents);
    if (parent === null) break;
    if (seen.has(parent)) break;
    seen.add(parent);
    chain.push(parent);
    current = parent;
  }
  chain.reverse();
  return chain;
}

export function descendantIds(
  goal: string,
  parents: readonly ParentLink[],
): ReadonlySet<string> {
  const children = new Map<string, string[]>();
  for (const link of parents) {
    const list = children.get(link.parent);
    if (list === undefined) children.set(link.parent, [link.child]);
    else list.push(link.child);
  }
  const found = new Set<string>();
  const stack = [...(children.get(goal) ?? [])];
  while (stack.length > 0) {
    const child = stack.pop();
    if (child === undefined) break;
    if (found.has(child)) continue;
    found.add(child);
    const nested = children.get(child);
    if (nested === undefined) continue;
    for (const next of nested) stack.push(next);
  }
  return found;
}

export function downstreamBlocks(
  goal: string,
  blocks: readonly DependencyEdge[],
  parents: readonly ParentLink[],
): readonly { readonly goal: string; readonly viaParent: boolean }[] {
  const parent = parentOf(goal, parents);
  const rows: { goal: string; viaParent: boolean }[] = [];
  const seen = new Set<string>();
  if (parent !== null) {
    rows.push({ goal: parent, viaParent: true });
    seen.add(parent);
  }
  for (const edge of blocks) {
    if (edge.blocker !== goal) continue;
    if (seen.has(edge.blocked)) continue;
    seen.add(edge.blocked);
    rows.push({ goal: edge.blocked, viaParent: false });
  }
  return rows;
}

export function setParentLink(
  links: readonly ParentLink[],
  link: ParentLink,
): readonly ParentLink[] {
  const withoutChild = links.filter(
    (existing) => existing.child !== link.child,
  );
  const next = [...withoutChild, link].sort(compareParentLinks);
  if (
    next.length === links.length &&
    next.every((item, index) => {
      const previous = links[index];
      return previous !== undefined && sameParentLink(previous, item);
    })
  )
    return links;
  return next;
}

export function unsetParentLink(
  links: readonly ParentLink[],
  child: string,
): readonly ParentLink[] {
  const next = links.filter((link) => link.child !== child);
  return next.length === links.length ? links : next;
}

export function parentsWithoutGoal(
  links: readonly ParentLink[],
  goal: string,
): readonly ParentLink[] {
  const filtered = links.filter(
    (link) => link.child !== goal && link.parent !== goal,
  );
  return filtered.length === links.length ? links : filtered;
}

export function parentsWithoutEdge(
  links: readonly ParentLink[],
  edge: DependencyEdge,
): readonly ParentLink[] {
  const filtered = links.filter(
    (link) => !(link.child === edge.blocker && link.parent === edge.blocked),
  );
  return filtered.length === links.length ? links : filtered;
}

function compareParentLinks(left: ParentLink, right: ParentLink): number {
  return (
    left.child.localeCompare(right.child) ||
    left.parent.localeCompare(right.parent)
  );
}
