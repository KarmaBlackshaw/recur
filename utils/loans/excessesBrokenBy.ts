import { summarizeLoan } from "@/utils/loans/summarizeLoan";
import type { AccountTransaction, Loan, TRepayment } from "@/types";

// The Overpayment income of other repayments on this loan when the loan was settled before the edit and no longer is.
// Income on a loan that was already unsettled before the change is left alone: the change didn't cause it.
export function excessesBrokenBy({ repayments, loan, before, after, skipRepaymentId, today }: {
  repayments: TRepayment[];
  loan: Loan;
  before: AccountTransaction[];
  after: AccountTransaction[];
  skipRepaymentId: string | undefined;
  today: string;
}): AccountTransaction[] {
  const wasSettled = summarizeLoan({ loan, payments: before, today }).isSettled;
  const isSettled = summarizeLoan({ loan, payments: after, today }).isSettled;
  if (!wasSettled || isSettled) {
    return [];
  }
  return repayments.flatMap(({ id, excess, payments }) =>
    excess != null && id !== skipRepaymentId && payments.some(({ txn }) => txn.loanId === loan.id) ? [excess] : []
  );
}
