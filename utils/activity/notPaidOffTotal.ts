import { sumBy } from "@/utils/collections";
import type { AccountTransaction } from "@/types";
import type { DayEntry } from "@/components/DayGroupedExpenseList";

export function notPaidOffTotal(
  charged: Pick<DayEntry, "expense" | "refDate" | "amount" | "paidTxn">[],
  { isTxnCharged, isCharged }: {
    isTxnCharged: (txn: AccountTransaction) => boolean;
    isCharged: (expenseId: string, cycleYear: number | null, cycleMonth: number | null) => boolean;
  }
): number {
  return sumBy(
    charged.filter(({ expense, refDate, paidTxn }) => {
      if (paidTxn) {
        return isTxnCharged(paidTxn);
      }
      return expense.recurrence === "one-off"
        ? isCharged(expense.id, null, null)
        : isCharged(expense.id, refDate.getFullYear(), refDate.getMonth());
    }),
    "amount"
  );
}
