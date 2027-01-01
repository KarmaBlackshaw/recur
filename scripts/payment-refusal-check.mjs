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

const { readFileSync, readdirSync } = await import("node:fs");
const failures = [];

const IMPORT_LINE = 'import { logFailure } from "@/utils/accounts/logFailure";';
const routes = [
  {
    file: "app/account/[id].tsx",
    calls: ['logFailure(e, "Delete transaction failed");'],
    alerts: ['alertFailure("Delete failed", e);'],
    remaining: ['console.error("Unarchive account failed", e);'],
  },
  {
    file: "app/income/add.tsx",
    calls: ["logFailure(error);", "logFailure(error);"],
    alerts: ['alertFailure("Save failed", error);', 'alertFailure("Delete failed", error);'],
    remaining: [],
  },
  {
    file: "app/transfer.tsx",
    calls: [
      'logFailure(e, isEditing ? "Update transfer failed" : "Transfer failed");',
      'logFailure(e, "Delete transfer failed");',
    ],
    alerts: ['alertFailure(isEditing ? "Save failed" : "Transfer failed", e);', 'alertFailure("Delete failed", e);'],
    remaining: [],
  },
  {
    file: "app/loan/add.tsx",
    calls: ["logFailure(error);", "logFailure(error);"],
    alerts: ['alertFailure("Save failed", error);', 'alertFailure("Delete failed", error);'],
    remaining: [],
  },
  {
    file: "app/loan/pay.tsx",
    calls: [
      'logFailure(e, isEditing ? "Update payment failed" : "Record payment failed");',
      'logFailure(e, "Delete payment failed");',
    ],
    alerts: ['alertFailure(isEditing ? "Save failed" : "Payment failed", e);', 'alertFailure("Delete failed", e);'],
    remaining: [],
  },
  {
    file: "components/accounts/CardBillSheet.tsx",
    calls: ['logFailure(e, "Card payment failed");'],
    alerts: ['alertFailure("Payment failed", e);'],
    remaining: ['console.error("Save bill amount failed", e);'],
  },
  {
    file: "context/SnackbarContext.tsx",
    calls: ['logFailure(e, "Snackbar action failed");'],
    alerts: ['alertFailure("That didn\'t work", e);'],
    remaining: [],
  },
  {
    file: "context/PayFlowContext.tsx",
    calls: ["logFailure(e, `Couldn't ${action}`);"],
    alerts: ["alertFailure(`${isPaymentRefusal(e) ? \"Can't\" : \"Couldn't\"} ${action}`, e);"],
    remaining: [],
  },
  {
    file: "utils/loans/useRevertLoan.ts",
    calls: ['logFailure(e, isPayment ? "Revert payment failed" : "Revert loan failed");'],
    alerts: ['alertFailure("Revert failed", e);'],
    remaining: [],
  },
  {
    file: "utils/loans/useRevertRepayment.ts",
    calls: ['logFailure(e, "Revert repayment failed");'],
    alerts: ['alertFailure("Revert failed", e);'],
    remaining: [],
  },
  {
    file: "utils/accounts/useRevertTransfer.ts",
    calls: ['logFailure(e, "Revert transfer failed");'],
    alerts: ['alertFailure("Revert failed", e);'],
    remaining: [],
  },
  {
    file: "utils/useDeleteExpense.ts",
    calls: ['logFailure(e, "End installment plan failed");'],
    alerts: ['alertFailure("Couldn\'t end the plan", e);'],
    remaining: ['console.error("Delete expense failed", e);'],
  },
];

for (const { file, calls, alerts, remaining } of routes) {
  const source = readFileSync(new URL(file, root), "utf8");
  const lines = source.split("\n").map((line) => line.trim());

  calls.forEach((call, index) => {
    const seen = calls.slice(0, index).filter((earlier) => earlier === call).length;
    const at = lines.flatMap((line, i) => (line === call ? [i] : []))[seen];
    if (at === undefined) {
      failures.push(`${file}: missing call #${index + 1}: ${call}`);
      return;
    }
    const next = lines.slice(at + 1).find((line) => line !== "");
    if (next !== alerts[index]) {
      failures.push(`${file}: call #${index + 1} is followed by ${next}, expected ${alerts[index]}`);
    }
  });

  const consoleLines = lines.filter((line) => line.startsWith("console.error("));
  const consoleCount = source.split("console.error").length - 1;
  if (consoleLines.join("\n") !== remaining.join("\n") || consoleCount !== remaining.length) {
    failures.push(
      `${file}: console.error lines [${consoleLines.join(" | ")}] (${consoleCount} in file), expected [${remaining.join(" | ")}]`,
    );
  }

  if (!source.includes(IMPORT_LINE)) {
    failures.push(`${file}: missing ${IMPORT_LINE}`);
  }
}

const refusalCalls = [];
for (const dir of ["app", "components", "context", "utils", "db"]) {
  for (const entry of readdirSync(new URL(`${dir}/`, root), { recursive: true })) {
    const path = `${dir}/${entry}`;
    if (!/\.tsx?$/.test(path) || path === "utils/accounts/isPaymentRefusal.ts") {
      continue;
    }
    for (const line of readFileSync(new URL(path, root), "utf8").split("\n")) {
      if (line.includes("isPaymentRefusal(")) {
        refusalCalls.push(`${path}: ${line.trim()}`);
      }
    }
  }
}
const allowedRefusalCalls = [
  "utils/accounts/logFailure.ts: if (isPaymentRefusal(error)) {",
  "context/PayFlowContext.tsx: alertFailure(`${isPaymentRefusal(e) ? \"Can't\" : \"Couldn't\"} ${action}`, e);",
];
const unexpectedRefusalCalls = refusalCalls.filter((line) => !allowedRefusalCalls.includes(line));
const missingRefusalCalls = allowedRefusalCalls.filter((line) => !refusalCalls.includes(line));
if (unexpectedRefusalCalls.length > 0 || missingRefusalCalls.length > 0) {
  failures.push(
    `isPaymentRefusal( allowlist: unexpected [${unexpectedRefusalCalls.join(" | ")}], missing [${missingRefusalCalls.join(" | ")}]`,
  );
}

const bodies = [
  { file: "components/accounts/CardBillSheet.tsx", start: "async function payCard(", refusalFree: true },
  { file: "context/PayFlowContext.tsx", start: "async function run(", refusalFree: false },
];
for (const { file, start, refusalFree } of bodies) {
  const source = readFileSync(new URL(file, root), "utf8");
  const from = source.indexOf(start);
  if (from === -1) {
    failures.push(`${file}: no ${start}`);
    continue;
  }
  const body = source.slice(from, source.indexOf("\n  }\n", from));
  if (!/\n {6}alertFailure\(/.test(body)) {
    failures.push(`${file}: ${start} no longer alerts the failure, unguarded`);
  }
  if (refusalFree && body.includes("isPaymentRefusal(")) {
    failures.push(`${file}: ${start} still calls isPaymentRefusal(`);
  }
}

let logFailure = null;
try {
  ({ logFailure } = await import("../utils/accounts/logFailure.ts"));
} catch (error) {
  failures.push(`utils/accounts/logFailure.ts: cannot load (${error.code ?? error.name}: ${error.message.split("\n")[0]})`);
}

if (logFailure !== null) {
  const record = (error, message) => {
    const calls = [];
    const original = console.error;
    console.error = (...args) => {
      calls.push(args);
    };
    try {
      logFailure(error, message);
    } finally {
      console.error = original;
    }
    return calls;
  };

  const billName = "Rent";
  const boom = new Error("boom");
  const overdraft = new OverdraftError({ account, shortfall: 250, available: 100 });
  const billRefusal = new BillPaymentError("x");
  const lookAlike = { name: "OverdraftError" };
  const cases = [
    { name: "OverdraftError with a message", error: overdraft, message: "Transfer failed", expected: [] },
    { name: "OverdraftError without a message", error: overdraft, message: undefined, expected: [] },
    { name: "BillPaymentError with a message", error: billRefusal, message: "Transfer failed", expected: [] },
    { name: "BillPaymentError without a message", error: billRefusal, message: undefined, expected: [] },
    { name: "a real failure with a message", error: boom, message: "Transfer failed", expected: [["Transfer failed", boom]] },
    { name: "a real failure without a message", error: boom, message: undefined, expected: [[boom]] },
    {
      name: "a template message",
      error: boom,
      message: `Couldn't mark ${billName} paid`,
      expected: [["Couldn't mark Rent paid", boom]],
    },
    { name: "an object that only carries the refusal name", error: lookAlike, message: undefined, expected: [[lookAlike]] },
    { name: "a string", error: "x", message: undefined, expected: [["x"]] },
    { name: "null", error: null, message: undefined, expected: [[null]] },
  ];
  for (const { name, error, message, expected } of cases) {
    try {
      const calls = record(error, message);
      assert.deepStrictEqual(calls, expected);
      if (expected.length > 0) {
        assert.strictEqual(calls[0].length, message === undefined ? 1 : 2);
        assert.strictEqual(calls[0][calls[0].length - 1], error);
      }
    } catch (failure) {
      failures.push(`logFailure behaviour, ${name}: ${failure.message.split("\n")[0]}`);
    }
  }
}

if (failures.length > 0) {
  console.error(`payment-refusal-check: ${failures.length} failing entries`);
  for (const failure of failures) {
    console.error(`  - ${failure}`);
  }
}
assert.deepEqual(failures, []);

console.log("payment-refusal-check: all rows pass");
