export type Cancel = () => void;

export type SyncEnvironment = {
  readonly now: () => number;
  readonly random: () => number;
  readonly newId: () => string;
  readonly setTimer: (delayMs: number, run: () => void) => Cancel;
  /** Lets one tab talk to the server at a time. */
  readonly withSyncLock: (run: () => Promise<void>) => Promise<void>;
  readonly announceChange: () => void;
  readonly onChangeElsewhere: (run: () => void) => Cancel;
  readonly onOnline: (run: () => void) => Cancel;
  readonly onOffline: (run: () => void) => Cancel;
  readonly onFocus: (run: () => void) => Cancel;
};

function onWindowEvent(type: string, run: () => void): Cancel {
  window.addEventListener(type, run);
  return () => {
    window.removeEventListener(type, run);
  };
}

/** `name` is unique to one deployment of the client on this origin. */
export function createBrowserEnvironment(name: string): SyncEnvironment {
  const channel = new BroadcastChannel(name);
  return {
    now: () => Date.now(),
    random: () => Math.random(),
    newId: () => crypto.randomUUID(),
    setTimer: (delayMs, run) => {
      const timer = setTimeout(run, delayMs);
      return () => {
        clearTimeout(timer);
      };
    },
    withSyncLock: (run) => navigator.locks.request(name, run),
    announceChange: () => {
      channel.postMessage(null);
    },
    onChangeElsewhere: (run) => {
      channel.addEventListener("message", run);
      return () => {
        channel.removeEventListener("message", run);
      };
    },
    onOnline: (run) => onWindowEvent("online", run),
    onOffline: (run) => onWindowEvent("offline", run),
    onFocus: (run) => onWindowEvent("focus", run),
  };
}
