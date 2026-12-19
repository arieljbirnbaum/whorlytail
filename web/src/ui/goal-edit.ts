import {
  localPartsInZone,
  resolveInstantMs,
  type WireDateTime,
} from "../domain/datetime.ts";
import {
  blockedByGoals,
  blockedGoals,
  type DependencyEdge,
  downstreamBlockedIds,
} from "../domain/dependencies.ts";
import type { GoalRecord } from "../domain/goals.ts";
import {
  descendantIds,
  downstreamBlocks,
  type ParentLink,
  parentOf,
} from "../domain/parents.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import { goalTitleLabel } from "./labels.ts";

const MONTHS: readonly string[] = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const MONTH_NAMES: readonly string[] = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const WEEKDAYS: readonly string[] = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
];

const WEEKDAY_LONG: readonly string[] = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const DAY_MS = 24 * 60 * 60 * 1000;

export type CivilDate = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
};

export type CivilTime = {
  readonly hour: number;
  readonly minute: number;
};

export type CalendarCell = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly inMonth: boolean;
};

export type ParsedDue =
  | { readonly kind: "clear" }
  | {
      readonly kind: "when";
      readonly year: number;
      readonly month: number;
      readonly day: number;
      readonly hour: number;
      readonly minute: number;
    };

export type LinkQuery = {
  readonly trigger: "@" | "/";
  readonly query: string;
};

export function goalDisplayTitle(record: GoalRecord | undefined): string {
  if (record === undefined) return goalTitleLabel("");
  return goalTitleLabel(record.title);
}

export function dueHumanLabel(
  instantMs: number,
  timeZone: string,
  nowMs: number,
): string {
  const parts = localPartsInZone(instantMs, timeZone);
  if (parts === null) return "Due";
  const today = civilToday(nowMs, timeZone);
  const includeYear = today === null || parts.year !== today.year;
  return formatCivilDay(
    { year: parts.year, month: parts.month, day: parts.day },
    includeYear,
    true,
  );
}

export function dueTimeLabel(instantMs: number, timeZone: string): string {
  const parts = localPartsInZone(instantMs, timeZone);
  if (parts === null) return "";
  return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

export function monthHeading(year: number, month: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

export function cycleRangeLabel(
  startMs: number | null,
  endMs: number | null,
  timeZone: string,
): string {
  if (startMs === null || endMs === null) return "Cycle";
  const start = localPartsInZone(startMs, timeZone);
  const end = localPartsInZone(endMs, timeZone);
  if (start === null || end === null) return "Cycle";
  const startDate = { year: start.year, month: start.month, day: start.day };
  const endDate = { year: end.year, month: end.month, day: end.day };
  const includeYear = start.year !== end.year;
  const startText = formatCivilDay(startDate, includeYear, false);
  const endText = formatCivilDay(endDate, includeYear, false);
  if (startText === endText) return startText;
  return `${startText} – ${endText}`;
}

export function cycleRangeLabelFor(
  tracks: readonly WireTrackRow[],
  cycle: string,
  timeZone: string,
): string {
  for (const track of tracks) {
    for (const row of track.cycles) {
      if (row.cycle !== cycle) continue;
      return cycleRangeLabel(
        resolveInstantMs(row.interval.startTime),
        resolveInstantMs(row.interval.endTime),
        timeZone,
      );
    }
  }
  return "Cycle";
}

export function mondayFirstCalendar(
  year: number,
  month: number,
): readonly CalendarCell[] {
  const firstWeekday = weekdaySunday0(year, month, 1);
  const mondayOffset = firstWeekday === 0 ? 6 : firstWeekday - 1;
  const cells: CalendarCell[] = [];
  const leading = previousMonth(year, month);
  const leadingDays = daysInMonth(leading.year, leading.month);
  for (let index = 0; index < mondayOffset; index += 1) {
    const day = leadingDays - mondayOffset + index + 1;
    cells.push({
      year: leading.year,
      month: leading.month,
      day,
      inMonth: false,
    });
  }
  const count = daysInMonth(year, month);
  for (let day = 1; day <= count; day += 1) {
    cells.push({ year, month, day, inMonth: true });
  }
  const trailing = nextMonth(year, month);
  let nextDay = 1;
  while (cells.length % 7 !== 0) {
    cells.push({
      year: trailing.year,
      month: trailing.month,
      day: nextDay,
      inMonth: false,
    });
    nextDay += 1;
  }
  return cells;
}

export function shiftMonth(
  year: number,
  month: number,
  delta: number,
): CivilDate {
  const index = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(index / 12);
  const nextMonthIndex = index - nextYear * 12;
  return { year: nextYear, month: nextMonthIndex + 1, day: 1 };
}

export function addCivilDays(date: CivilDate, days: number): CivilDate {
  const utc = Date.UTC(date.year, date.month - 1, date.day) + days * DAY_MS;
  const shifted = new Date(utc);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

export function civilToday(nowMs: number, timeZone: string): CivilDate | null {
  const parts = localPartsInZone(nowMs, timeZone);
  if (parts === null) return null;
  return { year: parts.year, month: parts.month, day: parts.day };
}

export function wallDue(
  date: CivilDate,
  time: CivilTime,
  timeZone: string,
): WireDateTime {
  return {
    wall: {
      local: `${pad4(date.year)}-${pad2(date.month)}-${pad2(date.day)}T${pad2(time.hour)}:${pad2(time.minute)}:00`,
      timeZone,
    },
  };
}

export function dueParts(
  due: WireDateTime,
  timeZone: string,
): { readonly date: CivilDate; readonly time: CivilTime } | null {
  const ms = resolveInstantMs(due);
  if (ms === null) return null;
  const parts = localPartsInZone(ms, timeZone);
  if (parts === null) return null;
  return {
    date: { year: parts.year, month: parts.month, day: parts.day },
    time: { hour: parts.hour, minute: parts.minute },
  };
}

export function parseNaturalDue(
  text: string,
  nowMs: number,
  timeZone: string,
  fallbackTime: CivilTime,
): ParsedDue | null {
  const trimmed = text.trim().toLowerCase();
  if (trimmed.length === 0) return null;
  if (trimmed === "clear" || trimmed === "none") return { kind: "clear" };

  const today = civilToday(nowMs, timeZone);
  if (today === null) return null;

  const timed = splitTime(trimmed, fallbackTime);
  const phrase = timed.phrase;
  const time = timed.time;

  if (phrase === "today") return when(today, time);
  if (phrase === "tomorrow") return when(addCivilDays(today, 1), time);

  const nextWeekday = parseNextWeekday(phrase);
  if (nextWeekday !== null) {
    return when(nextWeekdayDate(today, nextWeekday), time);
  }

  const iso = parseIsoDate(phrase);
  if (iso !== null) return when(iso, time);

  const named = parseNamedDate(phrase, today);
  if (named !== null) return when(named, time);

  return null;
}

export function linkQueryFromNotes(text: string): LinkQuery | null {
  const match = /(?:^|[\s\n])([@/])([^\s@/]*)$/.exec(text);
  if (match === null) return null;
  const trigger = match[1];
  const query = match[2];
  if (trigger !== "@" && trigger !== "/") return null;
  if (query === undefined) return null;
  return { trigger, query };
}

export function matchingGoals(
  goals: ReadonlyMap<string, GoalRecord>,
  query: string,
  exclude: ReadonlySet<string>,
): readonly GoalRecord[] {
  const needle = query.trim().toLowerCase();
  const rows: GoalRecord[] = [];
  for (const goal of goals.values()) {
    if (exclude.has(goal.id)) continue;
    const title = goalDisplayTitle(goal).toLowerCase();
    if (needle.length > 0 && !title.includes(needle)) continue;
    rows.push(goal);
  }
  rows.sort((left, right) =>
    goalDisplayTitle(left).localeCompare(goalDisplayTitle(right)),
  );
  return rows;
}

export function parentPickerExclude(
  goal: string | null,
  parents: readonly ParentLink[],
): ReadonlySet<string> {
  const exclude = new Set<string>();
  if (goal === null) return exclude;
  exclude.add(goal);
  const parent = parentOf(goal, parents);
  if (parent !== null) exclude.add(parent);
  for (const descendant of descendantIds(goal, parents))
    exclude.add(descendant);
  return exclude;
}

export function blockedByPickerExclude(
  goal: string | null,
  blocks: readonly DependencyEdge[],
): ReadonlySet<string> {
  const exclude = new Set<string>();
  if (goal === null) return exclude;
  exclude.add(goal);
  for (const blocker of blockedByGoals(goal, blocks)) exclude.add(blocker);
  for (const blocked of downstreamBlockedIds(goal, blocks))
    exclude.add(blocked);
  return exclude;
}

export function blocksPickerExclude(
  goal: string | null,
  blocks: readonly DependencyEdge[],
  parents: readonly ParentLink[],
): ReadonlySet<string> {
  const exclude = new Set<string>();
  if (goal === null) return exclude;
  exclude.add(goal);
  for (const blocked of blockedGoals(goal, blocks)) exclude.add(blocked);
  for (const row of downstreamBlocks(goal, blocks, parents)) {
    exclude.add(row.goal);
  }
  return exclude;
}

export function sameCivilDate(left: CivilDate, right: CivilDate): boolean {
  return (
    left.year === right.year &&
    left.month === right.month &&
    left.day === right.day
  );
}

function when(date: CivilDate, time: CivilTime): ParsedDue {
  return {
    kind: "when",
    year: date.year,
    month: date.month,
    day: date.day,
    hour: time.hour,
    minute: time.minute,
  };
}

function splitTime(
  text: string,
  fallbackTime: CivilTime,
): { readonly phrase: string; readonly time: CivilTime } {
  const match = /^(.*?)(?:\s+(\d{1,2}):(\d{2}))$/.exec(text);
  if (match === null) return { phrase: text, time: fallbackTime };
  const phrase = match[1];
  const hourText = match[2];
  const minuteText = match[3];
  if (
    phrase === undefined ||
    hourText === undefined ||
    minuteText === undefined
  )
    return { phrase: text, time: fallbackTime };
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  )
    return { phrase: text, time: fallbackTime };
  return { phrase: phrase.trim(), time: { hour, minute } };
}

function parseNextWeekday(phrase: string): number | null {
  const match = /^next\s+([a-z]+)$/.exec(phrase);
  if (match === null) return null;
  const name = match[1];
  if (name === undefined) return null;
  return weekdayIndex(name);
}

function nextWeekdayDate(today: CivilDate, weekday: number): CivilDate {
  const current = weekdaySunday0(today.year, today.month, today.day);
  const delta = (weekday - current + 7) % 7;
  return addCivilDays(today, delta === 0 ? 7 : delta);
}

function parseIsoDate(phrase: string): CivilDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(phrase);
  if (match === null) return null;
  return civilFromParts(match[1], match[2], match[3]);
}

function parseNamedDate(phrase: string, today: CivilDate): CivilDate | null {
  const withoutWeekday = phrase.replace(
    /^(sun|mon|tue|wed|thu|fri|sat)[a-z]*\s+/,
    "",
  );
  const dayMonthYear = /^(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?$/.exec(
    withoutWeekday,
  );
  if (dayMonthYear !== null) {
    const dayText = dayMonthYear[1];
    const monthText = dayMonthYear[2];
    const yearText = dayMonthYear[3];
    if (dayText === undefined || monthText === undefined) return null;
    const month = monthIndex(monthText);
    if (month === null) return null;
    return namedCivil(today, Number(dayText), month, yearText);
  }
  const monthDayYear = /^([a-z]+)\s+(\d{1,2})(?:\s+(\d{4}))?$/.exec(
    withoutWeekday,
  );
  if (monthDayYear !== null) {
    const monthText = monthDayYear[1];
    const dayText = monthDayYear[2];
    const yearText = monthDayYear[3];
    if (monthText === undefined || dayText === undefined) return null;
    const month = monthIndex(monthText);
    if (month === null) return null;
    return namedCivil(today, Number(dayText), month, yearText);
  }
  const weekdayOnly = weekdayIndex(phrase);
  if (weekdayOnly !== null) return nextWeekdayDate(today, weekdayOnly);
  return null;
}

function namedCivil(
  today: CivilDate,
  day: number,
  month: number,
  yearText: string | undefined,
): CivilDate | null {
  if (yearText !== undefined) {
    return validCivil(Number(yearText), month, day);
  }
  for (let year = today.year; year <= today.year + 8; year += 1) {
    const candidate = validCivil(year, month, day);
    if (candidate === null) continue;
    if (!civilBefore(candidate, today)) return candidate;
  }
  return null;
}

function civilBefore(left: CivilDate, right: CivilDate): boolean {
  if (left.year !== right.year) return left.year < right.year;
  if (left.month !== right.month) return left.month < right.month;
  return left.day < right.day;
}

function civilFromParts(
  yearText: string | undefined,
  monthText: string | undefined,
  dayText: string | undefined,
): CivilDate | null {
  if (
    yearText === undefined ||
    monthText === undefined ||
    dayText === undefined
  )
    return null;
  return validCivil(Number(yearText), Number(monthText), Number(dayText));
}

function validCivil(
  year: number,
  month: number,
  day: number,
): CivilDate | null {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  )
    return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

function monthIndex(name: string): number | null {
  const lower = name.toLowerCase();
  for (const [index, short] of MONTHS.entries()) {
    if (short.toLowerCase() === lower) return index + 1;
  }
  for (const [index, long] of MONTH_NAMES.entries()) {
    if (long.toLowerCase() === lower) return index + 1;
  }
  return null;
}

function weekdayIndex(name: string): number | null {
  const lower = name.toLowerCase();
  for (const [index, short] of WEEKDAYS.entries()) {
    if (short.toLowerCase() === lower) return index;
  }
  for (const [index, long] of WEEKDAY_LONG.entries()) {
    if (long.toLowerCase() === lower) return index;
  }
  return null;
}

function formatCivilDay(
  date: CivilDate,
  includeYear: boolean,
  includeWeekday: boolean,
): string {
  const utc = new Date(Date.UTC(date.year, date.month - 1, date.day));
  const formatter = civilDayFormatter(includeWeekday, includeYear);
  const parts = formatter.formatToParts(utc);
  const weekday = partValue(parts, "weekday");
  const day = partValue(parts, "day");
  const month = partValue(parts, "month");
  const year = partValue(parts, "year");
  if (day === null || month === null) return "Due";
  const pieces: string[] = [];
  if (includeWeekday && weekday !== null) pieces.push(weekday);
  pieces.push(day);
  pieces.push(month);
  if (includeYear && year !== null) pieces.push(year);
  return pieces.join(" ");
}

function civilDayFormatter(
  includeWeekday: boolean,
  includeYear: boolean,
): Intl.DateTimeFormat {
  if (includeWeekday && includeYear) {
    return new Intl.DateTimeFormat("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  if (includeWeekday) {
    return new Intl.DateTimeFormat("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
  }
  if (includeYear) {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

function partValue(
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): string | null {
  const part = parts.find((item) => item.type === type);
  return part === undefined ? null : part.value;
}

function weekdaySunday0(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function previousMonth(year: number, month: number): CivilDate {
  return shiftMonth(year, month, -1);
}

function nextMonth(year: number, month: number): CivilDate {
  return shiftMonth(year, month, 1);
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function pad4(value: number): string {
  return String(value).padStart(4, "0");
}
