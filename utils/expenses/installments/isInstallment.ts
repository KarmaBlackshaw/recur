import type { Expense } from "@/types";

export function isInstallment<T extends Pick<Expense, "recurrence" | "installmentMonths" | "installmentTotal">>(
  expense: T
): expense is T & { installmentMonths: number; installmentTotal: number } {
  return (
    expense.recurrence === "monthly" &&
    typeof expense.installmentMonths === "number" &&
    Number.isInteger(expense.installmentMonths) &&
    expense.installmentMonths >= 2 &&
    typeof expense.installmentTotal === "number" &&
    Number.isFinite(expense.installmentTotal) &&
    expense.installmentTotal > 0
  );
}
