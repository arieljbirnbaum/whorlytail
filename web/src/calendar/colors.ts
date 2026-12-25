import type { PlanAccentId } from "../domain/planAccent.ts";
import { planAccentVaporVar } from "../domain/planAccent.ts";

export type CalendarColors = {
  readonly canvas: string;
  readonly inkSubtle: string;
  readonly gridline: string;
  readonly viewedIsochrone: string;
  readonly spark: string;
  readonly dependency: string;
  readonly planVapor: ReadonlyMap<PlanAccentId, string>;
};

function readToken(host: Element, name: string): string | null {
  const fromHost = getComputedStyle(host).getPropertyValue(name).trim();
  if (fromHost.length > 0) {
    return fromHost;
  }
  const fromRoot = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  if (fromRoot.length === 0) {
    return null;
  }
  return fromRoot;
}

export function readCalendarColors(host: Element): CalendarColors | null {
  const accents: readonly PlanAccentId[] = [
    "teal",
    "emerald",
    "cobalt",
    "plum",
    "berry",
    "amber",
    "terracotta",
    "slate",
  ];
  const planVapor = new Map<PlanAccentId, string>();
  for (const accent of accents) {
    const vapor = readToken(host, planAccentVaporVar(accent));
    if (vapor === null) {
      return null;
    }
    planVapor.set(accent, vapor);
  }
  const canvas = readToken(host, "--wt-canvas");
  const inkSubtle = readToken(host, "--wt-ink-subtle");
  const gridline = readToken(host, "--wt-gridline");
  const viewedIsochrone = readToken(host, "--wt-ink-faint");
  const spark = readToken(host, "--wt-spark");
  const dependency = readToken(host, "--wt-primary");
  if (
    canvas === null ||
    inkSubtle === null ||
    gridline === null ||
    viewedIsochrone === null ||
    spark === null ||
    dependency === null
  ) {
    return null;
  }
  return {
    canvas,
    inkSubtle,
    gridline,
    viewedIsochrone,
    spark,
    dependency,
    planVapor,
  };
}
