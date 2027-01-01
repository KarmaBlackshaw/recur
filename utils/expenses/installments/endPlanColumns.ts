import dayjs from "dayjs";
import { planFieldsForUpdate } from "@/db/expenses";
import type { Expense } from "@/types";
import { partition, sumBy } from "@/utils/collections";
import { BillPaymentError } from "@/utils/expenses/BillPaymentError";
import { canEndInstallmentPlan } from "@/utils/expenses/installments/canEndInstallmentPlan";
import { endPlanMonth } from "@/utils/expenses/installments/endPlanMonth";
import type { TPlanColumns } from "@/utils/expenses/installments/installmentRevision";
import type { InstallmentLedger } from "@/utils/expenses/installments/installmentSchedule";
import { installmentSplit } from "@/utils/expenses/installments/installmentSplit";
import { round } from "@/utils/round";

// Ends the plan at its last paid month. The total becomes what the cycles up to that month cost; a month skipped before
// it keeps its current share, so it stays due instead of being waived. Ending at month 1 leaves a plain finished bill.
export function endPlanColumns(a: { expense: Expense; ledger: InstallmentLedger }): TPlanColumns {
  const { expense, ledger } = a;
  const end = endPlanMonth(expense, ledger.monthStatuses);
  const endIndex = end === null ? -1 : end.endYear * 12 + end.endMonth;
  const [kept, after] = partition(installmentSplit(expense, ledger), ({ year, month }) => year * 12 + month <= endIndex);
  const partPaid = after.find(({ year, month }) => ledger.getPayments(expense.id, year, month).length > 0);
  if (end !== null && partPaid) {
    const monthName = dayjs(new Date(partPaid.year, partPaid.month, 1)).format("MMMM YYYY");
    throw new BillPaymentError(`Revert the part payment on ${monthName} first`);
  }
  const last = kept[kept.length - 1];
  if (end === null || !last || !canEndInstallmentPlan(a)) {
    throw new BillPaymentError("This plan changed. Check it and try again.");
  }
  const { endYear, endMonth, installmentMonths, installmentTotal } = planFieldsForUpdate(null, {
    ...expense,
    ...end,
    installmentMonths: last.index + 1,
    installmentTotal: round(sumBy(kept, "amount"), 2),
  });
  return { endYear, endMonth, installmentMonths, installmentTotal, amount: round(last.amount, 2) };
}
