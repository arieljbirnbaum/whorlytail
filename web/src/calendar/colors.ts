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

export function resolveCssColor(host: Element, value: string): string {
  if (!(value.startsWith("var(") && value.endsWith(")"))) {
    return value;
  }
  const name = value.slice(4, -1).trim();
  const resolved = readToken(host, name);
  return resolved === null ? value : resolved;
}

export function readCalendarColors(host: Element): CalendarColors | null {
  const gutter = readToken(host, "--wt-calendar-gutter");
  const track = readToken(host, "--wt-calendar-track");
  const railLine = readToken(host, "--wt-calendar-rail");
  const tickPillSurface = readToken(host, "--wt-tick-pill-surface");
  const major = readLabeledTick(host, "major");
  const standard = readLabeledTick(host, "standard");
  const minorNotch = readToken(host, "--wt-tick-minor-notch");
  if (
    gutter === null ||
    track === null ||
    railLine === null ||
    tickPillSurface === null ||
    major === null ||
    standard === null ||
    minorNotch === null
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
  };
}

const DIMMED_STRENGTH = 0.4;

function fade(color: string, toward: string): string {
  const percent = String(DIMMED_STRENGTH * 100);
  return `color-mix(in srgb, ${color} ${percent}%, ${toward})`;
}

export function dimmedCalendarColors(colors: CalendarColors): CalendarColors {
  const dim = (color: string) => fade(color, colors.gutter);
  const dimTier = (tier: LabeledTickColors): LabeledTickColors => ({
    border: dim(tier.border),
    ink: dim(tier.ink),
    line: dim(tier.line),
  });
  return {
    gutter: colors.gutter,
    track: dim(colors.track),
    railLine: dim(colors.railLine),
    tickPillSurface: dim(colors.tickPillSurface),
    major: dimTier(colors.major),
    standard: dimTier(colors.standard),
    minorNotch: dim(colors.minorNotch),
  };
}
