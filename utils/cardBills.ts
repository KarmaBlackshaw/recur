import dayjs from "dayjs";
import type { CardBill, TransactionKind } from "@/types";

export type CardTxn = {
  id: string;
  amount: number;
  createdAt: string;
  kind: TransactionKind | "unlogged";
  isStatementAware?: boolean;
  cycleYear?: number | null;
  cycleMonth?: number | null;
};

// Same createdAt → every real row before an "unlogged" row (kind, never the id alphabet) → then id.
export function compareCardTxns(x: CardTxn, y: CardTxn): number {
  const byTime = x.createdAt.localeCompare(y.createdAt);
  if (byTime !== 0) {
    return byTime;
  }
  const byRank = (x.kind === "unlogged" ? 1 : 0) - (y.kind === "unlogged" ? 1 : 0);
  if (byRank !== 0) {
    return byRank;
  }
  return x.id.localeCompare(y.id);
}

export type BillSummary = {
  cutoff: Date;
  dueDate: Date;
  estimate: number;
  amount: number;
  isEstimate: boolean;
  paid: number;
  remaining: number;
  isPaid: boolean;
};

const EPSILON = 0.005;

const round2 = (n: number) => Math.round(n * 100) / 100;

const clampedDate = (day: number, year: number, month: number) => {
  const first = dayjs(new Date(year, month, 1));
  return first.date(Math.min(day, first.daysInMonth())).toDate();
};

export function billDates(statementDay: number, dueDay: number, year: number, month: number): { cutoff: Date; dueDate: Date } {
  const dueDate = clampedDate(dueDay, year, month);
  if (statementDay < dueDay) {
    return { cutoff: clampedDate(statementDay, year, month), dueDate };
  }
  const prev = dayjs(new Date(year, month, 1)).subtract(1, "month");
  return { cutoff: clampedDate(statementDay, prev.year(), prev.month()), dueDate };
}

// The bill a purchase made on `day` lands on: the first statement whose cut-off is on or after that day.
// A purchase on the statement day counts toward that day's statement.
export function billForPurchase(statementDay: number, dueDay: number, day: Date): { cutoff: Date; dueDate: Date } {
  const month = dayjs(day).startOf("month");
  for (let offset = 0; ; offset++) {
    const at = month.add(offset, "month");
    const bill = billDates(statementDay, dueDay, at.year(), at.month());
    if (!dayjs(bill.cutoff).isBefore(day, "day")) {
      return bill;
    }
  }
}

export type BillKey = { statementDay: number; dueDay: number; year: number; month: number };

const inOwnCycle = (createdAt: string, bill: BillKey) =>
  dayjs(billForPurchase(bill.statementDay, bill.dueDay, new Date(createdAt)).cutoff).isSame(
    billDates(bill.statementDay, bill.dueDay, bill.year, bill.month).cutoff,
    "day"
  );

// A payment the bill sheet made for this bill (tagged with its due month) and dated inside the bill's own cycle pays it,
// instead of shrinking its statement. Lives here, not in its own file: computeBill needs it and can't import from "@/".
export function paysBillEarly(txn: CardTxn, bill: BillKey): boolean {
  if (txn.kind !== "transfer" || txn.amount >= 0) {
    return false;
  }
  if (txn.cycleYear !== bill.year || txn.cycleMonth !== bill.month) {
    return false;
  }
  return inOwnCycle(txn.createdAt, bill);
}

// An Adjust balance row (flagged) dated inside this bill's own cycle: once the bill is typed it sits outside the statement.
export function adjustsOwnCycle(txn: CardTxn, bill: BillKey): boolean {
  return txn.kind === "adjust" && txn.isStatementAware === true && inOwnCycle(txn.createdAt, bill);
}

export function computeBill(a: {
  txns: CardTxn[];
  statementDay: number;
  dueDay: number;
  year: number;
  month: number;
  override: number | null | undefined;
  now: Date;
}): BillSummary {
  const { cutoff, dueDate } = billDates(a.statementDay, a.dueDay, a.year, a.month);
  const cutoffEnd = dayjs(cutoff).endOf("day");

  let balance = 0;
  let paid = 0;
  let adjustPaid = 0;
  const txns = [...a.txns].sort(compareCardTxns);
  for (const txn of txns) {
    const at = dayjs(txn.createdAt);
    if (paysBillEarly(txn, a)) {
      if (!at.isAfter(a.now)) {
        paid += -txn.amount;
      }
      continue;
    }
    if (!at.isAfter(cutoffEnd)) {
      // A statement's own unlogged part never inflates its own estimate; later statements still count it.
      if (txn.kind === "unlogged" && at.isSame(cutoff, "day")) {
        continue;
      }
      balance += txn.amount;
      // A typed bill reads an Adjust in its own cycle like one after the cut-off; the estimate keeps the row.
      if (a.override != null && adjustsOwnCycle(txn, a) && !at.isAfter(a.now)) {
        adjustPaid = Math.max(0, adjustPaid - txn.amount);
      }
    } else if (!at.isAfter(a.now)) {
      if (txn.kind === "adjust") {
        // An upward adjustment after the cut-off reverses earlier adjustment payments before it counts as a new charge.
        adjustPaid = Math.max(0, adjustPaid - txn.amount);
      } else if (txn.amount < 0) {
        paid += -txn.amount;
      }
    }
  }
  paid += adjustPaid;

  const estimate = Math.max(0, round2(balance));
  const amount = a.override ?? estimate;
  const roundedPaid = Math.min(round2(paid), amount);
  return {
    cutoff,
    dueDate,
    estimate,
    amount,
    isEstimate: a.override == null,
    paid: roundedPaid,
    remaining: Math.max(0, round2(amount - roundedPaid)),
    isPaid: roundedPaid >= amount - EPSILON,
  };
}

export const isBillTbd = ({ isEstimate, amount }: BillSummary) => isEstimate && amount === 0;

// Unpaid bills from `lookbackMonths` back through `aheadMonths` ahead (next month by default), oldest first: a missed bill stays until it's paid.
// A statement already includes what the card's previous bill still owes, and payments clear that bill first, so
// while it's open a newer bill only asks for the charges it added. The oldest bill shown carries anything older.
export function openCardBills(
  getCardBills: (year: number, month: number) => CardBill[],
  today: Date,
  lookbackMonths: number,
  aheadMonths = 1
): CardBill[] {
  const thisMonth = dayjs(today).startOf("month");
  const previousByCard = new Map<string, CardBill>();
  const open: CardBill[] = [];
  for (let offset = -lookbackMonths; offset <= aheadMonths; offset++) {
    const at = thisMonth.add(offset, "month");
    for (const statement of getCardBills(at.year(), at.month())) {
      const owedBefore = previousByCard.get(statement.account.id)?.remaining ?? 0;
      previousByCard.set(statement.account.id, statement);
      const added = Math.max(0, round2(statement.remaining - owedBefore));
      const bill =
        owedBefore > EPSILON
          ? { ...statement, amount: added, paid: 0, remaining: added, isPaid: added <= EPSILON }
          : statement;
      // A ₱0 estimate means nothing billed yet, so this and next month's stay open as TBD until the amount is set.
      if (!bill.isPaid || (offset >= 0 && isBillTbd(statement))) {
        open.push(bill);
      }
    }
  }
  return open;
}

export function unsettledDebitIds(txns: CardTxn[]): Set<string> {
  const credits = txns.reduce((sum, { amount }) => (amount < 0 ? sum - amount : sum), 0);
  const debits = txns
    .filter(({ amount }) => amount > 0)
    .sort(compareCardTxns);
  const unsettled = new Set<string>();
  let running = 0;
  for (const debit of debits) {
    running += debit.amount;
    // An unlogged row is in-memory only: it settles in the FIFO but has no id in the DB to return.
    if (debit.kind !== "unlogged" && running > credits + EPSILON) {
      unsettled.add(debit.id);
    }
  }
  return unsettled;
}
