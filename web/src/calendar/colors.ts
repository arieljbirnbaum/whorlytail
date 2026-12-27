export type CalendarColors = {
  readonly gutter: string;
  readonly track: string;
  readonly railInk: string;
  readonly railLine: string;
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
  const railInk = readToken(host, "--wt-ink-muted");
  const railLine = readToken(host, "--wt-border-subtle");
  const gridline = readToken(host, "--wt-gridline");
  const viewedIsochrone = readToken(host, "--wt-ink-faint");
  if (
    gutter === null ||
    track === null ||
    railInk === null ||
    railLine === null ||
    gridline === null ||
    viewedIsochrone === null
  ) {
    return null;
  }
  return { gutter, track, railInk, railLine, gridline, viewedIsochrone };
}
