import { formatMonth } from "@/utils/dateHelpers";
import { expenseTitle } from "@/utils/expenseHelpers";
import type { DayEntry } from "@/components/DayGroupedExpenseList";
import type { TRowContext, TSpreadsheetRow } from "@/utils/spreadsheetExport/types";

export function expenseRows(entry: DayEntry, { nameOf, getPayments }: TRowContext): TSpreadsheetRow[] {
  const { expense, refDate } = entry;
  const isRecurring = expense.recurrence !== "one-off";
  const title = expenseTitle(expense);
  const cycleYear = isRecurring ? refDate.getFullYear() : null;
  const cycleMonth = isRecurring ? refDate.getMonth() : null;
  const accountId =
    entry.paidTxn?.accountId ?? getPayments(expense.id, cycleYear, cycleMonth)[0]?.accountId ?? expense.accountId;
  return [
    {
      date: entry.effDate,
      type: entry.isCard ? "cardCharge" : "expense",
      description: isRecurring ? `${title} (${formatMonth(refDate.getFullYear(), refDate.getMonth())})` : title,
      category: expense.category,
      account: accountId != null ? nameOf(accountId) : "",
      amount: -entry.amount,
      other: "",
      source: entry.kind,
    },
  ];
}
