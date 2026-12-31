import { formatAmount } from "@/utils/formatAmount";
import { otherIncomeClause } from "@/utils/loans/otherIncomeClause";
import type { AccountTransaction } from "@/types";

export type TPaymentRemoval = {
  payment: AccountTransaction;
  excess: AccountTransaction | undefined;
  // Other repayments' income removed with it (TPaymentRemovalPlan.others). Defaulted to [] in the destructuring below for
  // the pre-A3 JS fixtures in scripts/loan-check.mjs, which pass none.
  others: readonly AccountTransaction[];
  borrower: string;
  accountNameOf: (accountId: string) => string;
};

// What a payment's removal undoes, the Overpayment income it brought and the other repayments' income included.
export function paymentLeavesClause({ payment, excess, others = [], borrower, accountNameOf }: TPaymentRemoval): string {
  const moneyLeaves = `The money leaves ${accountNameOf(payment.accountId)} and ${borrower} owes it again`;
  const ownLeaves = excess
    ? `the ${formatAmount(excess.amount)} overpayment income ${
        excess.accountId === payment.accountId ? "leaves too" : `leaves ${accountNameOf(excess.accountId)}`
      }`
    : undefined;
  const clauses = [ownLeaves, otherIncomeClause({ others, accountNameOf })].filter(
    (clause): clause is string => clause != null
  );
  if (clauses.length === 0) {
    return moneyLeaves;
  }
  return `${moneyLeaves}, so ${clauses.join(" and ")}`;
}
