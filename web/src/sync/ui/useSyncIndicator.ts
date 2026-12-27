import { useEffect, useState } from "react";
import { useAppSelector } from "../../store/hooks.ts";
import { type SyncIndicator, syncIndicator } from "./syncIndicator.ts";

const SLOW_SYNC_MS = 800;

export function useSyncIndicator(): SyncIndicator | null {
  const sync = useAppSelector((state) => state.sync);
  const isSyncing = sync.status === "syncing";
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    if (!isSyncing) {
      return;
    }
    const timer = setTimeout(() => {
      setIsSlow(true);
    }, SLOW_SYNC_MS);
    return () => {
      clearTimeout(timer);
      setIsSlow(false);
    };
  }, [isSyncing]);
  return syncIndicator(sync, isSlow);
}
