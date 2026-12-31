import type { AccountTransaction, TSplitGroup } from "@/types";

/**
 * Ids of the in-effect rows an edit replaces or deletes, for the combined overdraft check:
 * every group-expense payment, every group-loan loan_out, and every row of a removed loan.
 * A retained loan's loan_in / income rows stay.
 */
export function splitReplacedIds({
  group,
  removedLoanIds,
  transactions,
}: {
  group: TSplitGroup;
  removedLoanIds: string[];
  transactions: AccountTransaction[];
}): Set<string> {
  const expenseIds = new Set(group.expenses.map((expense) => expense.id));
  const loanIds = new Set(group.loans.map((loan) => loan.id));
  const removed = new Set(removedLoanIds);
  const ids = new Set<string>();

  for (const txn of transactions) {
    const isGroupPayment =
      txn.kind === "payment" && txn.expenseId !== null && expenseIds.has(txn.expenseId);
    const isGroupLoanOut =
      txn.kind === "loan_out" && txn.loanId !== null && loanIds.has(txn.loanId);
    const isRemovedLoanRow = txn.loanId !== null && removed.has(txn.loanId);
    if (isGroupPayment || isGroupLoanOut || isRemovedLoanRow) {
      ids.add(txn.id);
    }
  }

  return ids;
}
