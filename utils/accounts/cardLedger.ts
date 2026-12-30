import dayjs from "dayjs";
import type { Account, CardBillOverride } from "@/types";
import { adjustsOwnCycle, billDates, compareCardTxns, paysBillEarly } from "@/utils/cardBills";
import type { CardTxn } from "@/utils/cardBills";
import { round } from "@/utils/round";
import { isBillCard } from "@/utils/accounts/isBillCard";
import { isBillActive } from "@/utils/accounts/isBillActive";

// A billable card's rows plus, for each typed statement, an in-memory "unlogged" row for the part not logged by its
// cut-off. Nothing is saved, so the unlogged part shrinks as charges are logged and older cards heal on their own.
export function cardLedger(a: { account: Account; txns: CardTxn[]; billOverrides: CardBillOverride[] }): CardTxn[] {
  const { account } = a;
  const rows = [...a.txns].sort(compareCardTxns);
  if (!isBillCard(account)) {
    return rows;
  }
  const { statementDay, dueDay } = account;

  const statements = a.billOverrides
    .filter((o) => o.accountId === account.id)
    .map((o) => ({ year: o.year, month: o.month, amount: o.amount, ...billDates(statementDay, dueDay, o.year, o.month) }))
    .filter((bill) => isBillActive(account, bill))
    .sort((x, y) => x.cutoff.getTime() - y.cutoff.getTime())
    .map((bill) => {
      const held: CardTxn[] = [];
      return { ...bill, cutoffEnd: dayjs(bill.cutoff).endOf("day"), held };
    });

  const ledger: CardTxn[] = [];
  let running = 0;
  // Unlogged amount not yet absorbed by a legacy (unflagged) upward adjust.
  let outstanding = 0;
  // Legacy adjust-payments since the latest unlogged statement closed; a legacy upward adjust undoes these before it
  // covers anything.
  let adjustPaid = 0;
  // Flagged adjusts in the open statement's own cycle, kept out of its comparison.
  let aside = 0;
  let next = 0;

  const close = () => {
    const statement = statements[next];
    next++;
    const shortfall = round(statement.amount - (running - aside), 2);
    aside = 0;
    if (statement.amount > 0 && shortfall > 0) {
      ledger.push({
        id: `unlogged:${statement.year}-${statement.month}`,
        amount: shortfall,
        createdAt: statement.cutoffEnd.toISOString(),
        kind: "unlogged",
      });
      running += shortfall;
      outstanding = round(outstanding + shortfall, 2);
      // A new unlogged statement starts a fresh window: older adjust-payments can't be undone against it.
      adjustPaid = 0;
    }
    // Held rows are transfers, so outstanding and adjustPaid stay as they are.
    for (const row of statement.held) {
      running += row.amount;
      ledger.push(row);
    }
  };

  for (const row of rows) {
    const at = dayjs(row.createdAt);
    while (next < statements.length && at.isAfter(statements[next].cutoffEnd)) {
      close();
    }

    // The bill sheet named the statement this payment is for, so it pays that statement once it closes instead of
    // netting against it beforehand. Held until the close; the final sort returns it to its own date.
    const open = next < statements.length ? statements[next] : undefined;
    if (open && paysBillEarly(row, { statementDay, dueDay, year: open.year, month: open.month })) {
      open.held.push(row);
      continue;
    }

    let amount = row.amount;
    if (row.kind === "adjust" && row.isStatementAware) {
      // A flagged adjust already saw the derived balance, so a typed statement measures its unlogged part without it.
      // Only the part of an upward adjust that cancels a logged credit counts toward the statement, as a charge would.
      if (open && adjustsOwnCycle(row, { statementDay, dueDay, year: open.year, month: open.month })) {
        const base = round(running - aside, 2);
        const inside = amount > 0 ? Math.min(amount, Math.max(0, -base)) : 0;
        aside = round(aside + amount - inside, 2);
      }
    } else if (row.kind === "adjust" && amount < 0) {
      adjustPaid = round(adjustPaid - amount, 2);
    } else if (row.kind === "adjust" && amount > 0) {
      const undo = Math.min(amount, adjustPaid);
      adjustPaid = round(adjustPaid - undo, 2);
      // A legacy upward adjust was the user typing the unlogged balance in by hand, so it is clamped against what is
      // still outstanding rather than counted twice.
      const cover = Math.min(round(amount - undo, 2), outstanding);
      if (cover > 0) {
        outstanding = round(outstanding - cover, 2);
        amount = round(amount - cover, 2);
      }
    }

    running += amount;
    ledger.push(amount === row.amount ? row : { ...row, amount });
  }

  while (next < statements.length) {
    close();
  }
  return ledger.sort(compareCardTxns);
}
