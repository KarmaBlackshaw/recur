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
const { validateTransferAmount } = await import("../utils/accounts/validateTransferAmount.ts");
const { overdraftFieldError } = await import("../utils/accounts/overdraftFieldError.ts");
const { transferSaveBlocker } = await import("../utils/accounts/transferSaveBlocker.ts");
const { canSaveTransferTemplate } = await import("../utils/accounts/canSaveTransferTemplate.ts");

assert.equal(validateTransferAmount(""), "Enter an amount");
assert.equal(validateTransferAmount("   "), "Enter an amount");
assert.equal(validateTransferAmount("0"), "Must be ≥ 0.01");
assert.equal(validateTransferAmount("0.009"), "Must be ≥ 0.01");
assert.equal(validateTransferAmount("-1"), "Must be ≥ 0.01");
assert.equal(validateTransferAmount("abc"), "Must be ≥ 0.01");
assert.equal(validateTransferAmount("0.01"), true);
assert.equal(validateTransferAmount("1500"), true);

const base = {
  archivedAccountName: undefined,
  sourceCount: 2,
  destinationCount: 1,
  fromId: "a",
  toId: "b",
  amount: "100",
  fee: "",
  income: "",
  canEarnIncome: true,
};
const blocker = (over) => transferSaveBlocker({ ...base, ...over });

const ARCHIVED = "GCash is archived. Unarchive it or choose another account to save.";
const NO_SOURCE = "Add a debit or cash account to save";
const NO_DEST = "Add another account to save";
const NO_FROM = "Pick a From account to save";
const NO_TO = "Pick a To account to save";
const SAME = "Pick a different To account to save";
const NO_AMOUNT = "Enter an amount to save";
const LOW_AMOUNT = "Enter at least ₱0.01 to save";
const BAD_FEE = "Fix the transfer fee to save";
const BAD_INCOME = "Fix the amount earned to save";

assert.equal(blocker({}), undefined);

assert.equal(blocker({ archivedAccountName: "GCash" }), ARCHIVED);
assert.equal(blocker({ sourceCount: 0 }), NO_SOURCE);
assert.equal(blocker({ destinationCount: 0 }), NO_DEST);
assert.equal(blocker({ fromId: "" }), NO_FROM);
assert.equal(blocker({ toId: "" }), NO_TO);
assert.equal(blocker({ toId: "a" }), SAME);
assert.equal(blocker({ amount: "" }), NO_AMOUNT);
assert.equal(blocker({ amount: "   " }), NO_AMOUNT);
assert.equal(blocker({ fee: "-1" }), BAD_FEE);
assert.equal(blocker({ income: "-1" }), BAD_INCOME);

assert.equal(blocker({ archivedAccountName: "GCash", sourceCount: 0 }), ARCHIVED);
assert.equal(blocker({ sourceCount: 0, fromId: "" }), NO_SOURCE);
assert.equal(blocker({ sourceCount: 0, destinationCount: 0 }), NO_SOURCE);
assert.equal(blocker({ destinationCount: 0, toId: "" }), NO_DEST);
assert.equal(blocker({ fromId: "", toId: "" }), NO_FROM);
assert.equal(blocker({ toId: "", amount: "" }), NO_TO);
assert.equal(blocker({ toId: "a", amount: "" }), SAME);

assert.equal(blocker({ amount: "0" }), LOW_AMOUNT);
assert.equal(blocker({ amount: "abc" }), LOW_AMOUNT);
assert.equal(blocker({ amount: "0.009" }), LOW_AMOUNT);

assert.equal(blocker({ fee: "-1", income: "-1" }), BAD_FEE);
assert.equal(blocker({ fee: "abc" }), BAD_FEE);

assert.equal(blocker({ canEarnIncome: false, income: "-1" }), undefined);
assert.equal(blocker({ fee: "", income: "" }), undefined);

const SHORT = "Not enough in Checking, ₱500.00 short.";
assert.equal(
  overdraftFieldError({ fieldError: SHORT, overdraftMessage: SHORT, isShown: false }),
  true,
  "an overdraft field gets the red border, not the text, while hidden",
);
assert.equal(
  overdraftFieldError({ fieldError: SHORT, overdraftMessage: SHORT, isShown: true }),
  true,
  "an overdraft field gets the red border, not the text, once shown",
);
assert.equal(
  overdraftFieldError({ fieldError: "Enter an amount", overdraftMessage: undefined, isShown: false }),
  undefined,
  "hides non-overdraft field error when not shown",
);
assert.equal(
  overdraftFieldError({ fieldError: "Enter an amount", overdraftMessage: undefined, isShown: true }),
  "Enter an amount",
  "shows non-overdraft field error when shown",
);
assert.equal(
  overdraftFieldError({ fieldError: "Enter an amount", overdraftMessage: SHORT, isShown: true }),
  "Enter an amount",
  "a non-overdraft error keeps its text while an overdraft is set",
);
assert.equal(
  overdraftFieldError({ fieldError: undefined, overdraftMessage: SHORT, isShown: true }),
  undefined,
  "no field error stays no field error",
);
assert.equal(
  overdraftFieldError({ fieldError: "x", overdraftMessage: "", isShown: true }),
  "x",
  "an empty overdraft message is no overdraft",
);

const cash = { type: "cash" };
const bpi = { type: "debit" };
const visa = { type: "credit" };
const mastercard = { type: "credit" };

assert.equal(canSaveTransferTemplate([]), false);
assert.equal(canSaveTransferTemplate([cash]), false);
assert.equal(canSaveTransferTemplate([bpi]), false);
assert.equal(canSaveTransferTemplate([visa, mastercard]), false);
assert.equal(canSaveTransferTemplate([cash, visa]), true);
assert.equal(canSaveTransferTemplate([cash, bpi]), true);
assert.equal(canSaveTransferTemplate([bpi, cash, visa]), true);

console.log("transfer-form-check passed");
