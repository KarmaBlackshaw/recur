import { round } from "@/utils/round";
import { minLoanShare } from "@/utils/splits/minLoanShare";
import type { AccountTransaction, Loan } from "@/types";

export interface TSplitLoanState {
  loanId: string;
  borrower: string;
  repayments: AccountTransaction[];
  repaidTotal: number;
  earliestRepaymentAt: string | null;
  minShare: number;
}

export function splitLoanStates({
  loans,
  paymentsOf,
  lentAt,
  today,
}: {
  loans: Loan[];
  paymentsOf: (loanId: string) => AccountTransaction[];
  lentAt: string;
  today: string;
}): TSplitLoanState[] {
  return loans.map((loan) => {
    const repayments = paymentsOf(loan.id);
    const earliestRepaymentAt = repayments.reduce<string | null>(
      (earliest, payment) => (earliest === null || payment.createdAt < earliest ? payment.createdAt : earliest),
      null,
    );
    return {
      loanId: loan.id,
      borrower: loan.borrower,
      repayments,
      repaidTotal: round(repayments.reduce((sum, payment) => sum + payment.amount, 0), 2),
      earliestRepaymentAt,
      minShare: minLoanShare({ loan, payments: repayments, lentAt, today }),
    };
  });
}
