import dayjs from "dayjs";
import type { Account, AccountTransaction, CardBillOverride, Loan, NetWorth, TDayCheckpoint, TNetWorthPoint } from "@/types";
import { accountBalances } from "@/utils/accounts/accountBalances";
import { accountBalancesAt } from "@/utils/accounts/accountBalancesAt";
import { accountsNetWorth } from "@/utils/accounts/accountsNetWorth";
import { lentTotal } from "@/utils/loans/lentTotal";
import { loanSummaries } from "@/utils/loans/loanSummaries";
import { loanSummariesAt } from "@/utils/loans/loanSummariesAt";
import { combineNetWorth } from "@/utils/netWorth/combineNetWorth";
import { historyStart } from "@/utils/netWorth/historyStart";
import { inEffectTransactions } from "@/utils/reversals/inEffectTransactions";

// Every month from the first month on record up to, and excluding, the month of `today`.
function monthsBefore(start: Date | null, thisMonth: dayjs.Dayjs): dayjs.Dayjs[] {
  const months: dayjs.Dayjs[] = [];
  if (start == null) {
    return months;
  }
  for (let month = dayjs(start).startOf("month"); month.isBefore(thisMonth); month = month.add(1, "month")) {
    months.push(month);
  }
  return months;
}

// Fallback for today when the caller has no live figure: the same pipeline the contexts run, so it equals useNetWorth().
function liveNetWorth(a: {
  accounts: Account[];
  ledger: AccountTransaction[];
  billOverrides: CardBillOverride[];
  loans: Loan[];
  today: string;
}): NetWorth {
  const { accounts, ledger, billOverrides, loans, today } = a;
  const transactions = inEffectTransactions(ledger);
  const active = loans.filter((loan) => loan.revertedAt == null);
  return combineNetWorth(
    accountsNetWorth(accounts, accountBalances({ accounts, transactions, billOverrides })),
    lentTotal(active, loanSummaries({ loans: active, transactions, today }))
  );
}

// Month-end net worth from the first month on record, then today's point. `todayNetWorth` (the Accounts hero's
// useNetWorth()) is used verbatim for today's point so the two can never drift.
export function netWorthHistory(a: {
  accounts: Account[];
  ledger: AccountTransaction[];
  billOverrides: CardBillOverride[];
  loans: Loan[];
  today: string;
  todayNetWorth?: NetWorth;
}): TNetWorthPoint[] {
  const { accounts, ledger, billOverrides, loans, today, todayNetWorth } = a;
  const todayDay = dayjs(today);
  const months = monthsBefore(historyStart(accounts, ledger), todayDay.startOf("month"));

  const checkpoints: TDayCheckpoint[] = months.map((month) => ({
    at: month.endOf("month").valueOf(),
    day: month.endOf("month").format("YYYY-MM-DD"),
  }));
  const balances = accountBalancesAt({ accounts, ledger, billOverrides, checkpoints: checkpoints.map(({ at }) => at) });
  const summaries = loanSummariesAt({ loans, ledger, checkpoints });

  const points: TNetWorthPoint[] = months.map((month, i) => ({
    key: month.format("YYYY-MM"),
    date: month.endOf("month").toDate(),
    isToday: false,
    ...combineNetWorth(accountsNetWorth(accounts, balances[i]), lentTotal(loans, summaries[i])),
  }));

  points.push({
    key: todayDay.format("YYYY-MM"),
    date: todayDay.startOf("day").toDate(),
    isToday: true,
    ...(todayNetWorth ?? liveNetWorth({ accounts, ledger, billOverrides, loans, today })),
  });
  return points;
}
