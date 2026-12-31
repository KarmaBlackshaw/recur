import type { AccountType } from "@/types";
import { round } from "@/utils/round";

// A credit card charge is stored positive; cash and debit spend are stored negative.
// `0 - x` (not `-x`) so a zero amount yields +0, never -0.
export function signedSpend(amount: number, accountType: AccountType | undefined): number {
  if (accountType === "credit") {
    return round(amount, 2);
  }
  return 0 - round(amount, 2);
}
