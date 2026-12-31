import { groupBy } from "@/utils/collections";
import type { TSpreadsheetRow } from "@/utils/spreadsheetExport/types";
import type { AccountTransaction } from "@/types";

export function feeRows(
  transactions: AccountTransaction[],
  nameOf: (accountId: string) => string,
  isIn: (date: Date) => boolean
): TSpreadsheetRow[] {
  const byTransfer = groupBy(
    transactions.filter(({ transferId }) => transferId != null),
    "transferId"
  );
  return transactions.flatMap((transaction): TSpreadsheetRow[] => {
    const date = new Date(transaction.createdAt);
    if (transaction.kind !== "fee" || !isIn(date)) {
      return [];
    }
    const counterpart =
      transaction.transferId != null
        ? byTransfer[transaction.transferId]?.find(
            ({ kind, accountId }) => kind === "transfer" && accountId !== transaction.accountId
          )
        : undefined;
    return [
      {
        date,
        type: "fee",
        description: transaction.note?.trim() || "Fee",
        category: "",
        account: nameOf(transaction.accountId),
        amount: -Math.abs(transaction.amount),
        other: counterpart ? nameOf(counterpart.accountId) : "",
        source: "fee",
      },
    ];
  });
}
