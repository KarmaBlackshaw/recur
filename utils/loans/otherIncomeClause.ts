import { OTHER_PAYMENT_INCOME } from "@/constants/loans";
import { overpaymentOutClause } from "@/utils/loans/overpaymentOutClause";
import type { AccountTransaction } from "@/types";

// What the other repayments' Overpayment income does to the accounts, or undefined when there is none.
export function otherIncomeClause({ others = [], accountNameOf }: {
  // Defaults to [] only for the pre-A3 JS fixtures in scripts/loan-check.mjs, which don't pass it.
  others: readonly AccountTransaction[];
  accountNameOf: (id: string) => string;
}): string | undefined {
  return overpaymentOutClause({ removed: others, accountNameOf, income: OTHER_PAYMENT_INCOME });
}
