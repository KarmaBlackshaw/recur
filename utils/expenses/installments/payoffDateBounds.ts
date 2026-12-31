import dayjs, { type Dayjs } from "dayjs";
import type { Account, CardBill, Expense } from "@/types";
import { billForPurchase } from "@/utils/cardBills";
import { installmentCycles } from "@/utils/expenses/installments/installmentCycles";
import type { InstallmentLedger } from "@/utils/expenses/installments/installmentSchedule";
import { isFrozenMonth } from "@/utils/expenses/isFrozenMonth";
import { monthKey } from "@/utils/monthKey";

const later = (a: Dayjs | null, b: Dayjs | null): Dayjs | null => {
  if (a === null || b === null) {
    return a ?? b;
  }
  return a.isAfter(b) ? a : b;
};

// The day the latest frozen cycle was marked paid: a payoff can't predate the last billed month.
function lastFrozenPaidDay(expense: Expense, ledger: InstallmentLedger): Dayjs | null {
  let newest: Dayjs | null = null;
  for (const { year, month } of installmentCycles(expense)) {
    const paidAt = ledger.monthPaidAts?.[monthKey(expense.id, year, month)] ?? null;
    if (paidAt !== null && isFrozenMonth(expense.id, year, month, ledger)) {
      newest = later(newest, dayjs(paidAt).startOf("day"));
    }
  }
  return newest;
}

// The day after the cut-off of the newest closed, paid statement between `from` and today: keeps a payoff out of it.
function afterLastPaidStatement(
  card: Account,
  getCardBills: (y: number, m: number) => CardBill[],
  from: Date,
  today: Date
): Dayjs | null {
  const { statementDay, dueDay } = card;
  if (statementDay == null || dueDay == null) {
    return null;
  }
  const last = dayjs(billForPurchase(statementDay, dueDay, today).dueDate).startOf("month");
  let newest: Dayjs | null = null;
  let at = dayjs(billForPurchase(statementDay, dueDay, from).dueDate).startOf("month");
  while (!at.isAfter(last)) {
    const bill = getCardBills(at.year(), at.month()).find(({ account }) => account.id === card.id);
    if (bill && bill.isPaid && dayjs(bill.cutoff).isBefore(today, "day")) {
      newest = dayjs(bill.cutoff).add(1, "day").startOf("day");
    }
    at = at.add(1, "month");
  }
  return newest;
}

export function payoffDateBounds(a: {
  expense: Expense;
  ledger: InstallmentLedger;
  card: Account;
  getCardBills: (y: number, m: number) => CardBill[];
  today: Date;
}): { min: Date | null; max: Date } {
  const { expense, ledger, card, getCardBills, today } = a;
  const paidDay = lastFrozenPaidDay(expense, ledger);
  const planStart =
    expense.startYear != null && expense.startMonth != null ? new Date(expense.startYear, expense.startMonth, 1) : today;
  const afterStatement = afterLastPaidStatement(card, getCardBills, paidDay?.toDate() ?? planStart, today);
  const min = later(paidDay, afterStatement);
  const startOfToday = dayjs(today).startOf("day");
  // A frozen month paid on a future date would put min after today; cap it at today's start so the range stays pickable.
  const cappedMin = min !== null && min.isAfter(startOfToday) ? startOfToday : min;
  return { min: cappedMin?.toDate() ?? null, max: dayjs(today).endOf("day").toDate() };
}
