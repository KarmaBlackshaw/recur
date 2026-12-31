import { orderBy } from "@/utils/collections";
import { paymentLookup } from "@/utils/accounts/paymentLookup";
import { round } from "@/utils/round";
import { entryRows } from "@/utils/spreadsheetExport/entryRows";
import { feeRows } from "@/utils/spreadsheetExport/feeRows";
import type { ActivityEntry } from "@/components/DayGroupedExpenseList";
import type { TSpreadsheetRow } from "@/utils/spreadsheetExport/types";
import type { ActivityFeed } from "@/utils/useActivityFeed";
import type { AccountTransaction } from "@/types";

interface Input {
  feed: Pick<ActivityFeed, "paid" | "charged" | "income" | "transfers" | "loans">;
  transactions: AccountTransaction[];
  nameOf: (accountId: string) => string;
  isIn: (date: Date) => boolean;
}

export function buildSpreadsheetRows({ feed, transactions, nameOf, isIn }: Input): TSpreadsheetRow[] {
  const context = { nameOf, getPayments: paymentLookup(transactions) };
  const entries: ActivityEntry[] = [...feed.paid, ...feed.charged, ...feed.income, ...feed.transfers, ...feed.loans];
  const rows = [
    ...entries.filter(({ effDate }) => isIn(effDate)).flatMap((entry) => entryRows(entry, context)),
    ...feeRows(transactions, nameOf, isIn),
  ].filter(({ amount }) => round(amount, 2) !== 0);
  return orderBy(rows, [(row) => row.date.getTime()], ["asc"]);
}
