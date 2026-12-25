import type { Cadence, CadenceTick } from "../../src/design/model.ts";
import { NOW_MIN } from "../../src/design/model.ts";

const STORY_NOW_MIN = 1440 + 15 * 60 + 30;

function atMin(storyMin: number): number {
  return NOW_MIN + (storyMin - STORY_NOW_MIN);
}

export function ticksFor(cadence: Cadence): ReadonlyArray<CadenceTick> {
  if (cadence === "hour") {
    return [
      { label: "14:00", atMin: atMin(24 * 60 + 14 * 60), major: true },
      { label: "15:00", atMin: atMin(24 * 60 + 15 * 60), major: false },
      { label: "16:00", atMin: atMin(24 * 60 + 16 * 60), major: false },
    ];
  }
  if (cadence === "day") {
    return [
      { label: "TUE 22", atMin: atMin(0), major: true },
      { label: "06:00", atMin: atMin(6 * 60), major: false },
      { label: "12:00", atMin: atMin(12 * 60), major: false },
      { label: "18:00", atMin: atMin(18 * 60), major: false },
      { label: "WED 23", atMin: atMin(24 * 60), major: true },
      { label: "06:00", atMin: atMin(30 * 60), major: false },
      { label: "12:00", atMin: atMin(36 * 60), major: false },
      { label: "18:00", atMin: atMin(42 * 60), major: false },
      { label: "THU 24", atMin: atMin(48 * 60), major: true },
      { label: "FRI 25", atMin: atMin(72 * 60), major: true },
    ];
  }
  if (cadence === "week" || cadence === "sprint") {
    return [
      { label: "W51", atMin: atMin(-11520), major: true },
      { label: "W52", atMin: atMin(-1440), major: true },
      { label: "W01", atMin: atMin(8640), major: true },
    ];
  }
  if (cadence === "month") {
    return [
      { label: "NOV", atMin: atMin(-73440), major: true },
      { label: "DEC", atMin: atMin(-30240), major: true },
      { label: "JAN", atMin: atMin(14400), major: true },
    ];
  }
  return [
    { label: "2026", atMin: atMin(-511200), major: true },
    { label: "2027", atMin: atMin(14400), major: true },
  ];
}

export function storyStartMin(storyMin: number): number {
  return atMin(storyMin);
}
