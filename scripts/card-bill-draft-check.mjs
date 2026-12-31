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
const { cardBillOwed } = await import("../utils/accounts/cardBillOwed.ts");
const { cardBillFormDefaults } = await import("../utils/accounts/cardBillFormDefaults.ts");
const { restoreCardBillDraft } = await import("../utils/accounts/restoreCardBillDraft.ts");

const now = new Date("2026-12-31T08:00:00.000Z");
const draftPaidAt = "2026-12-30T01:00:00.000Z";

const card = {
  id: "card",
  name: "Card",
  type: "credit",
  sortOrder: 0,
  interestRate: null,
  interestPeriod: null,
  taxRate: null,
  interestAccruedThrough: null,
  creditLimit: null,
  statementDay: 5,
  dueDay: 20,
  reminderDaysBefore: null,
  color: null,
  icon: null,
  logoUri: null,
  bank: null,
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
};
const wallet = { ...card, id: "wallet", name: "Wallet", type: "cash", statementDay: null, dueDay: null };

const bill = (overrides = {}) => ({
  cutoff: new Date(2026, 11, 5),
  dueDate: new Date(2026, 11, 20),
  estimate: 0,
  amount: 15427,
  isEstimate: false,
  paid: 4000,
  remaining: 11427,
  isPaid: false,
  account: card,
  year: 2026,
  month: 11,
  ...overrides,
});

const owedCases = [
  [null, { remaining: 8000, paid: 0 }, 8000],
  [15000, { remaining: 11427, paid: 4000 }, 11000],
  [3000, { remaining: 11427, paid: 4000 }, 0],
  [100.1, { remaining: 99.9, paid: 0.2 }, 99.9],
];
for (const [statement, b, expected] of owedCases) {
  assert.equal(cardBillOwed(statement, b), expected, `cardBillOwed(${statement}, paid ${b.paid})`);
}

const tbd = cardBillFormDefaults({
  statement: bill({ amount: 0, isEstimate: true, paid: 0, remaining: 0 }),
  defaultFromId: "cash",
  now,
});
assert.equal(tbd.statement, "", "TBD statement blank");
assert.equal(tbd.payment.amount, "", "TBD payment blank");

assert.deepEqual(cardBillFormDefaults({ statement: bill(), defaultFromId: "cash", now }), {
  statement: "15427.00",
  isStatementDirty: false,
  payment: { amount: "11427.00", paidAt: now.toISOString(), fromId: "cash", fee: "", note: "" },
  isAmountDirty: false,
});

const draft = (overrides = {}) => ({
  statement: "16000",
  isStatementDirty: true,
  payment: { amount: "5000", fee: "25", note: "n", fromId: "bpi", paidAt: draftPaidAt },
  isAmountDirty: true,
  ...overrides,
});
const restore = (overrides = {}) =>
  restoreCardBillDraft({
    draft: draft(),
    account: card,
    statement: bill(),
    sourceIds: ["cash", "bpi", "gcash"],
    defaultFromId: "cash",
    now,
    ...overrides,
  });

const dropCases = [
  ["account missing", { account: undefined }],
  ["account archived", { account: { ...card, archivedAt: "2026-12-01T00:00:00.000Z" } }],
  ["statementDay null", { account: { ...card, statementDay: null } }],
  ["not a credit card", { account: wallet }],
  ["statement missing", { statement: undefined }],
  ["statement paid", { statement: bill({ isPaid: true, paid: 15427, remaining: 0 }) }],
  ["statement overridden to 0", { statement: bill({ amount: 0, isEstimate: false, isPaid: true, remaining: 0 }) }],
];
for (const [label, overrides] of dropCases) {
  assert.equal(restore(overrides), undefined, `drop: ${label}`);
}

assert.equal(restore({ sourceIds: ["cash", "gcash"] }).payment.fromId, "cash", "fromId gone → default");
assert.equal(restore({ sourceIds: ["cash", "gcash"], defaultFromId: "gcash" }).payment.fromId, "gcash", "fromId gone → given default");
assert.equal(restore().payment.fromId, "bpi", "fromId kept");

assert.deepEqual(restore(), {
  statement: "16000",
  isStatementDirty: true,
  payment: { amount: "5000", paidAt: draftPaidAt, fromId: "bpi", fee: "25", note: "n" },
  isAmountDirty: true,
});

const followed = restore({ draft: draft({ isAmountDirty: false }) });
assert.equal(followed.payment.amount, "12000.00", "clean amount follows a valid dirty statement");
assert.equal(followed.isAmountDirty, false, "isAmountDirty copied");
assert.equal(followed.isStatementDirty, true, "isStatementDirty copied");
assert.equal(followed.statement, "16000", "dirty statement text kept");

for (const text of ["", "abc"]) {
  const invalid = restore({ draft: draft({ statement: text, isAmountDirty: false }) });
  assert.equal(invalid.payment.amount, "11427.00", `clean amount, invalid statement ${JSON.stringify(text)}`);
  assert.equal(invalid.statement, text, "invalid dirty statement text kept");
}

const fresh = restore({
  draft: draft({ statement: "15427.00", isStatementDirty: false, isAmountDirty: false }),
  statement: bill({ amount: 15500, remaining: 11500 }),
});
assert.equal(fresh.statement, "15500.00", "clean statement takes the fresh amount");
assert.equal(fresh.payment.amount, "11500.00", "clean amount follows the fresh amount");
assert.equal(fresh.isStatementDirty, false, "isStatementDirty copied");
assert.equal(fresh.isAmountDirty, false, "isAmountDirty copied");

console.log("card-bill-draft-check: all cases pass");
