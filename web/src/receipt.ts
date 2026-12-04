export type Receipt = "take" | "past" | "gap";

export function receipt(current: number, returned: number): Receipt {
  if (returned < current) return "past";
  if (returned === current || returned === current + 1) return "take";
  return "gap";
}
