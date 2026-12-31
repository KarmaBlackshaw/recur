import dayjs from "dayjs";
import type { InstallmentPlan } from "@/types";
import { hasCycleIn } from "@/utils/dateHelpers";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";

export interface InstallmentMonth {
  index: number;
  year: number;
  month: number;
}

// The plan's active cycles, in order. Walks 0..installmentMonths-1 from the start month, so an open end stays finite
// and an early end (endYear/endMonth) cuts the list short through hasCycleIn.
export function installmentCycles(plan: InstallmentPlan): InstallmentMonth[] {
  if (!isInstallment(plan) || plan.startYear == null || plan.startMonth == null) {
    return [];
  }
  const start = dayjs(new Date(plan.startYear, plan.startMonth, 1));
  const cycles: InstallmentMonth[] = [];
  for (let index = 0; index < plan.installmentMonths; index++) {
    const at = start.add(index, "month");
    if (hasCycleIn(plan, at.year(), at.month())) {
      cycles.push({ index, year: at.year(), month: at.month() });
    }
  }
  return cycles;
}
