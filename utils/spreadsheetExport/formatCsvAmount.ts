import { round } from "@/utils/round";

export function formatCsvAmount(amount: number): string {
  return round(amount, 2).toFixed(2);
}
