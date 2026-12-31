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
const { monthPaidAtOf } = await import("../utils/expenses/monthPaidAtOf.ts");
const { equal } = assert;

const jun1 = "2026-06-01T09:00:00.000Z";
const jun8 = "2026-06-08T09:00:00.000Z";
const jun10 = "2026-06-10T09:00:00.000Z";

equal(monthPaidAtOf({ paidAt: jun8, payments: [{ createdAt: jun10 }, { createdAt: jun8 }] }), jun10);
equal(monthPaidAtOf({ paidAt: jun1, payments: [{ createdAt: jun1 }, { createdAt: jun10 }] }), jun10);
equal(monthPaidAtOf({ paidAt: jun8, payments: [{ createdAt: jun8 }] }), jun8);
equal(monthPaidAtOf({ paidAt: jun10, payments: [{ createdAt: jun1 }, { createdAt: jun8 }] }), jun10);
equal(monthPaidAtOf({ paidAt: jun8, payments: [] }), jun8);
equal(monthPaidAtOf({ paidAt: "2026-06-08T17:00:00+08:00", payments: [{ createdAt: jun1 }] }), "2026-06-08T17:00:00+08:00");

console.log("month-paid-at-check ok");
