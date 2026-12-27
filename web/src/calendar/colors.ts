export type CalendarColors = {
  readonly gutter: string;
  readonly track: string;
  readonly railLine: string;
  readonly tickPillSurface: string;
  readonly tickPillBorder: string;
  readonly tickPillInk: string;
  readonly gridline: string;
  readonly viewedIsochrone: string;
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
  const gutter = readToken(host, "--wt-calendar-gutter");
  const track = readToken(host, "--wt-calendar-track");
  const railLine = readToken(host, "--wt-calendar-rail");
  const tickPillSurface = readToken(host, "--wt-tick-pill-surface");
  const tickPillBorder = readToken(host, "--wt-tick-pill-border");
  const tickPillInk = readToken(host, "--wt-tick-pill-ink");
  const gridline = readToken(host, "--wt-gridline");
  const viewedIsochrone = readToken(host, "--wt-ink-faint");
  if (
    gutter === null ||
    track === null ||
    railLine === null ||
    tickPillSurface === null ||
    tickPillBorder === null ||
    tickPillInk === null ||
    gridline === null ||
    viewedIsochrone === null
  ) {
    return null;
  }
  return {
    gutter,
    track,
    railLine,
    tickPillSurface,
    tickPillBorder,
    tickPillInk,
    gridline,
    viewedIsochrone,
  };
}
