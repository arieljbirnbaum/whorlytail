import {
  localPartsInZone,
  resolveInstantMs,
  type WireDateTime,
} from "../domain/datetime.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";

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

export type DownstreamBlock = {
  readonly goal: string;
  readonly viaParent: boolean;
};

export function goalDisplayTitle(record: GoalRecord | undefined): string {
  if (record === undefined) return "Untitled";
  const title = record.title.trim();
  return title.length === 0 ? "Untitled" : record.title;
}

export function parentChain(
  goal: string,
  parents: readonly ParentLink[],
): readonly string[] {
  const chain: string[] = [];
  const seen = new Set<string>([goal]);
  let current = goal;
  for (;;) {
    const link = parents.find((row) => row.child === current);
    if (link === undefined) break;
    if (seen.has(link.parent)) break;
    seen.add(link.parent);
    chain.push(link.parent);
    current = link.parent;
  }
  chain.reverse();
  return chain;
}

export function parentOf(
  goal: string,
  parents: readonly ParentLink[],
): string | null {
  const link = parents.find((row) => row.child === goal);
  return link === undefined ? null : link.parent;
}

export function blockedByGoals(
  goal: string,
  blocks: readonly DependencyEdge[],
): readonly string[] {
  return blocks
    .filter((edge) => edge.blocked === goal)
    .map((edge) => edge.blocker);
}

export function downstreamBlocks(
  goal: string,
  blocks: readonly DependencyEdge[],
  parents: readonly ParentLink[],
): readonly DownstreamBlock[] {
  const parent = parentOf(goal, parents);
  const rows: DownstreamBlock[] = [];
  const seen = new Set<string>();
  if (parent !== null) {
    rows.push({ goal: parent, viaParent: true });
    seen.add(parent);
  }
  for (const edge of blocks) {
    if (edge.blocker !== goal) continue;
    if (seen.has(edge.blocked)) continue;
    seen.add(edge.blocked);
    rows.push({ goal: edge.blocked, viaParent: false });
  }
  return rows;
}

export function dueHumanLabel(instantMs: number, timeZone: string): string {
  const parts = localPartsInZone(instantMs, timeZone);
  if (parts === null) return "Due";
  const weekday = weekdayShort(parts.year, parts.month, parts.day);
  const month = MONTHS[parts.month - 1];
  const monthText = month === undefined ? String(parts.month) : month;
  return `${weekday} ${String(parts.day)} ${monthText}`;
}

export function dueTimeLabel(instantMs: number, timeZone: string): string {
  const parts = localPartsInZone(instantMs, timeZone);
  if (parts === null) return "";
  return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

export function monthHeading(year: number, month: number): string {
  const name = MONTH_NAMES[month - 1];
  const monthText = name === undefined ? String(month) : name;
  return `${monthText} ${String(year)}`;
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
  exclude: string | null,
): readonly GoalRecord[] {
  const needle = query.trim().toLowerCase();
  const rows: GoalRecord[] = [];
  for (const goal of goals.values()) {
    if (exclude !== null && goal.id === exclude) continue;
    const title = goalDisplayTitle(goal).toLowerCase();
    if (needle.length > 0 && !title.includes(needle)) continue;
    rows.push(goal);
  }
  rows.sort((left, right) =>
    goalDisplayTitle(left).localeCompare(goalDisplayTitle(right)),
  );
  return rows;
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
  const dayMonth = /^(\d{1,2})\s+([a-z]+)$/.exec(withoutWeekday);
  if (dayMonth !== null) {
    const dayText = dayMonth[1];
    const monthText = dayMonth[2];
    if (dayText === undefined || monthText === undefined) return null;
    const month = monthIndex(monthText);
    if (month === null) return null;
    return civilInYear(today.year, Number(dayText), month);
  }
  const monthDay = /^([a-z]+)\s+(\d{1,2})$/.exec(withoutWeekday);
  if (monthDay !== null) {
    const monthText = monthDay[1];
    const dayText = monthDay[2];
    if (monthText === undefined || dayText === undefined) return null;
    const month = monthIndex(monthText);
    if (month === null) return null;
    return civilInYear(today.year, Number(dayText), month);
  }
  const weekdayOnly = weekdayIndex(phrase);
  if (weekdayOnly !== null) return nextWeekdayDate(today, weekdayOnly);
  return null;
}

function civilInYear(
  year: number,
  day: number,
  month: number,
): CivilDate | null {
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  return validCivil(year, month, day);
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

function weekdayShort(year: number, month: number, day: number): string {
  const index = weekdaySunday0(year, month, day);
  const label = WEEKDAYS[index];
  return label === undefined ? "" : label;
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
