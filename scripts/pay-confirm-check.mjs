import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { payConfirmCheck } = await import("../utils/expenses/payConfirmCheck.ts");
const { canRestorePayConfirm } = await import("../utils/expenses/canRestorePayConfirm.ts");
const { payBalanceChanges } = await import("../utils/accounts/payBalanceChanges.ts");
const { findOverdraft } = await import("../utils/accounts/findOverdraft.ts");

const account = (id, name, type, extra = {}) => ({
  id,
  name,
  type,
  sortOrder: 0,
  interestRate: null,
  interestPeriod: null,
  taxRate: null,
  interestAccruedThrough: null,
  creditLimit: null,
  statementDay: null,
  dueDay: null,
  reminderDaysBefore: null,
  color: null,
  icon: null,
  logoUri: null,
  bank: null,
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});
const accounts = [
  account("bpi", "BPI", "debit"),
  account("cash", "Cash", "cash"),
  account("card", "Card", "credit"),
  account("old", "Old", "debit", { archivedAt: "2026-06-01T00:00:00.000Z" }),
  account("wallet", "Wallet", "debit"),
];
const activeAccounts = accounts.filter((a) => a.archivedAt == null);
const [bpi, cash] = accounts;

const txn = (id, accountId, amount, extra = {}) => ({
  id,
  accountId,
  kind: "income",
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
  createdAt: "2026-06-01T00:00:00.000Z",
  ...extra,
});
const transactions = [
  txn("t1", "bpi", 1100),
  txn("p0", "bpi", -600, { kind: "payment", expenseId: "other", cycleYear: 2026, cycleMonth: 5 }),
  txn("c1", "cash", 100.1),
  txn("c2", "cash", 0.2),
  txn("w1", "wallet", 5000),
  txn("k1", "card", -3000, { kind: "payment", expenseId: "other" }),
];

const expense = (accountId) => ({
  id: "e1",
  name: "Rent",
  category: "housing",
  amount: 1000,
  dueDay: 5,
  recurrence: "monthly",
  status: "unpaid",
  isVariable: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  reminderDaysBefore: null,
  paidDate: null,
  startYear: 2026,
  startMonth: 0,
  endYear: null,
  endMonth: null,
  accountId,
});
const progress = (bill, paid, left) => ({ bill, paid, left });
const check = (accountId, bill, paid, left) =>
  payConfirmCheck({ expense: expense(accountId), progress: progress(bill, paid, left), activeAccounts });
const over = (r) =>
  r.balance && findOverdraft({ accounts, transactions, changes: r.balance.changes, isReplaced: r.balance.isReplaced });

const row1 = check("bpi", 1000, 0, 1000);
assert.equal(row1.amount, 1000, "row 1 amount");
assert.equal(row1.accountId, "bpi", "row 1 account");
assert.deepEqual(over(row1), { account: bpi, shortfall: 500 }, "row 1 overdraws bpi by 500");

const row2 = check("bpi", 500, 0, 500);
assert.notEqual(row2.balance, undefined, "row 2 has a balance");
assert.equal(over(row2), undefined, "row 2 spends bpi to exactly 0");

assert.deepEqual(over(check("bpi", 500.01, 0, 500.01)), { account: bpi, shortfall: 0.01 }, "row 3 one cent over");

const row4 = check("bpi", 1000, 600, 400);
assert.equal(row4.amount, 400, "row 4 pays what is left");
assert.equal(over(row4), undefined, "row 4 fits in bpi");

assert.deepEqual(over(check("bpi", 1500, 600, 900)), { account: bpi, shortfall: 400 }, "row 5 left overdraws");

const row6 = check("card", 99999, 0, 99999);
assert.equal(row6.accountId, "card", "row 6 account");
assert.notEqual(row6.balance, undefined, "row 6 has a balance");
assert.equal(over(row6), undefined, "row 6 credit cards are never overdrawn");

const row7 = check("old", 150, 0, 150);
assert.equal(row7.accountId, "cash", "row 7 archived account falls back to cash");
assert.deepEqual(over(row7), { account: cash, shortfall: 49.7 }, "row 7 shortfall on cash");

const row8 = check("cash", 100.3, 0, 100.3);
assert.notEqual(row8.balance, undefined, "row 8 has a balance");
assert.equal(over(row8), undefined, "row 8 cents add up without float drift");

for (const [bill, paid, left] of [
  [0, 0, 0],
  [null, 0, null],
  [1000, 1000, 0],
  [null, 300, null],
]) {
  const result = check("bpi", bill, paid, left);
  assert.equal(result.amount, 0, `row 9 ${bill}/${paid}/${left} amount`);
  assert.equal(result.balance, undefined, `row 9 ${bill}/${paid}/${left} writes nothing`);
}

assert.deepEqual(
  row1.balance,
  payBalanceChanges({ accountId: "bpi", amount: "1000.00", paymentId: undefined }),
  "row 10 matches the Pay sheet's prefill",
);
assert.deepEqual(row1.balance, { changes: [{ accountId: "bpi", amount: -1000 }] }, "row 10 changes");
assert.equal("isReplaced" in row1.balance, false, "row 10 a new payment replaces nothing");

const restore = (isPaid, bill) => canRestorePayConfirm({ isPaid, bill });
assert.equal(restore(false, 1000), true, "row 11 unpaid with a bill restores");
assert.equal(restore(true, 1000), false, "row 11 paid elsewhere does not restore");
assert.equal(restore(false, null), false, "row 11 a TBD bill does not restore");
assert.equal(restore(false, 0), true, "row 11 a zero bill still restores");

assert.equal(check(null, 1000, 0, 1000).accountId, "cash", "row 12 no account falls back to cash");
assert.equal(check("gone", 1000, 0, 1000).accountId, "cash", "row 12 unknown account falls back to cash");

console.log("pay-confirm-check passed");
