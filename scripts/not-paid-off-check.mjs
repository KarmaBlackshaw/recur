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
const { notPaidOffTotal } = await import("../utils/activity/notPaidOffTotal.ts");
const { deepEqual, equal } = assert;

const recurring = { id: "bill", recurrence: "monthly" };
const oneOff = { id: "once", recurrence: "one-off" };
const jun = new Date(2026, 5, 15);

const settledAndUnsettled = [
  { expense: recurring, refDate: jun, amount: 1000, paidTxn: { id: "t1" } },
  { expense: recurring, refDate: jun, amount: 1350, paidTxn: { id: "t2" } },
];
equal(notPaidOffTotal(settledAndUnsettled, { isTxnCharged: (t) => t.id === "t2", isCharged: () => true }), 1350);

const calls = [];
const record = (id, year, month) => {
  calls.push([id, year, month]);
  return true;
};
const noTxn = { isTxnCharged: () => false, isCharged: record };
equal(notPaidOffTotal([{ expense: oneOff, refDate: jun, amount: 500 }], noTxn), 500);
equal(notPaidOffTotal([{ expense: recurring, refDate: jun, amount: 700 }], noTxn), 700);
deepEqual(calls, [["once", null, null], ["bill", 2026, 5]]);

equal(notPaidOffTotal([{ expense: recurring, refDate: jun, amount: 700 }], { isTxnCharged: () => true, isCharged: () => false }), 0);
console.log("not-paid-off-check ok");
