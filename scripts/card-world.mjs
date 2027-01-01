import { accountBalances } from "../utils/accounts/accountBalances.ts";
import { cardBillsFor } from "../utils/accounts/cardBillsFor.ts";
import { cardLedger } from "../utils/accounts/cardLedger.ts";
import { dueBillFor } from "../utils/accounts/dueBillFor.ts";
import { payBillTarget } from "../utils/accounts/payBillTarget.ts";
import { unsettledDebitIds } from "../utils/cardBills.ts";
import { round } from "../utils/round.ts";

export const at = (y, m, d, h = 10, min = 0, s = 0) => new Date(y, m, d, h, min, s);

export const acct = (id, extra = {}) => ({
  id,
  name: id,
  type: "credit",
  sortOrder: 0,
  interestRate: null,
  interestPeriod: null,
  taxRate: null,
  interestAccruedThrough: null,
  creditLimit: 480000,
  statementDay: 5,
  dueDay: 29,
  reminderDaysBefore: null,
  color: null,
  icon: null,
  logoUri: null,
  bank: null,
  archivedAt: null,
  createdAt: at(2026, 9, 1, 9).toISOString(),
  ...extra,
});

export const txn = (id, accountId, kind, amount, when, extra = {}) => ({
  id,
  accountId,
  kind,
  amount,
  expenseId: null,
  cycleYear: null,
  cycleMonth: null,
  transferId: null,
  note: null,
  category: null,
  loanId: null,
  reversesId: null,
  repaymentId: null,
  createdAt: when.toISOString(),
  ...extra,
});

// Keyed by the bill's DUE month, 0-based.
export const ovr = (accountId, year, month, amount) => ({ accountId, year, month, amount });

// The app's view of one moment: `now` is both the bills' clock and the Pay bill `today`.
export const world = ({ accounts, rows, overrides = [], now }) => {
  const balances = accountBalances({ accounts, transactions: rows, billOverrides: overrides });
  const balance = (id) => round(balances[id] ?? 0, 2);
  const account = (id) => accounts.find((a) => a.id === id);
  const getCardBills = (year, month) =>
    cardBillsFor({ accounts, transactions: rows, billOverrides: overrides, year, month, now });
  const ledger = (id) =>
    cardLedger({ account: account(id), txns: rows.filter((r) => r.accountId === id), billOverrides: overrides });
  return {
    balance,
    available: (id) => round(account(id).creditLimit - balance(id), 2),
    owed: () => round(accounts.filter((a) => a.type === "credit").reduce((sum, a) => sum + (balances[a.id] ?? 0), 0), 2),
    getCardBills,
    bill: (id, year, month) => getCardBills(year, month).find((b) => b.account.id === id),
    ledger,
    shape: (id) => ledger(id).map((r) => [r.id, round(r.amount, 2)]),
    unlogged: (id, key) => {
      const row = ledger(id).find((r) => r.id === `unlogged:${key}`);
      return row ? { amount: round(row.amount, 2), createdAt: row.createdAt } : null;
    },
    unsettled: (id) => unsettledDebitIds(ledger(id)),
    due: (id) => dueBillFor({ account: account(id), getCardBills, today: now }),
    target: (id) => payBillTarget({ account: account(id), getCardBills, today: now }),
  };
};
