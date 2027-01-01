import dayjs from "dayjs";
import { billForPurchase, compareCardTxns, isBillTbd, paysBillEarly } from "@/utils/cardBills";
import { cardBillsFor } from "@/utils/accounts/cardBillsFor";
import { isBillCard } from "@/utils/accounts/isBillCard";
import { isBillOverdue } from "@/utils/accounts/isBillOverdue";
import { statementWindow } from "@/utils/accounts/statementWindow";
import { OVERDUE_LOOKBACK_MONTHS } from "@/utils/computeDueBills";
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
  carriedIn: number; // the part of bill.estimate no row of this window counts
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
  type DueMonth = { year: number; month: number };
  // The due month of the statement a day lands on: both the cycle keys and each row's membership come from this one call.
  const dueMonth = (day: Date) => {
    const { dueDate } = billForPurchase(statementDay, dueDay, day);
    return { year: dueDate.getFullYear(), month: dueDate.getMonth() };
  };
  const cycleKey = ({ year, month }: DueMonth) => `${year}-${month}`;
  const rowKey = (row: AccountTransaction) => cycleKey(dueMonth(new Date(row.createdAt)));
  const ownLedger = ledger.filter((row) => row.accountId === account.id);
  const ownInEffect = transactions.filter((row) => row.accountId === account.id);

  const months = new Map<string, DueMonth>();
  const addMonth = (due: DueMonth) => {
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

  // `today` is a start-of-day; the bill replay counts every row stamped up to the end of that day (a payment made at noon
  // counts at once, like the bill sheet), while every day comparison below keeps `today` itself.
  const through = dayjs(today).endOf("day").toDate();
  const billOf = ({ year, month }: DueMonth): CardBill | undefined =>
    cardBillsFor({ accounts: [account], transactions, billOverrides, year, month, now: through })[0];
  const monthIndex = ({ year, month }: DueMonth) => year * 12 + month;
  // The overdue window #198's openCardBills reads (calendar month of `today` back OVERDUE_LOOKBACK_MONTHS, by due month): a
  // bill unpaid for longer has no "Payment due" or Home row, so its statement stays a plain closed one, not a red band.
  const oldestOverdueIndex = monthIndex({ year: today.getFullYear(), month: today.getMonth() }) - OVERDUE_LOOKBACK_MONTHS;
  // The months that have rows, an override or are today's, each billed once; an inactive month emits no cycle.
  const bills = new Map<string, CardBill>();
  for (const [key, due] of months) {
    const bill = billOf(due);
    if (bill !== undefined) {
      bills.set(key, bill);
    }
  }
  if (bills.size === 0) {
    return [];
  }
  // The gap months run from the oldest emitted cycle to max(today's due month, the newest emitted cycle).
  const emittedIndices = [...bills.values()].map(monthIndex);
  const oldestIndex = Math.min(...emittedIndices);
  const newestIndex = Math.max(monthIndex(dueMonth(today)), ...emittedIndices);

  const cycles: CardStatementCycle[] = [];
  for (let index = oldestIndex; index <= newestIndex; index++) {
    const year = Math.floor(index / 12);
    const month = index % 12;
    const key = cycleKey({ year, month });
    // A gap month (no rows, no override, not today's) is billed here, once, and shows only while it bills a balance.
    const isGapMonth = !months.has(key);
    const bill = isGapMonth ? billOf({ year, month }) : bills.get(key);
    if (bill === undefined) {
      continue;
    }
    const billsSomething = bill.amount > 0;
    if (isGapMonth && !billsSomething) {
      continue;
    }
    const { startDate, cutoff, dueDate } = statementWindow(statementDay, dueDay, year, month);
    const txns = ownLedger.filter((row) => rowKey(row) === key).sort(compareCardTxns).reverse();
    const inEffect = ownInEffect.filter((row) => rowKey(row) === key);
    // The estimate skips a payment made early for this bill. It also skips this cut-off's own `unlogged:` row, which
    // only cardLedger adds, so in-effect rows never hold it; a previous typed statement's shortfall stays carried in.
    const countedRows = inEffect.filter((row) => !paysBillEarly(row, { statementDay, dueDay, year, month }));
    const isOldestCycle = cycles.length === 0;
    const carriedIn = isOldestCycle ? 0 : Math.max(0, round(bill.estimate - sumBy(countedRows, "amount"), 2));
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
      isOverdue: index >= oldestOverdueIndex && isBillOverdue(bill, today),
      isTbd: isBillTbd(bill),
      carriedIn,
    });
  }
  return orderBy(cycles, (cycle) => cycle.cutoff.getTime(), "desc");
}
