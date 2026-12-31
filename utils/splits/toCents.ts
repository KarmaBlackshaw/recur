import { round } from "@/utils/round";

export function toCents(amount: number): number {
  return Math.round(round(amount, 2) * 100);
}
