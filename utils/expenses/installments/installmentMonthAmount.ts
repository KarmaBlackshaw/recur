import type { Expense, InstallmentPlan } from "@/types";
import type { MonthLedger } from "@/utils/expenses/displayAmountOf";
import { installmentSplit } from "@/utils/expenses/installments/installmentSplit";

// The plan's amount for one month: frozen months keep theirs, the rest share what is left; null outside the plan.
export function installmentMonthAmount(
  plan: InstallmentPlan & Pick<Expense, "id">,
  year: number,
  month: number,
  ledger: MonthLedger
): number | null {
  return installmentSplit(plan, ledger).find((cycle) => cycle.year === year && cycle.month === month)?.amount ?? null;
}
