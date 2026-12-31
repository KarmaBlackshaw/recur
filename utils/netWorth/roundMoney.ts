import { round } from "@/utils/round";

// round() of a tiny negative returns -0, which strict equality tells apart from 0.
export function roundMoney(value: number): number {
  return round(value, 2) + 0;
}
