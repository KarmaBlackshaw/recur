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
const { toCents } = await import("../utils/accounts/toCents.ts");
const { transferInSource } = await import("../utils/accounts/transferInSource.ts");
const { transferInFromId } = await import("../utils/accounts/transferInFromId.ts");

assert.equal(toCents(150.3), 15030);
assert.equal(toCents(100.1 + 0.2), 10030);
assert.equal(toCents(0.01), 1);
assert.equal(toCents(-2.5), -250);

const src = (id, balance) => ({ id, balance });
const base = { overdraftAccountId: "gcash", shortfall: 2000, fromId: "gcash", toId: "visa", isTransferIn: false };
const pick = (overrides) => transferInSource({ ...base, sources: [src("gcash", 3000), src("bpi", 3000)], ...overrides });

assert.equal(pick({}), "bpi", "pay a Visa bill from a funded second account");
assert.equal(pick({ sources: [src("gcash", 3000), src("bpi", 1999.99)] }), undefined, "one cent short");
assert.equal(pick({ sources: [src("gcash", 3000), src("bpi", 2000)] }), "bpi", "exact cover");
assert.equal(
  pick({ toId: "maya", sources: [src("gcash", 3000), src("bpi", 3000), src("maya", 10000)] }),
  "bpi",
  "the To account is never the source",
);
assert.equal(pick({ toId: "bpi", sources: [src("gcash", 3000), src("bpi", 3000)] }), undefined, "two accounts only");
assert.equal(pick({ isTransferIn: true }), undefined, "never offered on a Transfer in");
assert.equal(
  pick({ fromId: "bpi", toId: "gcash", sources: [src("gcash", 3000), src("bpi", 3000), src("maya", 5000)] }),
  "maya",
  "edit transfer with overdraft on To",
);
assert.equal(
  pick({ fromId: "bpi", toId: "gcash", sources: [src("gcash", 3000), src("bpi", 9000)] }),
  undefined,
  "the From account is excluded even when richest",
);
assert.equal(pick({ sources: [src("gcash", 3000), src("a", 2500), src("b", 2500)] }), "a", "a tie keeps the first");
assert.equal(pick({ sources: [] }), undefined, "no sources");
assert.equal(pick({ sources: [src("gcash", 3000), src("bpi", -5)] }), undefined, "negative balance");
assert.equal(pick({ shortfall: 150.1 + 0.2, sources: [src("gcash", 3000), src("bpi", 150.3)] }), "bpi", "cents compare");

const fromSources = [src("bpi", 3000), src("gcash", 3000), src("maya", 10000), src("cash", 50)];
const from = (fromAccountId, sources = fromSources) => transferInFromId({ toAccountId: "gcash", fromAccountId, sources });

assert.equal(from("bpi"), "bpi");
assert.equal(from("gcash"), "", "From equal to To");
assert.equal(from("gone"), "", "From not in sources");
assert.equal(from(undefined), "maya");
assert.equal(from(""), "maya");
assert.equal(from(undefined, [src("gcash", 3000)]), "");
assert.equal(from(undefined, [src("gcash", 3000), src("a", 100), src("b", 100)]), "a", "a tie keeps the first");
assert.equal(from(undefined, []), "");

console.log("transfer-in-check passed");
