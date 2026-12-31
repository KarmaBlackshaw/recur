import type { TRowContext, TSpreadsheetRow } from "@/utils/spreadsheetExport/types";
import type { LoanActivityEntry } from "@/utils/useLoanActivity";

export function loanOutRows(entry: LoanActivityEntry, { nameOf }: TRowContext): TSpreadsheetRow[] {
  return [
    {
      date: entry.effDate,
      type: "loanOut",
      description: entry.loan?.note?.trim() || "Loan",
      category: "",
      account: nameOf(entry.loanTxn.accountId),
      amount: -entry.amount,
      other: entry.loan?.borrower ?? "",
      source: entry.kind,
    },
  ];
}
