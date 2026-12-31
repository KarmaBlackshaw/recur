import { computeBill } from "@/utils/cardBills";
import { cardLedger } from "@/utils/accounts/cardLedger";
import { isBillActive } from "@/utils/accounts/isBillActive";
import { isBillCard } from "@/utils/accounts/isBillCard";
import type { Account, AccountTransaction, CardBill, CardBillOverride } from "@/types";

// Every card's statement due in the given month. Pass in-effect transactions, not the raw ledger.
export function cardBillsFor({
  accounts,
  transactions,
  billOverrides,
  year,
  month,
  now,
}: {
  accounts: Account[];
  transactions: AccountTransaction[];
  billOverrides: CardBillOverride[];
  year: number;
  month: number;
  now: Date;
}): CardBill[] {
  const bills: CardBill[] = [];
  for (const account of accounts) {
    if (!isBillCard(account)) {
      continue;
    }
    const { statementDay, dueDay } = account;
    const txns = transactions.filter((t) => t.accountId === account.id);
    const ledger = cardLedger({ account, txns, billOverrides });
    const override =
      billOverrides.find((o) => o.accountId === account.id && o.year === year && o.month === month)?.amount ?? null;
    const bill = computeBill({ txns: ledger, statementDay, dueDay, year, month, override, now });
    if (!isBillActive(account, bill)) {
      continue;
    }
    bills.push({ ...bill, account, year, month });
  }
  return bills;
}
