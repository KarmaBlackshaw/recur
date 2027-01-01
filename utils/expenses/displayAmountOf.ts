import type { Expense, Status } from "@/types";
import type { GetPayments } from "@/utils/accounts/paymentLookup";
import { installmentMonthAmount } from "@/utils/expenses/installments/installmentMonthAmount";
import { isFrozenMonth } from "@/utils/expenses/isFrozenMonth";
import { monthKey } from "@/utils/monthKey";

export interface MonthLedger {
  monthStatuses: Record<string, Status>;
  monthAmounts: Record<string, number | null>;
  getPayments: GetPayments;
}

// A variable bill reads its stored month amount; a fixed one reads it once the month is paid or part paid.
export function displayAmountOf(expense: Expense, year: number, month: number, ledger: MonthLedger): number | null {
  if (expense.recurrence === "one-off") {
    return expense.amount;
  }
  const stored = ledger.monthAmounts[monthKey(expense.id, year, month)] ?? null;
  if (expense.isVariable) {
    return stored;
  }
  if (stored != null && isFrozenMonth(expense.id, year, month, ledger)) {
    return stored;
  }
  return installmentMonthAmount(expense, year, month, ledger) ?? expense.amount;
}
