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
const { payBalanceChanges } = await import("../utils/accounts/payBalanceChanges.ts");
const { resolvePayPaymentId } = await import("../utils/expenses/resolvePayPaymentId.ts");
const { paySheetHint } = await import("../utils/expenses/paySheetHint.ts");
const { findOverdraft } = await import("../utils/accounts/findOverdraft.ts");

const accounts = [
  { id: "bpi", name: "BPI", type: "debit" },
  { id: "cash", name: "Cash", type: "cash" },
  { id: "card", name: "Card", type: "credit" },
];
const txn = (id, accountId, amount, extra = {}) => ({ id, accountId, amount, ...extra });
const transactions = [
  txn("t1", "bpi", 500),
  txn("p1", "bpi", -200, { kind: "payment", expenseId: "e1" }),
  txn("c1", "cash", 100.1),
  txn("c2", "cash", 0.2),
];
const over = (input) => {
  const result = payBalanceChanges(input);
  return result && findOverdraft({ accounts, transactions, changes: result.changes, isReplaced: result.isReplaced });
};
const fresh = (accountId, amount) => ({ accountId, amount, paymentId: undefined });
const edit = (accountId, amount) => ({ accountId, amount, paymentId: "p1" });

assert.equal(over(fresh("bpi", "300.00")), undefined);
assert.deepEqual(over(fresh("bpi", "300.01")), { account: accounts[0], shortfall: 0.01 });
assert.equal(over(edit("bpi", "500.00")), undefined, "editing frees the old debit");
assert.deepEqual(over(edit("bpi", "500.01")), { account: accounts[0], shortfall: 0.01 });
assert.deepEqual(over(edit("cash", "100.31")), { account: accounts[1], shortfall: 0.01 }, "moved to cash");
assert.equal(over(fresh("cash", "100.30")), undefined, "cents add up without float drift");
assert.equal(over(fresh("card", "99999")), undefined, "credit cards are never overdrawn");

for (const amount of ["", "0", "0.00", "-5", "abc"]) {
  assert.equal(payBalanceChanges(fresh("bpi", amount)), undefined, `"${amount}" writes no transaction`);
}
assert.equal(payBalanceChanges(fresh("bpi", "50abc")).changes[0].amount, -50, "parseFloat parity with the sheet");

const created = payBalanceChanges(fresh("bpi", "10"));
assert.equal("isReplaced" in created, false, "a new payment replaces nothing");
const edited = payBalanceChanges(edit("bpi", "10"));
assert.equal(edited.isReplaced({ id: "p1" }), true);
assert.equal(edited.isReplaced({ id: "t1" }), false);
assert.deepEqual(payBalanceChanges(fresh("bpi", "300.00")).changes, [{ accountId: "bpi", amount: -300 }]);

assert.notEqual(payBalanceChanges(fresh("", "10")), undefined);
assert.equal(over(fresh("", "10")), undefined, "an unknown account is not an error");

const withFee = (input, fee) => ({ ...input, fee });
const overWith = (input, ledger) => {
  const result = payBalanceChanges(input);
  return result && findOverdraft({ accounts, transactions: ledger, changes: result.changes, isReplaced: result.isReplaced });
};

assert.equal(over(withFee(edit("bpi", "300"), "200")), undefined, "amount + fee = the 500 balance");
assert.deepEqual(over(withFee(edit("bpi", "300"), "200.01")), { account: accounts[0], shortfall: 0.01 }, "the fee counts");
assert.equal(over(withFee(edit("bpi", "300"), "")), undefined, "an empty fee is 0");
assert.deepEqual(over(withFee(edit("bpi", "500.01"), "")), { account: accounts[0], shortfall: 0.01 });
assert.equal(over(withFee(edit("bpi", "500"), "abc")), undefined, "a non-numeric fee is 0");
assert.deepEqual(over(withFee(edit("bpi", "500.01"), "abc")), { account: accounts[0], shortfall: 0.01 });
assert.equal(over(withFee(fresh("cash", "50"), "50.30")), undefined, "cash 100.30 covers 50 + 50.30");
assert.deepEqual(over(withFee(fresh("cash", "50"), "50.31")), { account: accounts[1], shortfall: 0.01 });
assert.equal(
  overWith(withFee(edit("bpi", "300"), "200.01"), [...transactions, txn("t2", "bpi", 0.01)]),
  undefined,
  "a later top-up clears the overdraft"
);
assert.equal(payBalanceChanges(withFee(edit("bpi", "300"), "200")).changes[0].amount, -500, "debit is amount + fee");
assert.equal(payBalanceChanges({ accountId: "bpi", amount: "50abc", paymentId: undefined }).changes[0].amount, -50);
for (const amount of ["", "0", "-5", "abc"]) {
  assert.equal(payBalanceChanges(withFee(fresh("bpi", amount), "10")), undefined, `"${amount}" with a fee writes nothing`);
}

const resolve = (requestedId, paymentIds, isPaid) => resolvePayPaymentId({ requestedId, paymentIds, isPaid });
assert.equal(resolve("p2", ["p1", "p2"], false), "p2");
assert.equal(resolve("p1", ["p1", "p2"], true), "p1");
assert.equal(resolve(undefined, ["p1", "p2"], true), "p2");
assert.equal(resolve(undefined, ["p1", "p2"], false), undefined);
assert.equal(resolve("zz", ["p1"], true), "p1");
assert.equal(resolve("zz", ["p1"], false), undefined);
assert.equal(resolve(undefined, [], true), undefined);
assert.equal(resolve("p1", [], false), undefined);

assert.notEqual(resolve("p1", [], false), "p1", "an edit draft whose payment was reverted is no longer valid");
assert.notEqual(resolve(undefined, ["p9"], true), undefined, "a new draft whose month was paid elsewhere is no longer valid");
assert.equal(resolve(undefined, [], false), undefined, "a new draft still unpaid restores");
assert.equal(resolve("p1", ["p1"], true), "p1", "an edit draft still listed restores");

const fullProgress = { bill: 1500, paid: 0, left: 1500 };
const tbdProgress = { bill: null, paid: 0, left: null };
assert.equal(
  paySheetHint({ amount: NaN, progress: tbdProgress, isEditingPayment: false, hasOverdraft: false, accountBalance: 500 }),
  "Enter an amount to mark it paid",
);
assert.equal(
  paySheetHint({ amount: 1500, progress: fullProgress, isEditingPayment: false, hasOverdraft: true, accountBalance: 500 }),
  "Enter ₱500.00 or less to pay part now",
);
assert.equal(
  paySheetHint({ amount: 1500, progress: fullProgress, isEditingPayment: false, hasOverdraft: true, accountBalance: 0 }),
  undefined,
  "no part-pay hint when account has no funds",
);
assert.equal(
  paySheetHint({ amount: 1600, progress: fullProgress, isEditingPayment: false, hasOverdraft: true, accountBalance: 1500 }),
  "Enter ₱1,499.99 or less to pay part now",
  "clamps part-pay cap below what is left on the bill",
);
assert.equal(
  paySheetHint({ amount: 1500, progress: fullProgress, isEditingPayment: false, hasOverdraft: false, accountBalance: 2000 }),
  "That covers the bill. Lower it to pay part.",
);
assert.equal(
  paySheetHint({ amount: 400, progress: fullProgress, isEditingPayment: false, hasOverdraft: false, accountBalance: 500 }),
  undefined,
  "no hint when both buttons are enabled",
);
assert.equal(
  paySheetHint({ amount: 0, progress: null, isEditingPayment: true, hasOverdraft: false, accountBalance: 500 }),
  "Enter an amount to save",
);

console.log("pay-overdraft-check passed");
