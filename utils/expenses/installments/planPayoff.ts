import dayjs from "dayjs";
import type { TLedgerPlan } from "@/context/AccountContext";
import { planFieldsForUpdate } from "@/db/expenses";
import type { Account, Expense, MonthStatus } from "@/types";
import { formatFullDate } from "@/utils/dates/formatFullDate";
import { BillPaymentError } from "@/utils/expenses/BillPaymentError";
import { installmentSchedule, type InstallmentLedger } from "@/utils/expenses/installments/installmentSchedule";
import type { TPlanColumns } from "@/utils/expenses/installments/installmentRevision";
import { installmentCard } from "@/utils/expenses/installments/installmentPayAccountId";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import { payoffTargetCycle } from "@/utils/expenses/installments/payoffTargetCycle";
import { round } from "@/utils/round";

export interface TPlanWrite {
  expenseId: string;
  columns: TPlanColumns;
  month: MonthStatus | null; // null → no expense_months change
  ledger: TLedgerPlan; // fed to prepareLedger
}

// Bills everything left on the first non-paid cycle as one card charge and ends the plan there. installmentMonths
// keeps its original value, so the capped end reads as paid off early.
export function planPayoff(a: {
  expense: Expense;
  ledger: InstallmentLedger;
  activeAccounts: Account[];
  amount: number;
  paidAt: string;
  bounds: { min: Date | null; max: Date };
}): TPlanWrite {
  const { expense, ledger, activeAccounts, paidAt, bounds } = a;
  if (!(a.amount > 0)) {
    throw new BillPaymentError("Payment must be at least 0.01");
  }
  const card = installmentCard(expense, activeAccounts);
  if (!isInstallment(expense) || card == null) {
    throw new BillPaymentError("This plan has no active card to charge.");
  }
  const target = payoffTargetCycle(installmentSchedule(expense, ledger), ledger, expense.id);
  if (target === null) {
    throw new BillPaymentError("This plan changed. Check it and try again.");
  }
  const { year, month } = target.cycle;
  if (target.kind === "blocked") {
    const monthName = dayjs(new Date(year, month, 1)).format("MMMM YYYY");
    throw new BillPaymentError(
      target.reason === "skipped" ? `Mark ${monthName} paid first` : `Finish ${monthName}'s part payment first`
    );
  }
  const day = dayjs(paidAt);
  if (day.isAfter(bounds.max) || (bounds.min !== null && day.isBefore(bounds.min))) {
    throw new BillPaymentError(
      bounds.min === null ? "Pick a date up to today" : `Pick a date from ${formatFullDate(bounds.min)} to today`
    );
  }
  const amount = round(a.amount, 2);
  const { endYear, endMonth, installmentMonths, installmentTotal } = planFieldsForUpdate(null, {
    ...expense,
    endYear: year,
    endMonth: month,
  });
  return {
    expenseId: expense.id,
    columns: { endYear, endMonth, installmentMonths, installmentTotal, amount: expense.amount },
    month: { expenseId: expense.id, year, month, status: "paid", amount, paidAt },
    ledger: {
      payments: {
        expenseId: expense.id,
        cycleYear: year,
        cycleMonth: month,
        inputs: [{ accountId: card.id, amount, note: "Early payoff", createdAt: paidAt }],
      },
    },
  };
}
