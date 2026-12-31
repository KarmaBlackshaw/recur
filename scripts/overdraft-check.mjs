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
const { findOverdraft } = await import("../utils/accounts/findOverdraft.ts");
const { loanOutChanges } = await import("../utils/loans/loanOutChanges.ts");

const accounts = [
  { id: "bpi", name: "BPI", type: "debit" },
  { id: "cash", name: "Cash", type: "cash" },
  { id: "card", name: "Card", type: "credit" },
];
const txn = (id, accountId, amount, extra = {}) => ({ id, accountId, amount, ...extra });
const transactions = [
  txn("t1", "bpi", 500),
  txn("t2", "cash", 100.1),
  txn("t3", "cash", 0.2),
  txn("t4", "card", 2000),
  txn("pay", "bpi", -200, { expenseId: "e1" }),
  txn("inc", "cash", 50, { kind: "income" }),
];
const check = (changes, isReplaced) => findOverdraft({ accounts, transactions, changes, isReplaced });

assert.equal(check([{ accountId: "bpi", amount: -300 }]), undefined);
assert.deepEqual(check([{ accountId: "bpi", amount: -300.01 }]), { account: accounts[0], shortfall: 0.01 });
assert.equal(check([{ accountId: "cash", amount: -150.3 }]), undefined, "cents add up without float drift");
assert.equal(check([{ accountId: "card", amount: -99999 }]), undefined, "credit cards are never overdrawn");
assert.equal(check([{ accountId: "bpi", amount: -500 }], (t) => t.id === "pay"), undefined, "editing a payment frees its old amount");
assert.deepEqual(check([], (t) => t.id === "inc"), undefined);
assert.deepEqual(
  check([{ accountId: "bpi", amount: 50 }], (t) => t.id === "inc"),
  undefined,
  "moving income away only checks the account it leaves",
);
assert.deepEqual(check([{ accountId: "cash", amount: -150.3 }], (t) => t.id === "inc"), { account: accounts[1], shortfall: 50 });
assert.deepEqual(
  check([{ accountId: "bpi", amount: -400 }, { accountId: "bpi", amount: 150 }]),
  undefined,
  "changes on one account net out",
);

const overdrawn = [txn("o1", "bpi", -80)];
const checkOverdrawn = (changes) => findOverdraft({ accounts, transactions: overdrawn, changes });
assert.equal(checkOverdrawn([{ accountId: "bpi", amount: 30 }]), undefined, "an overdrawn account can still be topped up");
assert.deepEqual(checkOverdrawn([{ accountId: "bpi", amount: -20 }]), { account: accounts[0], shortfall: 100 });

assert.deepEqual(loanOutChanges({ accountId: "card", principal: 500 }, "credit"), [{ accountId: "card", amount: 500 }], "a card-funded loan is a charge, stored positive");
assert.deepEqual(loanOutChanges({ accountId: "bpi", principal: 500 }, "debit"), [{ accountId: "bpi", amount: -500 }]);
assert.deepEqual(loanOutChanges({ accountId: "cash", principal: 500 }, "cash"), [{ accountId: "cash", amount: -500 }]);
assert.deepEqual(loanOutChanges({ accountId: "gone", principal: 500 }, undefined), [{ accountId: "gone", amount: -500 }]);
assert.deepEqual(loanOutChanges({ accountId: null, principal: 500 }, "credit"), [], "no account moves no money, whatever the type");
assert.deepEqual(loanOutChanges({ accountId: null, principal: 5000 }, undefined), [], "a loan lent before Recur moves no money");
assert.deepEqual(loanOutChanges({ accountId: "bpi", principal: 5000 }, "debit"), [{ accountId: "bpi", amount: -5000 }]);

const withLoanOut = [...transactions, txn("lo", "bpi", -300, { kind: "loan_out", loanId: "L" })];
assert.equal(
  findOverdraft({ accounts, transactions: withLoanOut, changes: loanOutChanges({ accountId: null, principal: 5000 }, undefined) }),
  undefined,
  "saving an existing loan never overdraws, even at ₱0",
);
assert.equal(
  findOverdraft({ accounts, transactions: withLoanOut, changes: [], isReplaced: (t) => t.loanId === "L" && t.kind === "loan_out" }),
  undefined,
  "marking a loan as lent before Recur refunds its loan_out",
);
assert.deepEqual(
  check(loanOutChanges({ accountId: "bpi", principal: 500 }, "debit")),
  { account: accounts[0], shortfall: 200 },
  "unmarking debits the picked account and is overdraft-checked",
);

console.log("overdraft-check passed");
