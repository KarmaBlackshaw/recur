import type { Expense } from "@/types";
import type { MonthLedger } from "@/utils/expenses/displayAmountOf";
import { installmentProgress } from "@/utils/expenses/installments/installmentProgress";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import { round } from "@/utils/round";

// Unbilled installment months held against each card's available credit, keyed by accountId.
// Only each plan's remaining `left` is held, so nothing is counted twice: a part-payment already posted to the
// card ledger is already in the card's balance; unpaying a month returns it to `left`; ending a plan early caps
// hasCycleIn; deleting a plan removes it from `expenses`. A paid month has left 0 (billProgress), so it holds nothing.
export function unbilledInstallmentHolds({
  expenses,
  ...ledger
}: MonthLedger & { expenses: Expense[] }): Record<string, number> {
  const holds: Record<string, number> = {};
  for (const expense of expenses) {
    if (!isInstallment(expense) || expense.accountId == null) {
      continue;
    }
    const { remainingAmount } = installmentProgress(expense, ledger);
    if (remainingAmount <= 0) {
      continue;
    }
    holds[expense.accountId] = round((holds[expense.accountId] ?? 0) + remainingAmount, 2);
  }
  return holds;
}
