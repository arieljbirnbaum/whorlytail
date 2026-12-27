export type CardLod = "full" | "compact" | "title";

export function cardLod(width: number, height: number): CardLod {
  if (height >= 72 && width >= 96) {
    return "full";
  }
  if (height >= 40 && width >= 60) {
    return "compact";
  }
  return "title";
}
