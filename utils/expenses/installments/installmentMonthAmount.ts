import type { InstallmentPlan } from "@/types";
import { installmentAmounts } from "@/utils/expenses/installments/installmentAmounts";
import { installmentCycleIndex } from "@/utils/expenses/installments/installmentCycleIndex";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";

// The scheduled amount for one month of the plan; null outside it.
export function installmentMonthAmount(plan: InstallmentPlan, year: number, month: number): number | null {
  const index = installmentCycleIndex(plan, year, month);
  if (index === null || !isInstallment(plan)) {
    return null;
  }
  return installmentAmounts(plan.installmentTotal, plan.installmentMonths)[index] ?? null;
}
