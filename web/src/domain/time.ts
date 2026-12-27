export type FixedDateTime = {
  readonly instant: string;
  readonly timeZone: string;
};

export type WallDateTime = {
  readonly local: string;
  readonly timeZone: string;
};

export type DateTime =
  | { readonly fixed: FixedDateTime }
  | { readonly wall: WallDateTime };

export function fixedDateTime(instantMs: number, timeZone: string): DateTime {
  return {
    fixed: {
      instant: new Date(instantMs).toISOString(),
      timeZone,
    },
  };
}

export function instantMs(value: DateTime): number {
  if ("fixed" in value) {
    const parsed = Date.parse(value.fixed.instant);
    if (Number.isNaN(parsed)) {
      throw new Error(`Invalid fixed instant ${value.fixed.instant}`);
    }
    return parsed;
  }
  const parsed = Date.parse(value.wall.local);
  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid wall local ${value.wall.local}`);
  }
  return parsed;
}
