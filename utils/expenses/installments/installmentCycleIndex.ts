import type { InstallmentPlan } from "@/types";
import { hasCycleIn } from "@/utils/dateHelpers";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";

const monthIndex = (year: number, month: number) => year * 12 + month;

// 0-based position of (year, month) in the plan; null outside the plan or after an early end.
export function installmentCycleIndex(plan: InstallmentPlan, year: number, month: number): number | null {
  if (!isInstallment(plan) || plan.startYear == null || plan.startMonth == null) {
    return null;
  }
  if (!hasCycleIn(plan, year, month)) {
    return null;
  }
  const index = monthIndex(year, month) - monthIndex(plan.startYear, plan.startMonth);
  return index >= 0 && index <= plan.installmentMonths - 1 ? index : null;
}
