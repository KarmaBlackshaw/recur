import { DELETED_ACCOUNT } from "@/constants/accounts";
import { customTransferNote } from "@/utils/accounts/customTransferNote";
import type { TSpreadsheetRow } from "@/utils/spreadsheetExport/types";
import type { TransferEntry } from "@/utils/usePaidLedger";

export function transferRows(entry: TransferEntry): TSpreadsheetRow[] {
  const from = entry.fromName ?? DELETED_ACCOUNT;
  const to = entry.toName ?? DELETED_ACCOUNT;
  const transfer: TSpreadsheetRow = {
    date: entry.effDate,
    type: "transfer",
    description: customTransferNote(entry.transfer.note, from, to)?.trim() || "Transfer",
    category: "",
    account: from,
    amount: -entry.amount,
    other: to,
    source: entry.kind,
  };
  if (entry.earned <= 0) {
    return [transfer];
  }
  const earned: TSpreadsheetRow = {
    date: entry.effDate,
    type: "income",
    description: "Earned on transfer",
    category: entry.earnedCategory ?? "",
    account: entry.earnedAccountName ?? entry.toName ?? DELETED_ACCOUNT,
    amount: entry.earned,
    other: entry.fromName ?? "",
    source: entry.kind,
  };
  return [transfer, earned];
}
