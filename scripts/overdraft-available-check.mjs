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
const { overdraftAvailable } = await import("../utils/accounts/overdraftAvailable.ts");

const accounts = [
  { id: "checking", name: "Checking", type: "debit" },
  { id: "savings", name: "Savings", type: "debit" },
  { id: "wallet", name: "Wallet", type: "cash" },
];
const txn = (id, accountId, amount, extra = {}) => ({ id, accountId, amount, ...extra });

// Runs the real findOverdraft, then the util on its result: [shortfall, available].
const run = ({ transactions, changes, isReplaced }) => {
  const overdraft = findOverdraft({ accounts, transactions, changes, isReplaced });
  assert.ok(overdraft, "the fixture must overdraw");
  return [overdraft.shortfall, overdraftAvailable(overdraft, changes)];
};

// New pay of 300 with Checking at 50.
assert.deepEqual(
  run({ transactions: [txn("open", "checking", 50)], changes: [{ accountId: "checking", amount: -300 }] }),
  [250, 50],
  "a new payment reads the plain balance",
);

// Edit a payment 100 -> 300; Checking holds 50 after the old 100 left it. The old row is freed.
assert.deepEqual(
  run({
    transactions: [txn("open", "checking", 150), txn("pay", "checking", -100, { expenseId: "e1" })],
    changes: [{ accountId: "checking", amount: -300 }],
    isReplaced: (t) => t.id === "pay",
  }),
  [150, 150],
  "editing a payment counts the freed 100: has 150 of 300",
);

// Edit income 500 -> 100; Checking holds 200 with the 500 in it. Without the income it is overdrawn by 300.
assert.deepEqual(
  run({
    transactions: [txn("spent", "checking", -300), txn("inc", "checking", 500, { kind: "income" })],
    changes: [{ accountId: "checking", amount: 100 }],
    isReplaced: (t) => t.id === "inc",
  }),
  [200, -300],
  "an income edit can leave a negative available",
);

// Cents: Checking at 0.10, pay 0.30.
assert.deepEqual(
  run({ transactions: [txn("open", "checking", 0.1)], changes: [{ accountId: "checking", amount: -0.3 }] }),
  [0.2, 0.1],
  "available has no float drift",
);

// An edit that moves the payment from Savings to Checking: legs on other accounts, one listed first, don't count.
assert.deepEqual(
  run({
    transactions: [
      txn("open", "checking", 50),
      txn("open2", "savings", 250),
      txn("pay", "savings", -100, { expenseId: "e1" }),
    ],
    changes: [
      { accountId: "wallet", amount: 20 },
      { accountId: "savings", amount: 5 },
      { accountId: "checking", amount: -300 },
    ],
    isReplaced: (t) => t.id === "pay",
  }),
  [250, 50],
  "legs and replaced rows on other accounts leave available alone",
);

// payCardBill's write-time shape: transfer -300, fee row -50 on the source, card leg +300 (buildTransferRows).
// Checking holds 100. The two source rows must report the same available as the sheet's one combined -350.
const cardAccounts = [...accounts, { id: "card", name: "Card", type: "credit" }];
const runCard = (changes) => {
  const overdraft = findOverdraft({
    accounts: cardAccounts,
    transactions: [txn("open", "checking", 100)],
    changes,
  });
  assert.ok(overdraft, "the fixture must overdraw");
  return [overdraft.shortfall, overdraftAvailable(overdraft, changes)];
};
assert.deepEqual(
  runCard([
    { accountId: "checking", amount: -300 },
    { accountId: "checking", amount: -50 },
    { accountId: "card", amount: 300 },
  ]),
  [250, 100],
  "a card-bill payment's transfer and fee rows both count: has 100 of 350",
);
assert.deepEqual(
  runCard([{ accountId: "checking", amount: -350 }]),
  [250, 100],
  "the sheet's single combined change reports the same shortfall and available",
);

console.log("overdraft-available-check passed");
