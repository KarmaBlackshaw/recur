import type { Account, AccountTransaction, CardBillOverride } from "@/types";
import { cardLedger } from "@/utils/accounts/cardLedger";
import { isBillCard } from "@/utils/accounts/isBillCard";

// Unrounded balance per accountId. A billable card sums its ledger (unlogged statement parts included); every other
// account, and rows whose account no longer exists, sum their rows.
export function accountBalances(a: {
  accounts: Account[];
  transactions: AccountTransaction[];
  billOverrides: CardBillOverride[];
}): Record<string, number> {
  const rowsByAccount = new Map<string, AccountTransaction[]>();
  for (const t of a.transactions) {
    const rows = rowsByAccount.get(t.accountId);
    if (rows) {
      rows.push(t);
    } else {
      rowsByAccount.set(t.accountId, [t]);
    }
  }

  const sum = (rows: { amount: number }[]) => rows.reduce((total, { amount }) => total + amount, 0);

  const map: Record<string, number> = {};
  for (const [accountId, rows] of rowsByAccount) {
    map[accountId] = sum(rows);
  }
  for (const account of a.accounts) {
    if (isBillCard(account)) {
      const txns = rowsByAccount.get(account.id) ?? [];
      map[account.id] = sum(cardLedger({ account, txns, billOverrides: a.billOverrides }));
    }
  }
  return map;
}
