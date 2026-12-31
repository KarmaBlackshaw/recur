import { billPaymentRows } from "@/utils/spreadsheetExport/billPaymentRows";
import { expenseRows } from "@/utils/spreadsheetExport/expenseRows";
import { incomeRows } from "@/utils/spreadsheetExport/incomeRows";
import { interestRows } from "@/utils/spreadsheetExport/interestRows";
import { loanOutRows } from "@/utils/spreadsheetExport/loanOutRows";
import { repaymentRows } from "@/utils/spreadsheetExport/repaymentRows";
import { transferRows } from "@/utils/spreadsheetExport/transferRows";
import type { ActivityEntry } from "@/components/DayGroupedExpenseList";
import type { TRowContext, TSpreadsheetRow } from "@/utils/spreadsheetExport/types";

export function entryRows(entry: ActivityEntry, context: TRowContext): TSpreadsheetRow[] {
  switch (entry.kind) {
    case "expense":
      return expenseRows(entry, context);
    case "billPayment":
      return billPaymentRows(entry);
    case "transfer":
      return transferRows(entry);
    case "income":
      return incomeRows(entry, context);
    case "interest":
      return interestRows(entry);
    case "loan":
      return loanOutRows(entry, context);
    case "repayment":
      return repaymentRows(entry, context);
  }
}
