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
const { validateStatementAmount } = await import("../utils/accounts/validateStatementAmount.ts");
const { statementOverride } = await import("../utils/accounts/statementOverride.ts");

const EMPTY = "Enter the statement amount";
const NEGATIVE = "Must be ≥ 0";

const validationCases = [
  ["", EMPTY],
  ["   ", EMPTY],
  ["abc", NEGATIVE],
  ["-1", NEGATIVE],
  ["Infinity", NEGATIVE],
  ["0", true],
  ["0.00", true],
  ["15427", true],
  ["12abc", true],
];
for (const [value, expected] of validationCases) {
  assert.deepEqual(validateStatementAmount(value), expected, `validateStatementAmount(${JSON.stringify(value)})`);
}

const typedBill = { amount: 15427 };
const estimateBill = { amount: 10000 };
const overrideCases = [
  ["15427", typedBill, undefined],
  ["15427.00", typedBill, undefined],
  ["15427.004", typedBill, undefined],
  ["15000", typedBill, 15000],
  ["0", typedBill, 0],
  ["10000", estimateBill, undefined],
  ["10000.01", estimateBill, 10000.01],
  ["1.005", { amount: 1 }, 1.01],
];
for (const [value, bill, expected] of overrideCases) {
  assert.equal(statementOverride(value, bill), expected, `statementOverride(${JSON.stringify(value)}, ${bill.amount})`);
}

console.log(`card-bill-statement-check: ${validationCases.length + overrideCases.length} cases pass`);
