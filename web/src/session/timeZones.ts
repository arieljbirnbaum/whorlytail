import { Temporal } from "temporal-polyfill";
import { isKnownTimeZone } from "../domain/time.ts";

/** Every zone this browser knows, with its own zone even if it is an alias. */
export function availableTimeZones(ownZone: string): readonly string[] {
  return [...new Set([ownZone, "UTC", ...Intl.supportedValuesOf("timeZone")])]
    .filter(isKnownTimeZone)
    .toSorted((left, right) => left.localeCompare(right));
}

function offsetLabel(offsetNanoseconds: number): string {
  const minutes = Math.round(Math.abs(offsetNanoseconds) / 60e9);
  if (minutes === 0) {
    return "UTC";
  }
  const sign = offsetNanoseconds < 0 ? "−" : "+";
  const rest = minutes % 60;
  return `UTC${sign}${Math.floor(minutes / 60)}${
    rest === 0 ? "" : `:${String(rest).padStart(2, "0")}`
  }`;
}

export function timeZoneLabel(timeZone: string, nowMs: number): string {
  const { offsetNanoseconds } =
    Temporal.Instant.fromEpochMilliseconds(nowMs).toZonedDateTimeISO(timeZone);
  return `${timeZone} (${offsetLabel(offsetNanoseconds)})`;
}

function searchable(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s_/]+/g, " ")
    .trim();
}

/** Matches words in any order, so "berlin" and "new york" both work. */
export function matchingTimeZones(
  timeZones: readonly string[],
  query: string,
): readonly string[] {
  const words = searchable(query).split(" ");
  return timeZones.filter((timeZone) => {
    const name = searchable(timeZone);
    return words.every((word) => name.includes(word));
  });
}
