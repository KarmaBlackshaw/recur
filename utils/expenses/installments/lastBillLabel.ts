import type { Expense } from "@/types";
import { formatMonth } from "@/utils/dateHelpers";
import { installmentEndMonth } from "@/utils/expenses/installments/installmentEndMonth";

// " · last bill Sep 2027" for a plan's meta line, or "" when its last bill can't be named.
// The stored end month always wins (a payoff-capped plan ends before start + months). Pass `fallbackMonths` to name
// the last bill from the plan's start plus that many months when there is no stored end; without it, no end reads "".
export function lastBillLabel(expense: Expense, fallbackMonths?: number): string {
  const { endYear, endMonth, startYear, startMonth } = expense;
  if (typeof endYear === "number" && typeof endMonth === "number") {
    return ` · last bill ${formatMonth(endYear, endMonth)}`;
  }
  if (fallbackMonths === undefined || typeof startYear !== "number" || typeof startMonth !== "number") {
    return "";
  }
  const end = installmentEndMonth(startYear, startMonth, fallbackMonths);
  return ` · last bill ${formatMonth(end.endYear, end.endMonth)}`;
}
