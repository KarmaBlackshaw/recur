import { formatAmount } from "@/utils/formatAmount";
import { loanEntriesLabel } from "@/utils/loans/loanEntriesLabel";
import { otherIncomeClause } from "@/utils/loans/otherIncomeClause";
import { removedIncomeCount } from "@/utils/loans/removedIncomeCount";
import { staysInHistory } from "@/utils/loans/staysInHistory";
import type { AccountTransaction, TRepayment } from "@/types";

export function revertRepaymentMessage({
  repayment,
  borrower,
  accountLabel,
  owesAgain,
  others = [],
  accountNameOf,
}: {
  repayment: TRepayment;
  borrower: string;
  accountLabel: string;
  owesAgain: number | undefined;
  // Other repayments' income that goes with it. Defaulted to [] for the pre-A3 JS fixtures in scripts/loan-check.mjs.
  others: readonly AccountTransaction[];
  // Only read when `others` is non-empty.
  accountNameOf: (id: string) => string;
}): { title: string; message: string } {
  const { payments, excess, total } = repayment;
  const incomeCount = removedIncomeCount({ excess, others });
  const entriesLabel = loanEntriesLabel({ paymentCount: payments.length, incomeCount });
  const isSingleEntry = payments.length === 1 && incomeCount === 0;
  const tail =
    entriesLabel == null || isSingleEntry
      ? staysInHistory("The payment")
      : staysInHistory(`The ${entriesLabel}`, true);
  const owed = owesAgain == null ? "it" : formatAmount(owesAgain);
  const clause = otherIncomeClause({ others, accountNameOf });

  return {
    title: `Revert ${borrower}'s ${formatAmount(total)} repayment?`,
    message: `${formatAmount(total)} leaves ${accountLabel} and ${borrower} owes ${owed} again${clause ? `, so ${clause}` : ""}. ${tail}`,
  };
}
