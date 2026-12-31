import { useSyncExternalStore } from "react";

export const MOBILE_QUERY = "(max-width: 767px)";
export const NARROW_QUERY = "(max-width: 479px)";
export const DESKTOP_QUERY = "(min-width: 1200px)";
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function mediaMatches(query: string): boolean {
  return window.matchMedia(query).matches;
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => {
        media.removeEventListener("change", onChange);
      };
    },
    () => mediaMatches(query),
  );
}
