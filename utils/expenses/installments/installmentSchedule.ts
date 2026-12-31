import type { Expense, Status } from "@/types";
import { getDueDateForMonth } from "@/utils/dateHelpers";
import { billProgressOf } from "@/utils/expenses/billProgressOf";
import type { MonthLedger } from "@/utils/expenses/displayAmountOf";
import { installmentCycles } from "@/utils/expenses/installments/installmentCycles";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import { monthKey } from "@/utils/monthKey";

export type InstallmentLedger = MonthLedger & { monthPaidAts?: Record<string, string | null> };

export interface InstallmentCycle {
  index: number;
  number: number;
  totalMonths: number;
  year: number;
  month: number;
  dueDate: Date;
  amount: number | null;
  status: Status;
  paid: number;
  left: number | null;
  paidAt: string | null;
}

export function installmentSchedule(expense: Expense, ledger: InstallmentLedger): InstallmentCycle[] {
  if (!isInstallment(expense)) {
    return [];
  }
  return installmentCycles(expense).map(({ index, year, month }) => {
    const key = monthKey(expense.id, year, month);
    const { bill, paid, left } = billProgressOf(expense, year, month, ledger);
    return {
      index,
      number: index + 1,
      totalMonths: expense.installmentMonths,
      year,
      month,
      dueDate: getDueDateForMonth(expense.dueDay, year, month),
      amount: bill,
      status: ledger.monthStatuses[key] ?? "unpaid",
      paid,
      left,
      paidAt: ledger.monthPaidAts?.[key] ?? null,
    };
  });
}
