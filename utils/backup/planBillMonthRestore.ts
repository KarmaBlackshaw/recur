import type { AccountTransaction, MonthStatus } from '@/types';
import { paymentMonthKey } from '@/utils/expenses/paymentMonthKey';

export interface TBillMonthRestoreInput {
  transactions: readonly AccountTransaction[];
  months: readonly MonthStatus[];
  localMonthKeys: ReadonlySet<string>;
  localPaymentKeys: ReadonlySet<string>;
  // Expense ids on the device before the import, never a read after the expense inserts.
  localExpenseIds: ReadonlySet<string>;
}

export interface TBillMonthRestorePlan {
  transactions: AccountTransaction[];
  months: MonthStatus[];
  skippedTransactions: AccountTransaction[];
  skippedMonths: MonthStatus[];
}

// Device wins per bill-month. A month row never moves money, a payment does, so they have different owners.
// A skipped payment's reversal still ends up in `transactions` and the caller drops it (its original isn't in
// `insertedIds`). A bill-month whose backup payment sits on a missing account still imports its month row (the
// payment becomes `unlinked` in the caller), never a half-month.
export function planBillMonthRestore(input: TBillMonthRestoreInput): TBillMonthRestorePlan {
  const { transactions, months, localMonthKeys, localPaymentKeys, localExpenseIds } = input;
  const backupMonthKeys = new Set(months.map((m) => paymentMonthKey(m.expenseId, m.year, m.month)));

  const plan: TBillMonthRestorePlan = { transactions: [], months: [], skippedTransactions: [], skippedMonths: [] };

  for (const m of months) {
    if (localMonthKeys.has(paymentMonthKey(m.expenseId, m.year, m.month))) {
      plan.skippedMonths.push(m);
    } else {
      plan.months.push(m);
    }
  }

  for (const t of transactions) {
    const expenseId = t.expenseId;
    if (t.kind !== 'payment' || expenseId === null) {
      plan.transactions.push(t);
      continue;
    }
    const key = paymentMonthKey(expenseId, t.cycleYear, t.cycleMonth);
    const hasBackupMonthRow = t.cycleYear !== null && t.cycleMonth !== null && backupMonthKeys.has(key);
    const isHeldLocally =
      localMonthKeys.has(key) ||
      localPaymentKeys.has(key) ||
      (localExpenseIds.has(expenseId) && !hasBackupMonthRow);
    if (isHeldLocally) {
      plan.skippedTransactions.push(t);
    } else {
      plan.transactions.push(t);
    }
  }

  return plan;
}
