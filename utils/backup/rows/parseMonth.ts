import type { MonthStatus, Status } from "@/types";
import { isFiniteNumber, isInteger, isMonthIndex, isOneOf, isOptional, isRecord, isString } from "@/utils/backup/guards";
import type { TAllFields } from "@/utils/backup/types";

const STATUSES: readonly Status[] = ["paid", "unpaid"];

export function parseMonth(value: unknown): MonthStatus | null {
  if (!isRecord(value)) {
    return null;
  }
  const { expenseId, year, month, status, amount, paidAt } = value;
  if (!isString(expenseId) || !isInteger(year) || !isMonthIndex(month) || !isOneOf(STATUSES, status)) {
    return null;
  }
  if (!isOptional(amount, isFiniteNumber) || !isOptional(paidAt, isString)) {
    return null;
  }
  const row: TAllFields<MonthStatus> = {
    expenseId,
    year,
    month,
    status,
    amount: amount ?? null,
    paidAt: paidAt ?? null,
  };
  return row;
}
