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
const { shortfallCalloutState } = await import("../utils/accounts/shortfallCalloutState.ts");

// [isFieldOverdraft, sourceId, isArchived, hasReceipt, expected]
// The 16-row cartesian: field overdraft x source (none / set) x archived x receipt.
const table = [
  [true, undefined, false, false, "deadEnd"],
  [true, undefined, false, true, "deadEnd"],
  [true, undefined, true, false, "deadEnd"],
  [true, undefined, true, true, "deadEnd"],
  [true, "src", false, false, "covered"],
  [true, "src", false, true, "covered"],
  [true, "src", true, false, "deadEnd"],
  [true, "src", true, true, "deadEnd"],
  [false, undefined, false, false, "hidden"],
  [false, undefined, false, true, "receipt"],
  [false, undefined, true, false, "hidden"],
  [false, undefined, true, true, "receipt"],
  [false, "src", false, false, "hidden"],
  [false, "src", false, true, "receipt"],
  [false, "src", true, false, "hidden"],
  [false, "src", true, true, "receipt"],
  // An empty source id is no source.
  [true, "", false, false, "deadEnd"],
  [true, "", false, true, "deadEnd"],
];

for (const [isFieldOverdraft, sourceId, isArchived, hasReceipt, expected] of table) {
  assert.equal(
    shortfallCalloutState({ isFieldOverdraft, sourceId, isArchived, hasReceipt }),
    expected,
    `overdraft=${isFieldOverdraft} source=${JSON.stringify(sourceId)} archived=${isArchived} receipt=${hasReceipt}`,
  );
}

console.log(`shortfall-state-check passed (${table.length} rows)`);
