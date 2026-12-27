export type NowLatch =
  | { readonly kind: "open" }
  | {
      readonly kind: "springing";
      readonly startedAtMs: number;
      readonly startOffsetMs: number;
    }
  | { readonly kind: "latched" };

export type LatchMotion = "spring" | "instant";

const SPRING_RATE_PER_MS = 0.02;

/** What is left of the distance to `Now`, on a critically damped spring. */
export function springOffset(startOffsetMs: number, elapsedMs: number): number {
  const progress = SPRING_RATE_PER_MS * Math.max(0, elapsedMs);
  return startOffsetMs * (1 + progress) * Math.exp(-progress);
}
