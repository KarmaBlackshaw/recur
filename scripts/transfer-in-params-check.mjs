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
const { transferInParams } = await import("../utils/accounts/transferInParams.ts");
const { transferInFromId } = await import("../utils/accounts/transferInFromId.ts");

const overdraft = (shortfall) => ({ account: { id: "checking" }, shortfall });

assert.deepEqual(
  transferInParams(overdraft(150), "savings", "r1"),
  { toAccountId: "checking", amount: "150.00", fromAccountId: "savings", transferInId: "r1" },
  "source and id are passed through",
);
assert.equal(transferInParams(overdraft(0.1 + 0.2)).amount, "0.30", "float sum rounds to cents");
assert.equal(transferInParams(overdraft(150.1)).amount, "150.10", "one decimal pads to two");

const bare = transferInParams(overdraft(150));
assert.deepEqual(bare, { toAccountId: "checking", amount: "150.00" }, "no source and no id");
assert.equal("fromAccountId" in bare, false, "absent fromAccountId key, not undefined");
assert.equal("transferInId" in bare, false, "absent transferInId key, not undefined");

const empty = transferInParams(overdraft(150), "", "");
assert.deepEqual(empty, { toAccountId: "checking", amount: "150.00" }, "empty ids are omitted");
assert.equal("fromAccountId" in empty, false, "empty fromAccountId key is absent");
assert.equal("transferInId" in empty, false, "empty transferInId key is absent");

for (let cents = 1; cents <= 100000; cents += 1) {
  const shortfall = cents / 100;
  const { amount } = transferInParams(overdraft(shortfall));
  assert.equal(toCents(parseFloat(amount)), toCents(shortfall), `cents ${cents} lands as ${amount}`);
}

const sources = [
  { id: "checking", balance: 500 },
  { id: "savings", balance: 300 },
  { id: "wallet", balance: 9000 },
];
const params = transferInParams(overdraft(150), "savings", "r1");
assert.equal(
  transferInFromId({ toAccountId: params.toAccountId, fromAccountId: params.fromAccountId, sources }),
  "savings",
  "the From account the button named lands on /transfer",
);

console.log("transfer-in-params-check passed");
