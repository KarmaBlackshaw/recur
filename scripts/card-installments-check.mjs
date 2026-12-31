// Card installment plans: the month amounts and schedule, and the credit-card invariant that an unbilled month only
// ever lowers available credit (never the balance, a statement, the open bills or net worth's owed), swept over every
// lifecycle step, `today` window and ledger shape. Part 6 runs the real schema, db/expenses.ts and a real
// exportBackup → importBackup round trip against a temp SQLite file (scripts/expo-sqlite-shim.mjs).
// Spec: docs/research/components/card-installments-p1/installments-check.spec.md. Made-up data only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import dayjs from "dayjs";

// expo-file-system/legacy and the system screens, stubbed over one in-memory file map: exportBackup writes its JSON
// into it and importBackup's picked document reads back whatever `globalThis.__recurPickUri` points at.
const fileSystemStub = `
const files = (globalThis.__recurFiles ??= new Map());
export const cacheDirectory = "file:///recur-cache/";
export const documentDirectory = "file:///recur-documents/";
export const EncodingType = { UTF8: "utf8", Base64: "base64" };
export async function writeAsStringAsync(uri, data) {
  files.set(uri, data);
}
export async function readAsStringAsync(uri) {
  if (!files.has(uri)) {
    throw new Error("No such file: " + uri);
  }
  return files.get(uri);
}
export async function makeDirectoryAsync() {}
export async function deleteAsync(uri) {
  files.delete(uri);
}
`;
const systemScreensStub = `
export async function pickDocument() {
  return { canceled: false, assets: [{ uri: globalThis.__recurPickUri }] };
}
export async function shareFile() {}
`;
const stubUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
globalThis.__recurFiles = new Map();

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "expo-sqlite") {
      return nextResolve(new URL("scripts/expo-sqlite-shim.mjs", root).href, context);
    }
    if (specifier === "expo-file-system/legacy") {
      return { url: stubUrl(fileSystemStub), shortCircuit: true };
    }
    if (specifier === "@/utils/systemScreens") {
      return { url: stubUrl(systemScreensStub), shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { installmentAmounts } = await import("../utils/expenses/installments/installmentAmounts.ts");
const { installmentEndMonth } = await import("../utils/expenses/installments/installmentEndMonth.ts");
const { installmentCycleIndex } = await import("../utils/expenses/installments/installmentCycleIndex.ts");
const { installmentCycles } = await import("../utils/expenses/installments/installmentCycles.ts");
const { installmentMonthAmount } = await import("../utils/expenses/installments/installmentMonthAmount.ts");
const { installmentSchedule } = await import("../utils/expenses/installments/installmentSchedule.ts");
const { installmentProgress } = await import("../utils/expenses/installments/installmentProgress.ts");
const { endPlanMonth } = await import("../utils/expenses/installments/endPlanMonth.ts");
const { isInstallment } = await import("../utils/expenses/installments/isInstallment.ts");
const { unbilledInstallmentHolds } = await import("../utils/expenses/installments/unbilledInstallmentHolds.ts");
const { displayAmountOf } = await import("../utils/expenses/displayAmountOf.ts");
const { billProgressOf } = await import("../utils/expenses/billProgressOf.ts");
const { canPayPart } = await import("../utils/expenses/billProgress.ts");
const { payMonthAmount } = await import("../utils/expenses/payMonthAmount.ts");
const { monthKey } = await import("../utils/monthKey.ts");
const { availableCreditFor } = await import("../utils/accounts/availableCreditFor.ts");
const { suggestCard } = await import("../utils/accounts/suggestCard.ts");
const { paymentLookup } = await import("../utils/accounts/paymentLookup.ts");
const { toCents } = await import("../utils/accounts/toCents.ts");
const { inEffectTransactions } = await import("../utils/reversals/inEffectTransactions.ts");
const { buildReversal } = await import("../utils/reversals/buildReversal.ts");
const { billDates, billForPurchase, openCardBills } = await import("../utils/cardBills.ts");
const { OVERDUE_LOOKBACK_MONTHS } = await import("../utils/computeDueBills.ts");
const { round } = await import("../utils/round.ts");
const { at, acct, txn, ovr, world } = await import("./card-world.mjs");

let passed = 0;
const failures = [];
const show = (value) => JSON.stringify(value instanceof Set ? [...value].sort() : value) ?? "undefined";
const check = (id, actual, expected) => {
  try {
    assert.deepEqual(actual instanceof Set ? [...actual].sort() : actual, expected instanceof Set ? [...expected].sort() : expected);
    passed++;
    console.log(`ok   ${id}`);
  } catch {
    failures.push(id);
    console.log(`FAIL ${id}: expected ${show(expected)}, got ${show(actual)}`);
  }
};

// Float sums are compared in whole centavos, never with === on the float.
const centsOf = (amounts) => amounts.reduce((sum, amount) => sum + toCents(amount), 0);
const ymd = (d) => dayjs(d).format("YYYY-MM-DD");

// ---------- fixtures ----------
// Plan P: ₱50,000 over 12 months on card C, Jan → Dec 2027, due on the 25th.
const P = {
  id: "p",
  name: "Laptop",
  category: "Shopping",
  amount: 4166.66,
  dueDay: 25,
  recurrence: "monthly",
  status: "unpaid",
  isVariable: false,
  reminderDaysBefore: null,
  notes: "plan",
  createdAt: at(2026, 11, 20).toISOString(),
  paidDate: null,
  startYear: 2027,
  startMonth: 0,
  endYear: 2027,
  endMonth: 11,
  accountId: "C",
  installmentMonths: 12,
  installmentTotal: 50000,
};
// A plain fixed bill on the same card: never held (A45).
const GYM = { ...P, id: "gym", name: "Gym", amount: 1500, endYear: null, endMonth: null, installmentMonths: null, installmentTotal: null };
const SPLIT = [4166.74, ...Array(11).fill(4166.66)];
const emptyLedger = { monthStatuses: {}, monthAmounts: {}, monthPaidAts: {}, getPayments: paymentLookup([]) };
const k = (id, year, month) => monthKey(id, year, month);

// ---------- Part 1 (A37): rounding ----------
const ROUNDING = [
  ["50000/12", 50000, 12, SPLIT],
  ["10000/3", 10000, 3, [3333.34, 3333.33, 3333.33]],
  ["100/7", 100, 7, [14.32, ...Array(6).fill(14.28)]],
  ["1000.01/6", 1000.01, 6, [166.71, ...Array(5).fill(166.66)]],
  ["9999.99/24", 9999.99, 24, [416.81, ...Array(23).fill(416.66)]],
  ["12000/12", 12000, 12, Array(12).fill(1000)],
  ["0.05/12", 0.05, 12, [0.05, ...Array(11).fill(0)]],
];
for (const [label, total, months, expected] of ROUNDING) {
  const amounts = installmentAmounts(total, months);
  check(`A37 ${label} amounts`, amounts, expected);
  check(`A37 ${label} sum in centavos`, centsOf(amounts), toCents(total));
  check(`A37 ${label} Math.round(sum×100)`, Math.round(amounts.reduce((sum, a) => sum + a, 0) * 100), Math.round(total * 100));
  check(`A37 ${label} first − rest < months × 0.01`, toCents(amounts[0]) - toCents(amounts[months - 1]) < months, true);
}
for (const total of [50000, 10000, 100, 1000.01, 9999.99, 12000, 0.05, 0.01, 123456.78]) {
  const broken = [];
  for (let months = 2; months <= 60; months++) {
    const amounts = installmentAmounts(total, months);
    const [first, ...rest] = amounts;
    const restEqual = rest.every((amount) => amount === rest[0]);
    const firstAbsorbs = rest.every((amount) => first >= amount) && toCents(first) - toCents(rest[0]) < months;
    if (amounts.length !== months || centsOf(amounts) !== toCents(total) || !restEqual || !firstAbsorbs) {
      broken.push(`${total}/${months}`);
    }
  }
  check(`A37 sweep ${total} over months 2..60 (length, centavo sum, first absorbs, rest equal)`, broken, []);
}
check("A37 invalid (100, 0)", installmentAmounts(100, 0), []);
check("A37 invalid (100, 2.5)", installmentAmounts(100, 2.5), []);
check("A37 invalid (NaN, 3)", installmentAmounts(NaN, 3), []);

// ---------- Part 2 (A38): schedule helpers ----------
check("A38 installmentEndMonth(2026, 10, 12)", installmentEndMonth(2026, 10, 12), { endYear: 2027, endMonth: 9 });
check("A38 installmentEndMonth(2026, 11, 2)", installmentEndMonth(2026, 11, 2), { endYear: 2027, endMonth: 0 });

const janPaid = { [k("p", 2027, 0)]: "paid" };
const capped = { ...P, ...endPlanMonth(P, janPaid) };
check("A38 cycleIndex before start", installmentCycleIndex(P, 2026, 11), null);
check("A38 cycleIndex Jan 2027", installmentCycleIndex(P, 2027, 0), 0);
check("A38 cycleIndex Dec 2027", installmentCycleIndex(P, 2027, 11), 11);
check("A38 cycleIndex Jan 2028", installmentCycleIndex(P, 2028, 0), null);
check("A38 endPlanMonth cap is Jan 2027", [capped.endYear, capped.endMonth], [2027, 0]);
check("A38 cycleIndex Feb 2027 after the cap", installmentCycleIndex(capped, 2027, 1), null);
check("A38 cycleIndex of a plain bill", installmentCycleIndex(GYM, 2027, 0), null);

check("A38 monthAmount Jan 2027", installmentMonthAmount(P, 2027, 0), 4166.74);
check("A38 monthAmount Feb 2027", installmentMonthAmount(P, 2027, 1), 4166.66);
check("A38 monthAmount before start", installmentMonthAmount(P, 2026, 11), null);
check("A38 monthAmount after end", installmentMonthAmount(P, 2028, 0), null);

const openEnd = { ...P, endYear: null, endMonth: null };
const openCycles = installmentCycles(openEnd);
check("A38 open-end cycles length", openCycles.length, 12);
check("A38 open-end last cycle", [openCycles[11]?.year, openCycles[11]?.month], [2027, 11]);
check("A38 capped cycles", installmentCycles(capped).map(({ year, month }) => [year, month]), [[2027, 0]]);

{
  const schedule = installmentSchedule(P, emptyLedger);
  check("A38 schedule length", schedule.length, 12);
  check("A38 schedule numbers", schedule.map(({ number }) => number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  check("A38 schedule totalMonths", schedule.every(({ totalMonths }) => totalMonths === 12), true);
  check(
    "A38 schedule due dates (25th of each month)",
    schedule.map(({ dueDate }) => ymd(dueDate)),
    Array.from({ length: 12 }, (_, i) => dayjs(new Date(2027, i, 25)).format("YYYY-MM-DD"))
  );
  check("A38 schedule amounts", schedule.map(({ amount }) => amount), SPLIT);
  check("A38 schedule unpaid", schedule.map(({ status, paid, left }) => [status, paid, left]), SPLIT.map((a) => ["unpaid", 0, a]));
  check("A38 schedule paidAt null without monthPaidAts", schedule.every(({ paidAt }) => paidAt === null), true);
  const paidAt = at(2027, 0, 25, 12).toISOString();
  const withPaid = installmentSchedule(P, {
    ...emptyLedger,
    monthStatuses: janPaid,
    monthAmounts: { [k("p", 2027, 0)]: 4166.74 },
    monthPaidAts: { [k("p", 2027, 0)]: paidAt },
  });
  check("A38 schedule Jan paid", [withPaid[0].status, withPaid[0].left, withPaid[0].paidAt], ["paid", 0, paidAt]);
  check("A38 schedule Feb still unpaid", [withPaid[1].status, withPaid[1].paidAt], ["unpaid", null]);
  check("A38 schedule of a plain bill", installmentSchedule(GYM, emptyLedger), []);
}
check("A38 endPlanMonth none paid", endPlanMonth(P, {}), null);
check(
  "A38 endPlanMonth Jan + Mar paid",
  endPlanMonth(P, { [k("p", 2027, 0)]: "paid", [k("p", 2027, 2)]: "paid" }),
  { endYear: 2027, endMonth: 2 }
);
check("A38 isInstallment P / plain bill", [isInstallment(P), isInstallment(GYM)], [true, false]);

// ---------- Part 3 (A39 / A20): displayAmountOf, payMonthAmount ----------
{
  const janRow = txn("jan-part", "C", "payment", 1000, at(2027, 0, 10, 12), { expenseId: "p", cycleYear: 2027, cycleMonth: 0 });
  const partPaid = { ...emptyLedger, monthAmounts: { [k("p", 2027, 0)]: 4166.66 }, getPayments: paymentLookup([janRow]) };
  const paid = { ...emptyLedger, monthStatuses: janPaid, monthAmounts: { [k("p", 2027, 0)]: 4100 } };
  const variable = { ...GYM, id: "var", isVariable: true };
  const varLedger = { ...emptyLedger, monthAmounts: { [k("var", 2027, 0)]: 1234 } };
  const oneOff = { ...GYM, id: "once", recurrence: "one-off", amount: 999, status: "paid", startYear: null, startMonth: null };

  check("A39 displayAmountOf Month 1", displayAmountOf(P, 2027, 0, emptyLedger), 4166.74);
  check("A39 displayAmountOf Month 2", displayAmountOf(P, 2027, 1, emptyLedger), 4166.66);
  check("A39 displayAmountOf Month 12", displayAmountOf(P, 2027, 11, emptyLedger), 4166.66);
  check("A39 displayAmountOf part-paid Month 1 frozen at its stored amount", displayAmountOf(P, 2027, 0, partPaid), 4166.66);
  check("A39 displayAmountOf paid month at its stored amount", displayAmountOf(P, 2027, 0, paid), 4100);
  check("A39 displayAmountOf a stored amount without payment or paid status is ignored", displayAmountOf(P, 2027, 0, { ...emptyLedger, monthAmounts: { [k("p", 2027, 0)]: 4100 } }), 4166.74);
  check("A39 displayAmountOf variable bill reads its stored month", displayAmountOf(variable, 2027, 0, varLedger), 1234);
  check("A39 displayAmountOf variable bill with nothing stored", displayAmountOf(variable, 2027, 1, varLedger), null);
  check("A39 displayAmountOf one-off unchanged", displayAmountOf(oneOff, 2027, 0, emptyLedger), 999);
  check("A39 displayAmountOf plain fixed bill → expense.amount", displayAmountOf(GYM, 2027, 0, emptyLedger), 1500);

  const progress = { bill: 4166.66, paid: 1000, left: 3166.66 };
  check("A20 payMonthAmount explicit amount", payMonthAmount(progress, 500), 500);
  check("A20 payMonthAmount explicit null (TBD)", payMonthAmount(progress, null), null);
  check("A20 payMonthAmount explicit undefined falls through to left", payMonthAmount(progress, undefined), 3166.66);
  check("A20 payMonthAmount part-paid → left", payMonthAmount(billProgressOf(P, 2027, 0, partPaid)), 3166.66);
  check("A20 payMonthAmount variable, no payments → stored month", payMonthAmount(billProgressOf(variable, 2027, 0, varLedger)), 1234);
  check("A20 payMonthAmount fixed unpaid → expense.amount", payMonthAmount(billProgressOf(GYM, 2027, 0, emptyLedger)), 1500);
  check("A20 payMonthAmount installment Month 1", payMonthAmount(billProgressOf(P, 2027, 0, emptyLedger)), 4166.74);
  check("A20 payMonthAmount installment Month 2", payMonthAmount(billProgressOf(P, 2027, 1, emptyLedger)), 4166.66);

  // The step simulator below hand-mirrors ExpenseContext's payMonth; this pin stops the two drifting apart.
  const context = readFileSync(new URL("context/ExpenseContext.tsx", root), "utf8");
  const payMonthStart = context.indexOf("const payMonth = useMemoizedFn(");
  const payMonthBody = context.slice(payMonthStart, context.indexOf("const payPart = useMemoizedFn(", payMonthStart));
  check("A20 pin: payMonth found", payMonthStart > 0 && payMonthBody.length > 0, true);
  check("A20 pin: payMonth charges payMonthAmount(progress, details.amount)", payMonthBody.includes("payMonthAmount(progress, details.amount)"), true);
  check("A20 pin: payMonth has no `const previous = monthStateOf(id, year, month);`", payMonthBody.includes("const previous = monthStateOf(id, year, month);"), false);
  check("A20 pin: context memoizes unbilledInstallmentHolds(", context.includes("unbilledInstallmentHolds("), true);
  check("A20 pin: context exposes getUnbilledHold", context.includes("getUnbilledHold"), true);
}

// ---------- Part 4 step simulator ----------
// Mirrors ExpenseContext payMonth / payPart / unpayMonth and AccountContext.paymentRows: a credit card's payment row
// is +amount (₱0 writes no row), tagged with the due month, dated paidAt; unpay writes one reversal per in-effect
// payment (buildReversal). Only default amounts are paid.
let rowSeq = 0;
const nextRowId = (prefix) => `${prefix}-${++rowSeq}`;
const noon = (y, m, d) => at(y, m, d, 12);
const iso = (y, m, d) => noon(y, m, d).toISOString();
const ledgerOf = (state, baseRows = []) => ({
  monthStatuses: state.monthStatuses,
  monthAmounts: state.monthAmounts,
  monthPaidAts: state.monthPaidAts,
  getPayments: paymentLookup(inEffectTransactions([...baseRows, ...state.rows])),
});
const expenseOf = (state, id) => state.expenses.find((e) => e.id === id);
const withMonth = (state, key, { status, amount, paidAt }) => ({
  ...state,
  monthStatuses: { ...state.monthStatuses, [key]: status },
  monthAmounts: { ...state.monthAmounts, [key]: amount },
  monthPaidAts: { ...state.monthPaidAts, [key]: paidAt },
});
const paymentRow = (expense, year, month, amount, paidAt) =>
  txn(nextRowId("pay"), expense.accountId, "payment", round(amount, 2), new Date(paidAt), {
    expenseId: expense.id,
    cycleYear: year,
    cycleMonth: month,
  });
const payMonth = (state, id, year, month, paidAt) => {
  const expense = expenseOf(state, id);
  const progress = billProgressOf(expense, year, month, ledgerOf(state));
  const amount = payMonthAmount(progress);
  const cost = progress.paid === 0 && amount == null ? null : round(progress.paid + (amount ?? 0), 2);
  const rows = amount != null && round(amount, 2) > 0 ? [...state.rows, paymentRow(expense, year, month, amount, paidAt)] : state.rows;
  return { ...withMonth(state, k(id, year, month), { status: "paid", amount: cost, paidAt }), rows };
};
const payPart = (state, id, year, month, amount, paidAt) => {
  const expense = expenseOf(state, id);
  const progress = billProgressOf(expense, year, month, ledgerOf(state));
  if (!canPayPart(progress, amount)) {
    throw new Error(`payPart ${amount} covers the bill`);
  }
  return {
    ...withMonth(state, k(id, year, month), { status: "unpaid", amount: progress.bill, paidAt: null }),
    rows: [...state.rows, paymentRow(expense, year, month, amount, paidAt)],
  };
};
const unpayMonth = (state, id, year, month, now) => {
  const expense = expenseOf(state, id);
  const key = k(id, year, month);
  const reversals = ledgerOf(state)
    .getPayments(id, year, month)
    .map((t) => ({ id: nextRowId("rev"), ...buildReversal(t, now) }));
  return {
    ...withMonth(state, key, { status: "unpaid", amount: expense.isVariable ? state.monthAmounts[key] ?? null : null, paidAt: null }),
    rows: [...state.rows, ...reversals],
  };
};
const endPlan = (state) => {
  const end = endPlanMonth(expenseOf(state, "p"), state.monthStatuses);
  return { ...state, expenses: state.expenses.map((e) => (e.id === "p" ? { ...e, ...end } : e)) };
};
const deletePlan = (state) => ({ ...state, expenses: state.expenses.filter((e) => e.id !== "p") });

const s0 = { expenses: [P, GYM], monthStatuses: {}, monthAmounts: {}, monthPaidAts: {}, rows: [] };
const s1 = payMonth(s0, "p", 2027, 0, iso(2027, 0, 25));
const s2 = payPart(s1, "p", 2027, 1, 1000, iso(2027, 1, 10));
const s3 = payMonth(s2, "p", 2027, 1, iso(2027, 1, 25));
const s4 = unpayMonth(s3, "p", 2027, 1, iso(2027, 1, 26));
let s5 = s4;
for (let month = 1; month <= 11; month++) {
  s5 = payMonth(s5, "p", 2027, month, iso(2027, month, 25));
}
const s6 = endPlan(s4);
const s7 = deletePlan(s4);
const STEPS = [s0, s1, s2, s3, s4, s5, s6, s7];

check("sim step 1 Jan row", s1.rows.map((r) => r.amount), [4166.74]);
check("sim step 2 Feb frozen at 4166.66", s2.monthAmounts[k("p", 2027, 1)], 4166.66);
check("sim step 3 Feb rows (part + left)", s3.rows.map((r) => r.amount), [4166.74, 1000, 3166.66]);
check("sim step 3 Feb amount", s3.monthAmounts[k("p", 2027, 1)], 4166.66);
check("sim step 4 Feb reversed, amount null", [inEffectTransactions(s4.rows).length, s4.monthStatuses[k("p", 2027, 1)], s4.monthAmounts[k("p", 2027, 1)]], [1, "unpaid", null]);
check("sim step 5 Σ plan rows in centavos", centsOf(inEffectTransactions(s5.rows).map((r) => r.amount)), toCents(50000));
check("sim step 6 end applied", [expenseOf(s6, "p").endYear, expenseOf(s6, "p").endMonth], [2027, 0]);

// installmentProgress at each oracle step (A38).
{
  const progressAt = (state) => installmentProgress(expenseOf(state, "p"), ledgerOf(state));
  const view = (state) => {
    const { billedCount, totalMonths, billedAmount, remainingAmount, nextUnbilled } = progressAt(state);
    return [billedCount, totalMonths, billedAmount, remainingAmount, nextUnbilled?.number ?? null];
  };
  check("A38 progress step 0", view(s0), [0, 12, 0, 50000, 1]);
  check("A38 progress step 1", view(s1), [1, 12, 4166.74, 45833.26, 2]);
  check("A38 progress step 2 (part-paid Feb)", view(s2), [1, 12, 5166.74, 44833.26, 2]);
  check("A38 progress step 3", view(s3), [2, 12, 8333.4, 41666.6, 3]);
  check("A38 progress step 4 (Feb unpaid)", view(s4), [1, 12, 4166.74, 45833.26, 2]);
  check("A38 progress step 5 (all paid)", view(s5), [12, 12, 50000, 0, null]);
  check("A38 progress step 6 (ended at Jan)", view(s6), [1, 12, 4166.74, 0, null]);
  for (const [step, state] of [s0, s1, s2, s3, s4, s5].entries()) {
    const { billedAmount, remainingAmount } = progressAt(state);
    check(`A38 progress step ${step} billed + remaining = 50000 (centavos)`, toCents(billedAmount) + toCents(remainingAmount), toCents(50000));
  }
  check("A38 progress of a plain bill", installmentProgress(GYM, emptyLedger), {
    billedCount: 0,
    totalMonths: 0,
    billedAmount: 0,
    remainingAmount: 0,
    nextUnbilled: null,
  });
}

// ---------- Part 4 (A40–A45): the invariant sweep ----------
const LIMIT = 100000;
const C = acct("C", { creditLimit: LIMIT, statementDay: 5, dueDay: 25, createdAt: at(2026, 9, 1, 9).toISOString() });
const BPI = acct("bpi", { type: "debit", creditLimit: null, statementDay: null, dueDay: null });
const ACCOUNTS = [BPI, C];
// A third account's rows, an unrelated income leg listed first, in every shape.
const THIRD = [
  txn("bpi-income", "bpi", "income", 20000, noon(2026, 11, 15)),
  txn("bpi-rent", "bpi", "payment", -1500, noon(2027, 0, 3), { expenseId: "rent", cycleYear: 2027, cycleMonth: 0 }),
];
const SHAPES = {
  plain: { rows: [...THIRD], overrides: [] },
  typed: { rows: [...THIRD], overrides: [ovr("C", 2026, 11, 2000)] },
  adjust: { rows: [...THIRD, txn("adj-700", "C", "adjust", 700, noon(2026, 10, 20), { isStatementAware: true })], overrides: [] },
  early: {
    rows: [
      ...THIRD,
      txn("chg-3000", "C", "payment", 3000, noon(2027, 0, 10)),
      txn("early-3000", "C", "transfer", -3000, noon(2027, 0, 20), { cycleYear: 2027, cycleMonth: 1 }),
    ],
    overrides: [],
  },
};
const TODAYS = [noon(2027, 1, 20), noon(2027, 1, 27), noon(2027, 2, 5), noon(2027, 2, 8)];
const DUE_MONTHS = Array.from({ length: 14 }, (_, i) => {
  const d = dayjs(new Date(2027, i, 1));
  return [d.year(), d.month()];
});

const worldOf = (shape, state, today, extraRows = []) =>
  world({ accounts: ACCOUNTS, rows: inEffectTransactions([...shape.rows, ...state.rows, ...extraRows]), overrides: shape.overrides, now: today });
const baseOf = (shape, today) => world({ accounts: ACCOUNTS, rows: inEffectTransactions(shape.rows), overrides: shape.overrides, now: today });
const holdOf = (shape, state) => unbilledInstallmentHolds({ expenses: state.expenses, ...ledgerOf(state, shape.rows) }).C ?? 0;
const planRows = (state) => inEffectTransactions(state.rows).filter((r) => r.accountId === "C" && r.expenseId === "p");
const planSum = (state) => round(centsOf(planRows(state).map((r) => r.amount)) / 100, 2);
// What the plan's active cycles charge in total; a deleted plan has only what it billed.
const scheduledTotal = (state) => {
  const plan = expenseOf(state, "p");
  if (!plan) {
    return planSum(state);
  }
  const amounts = installmentAmounts(plan.installmentTotal, plan.installmentMonths);
  return round(centsOf(installmentCycles(plan).map(({ index }) => amounts[index])) / 100, 2);
};
const snapshot = (shape, state, today) => {
  const w = worldOf(shape, state, today);
  const balance = w.balance("C");
  const hold = holdOf(shape, state);
  return { w, balance, hold, available: availableCreditFor(LIMIT, balance, hold) };
};

// Lifecycle oracle (plain shape, limit 100000), first at today 2027-03-08, then every today.
const ORACLE = [
  [0.0, 50000.0, 50000.0],
  [4166.74, 45833.26, 50000.0],
  [5166.74, 44833.26, 50000.0],
  [8333.4, 41666.6, 50000.0],
  [4166.74, 45833.26, 50000.0],
  [50000.0, 0.0, 50000.0],
  [4166.74, 0.0, 95833.26],
  [4166.74, 0.0, 95833.26],
];
for (const today of TODAYS) {
  for (const [step, state] of STEPS.entries()) {
    const { balance, hold, available } = snapshot(SHAPES.plain, state, today);
    check(`oracle step ${step} plain ${ymd(today)} [balance, hold, available]`, [balance, hold, available], ORACLE[step]);
  }
}

// One statement's estimate per due month; `undefined` when the bill isn't active.
const estimates = (w) => DUE_MONTHS.map(([y, m]) => w.bill("C", y, m)?.estimate);
const planRowsBy = (state, cutoff) =>
  planRows(state).filter((r) => !dayjs(r.createdAt).isAfter(dayjs(cutoff).endOf("day"))).map((r) => r.amount);
// Every statement holds only what was billed by its cut-off: the base world's estimate plus the plan rows dated by then.
const expectedEstimate = (base, state, y, m) => {
  const baseEstimate = base.bill("C", y, m)?.estimate;
  if (baseEstimate === undefined) {
    return undefined;
  }
  return round((toCents(baseEstimate) + centsOf(planRowsBy(state, billDates(5, 25, y, m).cutoff))) / 100, 2);
};
const expectedEstimates = (base, state) => DUE_MONTHS.map(([y, m]) => expectedEstimate(base, state, y, m));
// The invariants for one world. `label` names the combination.
const assertInvariants = (label, shape, state, today) => {
  const { w, balance, hold } = snapshot(shape, state, today);
  const base = baseOf(shape, today);
  const sigma = planSum(state);
  const total = scheduledTotal(state);
  check(`I1a ${label} balance − base = Σplan`, round(balance - base.balance("C"), 2), sigma);
  check(`I1b ${label} hold = T − Σplan`, hold, round(total - sigma, 2));
  check(`I1 ${label} balance + hold = base + T`, toCents(balance) + toCents(hold), toCents(base.balance("C")) + toCents(total));
  check(`I2 ${label} statements hold only billed months`, estimates(w), expectedEstimates(base, state));
  check(
    `I2 ${label} cardLedger = base ledger + plan rows`,
    w.ledger("C").map((r) => r.id).sort(),
    [...base.ledger("C").map((r) => r.id), ...planRows(state).map((r) => r.id)].sort()
  );
  check(`I2 ${label} Σ cardLedger = balance`, round(w.ledger("C").reduce((sum, r) => sum + r.amount, 0), 2), balance);
  check(`I2 ${label} owed = Σ credit balances, owed − base = Σplan`, [w.owed(), round(w.owed() - base.owed(), 2)], [balance, sigma]);
  const open = openCardBills(w.getCardBills, today, OVERDUE_LOOKBACK_MONTHS).filter((b) => b.account.id === "C");
  check(
    `I2 ${label} openCardBills carry no hold`,
    open.map((b) => [b.year, b.month, b.estimate]),
    open.map((b) => [b.year, b.month, expectedEstimate(base, state, b.year, b.month)])
  );
  // A45: a plain fixed bill on the same card is never held.
  check(`A45 ${label} plain fixed bill holds nothing`, unbilledInstallmentHolds({ expenses: [GYM], ...ledgerOf(state, shape.rows) }), {});
};

let combinations = 0;
for (const [shapeName, shape] of Object.entries(SHAPES)) {
  for (const today of TODAYS) {
    const label = (step) => `step ${step} ${shapeName} ${ymd(today)}`;
    const snaps = STEPS.map((state) => snapshot(shape, state, today));
    for (const [step, state] of STEPS.entries()) {
      assertInvariants(label(step), shape, state, today);
      combinations++;
    }
    // I3 (A43): paying, part-paying and unpaying never move available credit.
    check(`I3 ${shapeName} ${ymd(today)} available fixed over steps 0–5`, snaps.slice(0, 6).map((s) => s.available), Array(6).fill(snaps[0].available));
    // A44: ending early and deleting drop the hold to 0; billed charges stay in the balance.
    check(`A44 ${shapeName} ${ymd(today)} step 6 [hold, balance]`, [snaps[6].hold, snaps[6].balance], [0, snaps[4].balance]);
    check(`A44 ${shapeName} ${ymd(today)} step 7 [hold, balance]`, [snaps[7].hold, snaps[7].balance], [0, snaps[4].balance]);

    // I4 on step 3: pay the latest closed statement's remaining today. I5 instead: Adjust balance to 2000 today.
    const closed = DUE_MONTHS.map(([y, m]) => snaps[3].w.bill("C", y, m))
      .filter((b) => b && !dayjs(b.cutoff).isAfter(today, "day"))
      .at(-1);
    const payRow = txn(`i4-${shapeName}`, "C", "transfer", -closed.remaining, today);
    const paidWorld = worldOf(shape, s3, today, [payRow]);
    const paidBill = paidWorld.bill("C", closed.year, closed.month);
    const paidBalance = paidWorld.balance("C");
    const paidHold = holdOf({ ...shape, rows: [...shape.rows, payRow] }, s3);
    check(
      `I4 ${label(3)} [isPaid, remaining, balance, hold, available]`,
      [paidBill.isPaid, paidBill.remaining, paidBalance, paidHold, availableCreditFor(LIMIT, paidBalance, paidHold)],
      [true, 0, round(snaps[3].balance - closed.remaining, 2), snaps[3].hold, round(LIMIT - (snaps[3].balance - closed.remaining) - snaps[3].hold, 2)]
    );
    const adjustRow = txn(`i5-${shapeName}`, "C", "adjust", round(2000 - snaps[3].balance, 2), today, { isStatementAware: true });
    const adjustedBalance = worldOf(shape, s3, today, [adjustRow]).balance("C");
    const adjustedHold = holdOf({ ...shape, rows: [...shape.rows, adjustRow] }, s3);
    check(
      `I5 ${label(3)} [balance, hold, available]`,
      [adjustedBalance, adjustedHold, availableCreditFor(LIMIT, adjustedBalance, adjustedHold)],
      [2000, snaps[3].hold, round(LIMIT - 2000 - snaps[3].hold, 2)]
    );
  }
}
console.log(`     sweep: ${combinations} combinations (${STEPS.length} steps × ${TODAYS.length} todays × ${Object.keys(SHAPES).length} shapes)`);

// I4 / I5 oracle (plain, step 3, today 2027-03-08).
{
  const today = noon(2027, 2, 8);
  const pay = worldOf(SHAPES.plain, s3, today, [txn("i4-oracle", "C", "transfer", -8333.4, today)]);
  const hold = holdOf({ ...SHAPES.plain, rows: [...SHAPES.plain.rows, txn("i4-oracle", "C", "transfer", -8333.4, today)] }, s3);
  check("I4 oracle Mar [isPaid, remaining]", [pay.bill("C", 2027, 2).isPaid, pay.bill("C", 2027, 2).remaining], [true, 0]);
  check("I4 oracle Feb isPaid", pay.bill("C", 2027, 1).isPaid, true);
  check("I4 oracle [balance, hold, available]", [pay.balance("C"), hold, availableCreditFor(LIMIT, pay.balance("C"), hold)], [0, 41666.6, 58333.4]);
  const adjust = worldOf(SHAPES.plain, s3, today, [txn("i5-oracle", "C", "adjust", -6333.4, today, { isStatementAware: true })]);
  check("I5 oracle [balance, hold, available]", [adjust.balance("C"), hold, availableCreditFor(LIMIT, adjust.balance("C"), hold)], [2000, 41666.6, 56333.4]);

  // Statements after step 3 (plain, 2027-03-08): only billed months, never Apr–Dec.
  const w = worldOf(SHAPES.plain, s3, today);
  const feb = w.bill("C", 2027, 1);
  check("statements step 3 Feb [cutoff, estimate, paid, remaining]", [ymd(feb.cutoff), feb.estimate, feb.paid, feb.remaining], ["2027-02-05", 4166.74, 0, 4166.74]);
  check("statements step 3 Mar [cutoff, estimate]", [ymd(w.bill("C", 2027, 2).cutoff), w.bill("C", 2027, 2).estimate], ["2027-03-05", 8333.4]);
  check("statements step 3 Apr 2027 → Feb 2028 add nothing", estimates(w).slice(3), Array(11).fill(8333.4));
}

// Negative control: a naive hold (Σ displayAmountOf over unpaid cycles) double-counts a part-payment at step 2.
{
  const ledger = ledgerOf(s2, SHAPES.plain.rows);
  const naive = round(
    centsOf(
      installmentCycles(P)
        .filter(({ year, month }) => s2.monthStatuses[k("p", year, month)] !== "paid")
        .map(({ year, month }) => displayAmountOf(P, year, month, ledger))
    ) / 100,
    2
  );
  const { balance } = snapshot(SHAPES.plain, s2, noon(2027, 2, 8));
  check("negative control naive hold at step 2", naive, 45833.26);
  check("negative control breaks I1 at step 2 (balance + naive − 50000)", round(balance + naive - 50000, 2), 1000);
}

// Advance-paid month (two axes): Feb's cycle paid on Jan 30 lands on the statement holding its paidAt.
{
  const advance = payMonth(s1, "p", 2027, 1, iso(2027, 0, 30));
  const row = planRows(advance).at(-1);
  check("advance row [cycle month, statement due month]", [row.cycleMonth, billForPurchase(5, 25, new Date(row.createdAt)).dueDate.getMonth()], [1, 1]);
  check("advance hold drops at pay time", [holdOf(SHAPES.plain, s1), holdOf(SHAPES.plain, advance)], [45833.26, 41666.6]);
  check("advance Feb statement holds both rows", worldOf(SHAPES.plain, advance, noon(2027, 2, 8)).bill("C", 2027, 1).estimate, 8333.4);
  for (const [shapeName, shape] of Object.entries(SHAPES)) {
    for (const today of TODAYS) {
      assertInvariants(`advance-paid ${shapeName} ${ymd(today)}`, shape, advance, today);
    }
  }
}

// R1 (documented, not swept by I1): a typed statement that already includes an unmarked plan month counts it twice
// until it is marked paid inside that statement's window.
{
  const shape = { rows: [], overrides: [ovr("C", 2027, 1, 5000)] };
  const today = noon(2027, 2, 8);
  const before = snapshot(shape, s0, today);
  check("R1 step 0 [balance, hold, available]", [before.balance, before.hold, before.available], [5000, 50000, 45000]);
  const after = snapshot(shape, s1, today);
  check("R1 pay Jan on Jan 25: unlogged part", after.w.unlogged("C", "2027-1")?.amount, 833.26);
  check("R1 pay Jan on Jan 25 [balance, hold, available]", [after.balance, after.hold, after.available], [5000, 45833.26, 49166.74]);
}

// A45 holds key and the edges.
for (const [step, state] of STEPS.entries()) {
  const holds = unbilledInstallmentHolds({ expenses: state.expenses, ...ledgerOf(state) });
  check(`A45 step ${step} only the plan's card is held`, Object.keys(holds), step >= 5 ? [] : ["C"]);
  check(`A45 step ${step} plain bill's getUnbilledHold-equivalent`, unbilledInstallmentHolds({ expenses: [GYM], ...ledgerOf(state) }).C ?? 0, 0);
}
check("edge empty expenses → {}", unbilledInstallmentHolds({ expenses: [], ...emptyLedger }), {});
check("edge card without a limit", availableCreditFor(null, 9e5, 9e5), null);

// ---------- Part 5 (A46): suggestCard skips a card whose limit the unbilled hold consumes ----------
{
  // The fixtures of scripts/card-suggestion-check.mjs: gold's purchase today is due furthest away.
  const today = new Date(2026, 10, 25, 9, 30);
  const card = (id, statementDay, dueDay, extra = {}) => ({
    id,
    name: id,
    type: "credit",
    creditLimit: 50000,
    statementDay,
    dueDay,
    archivedAt: null,
    ...extra,
  });
  const gold = card("gold", 24, 14);
  const plat = card("plat", 10, 30);
  const titan = card("titan", 25, 15);
  const pick = (accounts, holds = {}, balances = {}) =>
    suggestCard({ accounts, getBalance: (id) => balances[id] ?? 0, getUnbilledHold: (id) => holds[id] ?? 0, today })?.account.id ?? null;
  check("A46 no hold → gold", pick([gold, plat]), "gold");
  check("A46 hold gold 50000 → plat", pick([gold, plat], { gold: 50000 }), "plat");
  check("A46 hold gold 49999.99 → gold", pick([gold, plat], { gold: 49999.99 }), "gold");
  check("A46 hold gold 50000.004 → plat", pick([gold, plat], { gold: 50000.004 }), "plat");
  check("A46 balance 25000 + hold 25000 → plat", pick([gold, plat], { gold: 25000 }, { gold: 25000 }), "plat");
  check("A46 hold on a card without a limit never skips it", pick([card("open", 24, 14, { creditLimit: null }), plat], { open: 1e9 }), "open");
  const legacy = suggestCard({ accounts: [titan, plat, gold], getBalance: () => 0, today });
  check("A46 calls without getUnbilledHold still pass", [legacy?.account.id, legacy?.days], ["gold", 50]);
  check(
    "A46 calls without getUnbilledHold skip on balance alone",
    suggestCard({ accounts: [gold, plat], getBalance: (id) => (id === "gold" ? 50000 : 0), today })?.account.id,
    "plat"
  );
}

// ---------- Part 6 (A47): real schema, db/expenses.ts and a real exportBackup → importBackup ----------
{
  const { getDB } = await import("../db/schema.ts");
  const { getAll, newExpense, insert, update, planFieldsForUpdate } = await import("../db/expenses.ts");
  const { hasCycleIn } = await import("../utils/dateHelpers.ts");
  const { exportBackup, importBackup } = await import("../utils/backup.ts");
  const DAMAGED = "This backup is damaged or incomplete.";
  const NEWER = "This backup was made by a newer version of Recur. Update the app and try again.";

  // 6.1 Migration (A2) and the A59 source pin.
  const db = await getDB();
  const columns = await db.getAllAsync("PRAGMA table_info(expenses)");
  const columnTypes = (name) => columns.filter((c) => c.name === name).map((c) => c.type);
  check("db-6.1 installment_months INTEGER", columnTypes("installment_months"), ["INTEGER"]);
  check("db-6.1 installment_total REAL", columnTypes("installment_total"), ["REAL"]);
  check("db-6.1 a second getDB() is a no-op", (await getDB()) === db, true);
  check("db-6.1 columns still listed once", (await db.getAllAsync("PRAGMA table_info(expenses)")).filter((c) => c.name.startsWith("installment_")).length, 2);

  // Each execAsync(...) argument of db/schema.ts, scanned past quoted strings and template literals.
  const execArgs = (source) => {
    const args = [];
    let from = 0;
    for (;;) {
      const start = source.indexOf("execAsync(", from);
      if (start < 0) {
        break;
      }
      const begin = start + "execAsync(".length;
      let depth = 1;
      let quote = null;
      let i = begin;
      for (; i < source.length && depth > 0; i++) {
        const ch = source[i];
        if (quote) {
          if (ch === "\\") {
            i++;
          } else if (ch === quote) {
            quote = null;
          }
        } else if (ch === '"' || ch === "'" || ch === "`") {
          quote = ch;
        } else if (ch === "(") {
          depth++;
        } else if (ch === ")") {
          depth--;
        }
      }
      args.push(source.slice(begin, i - 1));
      from = i;
    }
    return args;
  };
  const schemaArgs = execArgs(readFileSync(new URL("db/schema.ts", root), "utf8"));
  check("db-6.1 A59 schema.ts has execAsync calls", schemaArgs.length > 10, true);
  check(
    "db-6.1 A59 no execAsync mixes PRAGMA with ALTER/CREATE",
    schemaArgs.filter((arg) => /PRAGMA/i.test(arg) && /\b(ALTER|CREATE)\b/i.test(arg)),
    []
  );

  // Seeds: a credit card and a debit account the plans point at.
  const created = new Date(2026, 9, 1).toISOString();
  await db.runAsync("INSERT INTO accounts (id, name, type, created_at) VALUES (?, ?, ?, ?)", ["bpi", "BPI", "debit", created]);
  await db.runAsync(
    "INSERT INTO accounts (id, name, type, credit_limit, statement_day, due_day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ["c", "Card", "credit", 100000, 5, 25, created]
  );

  // 6.2 Expense rows (A3–A5).
  const fields = (extra) => ({
    name: "Laptop",
    category: "Shopping",
    amount: 4166.66,
    dueDay: 25,
    recurrence: "monthly",
    status: "unpaid",
    isVariable: false,
    reminderDaysBefore: null,
    notes: "plan",
    paidDate: null,
    startYear: 2027,
    startMonth: 0,
    endYear: null,
    endMonth: null,
    accountId: "c",
    installmentMonths: 12,
    installmentTotal: 50000,
    ...extra,
  });
  const plan = newExpense(fields({ name: "Laptop" }));
  const cappedPlan = newExpense(fields({ name: "Phone", endYear: 2027, endMonth: 2 }));
  const oneOff = newExpense(fields({ name: "Desk", recurrence: "one-off", endYear: 2027, endMonth: 5 }));
  const yearly = newExpense(fields({ name: "Insurance", recurrence: "yearly" }));
  const oneMonth = newExpense(fields({ name: "Tablet", installmentMonths: 1 }));
  const zeroTotal = newExpense(fields({ name: "Chair", installmentTotal: 0 }));
  const negativeTotal = newExpense(fields({ name: "Lamp", installmentTotal: -5 }));
  const toUpdate = newExpense(fields({ name: "TV" }));
  const cappedToUpdate = newExpense(fields({ name: "Console", endYear: 2027, endMonth: 2 }));
  const written = [plan, cappedPlan, oneOff, yearly, oneMonth, zeroTotal, negativeTotal, toUpdate, cappedToUpdate];
  for (const expense of written) {
    await insert(db, expense);
  }
  const ownFields = ({ id, createdAt, ...rest }) => rest;
  await update(db, toUpdate.id, { ...ownFields(toUpdate), installmentMonths: 6, endYear: null, endMonth: null });
  await update(db, cappedToUpdate.id, { ...ownFields(cappedToUpdate), installmentMonths: 6 });
  const byId = (rows) => [...rows].sort((x, y) => x.id.localeCompare(y.id));
  const rowsNow = async () => byId(await getAll());
  const row = (rows, id) => rows.find((r) => r.id === id);
  const plans = (r) => [r.installmentMonths, r.installmentTotal];
  const ends = (r) => [r.endYear, r.endMonth];

  const stored = await rowsNow();
  check("db-6.2 plan end null → endYear 2027, endMonth 11", ends(row(stored, plan.id)), [2027, 11]);
  check("db-6.2 plan fields", plans(row(stored, plan.id)), [12, 50000]);
  check("db-6.2 capped plan keeps its end", ends(row(stored, cappedPlan.id)), [2027, 2]);
  check(
    "db-6.2 one-off drops plan and schedule fields",
    [...plans(row(stored, oneOff.id)), row(stored, oneOff.id).startYear, row(stored, oneOff.id).startMonth, ...ends(row(stored, oneOff.id))],
    [null, null, null, null, null, null]
  );
  check("db-6.2 yearly drops plan fields", [...plans(row(stored, yearly.id)), ...ends(row(stored, yearly.id))], [null, null, null, null]);
  check("db-6.2 installmentMonths 1 → not a plan", plans(row(stored, oneMonth.id)), [null, null]);
  check("db-6.2 installmentTotal 0 → not a plan", plans(row(stored, zeroTotal.id)), [null, null]);
  check("db-6.2 installmentTotal −5 → not a plan", plans(row(stored, negativeTotal.id)), [null, null]);
  check("db-6.2 update to 6 months, end null → end recomputed", [...plans(row(stored, toUpdate.id)), ...ends(row(stored, toUpdate.id))], [6, 50000, 2027, 5]);
  check("db-6.2 update capped plan → end kept", [...plans(row(stored, cappedToUpdate.id)), ...ends(row(stored, cappedToUpdate.id))], [6, 50000, 2027, 2]);
  const expectedRows = byId([
    ...written.filter((e) => e !== toUpdate && e !== cappedToUpdate),
    { ...toUpdate, installmentMonths: 6, endYear: 2027, endMonth: 5 },
    { ...cappedToUpdate, installmentMonths: 6 },
  ]);
  check("db-6.2 getAll deep-equals what was written", stored, expectedRows);
  check(
    "db-6.2 plan fields are number | null, never undefined",
    stored.every((r) => [r.installmentMonths, r.installmentTotal].every((v) => v === null || typeof v === "number")),
    true
  );

  // 6.3 Real round trip (D13).
  let pickSeq = 0;
  const importFrom = async (backup) => {
    const uri = `file:///recur-picked/backup-${++pickSeq}.json`;
    globalThis.__recurFiles.set(uri, JSON.stringify(backup));
    globalThis.__recurPickUri = uri;
    return importBackup();
  };
  const rejection = (backup) =>
    importFrom(backup).then(
      () => "resolved",
      (error) => error.message
    );
  const tableCounts = async () => {
    const tables = await db.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
    const counts = {};
    for (const { name } of tables) {
      counts[name] = (await db.getFirstAsync(`SELECT COUNT(*) AS n FROM "${name}"`)).n;
    }
    return counts;
  };
  const clearExpenses = () => db.runAsync("DELETE FROM expenses");

  await exportBackup();
  const exported = [...globalThis.__recurFiles.keys()].filter((uri) => uri.startsWith("file:///recur-cache/recur-backup-"));
  check("db-6.3 exportBackup wrote one file", exported.length, 1);
  const backup = JSON.parse(globalThis.__recurFiles.get(exported[0]));
  const versionInSource = Number(readFileSync(new URL("utils/backup.ts", root), "utf8").match(/const BACKUP_VERSION = (\d+);/)?.[1]);
  check("db-6.3 BACKUP_VERSION === 13", versionInSource, 13);
  check("db-6.3 backup version === BACKUP_VERSION", backup.version, versionInSource);
  check("db-6.3 backup has an expenses array", Array.isArray(backup.expenses) && backup.expenses.length === written.length, true);
  const exportedPlan = backup.expenses.find((e) => e.id === plan.id);
  check("db-6.3 exported plan carries its fields", plans(exportedPlan ?? {}), [12, 50000]);
  check(
    "db-6.3 every exported expense carries both keys",
    backup.expenses.every((e) => "installmentMonths" in e && "installmentTotal" in e),
    true
  );

  const beforeExport = await rowsNow();
  await clearExpenses();
  check("db-6.3 expenses cleared", (await getAll()).length, 0);
  const summary = await importFrom(backup);
  check("db-6.3 import reports every row as added", summary?.added.expenses, beforeExport.length);
  check("db-6.3 getAll deep-equals the pre-export rows", await rowsNow(), beforeExport);

  // 6.4 v12 compatibility (A34): no installment keys → both null, end kept.
  const v12 = structuredClone(backup);
  v12.version = 12;
  for (const expense of v12.expenses) {
    delete expense.installmentMonths;
    delete expense.installmentTotal;
  }
  await clearExpenses();
  const v12Summary = await importFrom(v12);
  check("db-6.4 v12 import adds every row", v12Summary?.added.expenses, beforeExport.length);
  check(
    "db-6.4 v12 rows restore with both fields null, end preserved",
    await rowsNow(),
    beforeExport.map((e) => ({ ...e, installmentMonths: null, installmentTotal: null }))
  );

  // 6.5 Rejections (A34): the damaged-backup message and every table unchanged.
  await clearExpenses();
  await importFrom(backup);
  const withPlanField = (key, value) => {
    const copy = structuredClone(backup);
    copy.expenses.find((e) => e.id === plan.id)[key] = value;
    return copy;
  };
  for (const [key, value] of [
    ["installmentMonths", 1],
    ["installmentMonths", 2.5],
    ["installmentMonths", "12"],
    ["installmentTotal", 0],
    ["installmentTotal", -5],
    ["installmentTotal", "x"],
  ]) {
    const rowsBefore = await rowsNow();
    const countsBefore = await tableCounts();
    check(`db-6.5 ${key} ${JSON.stringify(value)} rejects`, await rejection(withPlanField(key, value)), DAMAGED);
    check(`db-6.5 ${key} ${JSON.stringify(value)} leaves expenses unchanged`, await rowsNow(), rowsBefore);
    check(`db-6.5 ${key} ${JSON.stringify(value)} leaves every table's row count unchanged`, await tableCounts(), countsBefore);
  }
  const nullAndAbsent = structuredClone(backup);
  Object.assign(nullAndAbsent.expenses.find((e) => e.id === plan.id), { installmentMonths: null, installmentTotal: null });
  delete nullAndAbsent.expenses.find((e) => e.id === cappedPlan.id).installmentMonths;
  delete nullAndAbsent.expenses.find((e) => e.id === cappedPlan.id).installmentTotal;
  await clearExpenses();
  check("db-6.5 null and absent keys are accepted", await rejection(nullAndAbsent), "resolved");
  check(
    "db-6.5 null and absent keys restore as null",
    [plans(row(await rowsNow(), plan.id)), plans(row(await rowsNow(), cappedPlan.id))],
    [
      [null, null],
      [null, null],
    ]
  );

  // 6.6 A newer backup.
  const v14 = structuredClone(backup);
  v14.version = versionInSource + 1;
  check("db-6.6 version BACKUP_VERSION + 1 rejects as newer", await rejection(v14), NEWER);

  // 6.7 insertWithId normalizes (persistence D11).
  const stray = structuredClone(backup);
  Object.assign(stray.expenses.find((e) => e.id === oneOff.id), { startYear: 2027, startMonth: 0, endYear: 2027, endMonth: 5 });
  Object.assign(stray.expenses.find((e) => e.id === plan.id), { endYear: null, endMonth: null });
  await clearExpenses();
  await importFrom(stray);
  const normalized = await rowsNow();
  const restoredOneOff = row(normalized, oneOff.id);
  check(
    "db-6.7 one-off's stray start/end restore as null",
    [restoredOneOff.startYear, restoredOneOff.startMonth, ...ends(restoredOneOff)],
    [null, null, null, null]
  );
  check("db-6.7 plan with a null end restores with the computed end", ends(row(normalized, plan.id)), [2027, 11]);

  // 6.8 update keeps a stored plan the caller didn't mention (D14).
  // The edit form's fields (app/expense/add.tsx onSubmit) carry no plan keys; editForm mirrors that key set.
  const addSource = readFileSync(new URL("app/expense/add.tsx", root), "utf8");
  const formStart = addSource.indexOf("const fields: Omit<Expense");
  const formBlock = addSource.slice(formStart, addSource.indexOf("};", formStart));
  const formKeys = [...formBlock.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]).sort();
  const editForm = (e, extra = {}) => ({
    name: e.name,
    amount: e.amount,
    category: e.category,
    dueDay: e.dueDay,
    recurrence: e.recurrence,
    isVariable: e.isVariable,
    status: e.status,
    notes: e.notes,
    reminderDaysBefore: e.reminderDaysBefore,
    paidDate: null,
    startYear: e.startYear,
    startMonth: e.startMonth,
    endYear: null,
    endMonth: null,
    accountId: e.accountId,
    ...extra,
  });
  check("db-6.8 editForm has the edit form's keys", Object.keys(editForm(plan)).sort(), formKeys);
  check("db-6.8 the edit form sends no plan keys", formKeys.includes("installmentMonths") || formKeys.includes("installmentTotal"), false);
  // Each edit also runs the context's in-memory merge, kept per scenario for db-6.9.
  const edited = new Map();
  const editedRow = async (extra, after) => {
    const expense = newExpense(fields(extra));
    await insert(db, expense);
    let merged = expense;
    for (const change of after) {
      const editFields = editForm(merged, change);
      await update(db, expense.id, editFields);
      merged = { ...merged, ...editFields, ...planFieldsForUpdate(merged, editFields) };
    }
    const r = row(await rowsNow(), expense.id);
    edited.set(extra.name, { existing: expense, merged, stored: r });
    return [...plans(r), ...ends(r)];
  };
  const planKeys = { installmentMonths: 12, installmentTotal: 50000 };
  const cleared = [null, null, null, null];

  // Not monthly: no plan, no end, whatever plan keys the caller passed.
  check("db-6.8 → one-off with plan keys + end clears", await editedRow({ name: "D1" }, [{ recurrence: "one-off", ...planKeys, endYear: 2027, endMonth: 11 }]), cleared);
  check("db-6.8 → one-off keyless clears", await editedRow({ name: "D2" }, [{ recurrence: "one-off" }]), cleared);
  check("db-6.8 → yearly with plan keys clears", await editedRow({ name: "D3" }, [{ recurrence: "yearly", ...planKeys }]), cleared);
  check("db-6.8 → yearly keyless clears", await editedRow({ name: "D4" }, [{ recurrence: "yearly" }]), cleared);

  // Keyless on a stored plan: plan kept, stored end kept unless both end fields are passed.
  check("db-6.8 keyless edit keeps 12 / 50000 / (2027, 11)", await editedRow({ name: "D5" }, [{}]), [12, 50000, 2027, 11]);
  check("db-6.8 keyless edit keeps a capped plan's end", await editedRow({ name: "D6", endYear: 2027, endMonth: 2 }, [{}]), [12, 50000, 2027, 2]);
  check("db-6.8 keyless edit with an explicit end → end wins", await editedRow({ name: "D7" }, [{ endYear: 2027, endMonth: 4 }]), [12, 50000, 2027, 4]);
  check("db-6.8 keyless edit with endYear only → stored end kept", await editedRow({ name: "D8" }, [{ endYear: 2027 }]), [12, 50000, 2027, 11]);

  // Keyless on a row that isn't a plan stays plain.
  check("db-6.8 keyless edit of a plain bill → both null", await editedRow({ name: "D9", installmentMonths: null, installmentTotal: null }, [{}]), cleared);

  // Explicit null clears, and a later keyless edit doesn't bring the plan back.
  check("db-6.8 explicit null clears", await editedRow({ name: "D10" }, [{ installmentMonths: null, installmentTotal: null }]), cleared);
  check(
    "db-6.8 keyless edit after a clear stays cleared",
    await editedRow({ name: "D11" }, [{ installmentMonths: null, installmentTotal: null }, {}]),
    cleared
  );

  // Explicit values replace; a null end is recomputed from the start.
  check("db-6.8 explicit 6 / 30000 replaces, end recomputed", await editedRow({ name: "D12" }, [{ installmentMonths: 6, installmentTotal: 30000 }]), [6, 30000, 2027, 5]);

  // 6.9 The context's in-memory merge holds what the DB holds (D16).
  const scheduleFields = (e) => [e.startYear, e.startMonth, e.endYear, e.endMonth, e.installmentMonths, e.installmentTotal];
  for (const [name, scenario] of [
    ["D1", "→ one-off with plan keys + end"],
    ["D2", "→ one-off keyless"],
    ["D3", "→ yearly with plan keys"],
    ["D4", "→ yearly keyless"],
    ["D5", "keyless edit of a plan"],
    ["D6", "keyless edit of a capped plan"],
    ["D7", "keyless edit with an explicit end"],
    ["D8", "keyless edit with endYear only"],
    ["D9", "keyless edit of a plain bill"],
    ["D10", "explicit null"],
    ["D11", "explicit null, then keyless"],
    ["D12", "explicit replace"],
  ]) {
    const { merged, stored: dbRow } = edited.get(name);
    check(`db-6.9 ${scenario}: merged state === DB row`, scheduleFields(merged), scheduleFields(dbRow));
  }
  const keylessPlan = edited.get("D5");
  check("db-6.9 keyless-edited 50000/12 plan has no cycle in Jan 2028", hasCycleIn(keylessPlan.merged, 2028, 0), false);
  const naiveMerge = { ...keylessPlan.existing, ...editForm(keylessPlan.existing) };
  check("db-6.9 negative control: { ...existing, ...fields } alone would show Jan 2028", hasCycleIn(naiveMerge, 2028, 0), true);
  check(
    "db-6.9 pin: ExpenseContext UPDATE dispatch spreads planFieldsForUpdate(existing, fields)",
    /dispatch\(\{\s*type:\s*"UPDATE",\s*payload:\s*\{\s*\.\.\.existing,\s*\.\.\.fields,\s*\.\.\.planFieldsForUpdate\(existing,\s*fields\)\s*\}\s*\}\)/.test(readFileSync(new URL("context/ExpenseContext.tsx", root), "utf8")),
    true
  );
}

console.log(`card-installments-check: ${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.log(`failed: ${failures.join(", ")}`);
  process.exit(1);
}
