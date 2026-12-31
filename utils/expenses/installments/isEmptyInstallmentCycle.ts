import type { Expense } from "@/types";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";

// A plan cycle with nothing left to bill (after an early payoff or end-plan) is not an unpaid bill.
export function isEmptyInstallmentCycle(expense: Expense, left: number | null): boolean {
  return isInstallment(expense) && left === 0;
}
