import { useCallback, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { readStored, writeStored } from "./storage.ts";

type Stored<Value> = {
  readonly key: string;
  readonly value: Value;
};

export function useStoredPreference<Value>(
  key: string,
  schema: z.ZodType<Value>,
  fallback: Value,
): readonly [
  Value,
  (update: (current: Value) => Value) => void,
  (update: (current: Value) => Value) => void,
] {
  const [stored, setStored] = useState<Stored<Value>>(() => ({
    key,
    value: readStored(key, schema, fallback),
  }));
  const currentRef = useRef(stored);

  if (stored.key !== key) {
    const next = { key, value: readStored(key, schema, fallback) };
    setStored(next);
  }

  useEffect(() => {
    currentRef.current = stored;
  }, [stored]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) {
        const next = { key, value: readStored(key, schema, fallback) };
        currentRef.current = next;
        setStored(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
    };
  }, [key, schema, fallback]);

  const change = useCallback(
    (update: (current: Value) => Value, persist: boolean) => {
      const previous =
        currentRef.current.key === key
          ? currentRef.current.value
          : readStored(key, schema, fallback);
      const next = { key, value: update(previous) };
      currentRef.current = next;
      setStored(next);
      if (persist) {
        writeStored(key, next.value);
      }
    },
    [key, schema, fallback],
  );

  const setPersisted = useCallback(
    (update: (current: Value) => Value) => {
      change(update, true);
    },
    [change],
  );
  const setTransient = useCallback(
    (update: (current: Value) => Value) => {
      change(update, false);
    },
    [change],
  );

  const value =
    stored.key === key ? stored.value : readStored(key, schema, fallback);
  return [value, setPersisted, setTransient];
}
