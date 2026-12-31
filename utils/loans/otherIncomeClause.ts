import { OTHER_PAYMENT_INCOME } from "@/constants/loans";
import { formatAmount } from "@/utils/formatAmount";
import { removedIncome } from "@/utils/loans/removedIncome";
import type { AccountTransaction } from "@/types";

// What the other repayments' Overpayment income does to the accounts, or undefined when there is none.
export function otherIncomeClause({ others = [], accountNameOf }: {
  // Defaults to [] only for the pre-A3 JS fixtures in scripts/loan-check.mjs, which don't pass it.
  others: readonly AccountTransaction[];
  accountNameOf: (id: string) => string;
}): string | undefined {
  if (others.length === 0) {
    return undefined;
  }

  const { total, accounts } = removedIncome({ removed: others, accountNameOf });
  return `${formatAmount(total)} overpayment ${OTHER_PAYMENT_INCOME} comes out of ${accounts}`;
}
