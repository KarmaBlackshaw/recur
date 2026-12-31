import type { TRowContext, TSpreadsheetRow } from "@/utils/spreadsheetExport/types";
import type { IncomeEntry } from "@/utils/usePaidLedger";

export function incomeRows(entry: IncomeEntry, { nameOf }: TRowContext): TSpreadsheetRow[] {
  const { income } = entry;
  return [
    {
      date: entry.effDate,
      type: "income",
      description: income.note?.trim() || income.category || "Income",
      category: income.category ?? "",
      account: nameOf(income.accountId),
      amount: entry.amount,
      other: entry.loan?.borrower ?? "",
      source: entry.kind,
    },
  ];
}
