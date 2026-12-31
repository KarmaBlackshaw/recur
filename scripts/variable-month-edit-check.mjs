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
const { variableMonthEdit, MARK_UNPAID_FIRST } = await import("../utils/expenses/variableMonthEdit.ts");
const { variableAmountFieldError } = await import("../utils/expenses/variableAmountFieldError.ts");
const { deepEqual, equal } = assert;

const keep = { kind: "keep" };
const reject = (message) => ({ kind: "reject", message });
const settle = (settlingAmount) => ({ kind: "settle", settlingAmount });
const markUnpaid = reject(MARK_UNPAID_FIRST);
const paid300 = "Already paid ₱300.00 this month";

// Paid, one live row: clearing or zeroing the amount would hard-delete the payment.
deepEqual(variableMonthEdit({ isPaid: true, payments: [500], amount: null }), markUnpaid);
deepEqual(variableMonthEdit({ isPaid: true, payments: [500], amount: 0 }), markUnpaid);
deepEqual(variableMonthEdit({ isPaid: true, payments: [500], amount: -5 }), markUnpaid);
deepEqual(variableMonthEdit({ isPaid: true, payments: [500], amount: 0.004 }), markUnpaid);
deepEqual(variableMonthEdit({ isPaid: true, payments: [500], amount: 650 }), settle(650));

// Paid, two rows: the null/<=0 reject comes before the othersPaid check.
deepEqual(variableMonthEdit({ isPaid: true, payments: [300, 200], amount: null }), markUnpaid);
deepEqual(variableMonthEdit({ isPaid: true, payments: [300, 200], amount: 0 }), markUnpaid);
deepEqual(variableMonthEdit({ isPaid: true, payments: [300, 200], amount: 300 }), reject(paid300));
deepEqual(variableMonthEdit({ isPaid: true, payments: [300, 200], amount: 250 }), reject(paid300));
deepEqual(variableMonthEdit({ isPaid: true, payments: [300, 200], amount: 650 }), settle(350));

// #108: a paid month with no rows keeps saving its other fields.
for (const amount of [0, null, 500]) {
  deepEqual(variableMonthEdit({ isPaid: true, payments: [], amount }), keep);
}
deepEqual(variableMonthEdit({ isPaid: false, payments: [], amount: 0 }), keep);

// Unpaid: only dropping below what's already paid is rejected.
deepEqual(variableMonthEdit({ isPaid: false, payments: [300], amount: 200 }), reject(paid300));
deepEqual(variableMonthEdit({ isPaid: false, payments: [300], amount: null }), keep);
deepEqual(variableMonthEdit({ isPaid: false, payments: [300], amount: 300 }), keep);

// Form field wrapper.
equal(variableAmountFieldError({ value: "", isPaid: true, payments: [500] }), MARK_UNPAID_FIRST);
equal(variableAmountFieldError({ value: "0", isPaid: true, payments: [500] }), MARK_UNPAID_FIRST);
equal(variableAmountFieldError({ value: "abc", isPaid: true, payments: [500] }), MARK_UNPAID_FIRST);
equal(variableAmountFieldError({ value: "", isPaid: true, payments: [300, 200] }), MARK_UNPAID_FIRST);
equal(variableAmountFieldError({ value: "300", isPaid: true, payments: [300, 200] }), paid300);
equal(variableAmountFieldError({ value: "650", isPaid: true, payments: [300, 200] }), undefined);
equal(variableAmountFieldError({ value: "650", isPaid: true, payments: [500] }), undefined);

equal(variableAmountFieldError({ value: "0", isPaid: false, payments: [] }), "Must be ≥ 0.01");
equal(variableAmountFieldError({ value: "", isPaid: false, payments: [] }), undefined);
equal(variableAmountFieldError({ value: "12.5", isPaid: false, payments: [] }), undefined);
equal(variableAmountFieldError({ value: "200", isPaid: false, payments: [300] }), paid300);
equal(variableAmountFieldError({ value: "", isPaid: false, payments: [300] }), undefined);
equal(variableAmountFieldError({ value: "300", isPaid: false, payments: [300] }), undefined);

// #108 field: a ₱0-paid month may stay 0 but not go negative or sub-cent.
const zeroPaid = { isPaid: true, payments: [] };
for (const value of ["", "0", "0.01"]) {
  equal(variableAmountFieldError({ value, ...zeroPaid }), undefined);
}
for (const value of ["-1", "abc", "0.005"]) {
  equal(variableAmountFieldError({ value, ...zeroPaid }), "Must be 0 or ≥ 0.01");
}

console.log("variable-month-edit-check ok");
