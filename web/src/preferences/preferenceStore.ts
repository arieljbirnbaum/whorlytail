import { useSyncExternalStore } from "react";
import type { z } from "zod";
import { readStored, writeStored } from "./storage.ts";

export type PreferenceUpdate<Value> = (
  update: (current: Value) => Value,
) => void;

export type PreferenceStore<Value> = {
  readonly get: () => Value;
  readonly subscribe: (listener: () => void) => () => void;
  readonly set: PreferenceUpdate<Value>;
  readonly preview: PreferenceUpdate<Value>;
};

export function createPreferenceStore<Value>(
  key: string,
  schema: z.ZodType<Value>,
  fallback: Value,
): PreferenceStore<Value> {
  let value = readStored(key, schema, fallback);
  const listeners = new Set<() => void>();

  const publish = (next: Value): void => {
    if (Object.is(value, next)) {
      return;
    }
    value = next;
    for (const listener of listeners) {
      listener();
    }
  };

  const onStorage = (event: StorageEvent): void => {
    if (event.key === key || event.key === null) {
      publish(readStored(key, schema, fallback));
    }
  };

  return {
    get: () => value,
    subscribe: (listener) => {
      if (listeners.size === 0) {
        window.addEventListener("storage", onStorage);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          window.removeEventListener("storage", onStorage);
        }
      };
    },
    set: (update) => {
      const next = update(value);
      writeStored(key, next);
      publish(next);
    },
    preview: (update) => {
      publish(update(value));
    },
  };
}

export function usePreference<Value>(store: PreferenceStore<Value>): Value {
  return useSyncExternalStore(store.subscribe, store.get);
}
