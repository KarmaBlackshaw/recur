import type { Expense } from "@/types";
import { MIN_PLAN_MONTHS } from "@/utils/expenses/installments/planMonthBounds";

// Min only: a plan stored by an older backup may exceed MAX_PLAN_MONTHS and must still read as a plan.
export function isInstallment<T extends Pick<Expense, "recurrence" | "installmentMonths" | "installmentTotal">>(
  expense: T
): expense is T & { installmentMonths: number; installmentTotal: number } {
  return (
    expense.recurrence === "monthly" &&
    typeof expense.installmentMonths === "number" &&
    Number.isInteger(expense.installmentMonths) &&
    expense.installmentMonths >= MIN_PLAN_MONTHS &&
    typeof expense.installmentTotal === "number" &&
    Number.isFinite(expense.installmentTotal) &&
    expense.installmentTotal > 0
  );
}
