import type { Expense, InstallmentPlan, Status } from "@/types";
import { installmentEndMonth } from "@/utils/expenses/installments/installmentEndMonth";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import { monthKey } from "@/utils/monthKey";

const monthIndex = (year: number, month: number) => year * 12 + month;

// A payoff caps the end before the scheduled last cycle and bills that end month; an end-plan keeps installmentMonths
// = N and only ever sets the end anchor, so it never lands before the scheduled end the same way.
export function isPaidOffEarly(plan: InstallmentPlan & Pick<Expense, "id">, monthStatuses: Record<string, Status>): boolean {
  if (
    !isInstallment(plan) ||
    plan.startYear == null ||
    plan.startMonth == null ||
    plan.endYear == null ||
    plan.endMonth == null
  ) {
    return false;
  }
  const scheduled = installmentEndMonth(plan.startYear, plan.startMonth, plan.installmentMonths);
  return (
    monthIndex(plan.endYear, plan.endMonth) < monthIndex(scheduled.endYear, scheduled.endMonth) &&
    monthStatuses[monthKey(plan.id, plan.endYear, plan.endMonth)] === "paid"
  );
}
