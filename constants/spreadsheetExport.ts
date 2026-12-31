import type { TSpreadsheetRowType } from "@/utils/spreadsheetExport/types";

export const SPREADSHEET_FILE_PREFIX = "recur-spreadsheet-";
export const SPREADSHEET_EXTENSION = ".csv";
export const SPREADSHEET_MIME_TYPE = "text/csv";
export const SPREADSHEET_UTI = "public.comma-separated-values-text";

export const SPREADSHEET_COLUMNS: readonly string[] = [
  "Date",
  "Type",
  "Description",
  "Category",
  "Account",
  "Signed amount (₱)",
  "Borrower or other account",
];

export const SPREADSHEET_ROW_TYPE_LABEL: Record<TSpreadsheetRowType, string> = {
  expense: "Expense",
  cardCharge: "Card charge",
  cardBillPayment: "Card bill payment",
  fee: "Fee",
  transfer: "Transfer",
  income: "Income",
  interest: "Interest",
  taxWithheld: "Tax withheld",
  loanOut: "Loan out",
  loanRepayment: "Loan repayment",
};
