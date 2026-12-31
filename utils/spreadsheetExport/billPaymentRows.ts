import { DELETED_ACCOUNT } from "@/constants/accounts";
import type { TSpreadsheetRow } from "@/utils/spreadsheetExport/types";
import type { BillPaymentEntry } from "@/utils/usePaidLedger";

export function billPaymentRows(entry: BillPaymentEntry): TSpreadsheetRow[] {
  return [
    {
      date: entry.effDate,
      type: "cardBillPayment",
      description: `${entry.account.name} bill payment`,
      category: "",
      account: entry.sourceName ?? DELETED_ACCOUNT,
      amount: -entry.amount,
      other: entry.account.name,
      source: entry.kind,
    },
  ];
}
