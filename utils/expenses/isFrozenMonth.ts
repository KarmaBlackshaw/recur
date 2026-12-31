import type { MonthLedger } from "@/utils/expenses/displayAmountOf";
import { monthKey } from "@/utils/monthKey";

// A month is frozen once it is marked paid or holds a live payment.
export function isFrozenMonth(
  expenseId: string,
  year: number,
  month: number,
  { monthStatuses, getPayments }: MonthLedger
): boolean {
  return monthStatuses[monthKey(expenseId, year, month)] === "paid" || getPayments(expenseId, year, month).length > 0;
}
