import type { AccountTransaction, TRepayment } from "@/types";

export type TLoanIncomeRoute =
  | { pathname: "/loan/[id]"; params: { id: string } }
  | { pathname: "/loan/borrower"; params: { name: string; tab: "payments" } };

// Where a loan's Overpayment income opens: its loan, or the borrower's Payments tab when its repayment paid several
// loans. Null for any other income, which keeps its own edit screen.
export function loanIncomeRoute({ transaction, repayments }: {
  transaction: AccountTransaction;
  repayments: TRepayment[];
}): TLoanIncomeRoute | null {
  const { kind, loanId, transferId, repaymentId } = transaction;
  if (kind !== "income" || loanId == null || transferId != null) {
    return null;
  }
  const repayment = repayments.find(({ id }) => repaymentId != null && id === repaymentId);
  if (repayment != null && repayment.payments.length > 1 && repayment.borrower != null) {
    return { pathname: "/loan/borrower", params: { name: repayment.borrower, tab: "payments" } };
  }
  return { pathname: "/loan/[id]", params: { id: loanId } };
}
