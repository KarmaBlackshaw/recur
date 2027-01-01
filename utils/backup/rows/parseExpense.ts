import type { Expense, Status } from "@/types";
import { MIN_PLAN_MONTHS } from "@/utils/expenses/installments/planMonthBounds";
import {
  isBoolean,
  isDayOfMonth,
  isFiniteNumber,
  isInteger,
  isMonthIndex,
  isOneOf,
  isOptional,
  isRecord,
  isString,
} from "@/utils/backup/guards";
import type { TAllFields } from "@/utils/backup/types";

// 'weekly' is accepted from older backups and becomes 'monthly', as backfillHistory did.
const RECURRENCES = ["weekly", "monthly", "yearly", "one-off"] as const;
const STATUSES: readonly Status[] = ["paid", "unpaid"];

export function parseExpense(value: unknown): Expense | null {
  if (!isRecord(value)) {
    return null;
  }
  const {
    id,
    name,
    category,
    amount,
    dueDay,
    recurrence,
    status,
    isVariable,
    notes,
    createdAt,
    reminderDaysBefore,
    paidDate,
    startYear,
    startMonth,
    endYear,
    endMonth,
    accountId,
    installmentMonths,
    installmentTotal,
  } = value;
  if (
    !isString(id) ||
    !isString(name) ||
    !isString(category) ||
    !isString(createdAt) ||
    !isDayOfMonth(dueDay) ||
    !isOneOf(RECURRENCES, recurrence) ||
    !isOneOf(STATUSES, status)
  ) {
    return null;
  }
  if (
    !isOptional(amount, isFiniteNumber) ||
    !isOptional(isVariable, isBoolean) ||
    !isOptional(notes, isString) ||
    !isOptional(reminderDaysBefore, isInteger) ||
    !isOptional(paidDate, isString) ||
    !isOptional(startYear, isInteger) ||
    !isOptional(startMonth, isMonthIndex) ||
    !isOptional(endYear, isInteger) ||
    !isOptional(endMonth, isMonthIndex) ||
    !isOptional(accountId, isString) ||
    !isOptional(installmentMonths, (v): v is number => isInteger(v) && v >= MIN_PLAN_MONTHS) ||
    !isOptional(installmentTotal, (v): v is number => isFiniteNumber(v) && v > 0)
  ) {
    return null;
  }
  const row: TAllFields<Expense> = {
    id,
    name,
    category,
    amount: amount ?? null,
    dueDay,
    recurrence: recurrence === "weekly" ? "monthly" : recurrence,
    status,
    isVariable: Boolean(isVariable),
    notes: notes ?? undefined,
    createdAt,
    reminderDaysBefore: reminderDaysBefore ?? null,
    paidDate: paidDate ?? null,
    startYear: startYear ?? null,
    startMonth: startMonth ?? null,
    endYear: endYear ?? null,
    endMonth: endMonth ?? null,
    accountId: accountId ?? null,
    installmentMonths: installmentMonths ?? null,
    installmentTotal: installmentTotal ?? null,
  };
  return row;
}
