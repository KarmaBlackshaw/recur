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
const { isPaymentRefusal } = await import("../utils/accounts/isPaymentRefusal.ts");
const { OverdraftError } = await import("../utils/accounts/OverdraftError.ts");
const { BillPaymentError } = await import("../utils/expenses/BillPaymentError.ts");

const account = { id: "checking", name: "Checking", type: "debit" };

assert.equal(
  isPaymentRefusal(new OverdraftError({ account, shortfall: 250, available: 100 })),
  true,
  "an OverdraftError is a refusal",
);
assert.equal(isPaymentRefusal(new BillPaymentError("x")), true, "a BillPaymentError is a refusal");

assert.equal(isPaymentRefusal(new Error("x")), false, "a plain Error is a failure");
assert.equal(
  isPaymentRefusal({ name: "OverdraftError" }),
  false,
  "an object that only carries the name is not a refusal",
);
assert.equal(isPaymentRefusal("OverdraftError"), false, "a string is a failure");
assert.equal(isPaymentRefusal(null), false, "null is a failure");
assert.equal(isPaymentRefusal(undefined), false, "undefined is a failure");

// CardBillSheet.payCard: a refused payment alerts but is not logged as an error; a real failure is.
const { readFileSync } = await import("node:fs");
const sheetSource = readFileSync(new URL("components/accounts/CardBillSheet.tsx", root), "utf8");
const payCardStart = sheetSource.indexOf("async function payCard(");
assert.notEqual(payCardStart, -1, "CardBillSheet has a payCard function");
const payCardBody = sheetSource.slice(payCardStart, sheetSource.indexOf("\n  }\n", payCardStart));
assert.ok(payCardBody.includes("isPaymentRefusal("), "payCard checks isPaymentRefusal");
const loggedCalls = payCardBody.split("console.error(").length - 1;
const guardedCalls = payCardBody.split(/if \(!isPaymentRefusal\(e\)\) \{\s*console\.error\(/).length - 1;
assert.ok(loggedCalls > 0 && loggedCalls === guardedCalls, "every console.error in payCard follows an if (!isPaymentRefusal( guard");
assert.ok(/\n {6}alertFailure\(/.test(payCardBody), "payCard still alerts the failure, unguarded");

// PayFlowProvider.run: the same rule, through the one helper.
const flowSource = readFileSync(new URL("context/PayFlowContext.tsx", root), "utf8");
const runStart = flowSource.indexOf("async function run(");
assert.notEqual(runStart, -1, "PayFlowContext has a run function");
const runBody = flowSource.slice(runStart, flowSource.indexOf("\n  }\n", runStart));
assert.ok(runBody.includes("isPaymentRefusal("), "run checks isPaymentRefusal");
const runLogged = runBody.split("console.error(").length - 1;
const runGuarded = runBody.split(/if \(!isRefused\) \{\s*console\.error\(/).length - 1;
assert.ok(runLogged > 0 && runLogged === runGuarded, "every console.error in run follows an if (!isRefused) guard");
assert.ok(/const isRefused = isPaymentRefusal\(e\);/.test(runBody), "run derives isRefused from isPaymentRefusal");
assert.ok(/\n {6}alertFailure\(/.test(runBody), "run still alerts the failure, unguarded");

console.log("payment-refusal-check: all rows pass");
