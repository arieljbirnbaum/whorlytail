export type LabeledTickColors = {
  readonly border: string;
  readonly ink: string;
  readonly line: string;
};

export type CalendarColors = {
  readonly gutter: string;
  readonly track: string;
  readonly railLine: string;
  readonly tickPillSurface: string;
  readonly major: LabeledTickColors;
  readonly standard: LabeledTickColors;
  readonly minorNotch: string;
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

function readLabeledTick(
  host: Element,
  tier: "major" | "standard",
): LabeledTickColors | null {
  const border = readToken(host, `--wt-tick-${tier}-border`);
  const ink = readToken(host, `--wt-tick-${tier}-ink`);
  const line = readToken(host, `--wt-tick-${tier}-line`);
  if (border === null || ink === null || line === null) {
    return null;
  }
  return { border, ink, line };
}

export function readCalendarColors(host: Element): CalendarColors | null {
  const gutter = readToken(host, "--wt-calendar-gutter");
  const track = readToken(host, "--wt-calendar-track");
  const railLine = readToken(host, "--wt-calendar-rail");
  const tickPillSurface = readToken(host, "--wt-tick-pill-surface");
  const major = readLabeledTick(host, "major");
  const standard = readLabeledTick(host, "standard");
  const minorNotch = readToken(host, "--wt-tick-minor-notch");
  const viewedIsochrone = readToken(host, "--wt-ink-faint");
  if (
    gutter === null ||
    track === null ||
    railLine === null ||
    tickPillSurface === null ||
    major === null ||
    standard === null ||
    minorNotch === null ||
    viewedIsochrone === null
  ) {
    return null;
  }
  return {
    gutter,
    track,
    railLine,
    tickPillSurface,
    major,
    standard,
    minorNotch,
    viewedIsochrone,
  };
}
