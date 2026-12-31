import dayjs from "dayjs";
import { billForPurchase, compareCardTxns, isBillTbd } from "@/utils/cardBills";
import { cardBillsFor } from "@/utils/accounts/cardBillsFor";
import { isBillCard } from "@/utils/accounts/isBillCard";
import { isBillOverdue } from "@/utils/accounts/isBillOverdue";
import { statementWindow } from "@/utils/accounts/statementWindow";
import { orderBy, sumBy } from "@/utils/collections";
import { round } from "@/utils/round";
import type { Account, AccountTransaction, CardBill, CardBillOverride } from "@/types";

export interface CardStatementCycle {
  key: string;
  year: number;
  month: number; // due month, 0-based
  startDate: Date;
  cutoff: Date;
  dueDate: Date;
  bill: CardBill;
  txns: AccountTransaction[]; // raw ledger rows, newest first
  chargesTotal: number;
  paymentsTotal: number;
  isCurrentOpen: boolean;
  isOverdue: boolean;
  isTbd: boolean;
}

// One card's statement cycles, newest cut-off first. Each cycle's bill is the one getCardBills gives for its due month.
// `ledger` is the raw ledger (reversals included, for display); `transactions` are the in-effect rows (for the math).
export function groupCardStatements({
  account,
  ledger,
  transactions,
  billOverrides,
  today,
}: {
  account: Account;
  ledger: AccountTransaction[];
  transactions: AccountTransaction[];
  billOverrides: CardBillOverride[];
  today: Date;
}): CardStatementCycle[] {
  if (!isBillCard(account)) {
    return [];
  }
  const { statementDay, dueDay } = account;
  // The due month of the statement a day lands on: both the cycle keys and each row's membership come from this one call.
  const dueMonth = (day: Date) => {
    const { dueDate } = billForPurchase(statementDay, dueDay, day);
    return { year: dueDate.getFullYear(), month: dueDate.getMonth() };
  };
  const cycleKey = ({ year, month }: { year: number; month: number }) => `${year}-${month}`;
  const rowKey = (row: AccountTransaction) => cycleKey(dueMonth(new Date(row.createdAt)));
  const ownLedger = ledger.filter((row) => row.accountId === account.id);
  const ownInEffect = transactions.filter((row) => row.accountId === account.id);

  const months = new Map<string, { year: number; month: number }>();
  const addMonth = (due: { year: number; month: number }) => {
    months.set(cycleKey(due), due);
  };
  for (const row of ownLedger) {
    addMonth(dueMonth(new Date(row.createdAt)));
  }
  for (const { accountId, year, month } of billOverrides) {
    if (accountId === account.id) {
      addMonth({ year, month });
    }
  }
  addMonth(dueMonth(today));

  const cycles: CardStatementCycle[] = [];
  for (const [key, { year, month }] of months) {
    const bill = cardBillsFor({ accounts: [account], transactions, billOverrides, year, month, now: today })[0];
    if (bill === undefined) {
      continue;
    }
    const { startDate, cutoff, dueDate } = statementWindow(statementDay, dueDay, year, month);
    const txns = ownLedger.filter((row) => rowKey(row) === key).sort(compareCardTxns).reverse();
    const inEffect = ownInEffect.filter((row) => rowKey(row) === key);
    cycles.push({
      key,
      year,
      month,
      startDate,
      cutoff,
      dueDate,
      bill,
      txns,
      chargesTotal: round(sumBy(inEffect.filter((row) => row.amount > 0), "amount"), 2),
      // Σ -amount, not -Σ amount: a cycle with no credits reads 0, never -0.
      paymentsTotal: round(sumBy(inEffect.filter((row) => row.amount < 0), (row) => -row.amount), 2),
      isCurrentOpen: !dayjs(cutoff).isBefore(today, "day"),
      isOverdue: isBillOverdue(bill, today),
      isTbd: isBillTbd(bill),
    });
  }
  return orderBy(cycles, (cycle) => cycle.cutoff.getTime(), "desc");
}
