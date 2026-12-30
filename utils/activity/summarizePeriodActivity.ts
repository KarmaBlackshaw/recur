import { sumBy } from "@/utils/collections";
import type { ActivityEntry } from "@/components/DayGroupedExpenseList";
import type { ActivityFeed } from "@/utils/useActivityFeed";
import type { AccountTransaction, ActivitySegment, TransactionKind } from "@/types";

export function summarizePeriodActivity(
  feed: ActivityFeed,
  transactions: readonly AccountTransaction[],
  isCharged: (expenseId: string, cycleYear: number | null, cycleMonth: number | null) => boolean,
  inPeriod: (entry: { effDate: Date }) => boolean
) {
  const charged = feed.charged.filter(inPeriod);
  const notPaidOff = sumBy(
    charged.filter(({ expense, refDate }) =>
      expense.recurrence === "one-off"
        ? isCharged(expense.id, null, null)
        : isCharged(expense.id, refDate.getFullYear(), refDate.getMonth())
    ),
    "amount"
  );
  const periodTxnTotal = (kind: TransactionKind) =>
    sumBy(
      transactions.filter((t) => t.kind === kind).map((t) => ({ effDate: new Date(t.createdAt), amount: Math.abs(t.amount) })).filter(inPeriod),
      "amount"
    );
  const fees = periodTxnTotal("fee");
  const transfers = feed.transfers.filter(inPeriod);
  const loans = feed.loans.filter(inPeriod);
  const byFilter: Record<ActivitySegment, ActivityEntry[]> = {
    all: feed.all.filter(inPeriod),
    paid: feed.paid.filter(inPeriod),
    charged,
    income: feed.income.filter(inPeriod),
    transfers,
    loans,
  };
  const transferIncome = sumBy(transfers, "earned");
  return {
    byFilter,
    notPaidOff,
    fees,
    transferIncome,
    lent: sumBy(loans, (entry) => (entry.kind === "loan" ? entry.amount : 0)),
    repaid: sumBy(loans, (entry) => (entry.kind === "repayment" ? entry.repayment.principal : 0)),
    moneyIn: sumBy(byFilter.income, "amount") + transferIncome,
    paidTotal: sumBy(byFilter.paid, "amount") + fees,
    chargedTotal: sumBy(charged, "amount"),
  };
}
