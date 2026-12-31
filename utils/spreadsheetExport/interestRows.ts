import { DELETED_ACCOUNT } from "@/constants/accounts";
import { INTEREST_CATEGORY } from "@/constants/categories";
import type { TSpreadsheetRow } from "@/utils/spreadsheetExport/types";
import type { InterestEntry } from "@/utils/usePaidLedger";

export function interestRows(entry: InterestEntry): TSpreadsheetRow[] {
  const account = entry.accountName ?? DELETED_ACCOUNT;
  const interest: TSpreadsheetRow = {
    date: entry.effDate,
    type: "interest",
    description: "Interest",
    category: INTEREST_CATEGORY,
    account,
    amount: entry.interest.amount,
    other: "",
    source: entry.kind,
  };
  if (entry.tax <= 0) {
    return [interest];
  }
  const tax: TSpreadsheetRow = {
    date: entry.effDate,
    type: "taxWithheld",
    description: "Tax withheld",
    category: INTEREST_CATEGORY,
    account,
    amount: -entry.tax,
    other: "",
    source: entry.kind,
  };
  return [interest, tax];
}
