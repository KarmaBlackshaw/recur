import { planFieldsForUpdate } from "@/db/expenses";
import type { Expense } from "@/types";
import { BillPaymentError } from "@/utils/expenses/BillPaymentError";
import { installmentEndMonth } from "@/utils/expenses/installments/installmentEndMonth";
import type { InstallmentLedger } from "@/utils/expenses/installments/installmentSchedule";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import { isPaidOffEarly } from "@/utils/expenses/installments/isPaidOffEarly";
import type { TPlanWrite } from "@/utils/expenses/installments/planPayoff";

// Undoes a payoff: every live row of the payoff month is reversed, the month is unpaid again and the end goes back
// to the plan's scheduled last cycle.
export function planReopen(a: { expense: Expense; ledger: InstallmentLedger }): TPlanWrite {
  const { expense, ledger } = a;
  if (
    !isInstallment(expense) ||
    expense.startYear == null ||
    expense.startMonth == null ||
    expense.endYear == null ||
    expense.endMonth == null ||
    !isPaidOffEarly(expense, ledger.monthStatuses)
  ) {
    throw new BillPaymentError("This plan changed. Check it and try again.");
  }
  const { endYear: year, endMonth: month } = expense;
  const { endYear, endMonth, installmentMonths, installmentTotal } = planFieldsForUpdate(null, {
    ...expense,
    ...installmentEndMonth(expense.startYear, expense.startMonth, expense.installmentMonths),
  });
  return {
    expenseId: expense.id,
    columns: { endYear, endMonth, installmentMonths, installmentTotal, amount: expense.amount },
    month: { expenseId: expense.id, year, month, status: "unpaid", amount: null, paidAt: null },
    ledger: { reverseIds: ledger.getPayments(expense.id, year, month).map(({ id }) => id) },
  };
}
