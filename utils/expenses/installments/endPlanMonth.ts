import type { InstallmentPlan, Expense, Status } from "@/types";
import { installmentCycles } from "@/utils/expenses/installments/installmentCycles";
import { monthKey } from "@/utils/monthKey";

// The last active cycle marked paid (the due-month axis, not when it was paid); null while none is.
export function endPlanMonth(
  expense: InstallmentPlan & Pick<Expense, "id">,
  monthStatuses: Record<string, Status>
): { endYear: number; endMonth: number } | null {
  const paid = installmentCycles(expense).filter(
    ({ year, month }) => monthStatuses[monthKey(expense.id, year, month)] === "paid"
  );
  const last = paid[paid.length - 1];
  return last ? { endYear: last.year, endMonth: last.month } : null;
}
