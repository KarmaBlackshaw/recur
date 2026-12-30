import type { AccountTransaction } from "@/types";

// How many Overpayment income rows a payment removal takes with it: its own plus the other repayments'.
export function removedIncomeCount({ excess, others = [] }: {
  excess: AccountTransaction | undefined;
  // Defaults to [] only for the pre-A3 JS fixtures in scripts/loan-check.mjs, which don't pass it.
  others: readonly AccountTransaction[];
}): number {
  return (excess ? 1 : 0) + others.length;
}
