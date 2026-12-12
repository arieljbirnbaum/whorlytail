import { z } from "zod";

export const wireFixedSchema = z.strictObject({
  instant: z.string(),
  timeZone: z.string(),
});

export const wireWallSchema = z.strictObject({
  local: z.string(),
  timeZone: z.string(),
});

export const wireDateTimeSchema = z.union([
  z.strictObject({ fixed: wireFixedSchema }),
  z.strictObject({ wall: wireWallSchema }),
]);

export type WireDateTime = z.infer<typeof wireDateTimeSchema>;

export function sameDateTime(left: WireDateTime, right: WireDateTime): boolean {
  if ("fixed" in left && "fixed" in right) {
    return (
      left.fixed.instant === right.fixed.instant &&
      left.fixed.timeZone === right.fixed.timeZone
    );
  }
  if ("wall" in left && "wall" in right) {
    return (
      left.wall.local === right.wall.local &&
      left.wall.timeZone === right.wall.timeZone
    );
  }
  return false;
}

export function dateTimeSortKey(value: WireDateTime): string {
  if ("fixed" in value) return `fixed:${value.fixed.instant}`;
  return `wall:${value.wall.local}`;
}
