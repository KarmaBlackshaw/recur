import { formatAmount } from "@/utils/formatAmount";
import { removedIncome } from "@/utils/loans/removedIncome";
import type { AccountTransaction } from "@/types";

// "₱X overpayment <income> comes out of <accounts>" for the Overpayment income a change takes out, or undefined when there is none.
export function overpaymentOutClause({ removed, accountNameOf, income = "income" }: {
  removed: readonly AccountTransaction[];
  accountNameOf: (id: string) => string;
  income?: string;
}): string | undefined {
  if (removed.length === 0) {
    return undefined;
  }

  const { total, accounts } = removedIncome({ removed, accountNameOf });
  return `${formatAmount(total)} overpayment ${income} comes out of ${accounts}`;
}
