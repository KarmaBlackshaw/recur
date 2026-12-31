import type { Expense } from "@/types";
import type { InstallmentProgress } from "@/utils/expenses/installments/installmentProgress";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";

export interface ActiveInstallmentPlan {
  expense: Expense;
  progress: InstallmentProgress;
}

export function activeInstallmentPlans(
  expenses: Expense[],
  accountId: string,
  progressOf: (e: Expense) => InstallmentProgress
): ActiveInstallmentPlan[] {
  const plans: ActiveInstallmentPlan[] = [];
  for (const expense of expenses) {
    if (!isInstallment(expense) || expense.accountId !== accountId) {
      continue;
    }
    const progress = progressOf(expense);
    if (progress.remainingAmount > 0) {
      plans.push({ expense, progress });
    }
  }
  return plans.sort((a, b) => a.expense.name.localeCompare(b.expense.name));
}
