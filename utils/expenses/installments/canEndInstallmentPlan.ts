import type { Expense } from "@/types";
import { endPlanMonth } from "@/utils/expenses/installments/endPlanMonth";
import { installmentCycles } from "@/utils/expenses/installments/installmentCycles";
import { installmentProgress } from "@/utils/expenses/installments/installmentProgress";
import type { InstallmentLedger } from "@/utils/expenses/installments/installmentSchedule";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import { isPaidOffEarly } from "@/utils/expenses/installments/isPaidOffEarly";

// A running plan can end at its last paid month, unless a later month holds a part payment that would fall outside it.
export function canEndInstallmentPlan(a: { expense: Expense; ledger: InstallmentLedger }): boolean {
  const { expense, ledger } = a;
  if (!isInstallment(expense) || isPaidOffEarly(expense, ledger.monthStatuses)) {
    return false;
  }
  const { billedCount, unbilledCount } = installmentProgress(expense, ledger);
  const end = endPlanMonth(expense, ledger.monthStatuses);
  if (billedCount < 1 || unbilledCount <= 0 || end === null) {
    return false;
  }
  const endIndex = end.endYear * 12 + end.endMonth;
  return !installmentCycles(expense).some(
    ({ year, month }) => year * 12 + month > endIndex && ledger.getPayments(expense.id, year, month).length > 0
  );
}
