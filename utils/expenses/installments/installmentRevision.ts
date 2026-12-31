import type { Expense } from "@/types";
import type { MonthLedger } from "@/utils/expenses/displayAmountOf";
import { installmentAmounts } from "@/utils/expenses/installments/installmentAmounts";
import { installmentEndMonth } from "@/utils/expenses/installments/installmentEndMonth";
import { installmentSplit } from "@/utils/expenses/installments/installmentSplit";
import { validateInstallmentEdit } from "@/utils/expenses/installments/validateInstallmentEdit";
import { round } from "@/utils/round";

// All five keys are always present; the values may be null by design (ending at month 1 nulls months and total).
export type TPlanColumns = Required<Pick<Expense, "endYear" | "endMonth" | "installmentMonths" | "installmentTotal" | "amount">>;

export function installmentRevision(
  existing: Expense | null,
  ledger: MonthLedger,
  next: { total: number; months: number; startYear: number; startMonth: number }
): TPlanColumns {
  const { alreadyCharged, remainingCount, remainingTotal } = validateInstallmentEdit(existing, ledger, next);
  const { endYear, endMonth } = installmentEndMonth(next.startYear, next.startMonth, next.months);

  if (remainingCount <= 0) {
    const frozen = existing === null ? [] : installmentSplit(existing, ledger).filter((cycle) => cycle.isFrozen);
    const lastFrozen = frozen.reduce<(typeof frozen)[number] | null>(
      (last, cycle) => (last === null || cycle.index > last.index ? cycle : last),
      null
    );
    return {
      endYear,
      endMonth,
      installmentMonths: next.months,
      installmentTotal: alreadyCharged,
      amount: lastFrozen?.amount ?? null,
    };
  }

  const shares = installmentAmounts(remainingTotal, remainingCount);
  return {
    endYear,
    endMonth,
    installmentMonths: next.months,
    installmentTotal: round(next.total, 2),
    amount: shares[shares.length - 1] ?? null,
  };
}
