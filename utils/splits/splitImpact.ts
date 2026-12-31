import type { AccountTransaction, TSplitGroup } from "@/types";

export interface TSplitImpact {
  expenseCount: number;
  loanCount: number;
  payments: AccountTransaction[];
  loanOuts: AccountTransaction[];
  repayments: AccountTransaction[];
  excessIncome: AccountTransaction[];
  transactionIds: string[];
}

/** Which in-effect rows a delete / revert / edit of a split group touches. */
export function splitImpact({
  group,
  transactions,
}: {
  group: TSplitGroup;
  transactions: AccountTransaction[];
}): TSplitImpact {
  const expenseIds = new Set(group.expenses.map((expense) => expense.id));
  const loanIds = new Set(group.loans.map((loan) => loan.id));

  const payments: AccountTransaction[] = [];
  const loanOuts: AccountTransaction[] = [];
  const repayments: AccountTransaction[] = [];
  const excessIncome: AccountTransaction[] = [];

  for (const txn of transactions) {
    if (txn.kind === "payment" && txn.expenseId !== null && expenseIds.has(txn.expenseId)) {
      payments.push(txn);
    } else if (txn.loanId !== null && loanIds.has(txn.loanId)) {
      if (txn.kind === "loan_out") {
        loanOuts.push(txn);
      } else if (txn.kind === "loan_in") {
        repayments.push(txn);
      } else if (txn.kind === "income") {
        excessIncome.push(txn);
      }
    }
  }

  return {
    expenseCount: group.expenses.length,
    loanCount: group.loans.length,
    payments,
    loanOuts,
    repayments,
    excessIncome,
    transactionIds: [...payments, ...loanOuts, ...repayments, ...excessIncome].map((txn) => txn.id),
  };
}
