import { round } from "@/utils/round";

// The interest a credit leaves after the tax withheld with it, in centavos. `tax` is the withheld amount as a positive number.
export function netInterest(gross: number, tax: number): number {
  return round(gross - tax, 2);
}
