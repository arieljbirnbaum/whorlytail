import { useEffect, useState } from "react";

const TICK_MS = 250;

export function useSecondsUntil(timeMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return Math.max(Math.ceil((timeMs - now) / 1_000), 0);
}

export function waitLabel(seconds: number): string {
  return seconds < 120 ? `${seconds}s` : `${Math.ceil(seconds / 60)} min`;
}
