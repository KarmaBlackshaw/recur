import type { AccountTransaction } from "@/types";

export function isLoanPaymentOf(loanId: string) {
  return (t: AccountTransaction) => t.loanId === loanId && t.kind === "loan_in";
}
