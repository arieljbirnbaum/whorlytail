import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export type Surface = "calendar" | "focus";

const LIVE_CLOCK_MS = 1_000;

type SurfaceValue = {
  readonly surface: Surface;
  readonly peek: number;
  readonly nowMs: number;
  readonly setSurface: (surface: Surface) => void;
  readonly setPeek: (peek: number) => void;
};

const SurfaceContext = createContext<SurfaceValue | null>(null);

export function SurfaceProvider(props: { readonly children: ReactNode }) {
  const [surface, setSurfaceState] = useState<Surface>("calendar");
  const [peek, setPeekState] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const setSurface = useCallback((next: Surface) => {
    setSurfaceState(next);
    if (next === "calendar") {
      setPeekState(0);
    }
  }, []);
  const setPeek = useCallback((next: number) => {
    setPeekState(Math.min(1, Math.max(0, next)));
  }, []);
  useEffect(() => {
    if (surface !== "focus") {
      return;
    }
    setNowMs(Date.now());
    const clock = window.setInterval(() => {
      setNowMs(Date.now());
    }, LIVE_CLOCK_MS);
    return () => {
      window.clearInterval(clock);
    };
  }, [surface]);
  const value = useMemo(
    () => ({ surface, peek, nowMs, setSurface, setPeek }),
    [surface, peek, nowMs, setSurface, setPeek],
  );
  return (
    <SurfaceContext.Provider value={value}>
      {props.children}
    </SurfaceContext.Provider>
  );
}

export function useSurface(): SurfaceValue {
  const value = useContext(SurfaceContext);
  if (value === null) {
    throw new Error("useSurface needs a SurfaceProvider");
  }
  return value;
}
