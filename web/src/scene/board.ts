export const MORPH_DURATION_MS = 260;
export const MORPH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)");

export function morphDurationMs(): number {
  return REDUCED_MOTION.matches ? 0 : MORPH_DURATION_MS;
}

export function prefersReducedMotion(): boolean {
  return REDUCED_MOTION.matches;
}
