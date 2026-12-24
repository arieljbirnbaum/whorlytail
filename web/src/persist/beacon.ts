import {
  browserKeyValueStorage,
  type KeyValueStorage,
  readStoredValue,
  writeStoredValue,
} from "./storage.ts";

export type BeaconKind = "plus" | "calendar" | "plans";

export type BeaconStorage = KeyValueStorage;

const prefix = "whorlytail.beacon.";

export function browserBeaconStorage(): BeaconStorage | null {
  return browserKeyValueStorage();
}

export function beaconDismissed(
  plan: string,
  kind: BeaconKind,
  storage: BeaconStorage | null,
): boolean {
  return readStoredValue(storage, `${prefix}${kind}.${plan}`) === "1";
}

export function dismissBeacon(
  plan: string,
  kind: BeaconKind,
  storage: BeaconStorage | null,
): void {
  writeStoredValue(storage, `${prefix}${kind}.${plan}`, "1");
}
