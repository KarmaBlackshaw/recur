import type { AccountTransaction, Loan } from "@/types";
import { isLoanPaymentOf } from "@/utils/loans/isLoanPaymentOf";
import { summarizeLoan, type TLoanSummary } from "@/utils/loans/summarizeLoan";

export function loanSummaries({ loans, transactions, today }: {
  loans: Loan[];
  transactions: AccountTransaction[];
  today: string;
}): Record<string, TLoanSummary<AccountTransaction>> {
  const map: Record<string, TLoanSummary<AccountTransaction>> = {};
  for (const loan of loans) {
    map[loan.id] = summarizeLoan({ loan, payments: transactions.filter(isLoanPaymentOf(loan.id)), today });
  }
  return map;
}
