import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

export type Surface = "calendar" | "focus";

type SurfaceValue = {
  readonly surface: Surface;
  readonly peek: number;
  readonly setSurface: (surface: Surface) => void;
  readonly setPeek: (peek: number) => void;
};

const SurfaceContext = createContext<SurfaceValue | null>(null);

export function SurfaceProvider(props: { readonly children: ReactNode }) {
  const [surface, setSurfaceState] = useState<Surface>("calendar");
  const [peek, setPeekState] = useState(0);
  const setSurface = useCallback((next: Surface) => {
    setSurfaceState(next);
    if (next === "calendar") {
      setPeekState(0);
    }
  }, []);
  const setPeek = useCallback((next: number) => {
    setPeekState(Math.min(1, Math.max(0, next)));
  }, []);
  const value = useMemo(
    () => ({ surface, peek, setSurface, setPeek }),
    [surface, peek, setSurface, setPeek],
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
