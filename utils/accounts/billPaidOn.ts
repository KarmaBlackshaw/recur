import dayjs from "dayjs";
import { adjustsOwnCycle, compareCardTxns, paysBillEarly } from "@/utils/cardBills";
import { cardBillsFor } from "@/utils/accounts/cardBillsFor";
import { isBillCard } from "@/utils/accounts/isBillCard";
import type { Account, AccountTransaction, CardBill, CardBillOverride } from "@/types";

// The date a statement became paid: replays the bill at each credit row it counts, oldest first, and returns the first
// row at which it reads paid. Only these rows raise what the bill counts as paid, so no other row can flip it.
// Null → the band reads "Paid" with no date (not paid, nothing was owed, or the replay never flips).
export function billPaidOn(a: {
  account: Account;
  transactions: AccountTransaction[];
  billOverrides: CardBillOverride[];
  bill: CardBill;
}): Date | null {
  const { account, transactions, billOverrides, bill } = a;
  // A ₱0 bill already reads paid before any row, so no row paid it.
  if (!bill.isPaid || bill.amount <= 0 || !isBillCard(account)) {
    return null;
  }
  const key = { statementDay: account.statementDay, dueDay: account.dueDay, year: bill.year, month: bill.month };
  const cutoffEnd = dayjs(bill.cutoff).endOf("day");
  const cardTxns = transactions.filter((t) => t.accountId === account.id);
  // Same rows computeBill gates on `now`: early-tagged payments, credits after the cut-off, and (typed bills only) flagged
  // Adjusts in the bill's own cycle. Negative amounts pass through cardLedger unchanged, so the raw rows are enough.
  const candidates = cardTxns
    .filter(
      (t) =>
        t.amount < 0 &&
        (paysBillEarly(t, key) || dayjs(t.createdAt).isAfter(cutoffEnd) || (!bill.isEstimate && adjustsOwnCycle(t, key)))
    )
    .sort(compareCardTxns);

  for (const candidate of candidates) {
    const now = new Date(candidate.createdAt);
    const [replayed] = cardBillsFor({
      accounts: [account],
      transactions: cardTxns,
      billOverrides,
      year: bill.year,
      month: bill.month,
      now,
    });
    if (replayed?.isPaid) {
      return now;
    }
  }
  return null;
}
