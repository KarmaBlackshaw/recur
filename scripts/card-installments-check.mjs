// Card installment plans: the month amounts and schedule, and the credit-card invariant that an unbilled month only
// ever lowers available credit (never the balance, a statement, the open bills or net worth's owed), swept over every
// lifecycle step, `today` window and ledger shape. Part 6 runs the real schema, db/expenses.ts and a real
// exportBackup → importBackup round trip against a temp SQLite file (scripts/shims/expo-sqlite.mjs).
// Spec: docs/research/components/card-installments-p1/installments-check.spec.md. Made-up data only.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
export async function readDirectoryAsync(directory) {
  const names = new Set();
  for (const path of files.keys()) {
    if (path.startsWith(directory)) {
      names.add(path.slice(directory.length).split("/")[0]);
    }
  }
  return [...names];
}
export async function deleteAsync(uri) {
  files.delete(uri);
}
`;
const systemScreensStub = `
export async function pickDocument() {
  return { canceled: false, assets: [{ uri: globalThis.__recurPickUri }] };
}
export async function shareFile() {}
export async function requestNotificationPermission() {
  return { status: "denied" };
}
`;
// utils/notifications.ts loads react-native's Platform and expo-notifications; only its pure reminder builders run here.
const reactNativeStub = `export const Platform = { OS: "android" };`;
const notificationsStub = `
export const SchedulableTriggerInputTypes = { DATE: "date" };
export async function cancelAllScheduledNotificationsAsync() {}
export async function setNotificationCategoryAsync() {}
export async function scheduleNotificationAsync() {}
`;
const stubUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
globalThis.__recurFiles = new Map();

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "expo-sqlite") {
      return nextResolve(new URL("scripts/shims/expo-sqlite.mjs", root).href, context);
    }
    if (specifier === "expo-file-system/legacy") {
      return { url: stubUrl(fileSystemStub), shortCircuit: true };
    }
    if (specifier === "@/utils/systemScreens") {
      return { url: stubUrl(systemScreensStub), shortCircuit: true };
    }
    if (specifier === "react-native") {
      return { url: stubUrl(reactNativeStub), shortCircuit: true };
    }
    if (specifier === "expo-notifications") {
      return { url: stubUrl(notificationsStub), shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    }
    return nextResolve(specifier, context);
  },
});
// The shared sqlite shim opens its databases in one temp directory, removed on exit.
const sqliteDirectory = mkdtempSync(join(tmpdir(), "recur-card-installments-"));
process.on("exit", () => {
  rmSync(sqliteDirectory, { recursive: true, force: true });
});
const { configureSqlite } = await import("./shims/expo-sqlite.mjs");
configureSqlite({ directory: sqliteDirectory });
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
const { installmentSplit } = await import("../utils/expenses/installments/installmentSplit.ts");
const { isFrozenMonth } = await import("../utils/expenses/isFrozenMonth.ts");
const { validateInstallmentEdit } = await import("../utils/expenses/installments/validateInstallmentEdit.ts");
const { installmentRevision } = await import("../utils/expenses/installments/installmentRevision.ts");
const { isPaidOffEarly } = await import("../utils/expenses/installments/isPaidOffEarly.ts");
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
const { OVERDUE_LOOKBACK_MONTHS, computeDueBills } = await import("../utils/computeDueBills.ts");
const { round } = await import("../utils/round.ts");
const { planPayoff } = await import("../utils/expenses/installments/planPayoff.ts");
const { planReopen } = await import("../utils/expenses/installments/planReopen.ts");
const { endPlanColumns } = await import("../utils/expenses/installments/endPlanColumns.ts");
const { payoffTargetCycle } = await import("../utils/expenses/installments/payoffTargetCycle.ts");
const { payoffDateBounds } = await import("../utils/expenses/installments/payoffDateBounds.ts");
const { canEndInstallmentPlan } = await import("../utils/expenses/installments/canEndInstallmentPlan.ts");
const { isPayoffCharge } = await import("../utils/expenses/installments/isPayoffCharge.ts");
const { isEmptyInstallmentCycle } = await import("../utils/expenses/installments/isEmptyInstallmentCycle.ts");
const { installmentChargeAt } = await import("../utils/expenses/installments/installmentChargeAt.ts");
const { installmentChargeDate } = await import("../utils/expenses/installments/installmentChargeDate.ts");
const { installmentCard, installmentPayAccountId } = await import("../utils/expenses/installments/installmentPayAccountId.ts");
const { linkInstallmentAmounts } = await import("../utils/expenses/installments/linkInstallmentAmounts.ts");
const { installmentPreview } = await import("../utils/expenses/installments/installmentPreview.ts");
const { payoffCreditImpact } = await import("../utils/expenses/installments/payoffCreditImpact.ts");
const { billedCycleState } = await import("../utils/expenses/installments/billedCycleState.ts");
const { BillPaymentError } = await import("../utils/expenses/BillPaymentError.ts");
const { monthMaps } = await import("../utils/expenses/monthMaps.ts");
const { getExpenseReminders, getUnpaidBillReminders } = await import("../utils/notifications.ts");
const { planReminders } = await import("../utils/reminders.ts");
const { sortBy, sumBy } = await import("../utils/collections.ts");
const { hasCycleIn } = await import("../utils/dateHelpers.ts");
const { findOverdraft } = await import("../utils/accounts/findOverdraft.ts");
const { OverdraftError } = await import("../utils/accounts/OverdraftError.ts");
const { withReversals } = await import("../utils/reversals/withReversals.ts");
const { CASH_ACCOUNT_ID } = await import("../constants/accounts.ts");
const { emptyTxnFields } = await import("../db/accountTransactions.ts");
const { newExpense, planFieldsForUpdate } = await import("../db/expenses.ts");
const { at, acct, txn, ovr, world } = await import("./card-world.mjs");
// Part 8 (the interactions of the merged branches).
const { heroNetWorth, replayPoint } = await import("./net-worth-history-worlds.mjs");
const { netWorthHistory } = await import("../utils/netWorth/netWorthHistory.ts");
const { groupCardStatements } = await import("../utils/accounts/groupCardStatements.ts");
const { statementBand } = await import("../utils/accounts/statementBand.ts");
const { dueBillFor } = await import("../utils/accounts/dueBillFor.ts");
const { openCardBillsFor } = await import("../utils/accounts/openCardBillsFor.ts");
const { isBillOverdue } = await import("../utils/accounts/isBillOverdue.ts");
const { isBillCard } = await import("../utils/accounts/isBillCard.ts");
const { isPaymentRefusal } = await import("../utils/accounts/isPaymentRefusal.ts");
const { restoreCardBillDraft } = await import("../utils/accounts/restoreCardBillDraft.ts");
const { netInterest } = await import("../utils/accounts/netInterest.ts");
const { canRestorePayConfirm } = await import("../utils/expenses/canRestorePayConfirm.ts");
const { resolvePayPaymentId } = await import("../utils/expenses/resolvePayPaymentId.ts");
const { parkedDraftStep } = await import("../utils/navigation/parkedDraftStep.ts");
const { summarizePeriodActivity } = await import("../utils/activity/summarizePeriodActivity.ts");
const { categoryRows } = await import("../utils/activity/categoryLine.ts");
const { bucketFlows } = await import("../utils/stats/bucketFlows.ts");
const { buildSpreadsheetRows } = await import("../utils/spreadsheetExport/buildSpreadsheetRows.ts");
const { isInPeriod, effectivePaidDate } = await import("../utils/dateHelpers.ts");
const { groupBy, keyBy, orderBy } = await import("../utils/collections.ts");
const { parseMonthKey } = await import("../utils/monthKey.ts");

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

// ---------- Part 1b (A73): split, validate, revision ----------
// A frozen month (paid, or holding a live payment) keeps its stored amount; the months still to bill share what the
// frozen ones left of the total, the first of them absorbing the centavos (A15–A19, D1, D3, R5, R6).
{
  // The plan's cycle `index` as a calendar month, for a plan starting Jan 2027.
  const ym = (index) => [2027 + Math.floor(index / 12), index % 12];
  // Months marked paid at the given stored amounts, keyed by cycle index.
  const paidLedger = (id, storedByIndex, extra = {}) => {
    const monthStatuses = {};
    const monthAmounts = {};
    for (const [index, amount] of Object.entries(storedByIndex)) {
      const key = k(id, ...ym(Number(index)));
      monthStatuses[key] = "paid";
      monthAmounts[key] = amount;
    }
    return { ...emptyLedger, monthStatuses, monthAmounts, ...extra };
  };
  const planOf = (id, total, months) => ({
    ...P,
    id,
    installmentTotal: total,
    installmentMonths: months,
    ...installmentEndMonth(2027, 0, months),
  });
  const amountsOf = (cycles) => cycles.map(({ amount }) => amount);
  const frozenOf = (cycles) => cycles.filter(({ isFrozen }) => isFrozen);
  const unfrozenOf = (cycles) => cycles.filter(({ isFrozen }) => !isFrozen);

  // ₱50,000 / 12 with the first four months paid at the baseline split: Σ frozen 16,666.72.
  const fourPaid = paidLedger("p", { 0: SPLIT[0], 1: SPLIT[1], 2: SPLIT[2], 3: SPLIT[3] });
  {
    const split = installmentSplit(P, fourPaid);
    check("p2-split 50000/12, 4 paid: frozen flags", split.map(({ isFrozen }) => isFrozen), [...Array(4).fill(true), ...Array(8).fill(false)]);
    check("p2-split 50000/12, 4 paid: frozen keep their stored amounts", amountsOf(frozenOf(split)), SPLIT.slice(0, 4));
    check("p2-split 50000/12, 4 paid: Σ frozen 16666.72 (centavos)", centsOf(amountsOf(frozenOf(split))), toCents(16666.72));
    check("p2-split 50000/12, 4 paid: 8 × 4166.66 unbilled", amountsOf(unfrozenOf(split)), Array(8).fill(4166.66));
    check("p2-split 50000/12, 4 paid: Σ unbilled === total − charged (centavos)", centsOf(amountsOf(unfrozenOf(split))), toCents(50000) - toCents(16666.72));
    check("p2-split 50000/12, 4 paid: Σ every cycle === total (centavos)", centsOf(amountsOf(split)), toCents(50000));
  }
  {
    const split = installmentSplit({ ...P, installmentTotal: 48000 }, fourPaid);
    check("p2-split edited to 48000: frozen months never rewritten", amountsOf(frozenOf(split)), SPLIT.slice(0, 4));
    check("p2-split edited to 48000: 8 × 3916.66 unbilled", amountsOf(unfrozenOf(split)), Array(8).fill(3916.66));
    check("p2-split edited to 48000: Σ every cycle === 48000 (centavos)", centsOf(amountsOf(split)), toCents(48000));
  }
  check("p2-split 10000/3, none frozen", amountsOf(installmentSplit(planOf("t", 10000, 3), emptyLedger)), [3333.34, 3333.33, 3333.33]);
  // 6,666.67 left over 3 unbilled months: the first UNFROZEN month absorbs the centavo, even ahead of a frozen one.
  check(
    "p2-split 10000/4, month 1 paid 3333.33: first unbilled absorbs the centavo",
    amountsOf(installmentSplit(planOf("q", 10000, 4), paidLedger("q", { 1: 3333.33 }))),
    [2222.23, 3333.33, 2222.22, 2222.22]
  );
  check(
    "p2-split 10000/4, month 0 paid 3333.33: first unbilled absorbs the centavo",
    amountsOf(installmentSplit(planOf("q", 10000, 4), paidLedger("q", { 0: 3333.33 }))),
    [3333.33, 2222.23, 2222.22, 2222.22]
  );

  // Σ frozen + Σ unbilled === max(total, Σ frozen), and the installmentProgress view (billed + remaining) agrees.
  // Frozen months are stored at the baseline share, or at 1.5× it (an overpaid prefix that can pass the total).
  {
    const broken = [];
    const brokenProgress = [];
    const brokenShape = [];
    for (const total of [12000, 50000, 100.07, 9999.99]) {
      for (const months of [2, 3, 7, 12, 60]) {
        const plan = planOf("w", total, months);
        const baseline = installmentAmounts(total, months);
        for (const paidCount of [0, 1, months - 1]) {
          for (const [shape, factor] of [["baseline", 1], ["1.5×", 1.5]]) {
            const stored = Object.fromEntries(baseline.slice(0, paidCount).map((amount, i) => [i, round(amount * factor, 2)]));
            const ledger = paidLedger("w", stored);
            const split = installmentSplit(plan, ledger);
            const frozenCents = centsOf(amountsOf(frozenOf(split)));
            const unbilled = amountsOf(unfrozenOf(split));
            const label = `${total}/${months} paid ${paidCount} ${shape}`;
            if (split.length !== months || frozenCents + centsOf(unbilled) !== Math.max(toCents(total), frozenCents)) {
              broken.push(label);
            }
            const [first, ...rest] = unbilled;
            if (unbilled.length > 0 && (rest.some((amount) => amount !== rest[0] || amount > first) || toCents(first) - toCents(rest[0] ?? first) >= unbilled.length)) {
              brokenShape.push(label);
            }
            const { billedAmount, remainingAmount } = installmentProgress(plan, ledger);
            if (toCents(billedAmount) + toCents(remainingAmount) !== Math.max(toCents(total), frozenCents)) {
              brokenProgress.push(label);
            }
          }
        }
      }
    }
    check("p2-split sweep: Σ frozen + Σ unbilled === max(total, Σ frozen) (120 worlds, centavos)", broken, []);
    check("p2-split sweep: unbilled shares equal, first absorbs < count centavos", brokenShape, []);
    check("p2-split sweep: progress billed + remaining === max(total, Σ frozen)", brokenProgress, []);
  }

  // A part-paid month (a live payment, status unpaid) is frozen at its stored amount; split and display agree.
  {
    const partRow = txn("p2-part", "C", "payment", 1000, at(2027, 0, 10, 12), { expenseId: "p", cycleYear: 2027, cycleMonth: 0 });
    const partPaid = { ...emptyLedger, monthAmounts: { [k("p", 2027, 0)]: 4200 }, getPayments: paymentLookup([partRow]) };
    const split = installmentSplit(P, partPaid);
    check("p2-split part-paid Jan is frozen", [isFrozenMonth("p", 2027, 0, partPaid), split[0].isFrozen], [true, true]);
    check("p2-split part-paid Jan: split and displayAmountOf agree on 4200", [split[0].amount, displayAmountOf(P, 2027, 0, partPaid)], [4200, 4200]);
    check("p2-split part-paid Jan: the 11 others share 45800", amountsOf(split.slice(1)), [4163.7, ...Array(10).fill(4163.63)]);
    check("p2-split a stored amount alone (no payment, unpaid) is not frozen", isFrozenMonth("p", 2027, 0, { ...emptyLedger, monthAmounts: { [k("p", 2027, 0)]: 4200 } }), false);
  }

  // installmentMonthAmount reads the ledger: a frozen month's stored amount, the recalculated share otherwise.
  {
    const janAt4100 = paidLedger("p", { 0: 4100 });
    check("p2-split monthAmount frozen Jan → stored 4100", installmentMonthAmount(P, 2027, 0, janAt4100), 4100);
    check("p2-split monthAmount Feb → first of 45900 / 11", installmentMonthAmount(P, 2027, 1, janAt4100), 4172.8);
    check("p2-split monthAmount Dec → 45900 / 11 share", installmentMonthAmount(P, 2027, 11, janAt4100), 4172.72);
    check("p2-split monthAmount outside the plan → null", installmentMonthAmount(P, 2028, 0, janAt4100), null);
  }

  // validateInstallmentEdit (A15, R5): the ₱0.01-a-month floor, the 0-left equality, the months bounds.
  {
    const edit = (total, months, plan = P, ledger = fourPaid) => validateInstallmentEdit(plan, ledger, { total, months });
    const errors = ({ totalError, monthsError }) => [totalError ?? null, monthsError ?? null];
    const { totalError, monthsError, ...counts } = edit(50000, 12);
    check("p2-validate 50000/12, 4 paid: counts", counts, {
      alreadyCharged: 16666.72,
      frozenCount: 4,
      lastChargedIndex: 3,
      remainingCount: 8,
      remainingTotal: 33333.28,
    });
    check("p2-validate 50000/12, 4 paid: no errors", [totalError ?? null, monthsError ?? null], [null, null]);
    check("p2-validate edited to 48000 accepts", errors(edit(48000, 12)), [null, null]);
    check("p2-validate total = charged + 0.01 × 8 accepts (the bound)", errors(edit(16666.8, 12)), [null, null]);
    check("p2-validate one cent under the bound rejects", errors(edit(16666.79, 12)), ["At least ₱16,666.80: ₱0.01 a month", null]);
    check("p2-validate total = charged with months left rejects", errors(edit(16666.72, 12)), ["At least ₱16,666.80: ₱0.01 a month", null]);
    check("p2-validate total below charged rejects", errors(edit(10000, 12)), ["At least ₱16,666.80: ₱0.01 a month", null]);
    check("p2-validate new plan on the bound (12 × 0.01) accepts", errors(edit(0.12, 12, null, emptyLedger)), [null, null]);
    check("p2-validate new plan one cent under rejects", errors(edit(0.11, 12, null, emptyLedger)), ["At least ₱0.12: ₱0.01 a month", null]);
    check("p2-validate new plan counts", (({ alreadyCharged, frozenCount, lastChargedIndex, remainingCount }) => [alreadyCharged, frozenCount, lastChargedIndex, remainingCount])(edit(50000, 12, null, emptyLedger)), [0, 0, -1, 12]);
    check("p2-validate 0 left, total = charged accepts", errors(edit(16666.72, 4)), [null, null]);
    check("p2-validate 0 left, one cent over rejects", errors(edit(16666.73, 4)), ["Must equal ₱16,666.72 already billed", null]);
    check("p2-validate 0 left, one cent under rejects", errors(edit(16666.71, 4)), ["Must equal ₱16,666.72 already billed", null]);
    check("p2-validate months = lastChargedIndex + 1 accepts", edit(16666.72, 4).monthsError ?? null, null);
    check("p2-validate months < lastChargedIndex + 1 rejects", errors(edit(50000, 3)), [null, "At least 4 months: 4 are already billed"]);
    check("p2-validate months 1 rejects", errors(edit(0.12, 1, null, emptyLedger)), [null, "Between 2 and 60 months"]);
    check("p2-validate months 61 rejects", errors(edit(50000, 61, null, emptyLedger)), [null, "Between 2 and 60 months"]);
    check("p2-validate months 60 accepts", errors(edit(50000, 60)), [null, null]);
    check("p2-validate months 2 accepts (new plan)", errors(edit(0.02, 2, null, emptyLedger)), [null, null]);
    // A gap: months 0 and 3 paid, 1 and 2 skipped. The skipped months still count as remaining.
    const gap = paidLedger("p", { 0: SPLIT[0], 3: SPLIT[3] });
    check("p2-validate gap: 4 months accepts, 2 remaining", [...errors(edit(50000, 4, P, gap)), edit(50000, 4, P, gap).remainingCount], [null, null, 2]);
    check("p2-validate gap: 3 months rejects", errors(edit(50000, 3, P, gap)), [null, "At least 4 months: 2 are already billed"]);
  }

  // installmentRevision (A19, R6): the five plan columns a save writes.
  {
    const revise = (existing, ledger, total, months) => installmentRevision(existing, ledger, { total, months, startYear: 2027, startMonth: 0 });
    check("p2-rev 50000/12, 4 paid: amount 4166.66, end unchanged", revise(P, fourPaid, 50000, 12), {
      endYear: 2027,
      endMonth: 11,
      installmentMonths: 12,
      installmentTotal: 50000,
      amount: 4166.66,
    });
    check("p2-rev edited to 48000 → amount 3916.66", revise(P, fourPaid, 48000, 12), {
      endYear: 2027,
      endMonth: 11,
      installmentMonths: 12,
      installmentTotal: 48000,
      amount: 3916.66,
    });
    // 33,333.33 over 8: shares 4166.71, 4166.66 × 7, so `amount` is the LAST share, not the centavo-absorbing first.
    check("p2-rev 50000.05/12 → amount is the last share", revise(P, fourPaid, 50000.05, 12).amount, 4166.66);
    // 33,333.28 over 14: 2381.06, then 2380.94 × 13.
    check("p2-rev 50000/18 → end and months follow", revise(P, fourPaid, 50000, 18), {
      endYear: 2028,
      endMonth: 5,
      installmentMonths: 18,
      installmentTotal: 50000,
      amount: 2380.94,
    });
    check("p2-rev new plan (null) 50000/12", revise(null, emptyLedger, 50000, 12), {
      endYear: 2027,
      endMonth: 11,
      installmentMonths: 12,
      installmentTotal: 50000,
      amount: 4166.66,
    });
    // R6: every month frozen, so the remaining count is 0. The last frozen cycle's stored amount, never undefined.
    const allPaid = paidLedger("p", Object.fromEntries([...SPLIT.slice(0, 11), 4000].map((amount, i) => [i, amount])));
    const finished = revise(P, allPaid, 49833.34, 12);
    check("p2-rev 0 remaining: last frozen amount, total = Σ frozen", finished, {
      endYear: 2027,
      endMonth: 11,
      installmentMonths: 12,
      installmentTotal: 49833.34,
      amount: 4000,
    });
    check("p2-rev 0 remaining: amount is never undefined", finished.amount !== undefined, true);
    check("p2-rev 4 of 4 frozen: months 4 → last frozen amount", revise(P, fourPaid, 16666.72, 4), {
      endYear: 2027,
      endMonth: 3,
      installmentMonths: 4,
      installmentTotal: 16666.72,
      amount: 4166.66,
    });
    check("p2-rev all five keys present", Object.keys(revise(null, emptyLedger, 50000, 12)).sort(), ["amount", "endMonth", "endYear", "installmentMonths", "installmentTotal"]);
  }

  // installmentProgress.unbilledCount: unfrozen cycles with left > 0. The Total/Months lock reads `=== 0`; the
  // context-side skip (no revision, plan keys ignored) is pinned by check-payoff's context-merge row.
  {
    const unbilled = (plan, ledger) => installmentProgress(plan, ledger).unbilledCount;
    // Paid off early: end capped at Apr 2027 and Apr paid with the payoff (50000 − 12500.06 = 37499.94).
    const paidOff = { ...P, endYear: 2027, endMonth: 3 };
    const paidOffLedger = paidLedger("p", { 0: SPLIT[0], 1: SPLIT[1], 2: SPLIT[2], 3: 37499.94 });
    // Ended after month 4: months = 4, total = Σ frozen, end at the scheduled end of those 4 months.
    const ended = { ...P, installmentMonths: 4, installmentTotal: 16666.72, endYear: 2027, endMonth: 3 };
    const finishedLedger = paidLedger("p", Object.fromEntries(SPLIT.map((amount, i) => [i, amount])));
    check("p2-lock paid-off-early plan: isPaidOffEarly", isPaidOffEarly(paidOff, paidOffLedger.monthStatuses), true);
    check("p2-lock paid-off-early plan: unbilledCount 0", unbilled(paidOff, paidOffLedger), 0);
    check("p2-lock ended plan: not paid off early", isPaidOffEarly(ended, fourPaid.monthStatuses), false);
    check("p2-lock ended plan: unbilledCount 0", unbilled(ended, fourPaid), 0);
    check("p2-lock finished plan: not paid off early", isPaidOffEarly(P, finishedLedger.monthStatuses), false);
    check("p2-lock finished plan: unbilledCount 0", unbilled(P, finishedLedger), 0);
    const threePaid = paidLedger("p", { 0: SPLIT[0], 1: SPLIT[1], 2: SPLIT[2] });
    check("p2-lock capped end not yet paid: not paid off early", isPaidOffEarly(paidOff, threePaid.monthStatuses), false);
    check("p2-lock plain bill: not paid off early", isPaidOffEarly(GYM, {}), false);
    check("p2-unbilled 4 of 12 paid → 8", unbilled(P, fourPaid), 8);
    // A part-paid month still has a balance, so it counts.
    const partRow = txn("p2-part-may", "C", "payment", 1000, at(2027, 4, 10, 12), { expenseId: "p", cycleYear: 2027, cycleMonth: 4 });
    const partMay = { ...fourPaid, monthAmounts: { ...fourPaid.monthAmounts, [k("p", 2027, 4)]: 4166.66 }, getPayments: paymentLookup([partRow]) };
    check("p2-unbilled 4 paid + May part-paid → 8", unbilled(P, partMay), 8);
    // ₱1,000 / 4: Jan skipped, Feb paid the whole ₱1,000 → [0, 1000, 0, 0]; the ₱0 cycles are not unbilled.
    const small = planOf("g", 1000, 4);
    const gapZero = paidLedger("g", { 1: 1000 });
    check("p2-unbilled ₱0 gap cycles: split [0, 1000, 0, 0]", amountsOf(installmentSplit(small, gapZero)), [0, 1000, 0, 0]);
    check("p2-unbilled ₱0 gap cycles do not count", unbilled(small, gapZero), 0);
  }
}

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

// installmentMonthAmount takes the month ledger since A15 (split-core); an empty ledger keeps the baseline split.
check("A38 monthAmount Jan 2027", installmentMonthAmount(P, 2027, 0, emptyLedger), 4166.74);
check("A38 monthAmount Feb 2027", installmentMonthAmount(P, 2027, 1, emptyLedger), 4166.66);
check("A38 monthAmount before start", installmentMonthAmount(P, 2026, 11, emptyLedger), null);
check("A38 monthAmount after end", installmentMonthAmount(P, 2028, 0, emptyLedger), null);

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
  // A plain fixed bill part-paid (unpaid, one payment row) reads its stored amount; unpaid with no row reads the bill's.
  const gymLedger = (rows) => ({
    monthStatuses: { [k("gym", 2027, 1)]: "unpaid" },
    monthAmounts: { [k("gym", 2027, 1)]: 1800 },
    getPayments: paymentLookup(rows),
  });
  const gymPart = [txn("gym-part", "C", "payment", 500, at(2027, 1, 10, 12), { expenseId: "gym", cycleYear: 2027, cycleMonth: 1 })];
  check("A39 displayAmountOf part-paid fixed bill at its stored amount", displayAmountOf(GYM, 2027, 1, gymLedger(gymPart)), 1800);
  check("A39 displayAmountOf unpaid fixed bill with no payment follows the bill", displayAmountOf(GYM, 2027, 1, gymLedger([])), 1500);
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
    // A plain bill has no cycles, so nothing is left to bill (unbilledCount added with the A15 split, P6).
    unbilledCount: 0,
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

// Independent hold oracle (A76), written from the rule rather than the planners: the cycles inside the end that are
// neither paid nor hold a live payment share what the frozen ones left of the total; a part-paid cycle holds what is
// left of its stored amount; a paid cycle holds nothing; a bill that isn't a plan holds nothing.
const expectedHold = (shape, state) => {
  const plan = expenseOf(state, "p");
  const months = plan?.installmentMonths;
  if (!plan || plan.recurrence !== "monthly" || !Number.isInteger(months) || months < 2 || !(plan.installmentTotal > 0)) {
    return 0;
  }
  const totalCents = toCents(plan.installmentTotal);
  const shareCents = Math.floor(totalCents / months);
  const baselineCents = (index) => (index === 0 ? totalCents - shareCents * (months - 1) : shareCents);
  const live = inEffectTransactions([...shape.rows, ...state.rows]).filter((r) => r.kind === "payment" && r.expenseId === "p");
  const endIndex = plan.endYear * 12 + plan.endMonth;
  let frozenCents = 0;
  let partLeftCents = 0;
  let hasOpenCycle = false;
  for (let index = 0; index < months; index++) {
    const cycle = plan.startYear * 12 + plan.startMonth + index;
    if (cycle > endIndex) {
      break;
    }
    const [year, month] = [Math.floor(cycle / 12), cycle % 12];
    const key = k("p", year, month);
    const paidCents = centsOf(live.filter((r) => r.cycleYear === year && r.cycleMonth === month).map((r) => Math.abs(r.amount)));
    const isPaid = state.monthStatuses[key] === "paid";
    const hasPayments = live.some((r) => r.cycleYear === year && r.cycleMonth === month);
    if (!isPaid && !hasPayments) {
      hasOpenCycle = true;
      continue;
    }
    const storedCents = state.monthAmounts[key] != null ? toCents(state.monthAmounts[key]) : baselineCents(index);
    frozenCents += storedCents;
    if (!isPaid) {
      partLeftCents += Math.max(0, storedCents - paidCents);
    }
  }
  return ((hasOpenCycle ? Math.max(0, totalCents - frozenCents) : 0) + partLeftCents) / 100;
};
// I1b / I1 read T as the scheduled total, so they hold only for a plan whose end is its scheduled last cycle (or a
// deleted one); a capped plan or a bill that stopped being a plan is covered by the oracle (I6) alone.
const hasScheduledEnd = (state) => {
  const plan = expenseOf(state, "p");
  if (!plan) {
    return true;
  }
  if (!isInstallment(plan)) {
    return false;
  }
  return plan.endYear * 12 + plan.endMonth === plan.startYear * 12 + plan.startMonth + plan.installmentMonths - 1;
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
  if (hasScheduledEnd(state)) {
    check(`I1b ${label} hold = T − Σplan`, hold, round(total - sigma, 2));
    check(`I1 ${label} balance + hold = base + T`, toCents(balance) + toCents(hold), toCents(base.balance("C")) + toCents(total));
  }
  const oracle = expectedHold(shape, state);
  check(`I6 ${label} hold = oracle`, toCents(hold), toCents(oracle));
  check(
    `I6 ${label} balance + hold = base + Σplan + oracle`,
    toCents(balance) + toCents(hold),
    toCents(base.balance("C")) + toCents(sigma) + toCents(oracle)
  );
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

// ---------- Part 7 harness: the context's plan writes, run as shipped over an in-memory store ----------
// payOffInstallment, unpayMonth / revertPayment → reopenPlan, both undos, endInstallmentPlan, addExpense and
// updateExpense are read from context/ExpenseContext.tsx (and prepareLedger / paymentRows from AccountContext.tsx),
// stripped of their types and run against a store, so these rows fail when the context code changes. `writes` is where
// rows land: here they only get ids; Part 6 passes the real db/expenseWrites.

// One statement of a source file, from `head` to its closing `;` (a top-level function to its closing brace), scanned
// past strings, template literals and comments.
const statementAt = (source, head) => {
  const start = source.indexOf(head);
  if (start < 0) {
    throw new Error(`Not found: ${head}`);
  }
  if (head.startsWith("function ")) {
    return source.slice(start, source.indexOf("\n}\n", start) + 2);
  }
  const closers = [];
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (closers.at(-1) === "`") {
      if (ch === "\\") {
        i++;
      } else if (ch === "`") {
        closers.pop();
      } else if (ch === "$" && source[i + 1] === "{") {
        closers.push("}");
        i++;
      }
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      i = source.indexOf("\n", i);
    } else if (ch === "/" && source[i + 1] === "*") {
      i = source.indexOf("*/", i) + 1;
    } else if (ch === '"' || ch === "'") {
      for (i++; source[i] !== ch; i++) {
        if (source[i] === "\\") {
          i++;
        }
      }
    } else if (ch === "`") {
      closers.push("`");
    } else if (ch === "(" || ch === "[" || ch === "{") {
      closers.push({ "(": ")", "[": "]", "{": "}" }[ch]);
    } else if (ch === ")" || ch === "]" || ch === "}") {
      closers.pop();
    } else if (ch === ";" && closers.length === 0) {
      return source.slice(start, i + 1);
    }
  }
  throw new Error(`Unterminated: ${head}`);
};
// The statements, types stripped, evaluated inside `with (scope)`: every free name (state, dispatch, accounts, the
// imports) resolves on the scope object at call time, so getters there give the blocks a live store.
const compileBlocks = (source, heads) => {
  const names = heads.map((head) => head.match(/^(?:const|function) (\w+)/)[1]);
  const code = heads.map((head) => stripTypeScriptTypes(statementAt(source, head))).join("\n");
  return new Function("scope", `with (scope) {\n${code}\nreturn { ${names.join(", ")} };\n}`);
};
const scopeOf = (values) => Object.defineProperties(Object.create(null), Object.getOwnPropertyDescriptors(values));
const expenseSource = readFileSync(new URL("context/ExpenseContext.tsx", root), "utf8");
const accountBlocks = compileBlocks(readFileSync(new URL("context/AccountContext.tsx", root), "utf8"), [
  "function reducer(",
  "function isPaymentFor(",
  "const overdraftError =",
  "const paymentRows =",
  "const prepareLedger =",
  "const applyLedger =",
]);
const expenseBlocks = compileBlocks(expenseSource, [
  "function reducer(",
  "const PLAN_CHANGED =",
  "function canonicalPlanColumns(",
  "function planColumnsOf(",
  "function isSamePlan(",
  "function paymentNote(",
  "function paymentInputOf(",
  "const oneOffPayment =",
  "const revisedFields =",
  "const addExpense =",
  "const isPlanLocked =",
  "const updateExpense =",
  "const commitPlan =",
  "const commitMonth =",
  "const undoPlanWrite =",
  "const monthStateOf =",
  "const planCard =",
  "const recurringExpense =",
  "const paymentMonth =",
  "const isPayoffMonth =",
  "const reopenPlan =",
  "const revertPayment =",
  "const unpayMonth =",
  "const payOffInstallment =",
  "const endInstallmentPlan =",
]);

// writeLedgerChange's return value: the payment rows, then the reversal rows, each with a new id.
let storeRowSeq = 0;
const insertedOf = async (change = {}) =>
  [...(change.payments?.rows ?? []), ...(change.reversals ?? [])].map((r) => ({ ...r, id: `row-${++storeRowSeq}` }));
const memoryWrites = {
  setPlanState: (plan, month, change) => insertedOf(change),
  setMonthState: (month, change) => insertedOf(change),
  insertExpense: (expense, { ledger } = {}) => insertedOf(ledger),
  editExpense: (id, fields, { ledger } = {}) => insertedOf(ledger),
};

// A store holding `state` (the Part 4 shape) plus `baseRows`, with the clock at `now` (`store.now` moves it).
const contextOf = ({ state, baseRows = [], accounts = ACCOUNTS, now, writes = memoryWrites }) => {
  const store = {
    now,
    expense: {
      expenses: state.expenses,
      monthStatuses: state.monthStatuses,
      monthAmounts: state.monthAmounts,
      monthPaidAts: state.monthPaidAts,
      loading: false,
      userName: null,
    },
    account: { accounts, ledger: [...baseRows, ...state.rows], billOverrides: [], isLoading: false },
  };
  const Clock = class extends Date {
    constructor(...args) {
      if (args.length === 0) {
        super(store.now.getTime());
      } else {
        super(...args);
      }
    }
  };
  const live = () => inEffectTransactions(store.account.ledger);
  const account = accountBlocks(
    scopeOf({
      useMemoizedFn: (fn) => fn,
      get state() {
        return store.account;
      },
      get transactions() {
        return live();
      },
      dispatch: (action) => {
        store.account = account.reducer(store.account, action);
      },
      getAccountById: async () => undefined,
      findOverdraft,
      OverdraftError,
      emptyTxnFields,
      round,
      buildReversal,
      withReversals,
      Date: Clock,
    })
  );
  const accountsApi = {
    get accounts() {
      return store.account.accounts;
    },
    get activeAccounts() {
      return store.account.accounts.filter((a) => !a.archivedAt);
    },
    get transactions() {
      return live();
    },
    getPayments: (expenseId, cycleYear, cycleMonth) => paymentLookup(live())(expenseId, cycleYear, cycleMonth),
    getCardBills: (year, month) => world({ accounts: store.account.accounts, rows: live(), now: store.now }).getCardBills(year, month),
    prepareLedger: account.prepareLedger,
    applyLedger: account.applyLedger,
  };
  const ledger = () => ({
    monthStatuses: store.expense.monthStatuses,
    monthAmounts: store.expense.monthAmounts,
    monthPaidAts: store.expense.monthPaidAts,
    getPayments: accountsApi.getPayments,
  });
  // The ordinary (non-reopen) unpay / revert path, recorded instead of run: the routing rows only need which way it went.
  const ordinary = [];
  const dispatch = (action) => {
    store.expense = expense.reducer(store.expense, action);
  };
  const expense = expenseBlocks(
    scopeOf({
      useMemoizedFn: (fn) => fn,
      get state() {
        return store.expense;
      },
      get installmentLedger() {
        return ledger();
      },
      dispatch,
      accounts: accountsApi,
      ...writes,
      reverseMonthPayments: async ({ year, month }) => {
        ordinary.push({ year, month });
        return async () => {};
      },
      BillPaymentError,
      planFieldsForUpdate,
      installmentRevision,
      isInstallment,
      isPaidOffEarly,
      installmentProgress,
      newExpense,
      planReopen,
      planPayoff,
      payoffDateBounds,
      endPlanColumns,
      canEndInstallmentPlan,
      installmentCard,
      monthKey,
      sortBy,
      sumBy,
      round,
      dayjs,
      Date: Clock,
    })
  );
  const baseIds = new Set(baseRows.map((r) => r.id));
  return {
    ...expense,
    store,
    ordinary,
    accounts: accountsApi,
    dispatch,
    ledger,
    expenseOf: (id) => store.expense.expenses.find((e) => e.id === id),
    sim: () => ({
      expenses: store.expense.expenses,
      monthStatuses: store.expense.monthStatuses,
      monthAmounts: store.expense.monthAmounts,
      monthPaidAts: store.expense.monthPaidAts,
      rows: store.account.ledger.filter((r) => !baseIds.has(r.id)),
    }),
  };
};

// ---------- Part 7 fixtures: the plan after 4 paid months, paid off, reopened, undone and ended ----------
const PLAN_CHANGED = "This plan changed. Check it and try again.";
const WRITE_AT = noon(2027, 4, 20);
const PAID_AT = at(2027, 4, 20, 9).toISOString();
const END_OF_WRITE_DAY = new Date(2027, 4, 20, 23, 59, 59, 999).toISOString();
const errorOf = (fn) => {
  try {
    fn();
    return "returned";
  } catch (error) {
    return error instanceof BillPaymentError ? error.message : `not a BillPaymentError: ${error.message}`;
  }
};
const rejectionOf = async (fn) => {
  try {
    await fn();
    return "resolved";
  } catch (error) {
    return error instanceof BillPaymentError ? error.message : `not a BillPaymentError: ${error.message}`;
  }
};
const columnsOf = (e) => [e.endYear, e.endMonth, e.installmentMonths, e.installmentTotal, e.amount];
const monthOf = (state, year, month) => {
  const key = k("p", year, month);
  return [state.monthStatuses[key] ?? "unpaid", state.monthAmounts[key] ?? null, state.monthPaidAts[key] ?? null];
};
const liveIds = (state) => inEffectTransactions(state.rows).map((r) => r.id).sort();
const planOfState = (state) => expenseOf(state, "p");
const ledgerOfState = (state) => ledgerOf(state);

const Q4 = [0, 1, 2, 3].reduce((state, month) => payMonth(state, "p", 2027, month, iso(2027, month, 25)), s0);
const SKIPPED_FEB = payMonth(s1, "p", 2027, 2, iso(2027, 2, 25));
const SKIPPED_MAR = payMonth(payMonth(s1, "p", 2027, 1, iso(2027, 1, 25)), "p", 2027, 3, iso(2027, 3, 25));
const LATER_PART = payPart(payMonth(s1, "p", 2027, 1, iso(2027, 1, 25)), "p", 2027, 3, 1000, iso(2027, 3, 10));
const PART_ONLY = payPart(s0, "p", 2027, 0, 1000, iso(2027, 0, 10));

const paidOff = async (amount) => {
  const h = contextOf({ state: Q4, now: WRITE_AT });
  const undo = await h.payOffInstallment("p", { amount, paidAt: PAID_AT });
  return { h, undo, state: h.sim() };
};
const PAYOFFS = [
  ["exact", await paidOff(33333.28), 33333.28],
  ["fee +500", await paidOff(33833.28), 33833.28],
  ["rebate −500", await paidOff(32833.28), 32833.28],
];
const PO = PAYOFFS[0][1].state;
const PAYOFF_ROW = planRows(PO).at(-1);

const reopenRun = contextOf({ state: Q4, now: WRITE_AT });
await reopenRun.payOffInstallment("p", { amount: 33333.28, paidAt: PAID_AT });
const REOPEN_PAID_OFF = reopenRun.sim();
reopenRun.store.now = at(2027, 4, 20, 13);
const undoReopen = await reopenRun.unpayMonth("p", 2027, 4);
const REOPENED = reopenRun.sim();
await undoReopen();
const REOPEN_UNDONE = reopenRun.sim();

const payoffUndoRun = contextOf({ state: Q4, now: WRITE_AT });
await (await payoffUndoRun.payOffInstallment("p", { amount: 33333.28, paidAt: PAID_AT }))();
const PAYOFF_UNDONE = payoffUndoRun.sim();

const endedFrom = async (state) => {
  const h = contextOf({ state, now: WRITE_AT });
  const returned = await h.endInstallmentPlan("p");
  return { returned, state: h.sim() };
};
const END4 = await endedFrom(Q4);
const END_SKIPPED = await endedFrom(SKIPPED_MAR);
const END1 = await endedFrom(s1);

// ---------- Part 7 (A74 group 1, R1, R4): early payoff ----------
{
  const target = (state) => payoffTargetCycle(installmentSchedule(planOfState(state), ledgerOf(state)), ledgerOf(state), "p");
  const view = (t) => {
    if (t === null) {
      return null;
    }
    return [t.kind, t.cycle.year, t.cycle.month, t.kind === "ready" ? t.left : t.reason];
  };
  check("p2-pay target after 4 of 12 paid → ready on May, left 33333.28", view(target(Q4)), ["ready", 2027, 4, 33333.28]);
  check("p2-pay target with none paid → ready on Jan, left 50000", view(target(s0)), ["ready", 2027, 0, 50000]);
  check("p2-pay target with Feb part-paid → blocked partPaid on Feb", view(target(s2)), ["blocked", 2027, 1, "partPaid"]);
  check("p2-pay target with Feb skipped before a paid Mar → blocked skipped on Feb", view(target(SKIPPED_FEB)), ["blocked", 2027, 1, "skipped"]);
  check("p2-pay target with Feb skipped before a part-paid Apr → blocked skipped on Mar", view(target(LATER_PART)), ["blocked", 2027, 2, "skipped"]);
  check("p2-pay target with every month paid → null", target(s5), null);
  check("p2-pay target of a paid-off plan → null", target(PO), null);
  for (const [name, state] of [
    ["4 paid", Q4],
    ["none paid", s0],
    ["1 paid", s1],
  ]) {
    check(
      `p2-pay ${name}: target.left === progress.remainingAmount (the default Amount)`,
      target(state).left,
      installmentProgress(planOfState(state), ledgerOf(state)).remainingAmount
    );
  }
  check(
    "p2-pay pin: the payoff sheet's Amount defaults to target.left",
    /reset\(\{\s*amount:\s*target\?\.kind === "ready" \? target\.left\.toFixed\(2\)/.test(
      readFileSync(new URL("components/expenses/PayOffInstallmentSheet.tsx", root), "utf8")
    ),
    true
  );

  // planPayoff's write and guards.
  const bounds = { min: new Date(2027, 3, 25), max: new Date(END_OF_WRITE_DAY) };
  const payoff =
    (state, extra = {}) =>
    () =>
      planPayoff({ expense: planOfState(state), ledger: ledgerOf(state), activeAccounts: ACCOUNTS, amount: 33333.28, paidAt: PAID_AT, bounds, ...extra });
  check("p2-pay planPayoff write: end capped at the payoff cycle, months kept, one +amount card input", payoff(Q4)(), {
    expenseId: "p",
    columns: { endYear: 2027, endMonth: 4, installmentMonths: 12, installmentTotal: 50000, amount: 4166.66 },
    month: { expenseId: "p", year: 2027, month: 4, status: "paid", amount: 33333.28, paidAt: PAID_AT },
    ledger: {
      payments: {
        expenseId: "p",
        cycleYear: 2027,
        cycleMonth: 4,
        inputs: [{ accountId: "C", amount: 33333.28, note: "Early payoff", createdAt: PAID_AT }],
      },
    },
  });
  check("p2-pay planPayoff rounds the amount to centavos", payoff(Q4, { amount: 33333.284 })().month.amount, 33333.28);
  check("p2-pay guard amount 0", errorOf(payoff(Q4, { amount: 0 })), "Payment must be at least 0.01");
  check("p2-pay guard amount −5", errorOf(payoff(Q4, { amount: -5 })), "Payment must be at least 0.01");
  check("p2-pay guard archived card (not among the active accounts)", errorOf(payoff(Q4, { activeAccounts: [BPI] })), "This plan has no active card to charge.");
  check(
    "p2-pay guard plan on a debit account",
    errorOf(() =>
      planPayoff({ expense: { ...planOfState(Q4), accountId: "bpi" }, ledger: ledgerOf(Q4), activeAccounts: ACCOUNTS, amount: 1, paidAt: PAID_AT, bounds })
    ),
    "This plan has no active card to charge."
  );
  check("p2-pay guard nothing left (null target)", errorOf(payoff(s5)), PLAN_CHANGED);
  check("p2-pay guard blocked partPaid", errorOf(payoff(s2)), "Finish February 2027's part payment first");
  check("p2-pay guard blocked skipped", errorOf(payoff(SKIPPED_FEB)), "Mark February 2027 paid first");

  // R1: the date bounds and the date guard.
  const C_NO_DAYS = { ...C, statementDay: null, dueDay: null };
  const MAY_PAID = [txn("pay-may", "C", "transfer", -16666.72, noon(2027, 4, 10))];
  const boundsOf = (state, card, extraRows = []) => {
    const w = world({ accounts: [BPI, card], rows: inEffectTransactions([...state.rows, ...extraRows]), now: WRITE_AT });
    return payoffDateBounds({ expense: planOfState(state), ledger: ledgerOf(state), card, getCardBills: w.getCardBills, today: WRITE_AT });
  };
  const isoOf = ({ min, max }) => [min?.toISOString() ?? null, max.toISOString()];
  const APR_25 = new Date(2027, 3, 25).toISOString();
  const MAY_6 = new Date(2027, 4, 6).toISOString();
  check("p2-pay bounds: min = the newest frozen paidAt day, max = end of today", isoOf(boundsOf(Q4, C)), [APR_25, END_OF_WRITE_DAY]);
  check("p2-pay bounds: the day after a paid statement's cut-off is later, so it wins", isoOf(boundsOf(Q4, C, MAY_PAID)), [MAY_6, END_OF_WRITE_DAY]);
  check("p2-pay bounds: a card without a statement day uses the frozen paidAt only", isoOf(boundsOf(Q4, C_NO_DAYS, MAY_PAID)), [APR_25, END_OF_WRITE_DAY]);
  check("p2-pay bounds: no frozen month and no statement day → min null", isoOf(boundsOf(s0, C_NO_DAYS)), [null, END_OF_WRITE_DAY]);
  const paidBounds = boundsOf(Q4, C, MAY_PAID);
  const dated = (paidAt, b = paidBounds, state = Q4) => errorOf(payoff(state, { paidAt, bounds: b }));
  check("p2-pay date guard rejects a future date", dated(noon(2027, 4, 21).toISOString()), "Pick a date from May 6, 2027 to today");
  check("p2-pay date guard rejects a date inside the paid statement", dated(noon(2027, 4, 5).toISOString()), "Pick a date from May 6, 2027 to today");
  check("p2-pay date guard rejects a date before the last frozen paidAt", dated(noon(2027, 3, 24).toISOString(), boundsOf(Q4, C)), "Pick a date from Apr 25, 2027 to today");
  check("p2-pay date guard accepts paidAt === min", dated(MAY_6), "returned");
  check("p2-pay date guard accepts paidAt === max", dated(END_OF_WRITE_DAY), "returned");
  check(
    "p2-pay date guard with no lower bound: a future date rejects, any past date passes",
    [dated(noon(2027, 4, 21).toISOString(), boundsOf(s0, C_NO_DAYS), s0), dated(noon(2026, 0, 1).toISOString(), boundsOf(s0, C_NO_DAYS), s0)],
    ["Pick a date up to today", "returned"]
  );

  // Through the context: exact, fee and rebate amounts.
  const today = noon(2027, 5, 8);
  const before = snapshot(SHAPES.plain, Q4, today);
  for (const [name, { state }, amount] of PAYOFFS) {
    const plan = planOfState(state);
    const s = snapshot(SHAPES.plain, state, today);
    const row = planRows(state).at(-1);
    check(`p2-pay ${name}: columns [endYear, endMonth, months, total, amount]`, columnsOf(plan), [2027, 4, 12, 50000, 4166.66]);
    check(`p2-pay ${name}: May [status, amount, paidAt]`, monthOf(state, 2027, 4), ["paid", amount, PAID_AT]);
    check(`p2-pay ${name}: no cycle after the end`, [hasCycleIn(plan, 2027, 5), hasCycleIn(plan, 2027, 11), installmentCycles(plan).length], [false, false, 5]);
    check(`p2-pay ${name}: reads as paid off early`, isPaidOffEarly(plan, state.monthStatuses), true);
    check(
      `p2-pay ${name}: the payoff row is +amount on the card, tagged May`,
      [row.accountId, row.kind, row.amount, row.cycleYear, row.cycleMonth, row.note, row.createdAt],
      ["C", "payment", amount, 2027, 4, "Early payoff", PAID_AT]
    );
    check(`p2-pay ${name}: hold → 0`, s.hold, 0);
    check(`p2-pay ${name}: balance rises by exactly the amount (centavos)`, toCents(s.balance) - toCents(before.balance), toCents(amount));
    check(`p2-pay ${name}: [balance, hold, available]`, [s.balance, s.hold, s.available], [round(16666.72 + amount, 2), 0, round(LIMIT - 16666.72 - amount, 2)]);
    check(`p2-pay ${name}: the May statement keeps Jan–Apr only`, s.w.bill("C", 2027, 4).estimate, 16666.72);
    check(`p2-pay ${name}: the Jun statement (cut-off Jun 5) carries the payoff`, s.w.bill("C", 2027, 5).estimate, round(16666.72 + amount, 2));
    check(`p2-pay ${name}: isPayoffCharge is true for the payoff row only`, planRows(state).map((r) => isPayoffCharge(r, plan, state.monthStatuses)), [false, false, false, false, true]);
  }
  const plan = planOfState(PO);
  const aprRow = planRows(PO)[3];
  check("p2-pay isPayoffCharge ignores the note: an Apr row noted Early payoff is not the charge", isPayoffCharge({ ...aprRow, note: "Early payoff" }, plan, PO.monthStatuses), false);
  check("p2-pay isPayoffCharge ignores the note: the payoff row with no note still is", isPayoffCharge({ ...PAYOFF_ROW, note: null }, plan, PO.monthStatuses), true);
  check("p2-pay isPayoffCharge false for a transfer tagged May", isPayoffCharge({ ...PAYOFF_ROW, kind: "transfer" }, plan, PO.monthStatuses), false);
  check("p2-pay isPayoffCharge false for another bill's row", isPayoffCharge({ ...PAYOFF_ROW, expenseId: "gym" }, plan, PO.monthStatuses), false);
  check("p2-pay isPayoffCharge false once May is unpaid", isPayoffCharge(PAYOFF_ROW, plan, { ...PO.monthStatuses, [k("p", 2027, 4)]: "unpaid" }), false);

  // The context's own guards and the stale sheet.
  const payoffInput = { amount: 33333.28, paidAt: PAID_AT };
  check("p2-pay context: paying off the same plan twice is stale", await rejectionOf(() => PAYOFFS[0][1].h.payOffInstallment("p", payoffInput)), PLAN_CHANGED);
  check("p2-pay context: an unknown plan", await rejectionOf(() => contextOf({ state: Q4, now: WRITE_AT }).payOffInstallment("x", payoffInput)), PLAN_CHANGED);
  check(
    "p2-pay context: the plan's card archived",
    await rejectionOf(() => contextOf({ state: Q4, now: WRITE_AT, accounts: [BPI, { ...C, archivedAt: iso(2027, 4, 1) }] }).payOffInstallment("p", payoffInput)),
    "This plan has no active card to charge."
  );
  check(
    "p2-pay context: the bounds come from state and today (a future paidAt)",
    await rejectionOf(() => contextOf({ state: Q4, now: WRITE_AT }).payOffInstallment("p", { amount: 33333.28, paidAt: noon(2027, 4, 21).toISOString() })),
    "Pick a date from Apr 25, 2027 to today"
  );
  check(
    "p2-pay context: a blocked plan is refused with the month named",
    await rejectionOf(() => contextOf({ state: s2, now: WRITE_AT }).payOffInstallment("p", payoffInput)),
    "Finish February 2027's part payment first"
  );
}

// ---------- Part 7 (A74 group 3): reopen and undo ----------
{
  const plan = planOfState(REOPENED);
  check("p2-reopen columns: the scheduled end is back", columnsOf(plan), [2027, 11, 12, 50000, 4166.66]);
  check("p2-reopen end === installmentEndMonth(start, months)", { endYear: plan.endYear, endMonth: plan.endMonth }, installmentEndMonth(2027, 0, 12));
  check("p2-reopen May back to unpaid / null / null", monthOf(REOPENED, 2027, 4), ["unpaid", null, null]);
  check(
    "p2-reopen reverses the payoff row",
    REOPENED.rows.filter((r) => r.kind === "reversal").map((r) => [r.reversesId, r.amount, r.accountId, r.cycleYear, r.cycleMonth]),
    [[planRows(REOPEN_PAID_OFF).at(-1).id, -33333.28, "C", 2027, 4]]
  );
  check("p2-reopen no live May payment left", ledgerOf(REOPENED).getPayments("p", 2027, 4), []);
  check("p2-reopen no longer paid off early", isPaidOffEarly(plan, REOPENED.monthStatuses), false);
  const s = snapshot(SHAPES.plain, REOPENED, noon(2027, 5, 8));
  check("p2-reopen [balance, hold, available] as before the payoff", [s.balance, s.hold, s.available], [16666.72, 33333.28, 50000]);
  const twoRows = {
    ...PO,
    rows: [...PO.rows, txn("extra-may", "C", "payment", 100, noon(2027, 4, 20), { expenseId: "p", cycleYear: 2027, cycleMonth: 4 })],
  };
  check(
    "p2-reopen reverses EVERY live row of the payoff month",
    [...planReopen({ expense: planOfState(twoRows), ledger: ledgerOf(twoRows) }).ledger.reverseIds].sort(),
    [PAYOFF_ROW.id, "extra-may"].sort()
  );
  check("p2-reopen planReopen write", planReopen({ expense: planOfState(PO), ledger: ledgerOf(PO) }), {
    expenseId: "p",
    columns: { endYear: 2027, endMonth: 11, installmentMonths: 12, installmentTotal: 50000, amount: 4166.66 },
    month: { expenseId: "p", year: 2027, month: 4, status: "unpaid", amount: null, paidAt: null },
    ledger: { reverseIds: [PAYOFF_ROW.id] },
  });
  check("p2-reopen planReopen refuses a plan that isn't paid off early", errorOf(() => planReopen({ expense: planOfState(Q4), ledger: ledgerOf(Q4) })), PLAN_CHANGED);

  // Undo of the reopen re-caps the plan and removes the reversals; undo of the payoff deletes the payoff row.
  check("p2-reopen undo re-caps the columns", columnsOf(planOfState(REOPEN_UNDONE)), columnsOf(planOfState(PO)));
  check("p2-reopen undo: May paid again with its amount and paidAt", monthOf(REOPEN_UNDONE, 2027, 4), monthOf(PO, 2027, 4));
  check("p2-reopen undo removes the reversal rows", REOPEN_UNDONE.rows.map((r) => r.id), REOPEN_PAID_OFF.rows.map((r) => r.id));
  check("p2-reopen undo: hold back to 0", holdOf(SHAPES.plain, REOPEN_UNDONE), 0);
  check("p2-pay undo restores the columns", columnsOf(planOfState(PAYOFF_UNDONE)), columnsOf(P));
  check("p2-pay undo restores May", monthOf(PAYOFF_UNDONE, 2027, 4), ["unpaid", null, null]);
  check("p2-pay undo deletes the payoff row", [PAYOFF_UNDONE.rows.map((r) => r.id), liveIds(PAYOFF_UNDONE)], [Q4.rows.map((r) => r.id), liveIds(Q4)]);
  check("p2-pay undo: hold back to 33333.28", holdOf(SHAPES.plain, PAYOFF_UNDONE), 33333.28);

  // An undo after the plan changed again is refused.
  const stale = contextOf({ state: PO, now: WRITE_AT });
  const staleReopenUndo = await stale.unpayMonth("p", 2027, 4);
  await stale.payOffInstallment("p", { amount: 33333.28, paidAt: PAID_AT });
  check("p2-reopen undo after a new payoff is refused", await rejectionOf(staleReopenUndo), "This month changed since. Undo isn't available.");
  const stalePayoff = contextOf({ state: Q4, now: WRITE_AT });
  const stalePayoffUndo = await stalePayoff.payOffInstallment("p", { amount: 33333.28, paidAt: PAID_AT });
  await stalePayoff.unpayMonth("p", 2027, 4);
  check("p2-pay undo after a reopen is refused", await rejectionOf(stalePayoffUndo), "This month changed since. Undo isn't available.");
  // Same live May rows (none), but the plan's columns changed since: only the columns check refuses this one.
  const endedSince = contextOf({ state: PO, now: WRITE_AT });
  const endedSinceUndo = await endedSince.unpayMonth("p", 2027, 4);
  await endedSince.endInstallmentPlan("p");
  check("p2-reopen undo after the plan was ended is refused", await rejectionOf(endedSinceUndo), "This month changed since. Undo isn't available.");
  check("p2-reopen the refused undo leaves the ended plan as it is", columnsOf(endedSince.expenseOf("p")), [2027, 3, 4, 16666.72, 4166.66]);

  // Routing: only the paid-off plan's end month reopens.
  const route = contextOf({ state: PO, now: WRITE_AT });
  check("p2-reopen route: isPayoffMonth only for the capped end month", [route.isPayoffMonth(planOfState(PO), 2027, 4), route.isPayoffMonth(planOfState(PO), 2027, 3)], [true, false]);
  await route.unpayMonth("p", 2027, 3);
  check("p2-reopen route: unpaying Apr of a paid-off plan is an ordinary unpay", [route.ordinary, columnsOf(route.expenseOf("p"))], [[{ year: 2027, month: 3 }], [2027, 4, 12, 50000, 4166.66]]);
  await route.revertPayment(planRows(PO)[2].id);
  check("p2-reopen route: reverting Mar's payment is ordinary", route.ordinary.at(-1), { year: 2027, month: 2 });
  await route.revertPayment(PAYOFF_ROW.id);
  check("p2-reopen route: reverting the payoff row reopens the plan", [route.ordinary.length, columnsOf(route.expenseOf("p"))], [2, [2027, 11, 12, 50000, 4166.66]]);
  const normal = contextOf({ state: payMonth(Q4, "p", 2027, 4, iso(2027, 4, 25)), now: WRITE_AT });
  await normal.unpayMonth("p", 2027, 4);
  check("p2-reopen route: unpaying May of an uncapped plan is ordinary", [normal.ordinary, columnsOf(normal.expenseOf("p"))], [[{ year: 2027, month: 4 }], columnsOf(P)]);
}

// ---------- Part 7 (A74 group 4, R3): end plan ----------
{
  const plan = planOfState(END4.state);
  check("p2-end after 4 of 12 paid: returns the end month", END4.returned, { endYear: 2027, endMonth: 3 });
  check("p2-end after 4 paid: columns [end, months = 4, total = Σ frozen, amount = last frozen]", columnsOf(plan), [2027, 3, 4, 16666.72, 4166.66]);
  check("p2-end endPlanColumns after 4 paid", endPlanColumns({ expense: planOfState(Q4), ledger: ledgerOf(Q4) }), {
    endYear: 2027,
    endMonth: 3,
    installmentMonths: 4,
    installmentTotal: 16666.72,
    amount: 4166.66,
  });
  check(
    "p2-end after 4 paid: not paid off early, no row added, months untouched",
    [isPaidOffEarly(plan, END4.state.monthStatuses), END4.state.rows, END4.state.monthStatuses],
    [false, Q4.rows, Q4.monthStatuses]
  );
  const s = snapshot(SHAPES.plain, END4.state, noon(2027, 5, 8));
  check("p2-end after 4 paid [balance, hold, available]", [s.balance, s.hold, s.available], [16666.72, 0, 83333.28]);
  check(
    "p2-end is permanent: can't end again, nothing to pay off, no reopen",
    [
      canEndInstallmentPlan({ expense: plan, ledger: ledgerOf(END4.state) }),
      payoffTargetCycle(installmentSchedule(plan, ledgerOf(END4.state)), ledgerOf(END4.state), "p"),
      errorOf(() => planReopen({ expense: plan, ledger: ledgerOf(END4.state) })),
    ],
    [false, null, PLAN_CHANGED]
  );
  check("p2-end differs from a payoff: months rewritten (payoff keeps 12)", [plan.installmentMonths, planOfState(PO).installmentMonths], [4, 12]);

  // R3 (low): a month skipped before the end keeps its current share, still due and held.
  const skipped = planOfState(END_SKIPPED.state);
  const skippedLedger = ledgerOf(END_SKIPPED.state);
  check("p2-end with Mar skipped: the total keeps Mar's share", columnsOf(skipped), [2027, 3, 4, 16666.72, 4166.66]);
  check(
    "p2-end with Mar skipped: Mar still due and held",
    [billProgressOf(skipped, 2027, 2, skippedLedger).left, holdOf(SHAPES.plain, END_SKIPPED.state)],
    [4166.66, 4166.66]
  );

  // Ending at month 1 leaves a plain finished bill.
  check("p2-end endPlanColumns at month 1 → months / total null", endPlanColumns({ expense: P, ledger: ledgerOf(s1) }), {
    endYear: 2027,
    endMonth: 0,
    installmentMonths: null,
    installmentTotal: null,
    amount: 4166.74,
  });
  const one = planOfState(END1.state);
  check("p2-end at month 1 → a plain finished bill (months / total null, end and amount kept)", columnsOf(one), [2027, 0, null, null, 4166.74]);
  check(
    "p2-end at month 1: not a plan, Jan its only cycle, nothing held",
    [isInstallment(one), hasCycleIn(one, 2027, 0), hasCycleIn(one, 2027, 1), holdOf(SHAPES.plain, END1.state)],
    [false, true, false, 0]
  );

  // Blocked, and the guard every caller shares.
  const endError = (state) => errorOf(() => endPlanColumns({ expense: planOfState(state), ledger: ledgerOf(state) }));
  check("p2-end blocked by a later part payment", endError(LATER_PART), "Revert the part payment on April 2027 first");
  check("p2-end blocked with no paid month", endError(s0), PLAN_CHANGED);
  check("p2-end blocked with a part payment only", endError(PART_ONLY), PLAN_CHANGED);
  check("p2-end blocked on a paid-off-early plan", endError(PO), PLAN_CHANGED);
  check("p2-end blocked on a finished plan", endError(s5), PLAN_CHANGED);
  const canEnd = (state) => canEndInstallmentPlan({ expense: planOfState(state), ledger: ledgerOf(state) });
  check("p2-end canEnd true: 1 paid / 2 paid / 4 paid / Mar skipped", [s1, s3, Q4, SKIPPED_MAR].map(canEnd), [true, true, true, true]);
  check(
    "p2-end canEnd false: paid off early / finished / part-paid only / later part payment / none paid",
    [PO, s5, PART_ONLY, LATER_PART, s0].map(canEnd),
    [false, false, false, false, false]
  );
  for (const [name, state] of [
    ["a later part payment", LATER_PART],
    ["a paid-off-early plan", PO],
    ["a finished plan", s5],
  ]) {
    check(`p2-end context: endInstallmentPlan refuses ${name}`, await rejectionOf(() => contextOf({ state, now: WRITE_AT }).endInstallmentPlan("p")), "This plan can't be ended early.");
  }

  // The context merge (low): a plan with nothing left to bill keeps its columns whatever an edit sends.
  const lockedOf = (state) => contextOf({ state, now: WRITE_AT }).isPlanLocked(planOfState(state));
  check("p2-end context: isPlanLocked for paid off early / finished / ended / running", [PO, s5, END4.state, Q4].map(lockedOf), [true, true, true, false]);
  const editedColumns = async (state) => {
    const h = contextOf({ state, now: WRITE_AT });
    const { id, createdAt, ...fields } = planOfState(state);
    await h.updateExpense("p", { ...fields, installmentTotal: 60000, installmentMonths: 12 });
    return columnsOf(h.expenseOf("p"));
  };
  check("p2-end context: editing a finished plan skips installmentRevision", await editedColumns(s5), columnsOf(P));
  check("p2-end context: editing a paid-off plan keeps the capped columns", await editedColumns(PO), [2027, 4, 12, 50000, 4166.66]);
  check("p2-end context: editing a running plan is revised", (await editedColumns(Q4))[3], 60000);
  // The form's Installment-mode payload (end null) through the real updateExpense, 4 of 12 paid (Σ 16666.72):
  // what's left is re-split over the unbilled months and the stored amount is the last share.
  const revisedColumns = async (installmentTotal, installmentMonths) => {
    const h = contextOf({ state: Q4, now: WRITE_AT });
    const { id, createdAt, ...fields } = planOfState(Q4);
    await h.updateExpense("p", { ...fields, installmentTotal, installmentMonths, endYear: null, endMonth: null });
    return columnsOf(h.expenseOf("p"));
  };
  check("p2-end context: 4 paid, total → 60000: 43333.28 / 8 = 5416.66", await revisedColumns(60000, 12), [2027, 11, 12, 60000, 5416.66]);
  check("p2-end context: 4 paid, total → 48000: 31333.28 / 8 = 3916.66", await revisedColumns(48000, 12), [2027, 11, 12, 48000, 3916.66]);
  check(
    "p2-end context: 4 paid, months → 18: 33333.28 over 14 (2381.06 then 2380.94), end Jun 2028",
    await revisedColumns(50000, 18),
    [2028, 5, 18, 50000, 2380.94]
  );
  check(
    "p2-end pin: updateExpense skips the revision for a locked plan",
    /isPlanLocked\(existing\)\s*\?\s*\{\s*\.\.\.input,\s*\.\.\.planColumnsOf\(existing\)\s*\}\s*:\s*revisedFields\(existing, input\)/.test(expenseSource),
    true
  );
}

// ---------- Part 7 (A74 group 5): charge date and account ----------
{
  check("p2-charge Jan 2027's cut-off is Jan 5", ymd(installmentChargeDate(C, 2027, 0)), "2027-01-05");
  check("p2-charge no billing days → no cut-off", installmentChargeDate({ statementDay: null, dueDay: null }, 2027, 0), null);
  const chargeAt = (now) => installmentChargeAt(C, 2027, 0, now);
  const jan3 = noon(2027, 0, 3);
  const jan5 = noon(2027, 0, 5);
  const jan5End = new Date(2027, 0, 5, 23, 59, 59, 999);
  const jan6 = new Date(2027, 0, 6);
  const feb8 = noon(2027, 1, 8);
  check("p2-charge before the cut-off → now", chargeAt(jan3), jan3.toISOString());
  check("p2-charge on the cut-off day → now, never later", chargeAt(jan5), jan5.toISOString());
  check("p2-charge at the cut-off's end of day → now", chargeAt(jan5End), jan5End.toISOString());
  check("p2-charge after the cut-off → the cut-off's end of day", [chargeAt(jan6), chargeAt(feb8)], [jan5End.toISOString(), jan5End.toISOString()]);
  check("p2-charge a card without billing days → now", installmentChargeAt({ statementDay: null, dueDay: null }, 2027, 0, feb8), feb8.toISOString());
  check("p2-charge never later than now", [jan3, jan5, jan5End, jan6, feb8].every((now) => !dayjs(chargeAt(now)).isAfter(now)), true);
  check(
    "p2-charge pin: payMonth defaults a plan month's paidAt to installmentChargeAt",
    /details\.paidAt \?\? \(card \? installmentChargeAt\(card, year, month, new Date\(\)\)/.test(expenseSource),
    true
  );

  // D10, documented: between the cut-off and the mark, a typed statement counts the unmarked month twice.
  const shape = { rows: [], overrides: [ovr("C", 2027, 0, 5000)] };
  const today = noon(2027, 0, 8);
  const before = snapshot(shape, s0, today);
  check("p2-charge D10 Jan unmarked after its cut-off [balance, hold, available]", [before.balance, before.hold, before.available], [5000, 50000, 45000]);
  const marked = snapshot(shape, payMonth(s0, "p", 2027, 0, chargeAt(today)), today);
  check("p2-charge D10 marked with installmentChargeAt: the typed Jan statement absorbs it", [marked.balance, marked.hold, marked.available], [5000, 45833.26, 49166.74]);
  check("p2-charge D10 the transient double count is exactly Jan's 4166.74", round(marked.available - before.available, 2), 4166.74);
  const atNow = snapshot(shape, payMonth(s0, "p", 2027, 0, today.toISOString()), today);
  check("p2-charge D10 marked at now instead: still counted twice", [atNow.balance, atNow.hold, atNow.available], [9166.74, 45833.26, 45000]);

  // The pay account: a plan month charges its own active card.
  check("p2-charge pay account: the plan's card wins over a requested account", installmentPayAccountId(P, "bpi", ACCOUNTS), "C");
  check("p2-charge pay account: with no request, the plan's card", installmentPayAccountId(P, undefined, ACCOUNTS), "C");
  check("p2-charge pay account: an archived plan card → the requested account", installmentPayAccountId(P, "bpi", [BPI]), "bpi");
  check("p2-charge pay account: archived card, no request → Cash", installmentPayAccountId(P, undefined, [BPI]), CASH_ACCOUNT_ID);
  check("p2-charge pay account: a plain bill pays from the requested account", installmentPayAccountId(GYM, "bpi", ACCOUNTS), "bpi");
  check("p2-charge pay account: a plain bill with no request pays from its own account", installmentPayAccountId(GYM, undefined, ACCOUNTS), "C");
  check(
    "p2-charge pin: new and edited payments take installmentPayAccountId",
    (expenseSource.match(/accountId: installmentPayAccountId\(expense, (?:details\.)?accountId, accounts\.activeAccounts\)/g) ?? []).length,
    2
  );
}

// ---------- Part 7 (A68–A70 group 6): ₱0 installment cycles in due bills, reminders, the widget; net worth ----------
{
  // Plan Z: ₱3,000 over Jan–Mar on the card, Jan paid at the full ₱3,000, so Feb and Mar have nothing left.
  const Z = { ...P, id: "z", name: "Phone", amount: 1000, endYear: 2027, endMonth: 2, installmentMonths: 3, installmentTotal: 3000 };
  const RUNNING = { ...Z, id: "r", name: "Tablet" };
  const ZERO = { ...GYM, id: "zero", name: "Free tier", amount: 0, accountId: null };
  const statuses = { [k("z", 2027, 0)]: "paid" };
  const ledger = {
    monthStatuses: statuses,
    monthAmounts: { [k("z", 2027, 0)]: 3000 },
    monthPaidAts: { [k("z", 2027, 0)]: iso(2027, 0, 25) },
    getPayments: paymentLookup([txn("z-jan", "C", "payment", 3000, noon(2027, 0, 25), { expenseId: "z", cycleYear: 2027, cycleMonth: 0 })]),
  };
  const getMonthStatus = (id, y, m) => statuses[k(id, y, m)] ?? "unpaid";
  const getBillProgress = (e, y, m) => billProgressOf(e, y, m, ledger);
  check("p2-due Z's Feb and Mar have nothing left", [getBillProgress(Z, 2027, 1).left, getBillProgress(Z, 2027, 2).left], [0, 0]);
  check("p2-due isEmptyInstallmentCycle: a plan cycle at ₱0 / ₱1000 / unknown", [isEmptyInstallmentCycle(Z, 0), isEmptyInstallmentCycle(Z, 1000), isEmptyInstallmentCycle(Z, null)], [true, false, false]);
  check("p2-due isEmptyInstallmentCycle: a plain ₱0 bill isn't one", isEmptyInstallmentCycle(ZERO, 0), false);
  const today = noon(2027, 1, 26);
  // isOverdueOn reads the wall clock rather than `today`, so the call runs with the global clock set to `today`.
  const RealDate = globalThis.Date;
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      if (args.length === 0) {
        super(today.getTime());
      } else {
        super(...args);
      }
    }
    static now() {
      return today.getTime();
    }
  };
  let due;
  try {
    due = computeDueBills({ expenses: [Z, RUNNING, ZERO], getMonthStatus, getBillProgress, getCardBills: () => [], today });
  } finally {
    globalThis.Date = RealDate;
  }
  const keys = (entries) => entries.map((entry) => entry.key).sort();
  check("p2-due overdue omits Z's ₱0 Feb, keeps the plain ₱0 bill and the running plan", keys(due.overdue), [k("r", 2027, 0), k("r", 2027, 1), k("zero", 2027, 0), k("zero", 2027, 1)].sort());
  check("p2-due upcoming omits Z's ₱0 Mar, keeps the plain ₱0 bill and the running plan", keys(due.upcoming), [k("r", 2027, 2), k("zero", 2027, 2)].sort());

  const card = { ...C, name: "Card", reminderDaysBefore: 0 };
  const cardOf = (id) => (id === "C" ? card : undefined);
  const left = (e, y, m) => getBillProgress(e, y, m).left;
  const reminders = getExpenseReminders([Z, RUNNING, ZERO], getMonthStatus, left, cardOf, today);
  const cyclesOf = (id) => reminders.filter((r) => r.target?.expenseId === id).map((r) => [r.target.year, r.target.month]);
  check("p2-due reminders skip Z's ₱0 cycles", cyclesOf("z"), []);
  check("p2-due reminders keep the running plan's cycles", cyclesOf("r"), [
    [2027, 1],
    [2027, 2],
  ]);
  check("p2-due reminders keep the plain ₱0 bill (a year of them)", cyclesOf("zero").length, 12);
  const cardBills = (y, m) => (y === 2027 && m === 2 ? [{ account: card, year: 2027, month: 2, isPaid: false, remaining: 3000, dueDate: new Date(2027, 2, 25) }] : []);
  const fires = planReminders([...getExpenseReminders([Z], getMonthStatus, left, cardOf, today), ...getUnpaidBillReminders(cardBills, today)], "09:00", today, 60);
  check(
    "p2-due Z's ₱0 Mar and the card bill share Mar 25: one fire, the card bill's",
    fires.filter((f) => ymd(f.fireAt) === "2027-03-25").map((f) => f.reminders.map((r) => r.title)),
    [["Card bill"]]
  );

  const widget = readFileSync(new URL("utils/widget/refreshUpcomingBillsWidget.ts", root), "utf8");
  check(
    "p2-due pin: the widget lists computeDueBills over billProgressOf, so it inherits the filter",
    /billProgressOf\(expense, year, month, monthLedger\)/.test(widget) && /computeDueBills\(\{[\s\S]*?getBillProgress,/.test(widget),
    true
  );
  check("p2-due pin: useNetWorth never reads the hold", /getUnbilledHold/.test(readFileSync(new URL("utils/useNetWorth.ts", root), "utf8")), false);
}

// ---------- Part 7 (A51): the form's Total ↔ Monthly link ----------
{
  const link = (a) => linkInstallmentAmounts(a);
  const MID = { alreadyCharged: 16666.72, frozenCount: 4 };
  check("p2-link from total: 50000 / 12 → the last share 4166.66 (the first takes 4166.74)", link({ driver: "total", total: 50000, monthly: null, months: 12 }), {
    total: 50000,
    monthly: 4166.66,
  });
  check("p2-link from total: 10000 / 3 → 3333.33, not the first month's 3333.34", link({ driver: "total", total: 10000, monthly: null, months: 3 }).monthly, 3333.33);
  check("p2-link from total mid-plan: (50000 − 16666.72) / 8 → 4166.66", link({ driver: "total", total: 50000, monthly: null, months: 12, ...MID }).monthly, 4166.66);
  check("p2-link from total mid-plan: (48000 − 16666.72) / 8 → 3916.66", link({ driver: "total", total: 48000, monthly: null, months: 12, ...MID }).monthly, 3916.66);
  check("p2-link from monthly: 4166.66 × 12 → 49999.92", link({ driver: "monthly", total: null, monthly: 4166.66, months: 12 }), { total: 49999.92, monthly: 4166.66 });
  check(
    "p2-link from monthly mid-plan: 16666.72 + 4166.66 × 8 (the remaining months only) → 50000",
    link({ driver: "monthly", total: null, monthly: 4166.66, months: 12, ...MID }).total,
    50000
  );
  check("p2-link from monthly mid-plan: 16666.72 + 3916.66 × 8 → 48000", link({ driver: "monthly", total: null, monthly: 3916.66, months: 12, ...MID }).total, 48000);
  // Months change: the same fields re-derive from whichever was typed last.
  const both = { total: 50000, monthly: 4166.66, months: 24 };
  check("p2-link months → 24 after typing Total: Monthly re-derived (2083.33), Total kept", link({ driver: "total", ...both }), { total: 50000, monthly: 2083.33 });
  check("p2-link months → 24 after typing Monthly: Total re-derived (99999.84), Monthly kept", link({ driver: "monthly", ...both }), { total: 99999.84, monthly: 4166.66 });
  check(
    "p2-link nothing to derive: Total 0 / −5 / null, months null / 2.5, every month frozen",
    [
      link({ driver: "total", total: 0, monthly: 9, months: 12 }),
      link({ driver: "total", total: -5, monthly: 9, months: 12 }),
      link({ driver: "total", total: null, monthly: 9, months: 12 }),
      link({ driver: "total", total: 50000, monthly: 9, months: null }),
      link({ driver: "total", total: 50000, monthly: 9, months: 2.5 }),
      link({ driver: "total", total: 50000, monthly: 9, months: 4, ...MID }),
    ].map((r) => r.monthly),
    [null, null, null, null, null, null]
  );
  check(
    "p2-link nothing to derive from Monthly: 0 / null / every month frozen → Total null",
    [
      link({ driver: "monthly", total: 9, monthly: 0, months: 12 }),
      link({ driver: "monthly", total: 9, monthly: null, months: 12 }),
      link({ driver: "monthly", total: 9, monthly: 100, months: 4, ...MID }),
    ].map((r) => r.total),
    [null, null, null]
  );
}

// ---------- Part 7 (A54–A56): the form's schedule preview ----------
{
  const preview = (a) => installmentPreview({ plan: null, ledger: emptyLedger, startYear: 2027, startMonth: 0, currentHold: 0, ...a });
  const ym = (year, month) => ({ year, month });
  check("p2-preview new plan 10000 / 3: the first month alone (remainder), then one each line", preview({ total: 10000, months: 3 }), {
    lines: [
      { from: ym(2027, 0), amount: 3333.34, isEach: false },
      { from: ym(2027, 1), to: ym(2027, 2), amount: 3333.33, isEach: true },
    ],
    total: 10000,
    holdChange: 10000,
  });
  check("p2-preview new plan 12000 / 12: equal months → one each line Jan–Dec", preview({ total: 12000, months: 12 }), {
    lines: [{ from: ym(2027, 0), to: ym(2027, 11), amount: 1000, isEach: true }],
    total: 12000,
    holdChange: 12000,
  });
  check("p2-preview new plan 100.01 / 2: a one-month each line has no `to`", preview({ total: 100.01, months: 2 }).lines, [
    { from: ym(2027, 0), amount: 50.01, isEach: false },
    { from: ym(2027, 1), amount: 50, isEach: true },
  ]);
  check("p2-preview starts at the start month and runs into the next year", preview({ total: 600, months: 6, startMonth: 9 }).lines, [
    { from: ym(2027, 9), to: ym(2028, 2), amount: 100, isEach: true },
  ]);
  check(
    "p2-preview no plan: months 1 / 61 / 2.5, total 0 / −1 / NaN",
    [
      preview({ total: 1000, months: 1 }),
      preview({ total: 1000, months: 61 }),
      preview({ total: 1000, months: 2.5 }),
      preview({ total: 0, months: 12 }),
      preview({ total: -1, months: 12 }),
      preview({ total: NaN, months: 12 }),
    ],
    [null, null, null, null, null, null]
  );

  // Mid-plan: ₱50,000/12 with Jan–Apr paid (Σ 16666.72), held 33333.28.
  const mid = (total, months, currentHold = 33333.28) => preview({ plan: P, ledger: ledgerOf(Q4), total, months, currentHold });
  check("p2-preview mid-plan unchanged: 4 billed for 16666.72, May–Dec 4166.66 each, hold unchanged", mid(50000, 12), {
    billed: { count: 4, amount: 16666.72 },
    lines: [{ from: ym(2027, 4), to: ym(2027, 11), amount: 4166.66, isEach: true }],
    total: 50000,
    holdChange: 0,
  });
  check("p2-preview mid-plan → 48000: May–Dec 3916.66 each, hold −2000", mid(48000, 12), {
    billed: { count: 4, amount: 16666.72 },
    lines: [{ from: ym(2027, 4), to: ym(2027, 11), amount: 3916.66, isEach: true }],
    total: 48000,
    holdChange: -2000,
  });
  check("p2-preview mid-plan → 50000.05: May (the first unbilled) takes the remainder", mid(50000.05, 12).lines, [
    { from: ym(2027, 4), amount: 4166.71, isEach: false },
    { from: ym(2027, 5), to: ym(2027, 11), amount: 4166.66, isEach: true },
  ]);
  check("p2-preview mid-plan → 18 months: 2381.06 in May, then 2380.94 each to Jun 2028", mid(50000, 18).lines, [
    { from: ym(2027, 4), amount: 2381.06, isEach: false },
    { from: ym(2027, 5), to: ym(2028, 5), amount: 2380.94, isEach: true },
  ]);
  check(
    "p2-preview holdChange = new remaining − currentHold (0 on a card switch, a stale hold)",
    [mid(48000, 12, 0).holdChange, mid(48000, 12, 30000).holdChange, mid(60000, 12, 33333.28).holdChange],
    [31333.28, 1333.28, 10000]
  );
  // A part-paid month: its unpaid part sits in the card's hold today, so it stays in the hold after the edit.
  const partPlan = planOfState(PART_ONLY);
  const partLedger = ledgerOf(PART_ONLY);
  const partHold = installmentProgress(partPlan, partLedger).remainingAmount;
  const partChange = (total, months) =>
    installmentPreview({ plan: partPlan, ledger: partLedger, total, months, startYear: 2027, startMonth: 0, currentHold: partHold }).holdChange;
  check("p2-preview part-paid first month: the plan holds 49000 now", partHold, 49000);
  check("p2-preview part-paid, total and months unchanged → holdChange 0", partChange(50000, 12), 0);
  check("p2-preview part-paid, total raised by 1000 → holdChange +1000", partChange(51000, 12), 1000);
  check("p2-preview part-paid, months extended with the same total → holdChange 0", partChange(50000, 18), 0);
  check("p2-preview part-paid, total lowered by 2000 → holdChange −2000", partChange(48000, 12), -2000);
  check(
    "p2-preview unedited plan gives holdChange 0 with no paid month, a part-paid month and paid months",
    [s0, PART_ONLY, Q4].map((state) => {
      const plan = planOfState(state);
      const ledger = ledgerOf(state);
      const { installmentTotal: total, installmentMonths: months } = plan;
      return installmentPreview({
        plan,
        ledger,
        total,
        months,
        startYear: 2027,
        startMonth: 0,
        currentHold: installmentProgress(plan, ledger).remainingAmount,
      }).holdChange;
    }),
    [0, 0, 0]
  );
  // Σ over the lines' months === new total − already charged, swept (centavos).
  const monthsIn = (line) => (line.to ? line.to.year * 12 + line.to.month - (line.from.year * 12 + line.from.month) + 1 : 1);
  let swept = 0;
  for (const total of [16666.73, 33333.33, 48000, 50000, 50000.05, 60000, 99999.99]) {
    for (const months of [5, 6, 8, 12, 18, 60]) {
      const p = mid(total, months);
      const lineCents = sumBy(p.lines, (line) => toCents(line.amount) * monthsIn(line));
      const count = sumBy(p.lines, monthsIn);
      if (lineCents !== toCents(total) - toCents(p.billed.amount) || count !== months - 4 || p.billed.amount !== 16666.72) {
        check(`p2-preview sweep ${total} / ${months}: Σ lines = total − billed over months − 4`, [lineCents, count], [toCents(total) - toCents(16666.72), months - 4]);
      }
      swept++;
    }
  }
  check("p2-preview sweep: Σ lines = new total − 16666.72 over the unbilled months (42 worlds)", swept, 42);
}

// ---------- Part 7 (A22): the payoff sheet's credit impact ----------
{
  const impact = (amount, available = 50000) => payoffCreditImpact({ available, remaining: 33333.28, amount });
  check("p2-impact amount = remaining unbilled → same, available unchanged", impact(33333.28), { kind: "same", available: 50000 });
  check("p2-impact unknown available passes through", impact(33333.28, null), { kind: "same", available: null });
  check("p2-impact fee +500 → drops by 500", impact(33833.28), { kind: "drops", by: 500 });
  check("p2-impact rebate −500 → rises by 500", impact(32833.28), { kind: "rises", by: 500 });
  check("p2-impact one centavo over → drops by 0.01", impact(33333.29), { kind: "drops", by: 0.01 });
  check("p2-impact float noise rounds to same", payoffCreditImpact({ available: 1, remaining: 0.3, amount: 0.1 + 0.2 }).kind, "same");
  // The fee / rebate rows agree with the payoff run: the available credit moves by exactly −by / +by.
  const today = noon(2027, 5, 8);
  const before = snapshot(SHAPES.plain, Q4, today).available;
  check(
    "p2-impact matches the real payoff's available-credit change (exact / fee / rebate)",
    PAYOFFS.map(([, { state }, amount]) => {
      const i = payoffCreditImpact({ available: before, remaining: 33333.28, amount });
      const after = i.kind === "same" ? i.available : i.kind === "drops" ? before - i.by : before + i.by;
      return toCents(after) === toCents(snapshot(SHAPES.plain, state, today).available);
    }),
    [true, true, true]
  );
  const sheet = readFileSync(new URL("components/expenses/PayOffInstallmentSheet.tsx", root), "utf8");
  check(
    "p2-impact pin: the sheet reads `₱X, no change` / `drops|rises by ₱Y`",
    /`\$\{formatAmount\(available\)\}, no change`/.test(sheet) && /`\$\{impact\.kind\} by \$\{formatAmount\(impact\.by\)\}`/.test(sheet),
    true
  );
}

// ---------- Part 7 (A62, A63): a billed cycle's board state ----------
{
  // C: cut-off the 5th, due the 25th, so a Jan 3 charge is on the statement due Jan 25; a Jan 25 one on Feb 25's.
  const cycle = { number: 2, totalMonths: 12, paidAt: iso(2027, 0, 25) };
  const unpaidBill = () => [{ account: C, isPaid: false }];
  const state = (a) =>
    billedCycleState({ cycle, card: C, chargeAt: iso(2027, 0, 3), getCardBills: unpaidBill, paidOn: null, isPayoff: false, today: noon(2027, 0, 20), ...a });
  check("p2-cycle open statement → due date, accent", state({}), { icon: "credit-card", tone: "accent", meta: "2 of 12 · due Jan 25", caption: "Charged Jan 3" });
  check("p2-cycle due date passed, unpaid → N days late", state({ today: noon(2027, 1, 10) }), {
    icon: "alert-triangle",
    tone: "negative",
    meta: "2 of 12 · 16 days late",
    caption: "Charged Jan 3",
  });
  check("p2-cycle one day late is singular", state({ today: noon(2027, 0, 26) }).meta, "2 of 12 · 1 day late");
  check("p2-cycle on the due day it is still open", state({ today: noon(2027, 0, 25) }).meta, "2 of 12 · due Jan 25");
  check("p2-cycle statement paid → paid on its paid day", state({ getCardBills: () => [{ account: C, isPaid: true }], paidOn: noon(2027, 0, 22) }), {
    icon: "check-circle",
    tone: "positive",
    meta: "2 of 12 · paid Jan 22",
    caption: "Charged Jan 3",
  });
  check("p2-cycle no statement for the card → paid, no day", state({ getCardBills: () => [{ account: BPI, isPaid: false }] }).meta, "2 of 12 · paid");
  check("p2-cycle a card without billing days → paid on the cycle's paidAt", state({ card: { ...C, statementDay: null } }), {
    icon: "check-circle",
    tone: "positive",
    meta: "2 of 12 · paid Jan 25",
    caption: "Charged Jan 3",
  });
  check("p2-cycle no charge row → paid on paidOn, no caption", state({ chargeAt: null, paidOn: noon(2027, 1, 1) }), {
    icon: "check-circle",
    tone: "positive",
    meta: "2 of 12 · paid Feb 1",
    caption: null,
  });
  check("p2-cycle a charge after today reads Charges, on the next statement", state({ chargeAt: iso(2027, 0, 25) }), {
    icon: "credit-card",
    tone: "accent",
    meta: "2 of 12 · due Feb 25",
    caption: "Charges Jan 25",
  });
  check("p2-cycle the payoff row swaps only the state text", state({ isPayoff: true, cycle: { ...cycle, number: 5 }, today: noon(2027, 1, 10) }), {
    icon: "alert-triangle",
    tone: "negative",
    meta: "5 to 12 of 12 · paid off early",
    caption: "Charged Jan 3",
  });
}

// ---------- Part 7 (A76 group 2): the payoff, reopen and end-plan states, swept ----------
{
  const TODAYS_AFTER = [noon(2027, 4, 21), noon(2027, 4, 27), noon(2027, 5, 5), noon(2027, 5, 8)];
  const states = {
    "4 paid": Q4,
    "paid off": PO,
    "paid off + fee": PAYOFFS[1][1].state,
    "paid off − rebate": PAYOFFS[2][1].state,
    reopened: REOPENED,
    "reopen undone": REOPEN_UNDONE,
    "payoff undone": PAYOFF_UNDONE,
    "ended after 4": END4.state,
    "ended, Mar skipped": END_SKIPPED.state,
    "ended at month 1": END1.state,
    "Feb skipped": SKIPPED_FEB,
    "Apr part-paid": LATER_PART,
  };
  let count = 0;
  for (const [shapeName, shape] of Object.entries(SHAPES)) {
    for (const today of TODAYS_AFTER) {
      for (const [name, state] of Object.entries(states)) {
        assertInvariants(`${name} ${shapeName} ${ymd(today)}`, shape, state, today);
        count++;
      }
      const before = snapshot(shape, Q4, today);
      for (const [name, { state }, amount] of PAYOFFS) {
        const after = snapshot(shape, state, today);
        check(
          `p2-pay sweep ${name} ${shapeName} ${ymd(today)} [balance rise, hold, available]`,
          [toCents(after.balance) - toCents(before.balance), after.hold, toCents(after.available)],
          [toCents(amount), 0, toCents(LIMIT) - toCents(after.balance)]
        );
      }
    }
  }
  console.log(`     payoff sweep: ${count} combinations (${Object.keys(states).length} states × ${TODAYS_AFTER.length} todays × ${Object.keys(SHAPES).length} shapes)`);
}

// ---------- Part 8 (h02): the merged interactions, A6–A9 ----------
// Installments meets #198 (card page bills, parked drafts, refused payments), #197 (net worth history) and the
// Activity / Stats / spreadsheet export surfaces. Each row sweeps `today` daily over the 80 days after the state's last
// row, so every cut-off (the 5th) and due day (the 25th) window is crossed, not one oracle row.
const SWEEP_DAYS = 80;
const sweepAfter = (state) => {
  const last = Math.max(...state.rows.map((r) => Date.parse(r.createdAt)));
  return Array.from({ length: SWEEP_DAYS }, (_, i) => dayjs(last).startOf("day").add(i + 1, "day").hour(12).toDate());
};
// One check per state: every `today` the probe reports a problem for is listed (the first two in the FAIL line).
const sweep = (label, days, probe) => {
  const bad = [];
  for (const today of days) {
    const problem = probe(today);
    if (problem !== null) {
      bad.push(`${ymd(today)}: ${show(problem)}`);
    }
  }
  check(label, { windows: days.length, mismatches: bad.length, first: bad.slice(0, 2) }, { windows: days.length, mismatches: 0, first: [] });
};
const ledgerFor = (shape, state) => [...shape.rows, ...state.rows];
const cardOf = (point) => [point.assets, point.lent, point.owed, point.net].map((amount) => toCents(amount));
const REVERT_SHAPE = SHAPES.plain;
const MERGE_STATES = [
  ["running, 1 of 12 billed", s1],
  ["running, 4 of 12 billed", Q4],
  ["paid off early (exact)", PAYOFFS[0][1].state],
  ["paid off early (fee +500)", PAYOFFS[1][1].state],
  ["paid off early (rebate -500)", PAYOFFS[2][1].state],
  ["payoff reverted", REOPENED],
  ["payoff undone", PAYOFF_UNDONE],
  ["plan ended after 4", END4.state],
];

// ---------- A6 + A7: net worth, the graph and the Accounts card ----------
// The Accounts card is `useNetWorth()` = combineNetWorth(accountsNetWorth(accounts, accountBalances), lent): heroNetWorth
// composes exactly that. The graph's last point takes useNetWorth() verbatim (useNetWorthHistory) and falls back to the
// same pipeline. An unbilled month has no ledger row, so no balance, owed or graph point can carry it.
for (const [shapeName, shape] of Object.entries(SHAPES)) {
  for (const [name, state] of MERGE_STATES) {
    const label = `${name}, ${shapeName}`;
    const historyOf = (today, todayNetWorth) =>
      netWorthHistory({ accounts: ACCOUNTS, ledger: ledgerFor(shape, state), billOverrides: shape.overrides, loans: [], today: ymd(today), todayNetWorth });
    const heroOf = (today) =>
      heroNetWorth({ accounts: ACCOUNTS, ledger: ledgerFor(shape, state), billOverrides: shape.overrides, loans: [], today: ymd(today) });
    const days = sweepAfter(state);
    sweep(`A7 ${label}: graph's last point = the Accounts card (net worth, owed, assets), with and without the live figure`, days, (today) => {
      const points = historyOf(today);
      const last = points.at(-1);
      const hero = heroOf(today);
      const passed = historyOf(today, hero).at(-1);
      const w = worldOf(shape, state, today);
      const ownFigures = [w.balance("bpi"), 0, w.balance("C"), round(w.balance("bpi") - w.balance("C"), 2)].map((amount) => toCents(amount));
      if (!last.isToday || last.key !== dayjs(today).format("YYYY-MM")) {
        return "last point is not today's";
      }
      if (show(cardOf(last)) !== show(cardOf(hero)) || show(cardOf(passed)) !== show(cardOf(hero)) || show(cardOf(last)) !== show(ownFigures)) {
        return { last: cardOf(last), hero: cardOf(hero), passed: cardOf(passed), ownFigures };
      }
      return null;
    });
    sweep(`A6 ${label}: owed (card balance) = the billed rows only, the unbilled months are in no balance, net worth or graph point`, days, (today) => {
      const w = worldOf(shape, state, today);
      const billed = toCents(w.balance("C")) - toCents(baseOf(shape, today).balance("C"));
      const last = historyOf(today).at(-1);
      const unbilled = toCents(holdOf(shape, state));
      if (billed !== toCents(planSum(state)) || toCents(last.owed) !== toCents(w.balance("C"))) {
        return { billed, billedRows: toCents(planSum(state)), owedPoint: toCents(last.owed), owedCard: toCents(w.balance("C")) };
      }
      // A running plan still has unbilled months, a finished one has none: billed + unbilled is the plan's full total.
      if (unbilled > 0 && billed + unbilled !== toCents(scheduledTotal(state))) {
        return { billed, unbilled, total: toCents(scheduledTotal(state)) };
      }
      return null;
    });
    // Every earlier month-end point: replayed from the rows dated up to that day (the graph's own oracle), and for a
    // ledger with no typed statement, the card's owed at that point is the plan rows billed by then.
    sweep(`A6 ${label}: every month-end point = the replayed balances, owed never above the rows billed by then`, days.filter((_, i) => i % 8 === 0), (today) => {
      const ledger = ledgerFor(shape, state);
      const points = historyOf(today).filter((point) => !point.isToday);
      for (const point of points) {
        const ms = dayjs(point.date).valueOf();
        const replayed = replayPoint({ accounts: ACCOUNTS, ledger, billOverrides: shape.overrides, loans: [] }, ms, dayjs(point.date).format("YYYY-MM-DD"));
        if (show(cardOf(point)) !== show(cardOf(replayed))) {
          return { point: point.key, graph: cardOf(point), replayed: cardOf(replayed) };
        }
        if (shape === REVERT_SHAPE) {
          const billedByThen = inEffectTransactions(ledger.filter((r) => Date.parse(r.createdAt) <= ms)).filter((r) => r.accountId === "C");
          if (toCents(point.owed) !== centsOf(billedByThen.map((r) => r.amount))) {
            return { point: point.key, owed: toCents(point.owed), billedByThen: centsOf(billedByThen.map((r) => r.amount)) };
          }
        }
      }
      return null;
    });
  }
}
{
  const running = [s1, Q4, REOPENED, PAYOFF_UNDONE].map((state) => toCents(holdOf(SHAPES.plain, state)));
  const finished = [PAYOFFS[0][1].state, PAYOFFS[1][1].state, PAYOFFS[2][1].state, END4.state].map((state) => toCents(holdOf(SHAPES.plain, state)));
  check("A6 the running states do have unbilled months (45833.26, 33333.28, 33333.28, 33333.28), so the rows above are not vacuous", running, [4583326, 3333328, 3333328, 3333328]);
  check("A6 a paid-off or ended plan has none left", finished, [0, 0, 0, 0]);
}

// ---------- A6: Activity, Stats and the spreadsheet export ----------
// Activity lists useActivityFeed(), Stats reads the same feed (categoryRows, bucketFlows) and the export builds its rows
// from it. The feed hooks are read from utils/usePaidLedger.ts and utils/useActivityFeed.ts and run over the state.
const feedBlocks = compileBlocks(readFileSync(new URL("utils/usePaidLedger.ts", root), "utf8"), [
  "function groupByTransfer(",
  "function transferFee(",
  "function usePaidLedger(",
  "function useBillPayments(",
  "function useTransfers(",
  "function useIncomeEntries(",
  "function useInterestCredits(",
]);
const activityBlocks = compileBlocks(readFileSync(new URL("utils/useActivityFeed.ts", root), "utf8"), ["function useActivityFeed("]);
const feedOf = (shape, state) => {
  const transactions = inEffectTransactions(ledgerFor(shape, state));
  const ledger = ledgerOf(state, shape.rows);
  const isCardAccount = (accountId) => accountId != null && ACCOUNTS.some((a) => a.id === accountId && isBillCard(a));
  const paidCycles = Object.entries(state.monthStatuses)
    .filter(([, status]) => status === "paid")
    .map(([key]) => {
      const { id, year, month } = parseMonthKey(key);
      return { expenseId: id, year, month, paidAt: state.monthPaidAts[key] ?? null };
    });
  const values = {
    useMemo: (fn) => fn(),
    useExpenses: () => ({ expenses: state.expenses, paidCycles, resolveAmount: (e, year, month) => displayAmountOf(e, year, month, ledger) ?? 0 }),
    useAccounts: () => ({
      accounts: ACCOUNTS,
      transactions,
      isCardAccount,
      isCardCharge: (expenseId, year, month, fallbackId) => isCardAccount(ledger.getPayments(expenseId, year, month)[0]?.accountId ?? fallbackId),
    }),
    useLoans: () => ({ loans: [] }),
    useLoanActivity: () => [],
    groupBy,
    keyBy,
    orderBy,
    dayjs,
    netInterest,
    effectivePaidDate,
    monthKey,
  };
  const hooks = feedBlocks(scopeOf(values));
  const { useActivityFeed } = activityBlocks(scopeOf({ ...values, ...hooks }));
  return { feed: useActivityFeed(), transactions };
};
const nameOf = (accountId) => ACCOUNTS.find((a) => a.id === accountId)?.name ?? "";
const planEntries = (feed) => feed.all.filter((entry) => entry.kind === "expense" && entry.expense.id === "p");
{
  const billedFour = [4166.74, 4166.66, 4166.66, 4166.66];
  const { feed, transactions } = feedOf(SHAPES.plain, Q4);
  check("A6 Activity: a plan with 4 of 12 months billed lists exactly 4 rows, newest first, none for the unbilled May–Dec", planEntries(feed).map((e) => [e.refDate.getMonth(), round(e.amount, 2)]), [
    [3, 4166.66],
    [2, 4166.66],
    [1, 4166.66],
    [0, 4166.74],
  ]);
  check("A6 Activity: the rows are card charges, not paid bills", [feed.charged.filter((e) => e.expense.id === "p").length, feed.paid.filter((e) => e.kind === "expense" && e.expense.id === "p").length], [4, 0]);
  const inYear = (entry) => isInPeriod(entry.effDate, 2027, 0, "year");
  const year = summarizePeriodActivity(feed, transactions, inYear);
  check("A6 Activity: the year's charged total is the 4 billed months (16666.72), not 50000", round(year.chargedTotal, 2), 16666.72);
  const byMonth = Array.from({ length: 12 }, (_, month) => round(summarizePeriodActivity(feed, transactions, (e) => isInPeriod(e.effDate, 2027, month, "month")).chargedTotal, 2));
  check("A6 Activity: each month's charged total is its billed amount, May–Dec are 0", byMonth, [...billedFour, ...Array(8).fill(0)]);
  check("A6 Stats: the Shopping slice is the billed 16666.72", categoryRows(feed.all.filter(inYear), "expenses").map((row) => [row.category, round(row.amount, 2), row.count]), [["Shopping", 16666.72, 4]]);
  const buckets = bucketFlows({ entries: feed.all.filter(inYear), year: 2027, month: 0, period: "year" });
  check("A6 Stats: the trend's expense per month is the billed amount, May–Dec are 0", buckets.map((b) => round(b.expenses, 2)), [...billedFour, ...Array(8).fill(0)]);
  const exported = buildSpreadsheetRows({ feed, transactions, nameOf, isIn: () => true }).filter((row) => row.category === "Shopping");
  check("A6 export: the Laptop rows are the 4 billed months as card charges", exported.map((row) => [row.description, row.type, row.account, round(row.amount, 2)]), [
    ["plan (Jan 2027)", "cardCharge", "C", -4166.74],
    ["plan (Feb 2027)", "cardCharge", "C", -4166.66],
    ["plan (Mar 2027)", "cardCharge", "C", -4166.66],
    ["plan (Apr 2027)", "cardCharge", "C", -4166.66],
  ]);
  // Paid off early: the payoff is one more row in its month; the months after it are gone from the plan altogether.
  for (const [name, { state }, amount] of PAYOFFS) {
    const paid = feedOf(SHAPES.plain, state);
    const rows = buildSpreadsheetRows({ feed: paid.feed, transactions: paid.transactions, nameOf, isIn: () => true }).filter((row) => row.category === "Shopping");
    check(`A6 Activity/export after a ${name} payoff: 4 billed months + the payoff in May, nothing after`, [planEntries(paid.feed).map((e) => e.refDate.getMonth()), rows.map((row) => row.description.slice(-9, -1)), round(-sumBy(rows, "amount"), 2)], [
      [4, 3, 2, 1, 0],
      ["Jan 2027", "Feb 2027", "Mar 2027", "Apr 2027", "May 2027"],
      round(16666.72 + amount, 2),
    ]);
    const stats = categoryRows(paid.feed.all.filter((e) => isInPeriod(e.effDate, 2027, 0, "year")), "expenses");
    check(`A6 Stats after a ${name} payoff: the Shopping slice is what was billed (${round(16666.72 + amount, 2)})`, stats.map((row) => [row.category, round(row.amount, 2)]), [["Shopping", round(16666.72 + amount, 2)]]);
  }
  // Reopened: the payoff's rows are reversed and reads as never billed; only the 4 months remain.
  const reopened = feedOf(SHAPES.plain, REOPENED);
  check("A6 Activity after the payoff is reverted: back to the 4 billed months", planEntries(reopened.feed).map((e) => e.refDate.getMonth()), [3, 2, 1, 0]);
}

// ---------- A8: #198's overdue lookback and the statement bands pick the same bill ----------
// Home and the card page's "Payment due" row read dueBillFor (oldest overdue bill inside OVERDUE_LOOKBACK_MONTHS, else the
// bill due next). The statement list reads groupCardStatements + statementBand. For the same card and `today` the bill
// dueBillFor calls overdue is the oldest overdue cycle inside that lookback, with the same cycle, amount and remaining,
// and its band reads overdue for that amount. A billed installment month sits in the statement it was charged to.
const monthIndex = (year, month) => year * 12 + month;
const A8_STATES = [
  ["running, 1 of 12 billed", s1],
  ["running, 4 of 12 billed", Q4],
  ["paid off early (exact)", PAYOFFS[0][1].state],
  ["payoff reverted", REOPENED],
];
const seenA8 = { overdue: 0, planInBand: 0, none: 0 };
for (const [shapeName, shape] of Object.entries(SHAPES)) {
  for (const [name, state] of A8_STATES) {
    sweep(`A8 ${name}, ${shapeName}: dueBillFor's overdue bill = the oldest overdue statement cycle in the lookback, same amount, band overdue`, sweepAfter(state), (today) => {
      const raw = ledgerFor(shape, state);
      const cycles = groupCardStatements({ account: C, ledger: raw, transactions: inEffectTransactions(raw), billOverrides: shape.overrides, today });
      const due = dueBillFor({ account: C, getCardBills: worldOf(shape, state, today).getCardBills, today });
      const thisMonth = monthIndex(today.getFullYear(), today.getMonth());
      const inLookback = cycles
        .filter((cycle) => cycle.isOverdue && monthIndex(cycle.year, cycle.month) >= thisMonth - OVERDUE_LOOKBACK_MONTHS)
        .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
      const oldest = inLookback[0];
      if (due !== undefined && isBillOverdue(due, today)) {
        seenA8.overdue++;
        if (oldest === undefined) {
          return { due: [due.year, due.month], cycles: "no overdue cycle in the lookback" };
        }
        const band = statementBand(oldest, null, today);
        const pick = [due.year, due.month, toCents(due.amount), toCents(due.remaining), due.isPaid];
        const cycle = [oldest.year, oldest.month, toCents(oldest.bill.amount), toCents(oldest.bill.remaining), oldest.bill.isPaid];
        const bandRead = [band.subtitleTone, band.icon, toCents(band.total)];
        if (oldest.txns.some((row) => row.expenseId === "p")) {
          seenA8.planInBand++;
        }
        if (show(pick) !== show(cycle) || show(bandRead) !== show(["negative", "alert-triangle", toCents(due.amount)])) {
          return { pick, cycle, bandRead };
        }
        return null;
      }
      seenA8.none++;
      if (inLookback.length > 0) {
        return { due: due === undefined ? null : [due.year, due.month], overdueCycles: inLookback.map((cycle) => [cycle.year, cycle.month]) };
      }
      const next = due === undefined ? undefined : cycles.find((cycle) => cycle.year === due.year && cycle.month === due.month);
      if (due !== undefined && next !== undefined && show([toCents(due.amount), toCents(due.remaining)]) !== show([toCents(next.bill.amount), toCents(next.bill.remaining)])) {
        return { due: [toCents(due.amount), toCents(due.remaining)], cycle: [toCents(next.bill.amount), toCents(next.bill.remaining)] };
      }
      return null;
    });
  }
}
check("A8 the sweeps reached overdue picks, with a billed installment month in the overdue statement, and days with none", [seenA8.overdue > 0, seenA8.planInBand > 0, seenA8.none > 0], [true, true, true]);

// The SET of overdue bands is the set of bills the lookback path lists as overdue, for bills older than the lookback too.
// A bill unpaid for 4–5 months has no "Payment due" row and no Home row (openCardBillsFor stops OVERDUE_LOOKBACK_MONTHS
// back), so its statement stays a plain closed one. Fixtures: an unpaid bill 5 and 4 months back, one inside the window.
const monthLabel = (year, month) => `${year}-${String(month + 1).padStart(2, "0")}`;
const overdueBandKeys = (shape, state, today) => {
  const raw = ledgerFor(shape, state);
  return groupCardStatements({ account: C, ledger: raw, transactions: inEffectTransactions(raw), billOverrides: shape.overrides, today })
    .filter((cycle) => cycle.isOverdue)
    .map((cycle) => monthLabel(cycle.year, cycle.month))
    .sort();
};
const listedOverdueKeys = (shape, state, today) =>
  openCardBillsFor({ account: C, getCardBills: worldOf(shape, state, today).getCardBills, today })
    .filter((bill) => isBillOverdue(bill, today))
    .map((bill) => monthLabel(bill.year, bill.month))
    .sort();
const OLD_UNPAID = {
  rows: [
    ...THIRD,
    txn("old-dec", "C", "payment", 1200, noon(2026, 11, 10)), // due Jan 25 2027
    txn("old-jan", "C", "payment", 800, noon(2027, 0, 10)), // due Feb 25
    txn("old-mar", "C", "payment", 500, noon(2027, 2, 10)), // due Apr 25
    txn("old-may", "C", "payment", 300, noon(2027, 4, 10)), // due Jun 25
  ],
  overrides: [],
};
const NO_STATE = { rows: [] };
// Bands and listed bills relate like this, for any card and day: every band sits inside the lookback window; every
// listed overdue bill has a band, and the oldest band is the oldest listed bill; a band with no listed bill of its own
// holds only a balance carried from an older listed bill (openCardBills lists what a statement ADDED to the older one's
// remaining), so some older bill is listed. Only when nothing is listed is there no band at all.
const bandsVersusListed = (shape, state, today) => {
  const bands = overdueBandKeys(shape, state, today);
  const listed = listedOverdueKeys(shape, state, today);
  const thisMonth = monthIndex(today.getFullYear(), today.getMonth());
  const indexOf = (key) => monthIndex(Number(key.slice(0, 4)), Number(key.slice(5)) - 1);
  const outside = bands.filter((key) => indexOf(key) < thisMonth - OVERDUE_LOOKBACK_MONTHS);
  const unlisted = bands.filter((key) => !listed.includes(key));
  const unexplained = unlisted.filter((key) => !listed.some((older) => older < key));
  const lost = listed.filter((key) => !bands.includes(key));
  if (outside.length > 0 || unexplained.length > 0 || lost.length > 0 || bands[0] !== listed[0]) {
    return { bands, listed, outside, unexplained, lost };
  }
  return null;
};
{
  const today = noon(2027, 5, 15);
  const raw = ledgerFor(OLD_UNPAID, NO_STATE);
  const cycles = groupCardStatements({ account: C, ledger: raw, transactions: inEffectTransactions(raw), billOverrides: [], today });
  const closedOld = cycles.filter((cycle) => ["2027-01", "2027-02"].includes(monthLabel(cycle.year, cycle.month))).reverse(); // newest first → Jan, Feb
  check("A8 lookback: unpaid 5 and 4 months back on Jun 15 (window Mar–Jul) there are statements for them, unpaid, but not overdue", closedOld.map((cycle) => [monthLabel(cycle.year, cycle.month), cycle.bill.isPaid, cycle.isOverdue]), [
    ["2027-01", false, false],
    ["2027-02", false, false],
  ]);
  check("A8 lookback: the overdue bands are Mar, Apr and May (May only carries the older bills), Payment due lists Mar and Apr", [overdueBandKeys(OLD_UNPAID, NO_STATE, today), listedOverdueKeys(OLD_UNPAID, NO_STATE, today)], [
    ["2027-03", "2027-04", "2027-05"],
    ["2027-03", "2027-04"],
  ]);
  const due = dueBillFor({ account: C, getCardBills: worldOf(OLD_UNPAID, NO_STATE, today).getCardBills, today });
  check("A8 lookback: Payment due names the oldest band (Mar 2027), not the 5-month-old January bill", [due.year, due.month], [2027, 2]);
}
const lookbackDays = (from, count) => Array.from({ length: count }, (_, i) => dayjs(from).startOf("day").add(i, "day").hour(12).toDate());
sweep("A8 lookback: unpaid bills 1–5 months back, every day Jan 1 – Oct 31 2027: bands vs listed bills", lookbackDays(noon(2027, 0, 1), 304), (today) => bandsVersusListed(OLD_UNPAID, NO_STATE, today));
for (const [shapeName, shape] of Object.entries(SHAPES)) {
  for (const [name, state] of A8_STATES) {
    const last = Math.max(...state.rows.map((r) => Date.parse(r.createdAt)));
    sweep(`A8 lookback ${name}, ${shapeName}: the 230 days after the last row, bands vs listed bills`, lookbackDays(dayjs(last).add(1, "day").toDate(), 230), (today) => bandsVersusListed(shape, state, today));
  }
}

// ---------- A9: paying off early and reverting it, with #198's parked drafts and the refused-payment rule ----------
// #198 parks the open sheet's draft (PayFlowContext: `pay`, `confirm`, `cardBill`) while the user tops up a source account
// in Transfer, and restores it on the way back only when it still makes sense: PaySheet.restore (resolvePayPaymentId),
// restorePayConfirm (canRestorePayConfirm), CardBillSheet.restore (restoreCardBillDraft). The same three rules run here over
// the plan before the payoff, paid off and reverted. Every earlier bill is settled by one payment on May 10, so the May 20
// payoff charge is all that the June bill holds.
const SETTLED = {
  rows: [
    ...THIRD,
    txn("settle-card", "C", "transfer", -16666.72, noon(2027, 4, 10), { transferId: "settle" }),
    txn("settle-bank", "bpi", "transfer", -16666.72, noon(2027, 4, 10), { transferId: "settle" }),
  ],
  overrides: [],
};
const A9 = await (async () => {
  const h = contextOf({ state: Q4, baseRows: SETTLED.rows, now: WRITE_AT });
  await h.payOffInstallment("p", { amount: 33333.28, paidAt: PAID_AT });
  const paidOff = h.sim();
  h.store.now = at(2027, 4, 20, 13);
  await h.unpayMonth("p", 2027, 4);
  return { before: Q4, paidOff, reverted: h.sim(), payoffRowId: paidOff.rows.at(-1).id };
})();
const A9_STATES = [
  ["before the payoff", A9.before],
  ["paid off early", A9.paidOff],
  ["payoff reverted", A9.reverted],
];
const caught = async (fn) => {
  try {
    await fn();
    return null;
  } catch (error) {
    return error;
  }
};
const settledLedger = (state) => ledgerOf(state, SETTLED.rows);
const isPaidIn = (state, year, month) => state.monthStatuses[k("p", year, month)] === "paid";
// PayFlowContext.restorePayConfirm's rule.
const confirmRestores = (state, year, month) =>
  canRestorePayConfirm({ isPaid: isPaidIn(state, year, month), bill: billProgressOf(expenseOf(state, "p"), year, month, settledLedger(state)).bill });
// PaySheet.restore's rule: the draft's payment must still be the one the sheet would edit.
const payRestores = (state, year, month, paymentId) =>
  resolvePayPaymentId({
    requestedId: paymentId,
    paymentIds: settledLedger(state).getPayments("p", year, month).map((t) => t.id),
    isPaid: isPaidIn(state, year, month),
  }) === paymentId;
const cardBillDraft = (extra = {}, payment = {}) => ({
  bill: { accountId: "C", year: 2027, month: 5 },
  statement: "",
  isStatementDirty: false,
  payment: { amount: "", paidAt: iso(2027, 4, 21), fromId: "bpi", fee: "", note: "", ...payment },
  isAmountDirty: false,
  ...extra,
});
// CardBillSheet.restore's rule, for the bill due in `year`/`month`.
const cardBillRestores = (state, today, draft, { year, month } = { year: 2027, month: 5 }) => {
  const restored = restoreCardBillDraft({
    draft,
    account: C,
    statement: worldOf(SETTLED, state, today).bill("C", year, month),
    sourceIds: ["bpi"],
    defaultFromId: "bpi",
    now: today,
  });
  return restored === undefined ? null : [restored.statement, restored.payment.amount];
};
const viaPark = (resolve) => {
  const away = parkedDraftStep("away", false);
  const back = parkedDraftStep("back", away.hasLeft);
  return [away.action, back.action, back.action === "restore" ? (resolve() ? "restored" : "dropped") : "dropped"];
};
{
  check("A9 parkedDraftStep: away waits, back after leaving restores, a gone origin drops", [parkedDraftStep("away", false), parkedDraftStep("back", true), parkedDraftStep("back", false), parkedDraftStep("gone", true)], [
    { action: "wait", hasLeft: true },
    { action: "restore", hasLeft: true },
    { action: "wait", hasLeft: false },
    { action: "drop", hasLeft: true },
  ]);
  const confirmRows = A9_STATES.map(([, state]) => viaPark(() => confirmRestores(state, 2027, 4)).at(-1));
  check("A9 confirm draft for the payoff month (May): restored before and after the revert, dropped while paid off", confirmRows, ["restored", "dropped", "restored"]);
  const payRows = A9_STATES.map(([, state]) => viaPark(() => payRestores(state, 2027, 4, undefined)).at(-1));
  check("A9 pay draft for a new May payment: restored before and after the revert, dropped while paid off", payRows, ["restored", "dropped", "restored"]);
  const editRows = A9_STATES.map(([, state]) => viaPark(() => payRestores(state, 2027, 4, A9.payoffRowId)).at(-1));
  check("A9 pay draft editing the payoff payment: restored only while that payment is live (never a reversed one)", editRows, ["dropped", "restored", "dropped"]);
  check("A9 the payoff row the draft edits is the 'Early payoff' card charge, reversed by the revert", [
    A9.paidOff.rows.at(-1).note,
    A9.paidOff.rows.at(-1).accountId,
    A9.reverted.rows.filter((r) => r.kind === "reversal" && r.reversesId === A9.payoffRowId).length,
  ], ["Early payoff", "C", 1]);
  // The card bill draft: the June bill holds only the payoff charge, so it is live while paid off and nothing once reverted.
  const days = sweepAfter(A9.reverted).slice(0, 46);
  const drafts = { clean: cardBillDraft(), "typed amount": cardBillDraft({ isAmountDirty: true }, { amount: "1000.00" }) };
  const expected = {
    clean: { "before the payoff": null, "paid off early": ["33333.28", "33333.28"], "payoff reverted": null },
    "typed amount": { "before the payoff": null, "paid off early": ["33333.28", "1000.00"], "payoff reverted": null },
  };
  for (const [draftName, draft] of Object.entries(drafts)) {
    for (const [stateName, state] of A9_STATES) {
      sweep(`A9 cardBill draft (${draftName}) on the June bill ${stateName}`, sweepAfter(state).slice(0, 46), (today) => {
        const got = cardBillRestores(state, today, draft);
        return show(got) === show(expected[draftName][stateName]) ? null : { got, expected: expected[draftName][stateName] };
      });
    }
  }
  sweep("A9 cardBill draft on the May bill (settled before the payoff): dropped in every state", days, (today) => {
    const got = A9_STATES.map(([, state]) => cardBillRestores(state, today, cardBillDraft({ bill: { accountId: "C", year: 2027, month: 4 } }), { year: 2027, month: 4 }));
    return show(got) === show([null, null, null]) ? null : got;
  });
  const flowSource = readFileSync(new URL("context/PayFlowContext.tsx", root), "utf8");
  const paySheetSource = readFileSync(new URL("components/PaySheet.tsx", root), "utf8");
  const cardBillSource = readFileSync(new URL("components/accounts/CardBillSheet.tsx", root), "utf8");
  check("A9 pins: the three restores are the functions checked above", [
    /case "pay":\s+paySheetRef\.current\?\.restore\(parked\.draft\)/.test(flowSource),
    /case "confirm":\s+restorePayConfirm\(parked\.target\)/.test(flowSource),
    /case "cardBill":\s+cardBillSheetRef\.current\?\.restore\(parked\.draft\)/.test(flowSource),
    /canRestorePayConfirm\(\{\s+isPaid: getMonthStatus\(fresh\.id, year, month\) === "paid",\s+bill: getBillProgress\(fresh, year, month\)\.bill,/.test(flowSource),
    /resolvePayPaymentId\(\{ requestedId: draft\.target\.paymentId, paymentIds, isPaid \}\) !== draft\.target\.paymentId/.test(paySheetSource),
    /restoreCardBillDraft\(\{\s+draft,\s+account,\s+statement,/.test(cardBillSource),
  ], [true, true, true, true, true, true]);
}

// The refused-payment rule (#198 / payment-refusal-check): a refusal alerts but is never logged as an error. A payoff is a
// card charge (planPayoff's only input names the plan's card), which findOverdraft never refuses, so its refusals are
// BillPaymentErrors; a normal bill payment's refusal is an OverdraftError from the debit account. Both classify alike.
{
  const refusalOf = async (fn) => {
    const error = await caught(fn);
    return error === null ? "resolved" : [error.constructor.name, isPaymentRefusal(error)];
  };
  const fresh = (extra = {}) => contextOf({ state: Q4, now: WRITE_AT, ...extra });
  check("A9 refusal: a payoff that cannot go through is a BillPaymentError, classified as a refusal", [
    await refusalOf(() => fresh().payOffInstallment("gone", { amount: 100, paidAt: PAID_AT })),
    await refusalOf(() => fresh({ accounts: [BPI] }).payOffInstallment("p", { amount: 33333.28, paidAt: PAID_AT })),
    await refusalOf(() => fresh().payOffInstallment("p", { amount: 0, paidAt: PAID_AT })),
    await refusalOf(() => contextOf({ state: SKIPPED_FEB, now: WRITE_AT }).payOffInstallment("p", { amount: 33333.28, paidAt: PAID_AT })),
    await refusalOf(() => fresh().payOffInstallment("p", { amount: 33333.28, paidAt: iso(2027, 5, 20) })),
  ], Array(5).fill(["BillPaymentError", true]));
  check("A9 refusal: reopening a plan that is not paid off early is a refusal too", await refusalOf(() => fresh().reopenPlan(expenseOf(Q4, "p"))), ["BillPaymentError", true]);
  const transactions = inEffectTransactions(THIRD);
  const debit = findOverdraft({ accounts: ACCOUNTS, transactions, changes: [{ accountId: "bpi", amount: -33333.28 }] });
  check("A9 refusal: a bill payment the debit account cannot cover is an OverdraftError, classified as a refusal", [
    debit === undefined ? null : [debit.account.id, toCents(debit.shortfall)],
    isPaymentRefusal(new OverdraftError({ ...debit, available: 18500 })),
  ], [["bpi", 1483328], true]);
  check("A9 refusal: the payoff's card charge is never an overdraft, even with an empty debit account, so it is never refused as one", [
    findOverdraft({ accounts: ACCOUNTS, transactions: [], changes: [{ accountId: "C", amount: 33333.28 }] }),
    await refusalOf(() => fresh().payOffInstallment("p", { amount: 33333.28, paidAt: PAID_AT })),
  ], [undefined, "resolved"]);
  const payoffSheet = readFileSync(new URL("components/expenses/PayOffInstallmentSheet.tsx", root), "utf8");
  check("A9 refusal: the payoff sheet alerts the failure and never logs it (no console.error)", [/alertFailure\("Couldn't pay off early", e\)/.test(payoffSheet), /console\.error/.test(payoffSheet)], [true, false]);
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
  const versionInSource = Number(readFileSync(new URL("constants/backup.ts", root), "utf8").match(/BACKUP_VERSION = (\d+);/)?.[1]);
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
  // The edit form's fields (app/expense/add.tsx onSubmit); editForm mirrors that key set with the plan keys undefined,
  // which planFieldsForUpdate reads as omitted. db-6.8 submit (below) runs the form's real submit rule.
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
    installmentTotal: undefined,
    installmentMonths: undefined,
    ...extra,
  });
  check("db-6.8 editForm has the edit form's keys", Object.keys(editForm(plan)).sort(), formKeys);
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

  // p2-rev (A19): a new plan's revision columns are what a fresh insert stores (scheduleOf derives the same end).
  const revision = installmentRevision(null, emptyLedger, { total: 50000, months: 12, startYear: 2027, startMonth: 0 });
  const revised = newExpense(fields({ name: "Work Laptop", ...revision, endYear: null, endMonth: null }));
  await insert(db, revised);
  const planColumns = (r) => [r.endYear, r.endMonth, r.installmentMonths, r.installmentTotal, r.amount];
  check("p2-rev new-plan revision === a fresh insert row's plan columns", planColumns(row(await rowsNow(), revised.id)), planColumns(revision));
  // A paid-off-early plan (end capped at Apr) edited with no plan keys keeps every plan column, in the DB and in state.
  check("p2-rev keyless edit of a paid-off-early plan keeps every plan column", await editedRow({ name: "R1", endYear: 2027, endMonth: 3 }, [{}]), [12, 50000, 2027, 3]);
  check("p2-rev keyless edit of a paid-off-early plan: merged state === DB row", scheduleFields(edited.get("R1").merged), scheduleFields(edited.get("R1").stored));

  // db-6.8 submit (A12): app/expense/add.tsx onSubmit, from `const isVar` up to the monthly amount, run as shipped,
  // with `plan.saveFields` taken from utils/useInstallmentPlanForm.ts as shipped over the real planSaveFields.
  // Fixed / Variable on a non-plan: plan keys present and undefined. Leaving a plan: null. Installment mode: explicit
  // values. Installment mode on a locked plan: the stored start, amount / end / total / months undefined (kept).
  const { parseReminder } = await import("../utils/reminders.ts");
  const { stampPickedDay } = await import("../utils/dates/stampPickedDay.ts");
  const { planSaveFields } = await import("../utils/expenses/installments/planSaveFields.ts");
  const hookSource = readFileSync(new URL("utils/useInstallmentPlanForm.ts", root), "utf8");
  const saveFieldsStart = hookSource.indexOf("  function saveFields(");
  const saveFieldsCode = stripTypeScriptTypes(hookSource.slice(saveFieldsStart, hookSource.indexOf("\n  }\n", saveFieldsStart) + 4));
  const saveFieldsOf = new Function("scope", `with (scope) {\n${saveFieldsCode}\nreturn saveFields;\n}`);
  const submitStart = addSource.indexOf("const isVar = ");
  const submitCode = stripTypeScriptTypes(addSource.slice(submitStart, addSource.indexOf("const monthlyAmount = ", submitStart)));
  const submitBlock = new Function("scope", `with (scope) {\n${submitCode}\nreturn { ...fields, ...planFields };\n}`);
  const formCard = { id: "c", dueDay: 25 };
  const submitted = ({ editing = null, mode, locked = false }) =>
    submitBlock(
      scopeOf({
        isRegular: editing ? editing.recurrence === "one-off" : false,
        data: {
          amountMode: mode,
          amount: "4166.66",
          hasEndDate: false,
          endDate: "2027-12-01",
          startDate: "2027-01-01",
          category: "Shopping",
          recurrence: "monthly",
          dueDay: "25",
          notes: "",
          reminderDaysBefore: "",
          paidDate: null,
          accountId: "c",
          installmentMonthly: "4166.67",
          installmentTotal: "50000",
          installmentMonths: "12",
        },
        editingExpense: editing,
        plan: {
          saveFields: saveFieldsOf(
            scopeOf({ planSaveFields, editingPlan: editing && isInstallment(editing) ? editing : null, isTotalMonthsLocked: locked, payCard: formCard })
          ),
        },
        payCard: formCard,
        isInstallment,
        parseReminder,
        stampPickedDay,
        dayjs,
      })
    );
  // undefined spelled out: the FAIL line's JSON would print it as null.
  const shown = (value) => (value === undefined ? "undefined" : value);
  const planKeysOf = (payload) => [
    "installmentTotal" in payload,
    "installmentMonths" in payload,
    shown(payload.installmentTotal),
    shown(payload.installmentMonths),
  ];
  const pick = (payload, keys) => Object.fromEntries(keys.map((key) => [key, shown(payload[key])]));
  const plainBill = newExpense(fields({ name: "Rent", installmentMonths: null, installmentTotal: null }));
  const storedPlan = newExpense(fields({ name: "Running plan", endYear: 2027, endMonth: 11 }));
  const paidOffPlan = newExpense(fields({ name: "Paid-off plan", endYear: 2027, endMonth: 4 }));
  check("db-6.8 submit: Fixed edit of a non-plan → plan keys sent as undefined", planKeysOf(submitted({ editing: plainBill, mode: "fixed" })), [true, true, "undefined", "undefined"]);
  check("db-6.8 submit: Variable edit of a non-plan → plan keys sent as undefined", planKeysOf(submitted({ editing: plainBill, mode: "variable" })), [true, true, "undefined", "undefined"]);
  check("db-6.8 submit: a new Fixed bill → plan keys sent as undefined", planKeysOf(submitted({ mode: "fixed" })), [true, true, "undefined", "undefined"]);
  check("db-6.8 submit: a plan switched to Fixed (leaving it) → null", planKeysOf(submitted({ editing: storedPlan, mode: "fixed" })), [true, true, null, null]);
  check("db-6.8 submit: a plan switched to Variable (leaving it) → null", planKeysOf(submitted({ editing: storedPlan, mode: "variable" })), [true, true, null, null]);
  // Leaving a plan with no end date also clears its derived end explicitly (null, not undefined → kept).
  const leavingKeys = ["amount", "isVariable", "endYear", "endMonth", "installmentTotal", "installmentMonths"];
  check(
    "db-6.8 submit: plan → Fixed sends its amount and an explicit null end / total / months",
    pick(submitted({ editing: storedPlan, mode: "fixed" }), leavingKeys),
    { amount: 4166.66, isVariable: false, endYear: null, endMonth: null, installmentTotal: null, installmentMonths: null }
  );
  check(
    "db-6.8 submit: plan → Variable sends no amount and an explicit null end / total / months",
    pick(submitted({ editing: storedPlan, mode: "variable" }), leavingKeys),
    { amount: null, isVariable: true, endYear: null, endMonth: null, installmentTotal: null, installmentMonths: null }
  );
  const explicit = {
    isVariable: false,
    amount: 4166.67,
    startYear: 2027,
    startMonth: 0,
    installmentTotal: 50000,
    installmentMonths: 12,
    endYear: null,
    endMonth: null,
    recurrence: "monthly",
    dueDay: 25,
    reminderDaysBefore: null,
  };
  check("db-6.8 submit: Installment mode on a new bill → explicit plan values", pick(submitted({ mode: "installment" }), Object.keys(explicit)), explicit);
  check("db-6.8 submit: Installment mode on a running plan → explicit plan values", pick(submitted({ editing: storedPlan, mode: "installment" }), Object.keys(explicit)), explicit);
  const lockedKeys = ["amount", "startYear", "startMonth", "endYear", "endMonth", "installmentTotal", "installmentMonths"];
  check(
    "db-6.8 submit: a locked plan (paid off early) → stored start; amount / end / total / months undefined",
    pick(submitted({ editing: { ...paidOffPlan, startYear: 2026, startMonth: 10 }, mode: "installment", locked: true }), lockedKeys),
    {
      amount: "undefined",
      startYear: 2026,
      startMonth: 10,
      endYear: "undefined",
      endMonth: "undefined",
      installmentTotal: "undefined",
      installmentMonths: "undefined",
    }
  );
  check(
    "db-6.8 submit: a locked plan (no months left) sends no end, so the stored one is kept",
    pick(submitted({ editing: storedPlan, mode: "installment", locked: true }), ["amount", "endYear", "endMonth", "installmentTotal", "installmentMonths"]),
    { amount: "undefined", endYear: "undefined", endMonth: "undefined", installmentTotal: "undefined", installmentMonths: "undefined" }
  );
  // planSaveFields directly: an unlocked plan sends explicit plan keys (per-month amount, end left to the db); a locked
  // one sends none, keeping only the stored start. Leaving plan mode never reaches it: add.tsx's `isLeavingPlan` nulls.
  const planValues = { installmentTotal: "48000", installmentMonthly: "3916.66", installmentMonths: "18" };
  check("db-6.8 submit: the hook's saveFields block was found", saveFieldsStart > 0 && saveFieldsCode.includes("planSaveFields("), true);
  check("db-6.8 planSaveFields unlocked → explicit total / months / per-month amount, end null", planSaveFields({ values: planValues, lockedPlan: null, dueDay: 7 }), {
    isVariable: false,
    amount: 3916.66,
    installmentTotal: 48000,
    installmentMonths: 18,
    endYear: null,
    endMonth: null,
    recurrence: "monthly",
    dueDay: 7,
    reminderDaysBefore: null,
  });
  const lockedSave = planSaveFields({ values: planValues, lockedPlan: { ...paidOffPlan, startYear: 2026, startMonth: 10 }, dueDay: 7 });
  check("db-6.8 planSaveFields locked → stored start only, every plan key present and undefined", [Object.keys(lockedSave).sort(), pick(lockedSave, Object.keys(lockedSave).sort())], [
    ["amount", "endMonth", "endYear", "installmentMonths", "installmentTotal", "startMonth", "startYear"],
    { amount: "undefined", endMonth: "undefined", endYear: "undefined", installmentMonths: "undefined", installmentTotal: "undefined", startMonth: 10, startYear: 2026 },
  ]);
  check(
    "db-6.8 submit: leaving plan mode sends installmentTotal / installmentMonths explicit null (clears the plan)",
    pick(submitted({ editing: storedPlan, mode: "fixed" }), ["installmentTotal", "installmentMonths"]),
    { installmentTotal: null, installmentMonths: null }
  );
  // The payloads through the real update and the context's merge: leaving clears, a locked plan keeps its columns.
  const submittedRow = async (expense, payload) => {
    await insert(db, expense);
    await update(db, expense.id, payload);
    const r = row(await rowsNow(), expense.id);
    const merged = { ...expense, ...payload, ...planFieldsForUpdate(expense, payload) };
    return [[...plans(r), ...ends(r)], scheduleFields(merged), scheduleFields(r)];
  };
  const [leftRow, leftMerged, leftStored] = await submittedRow(newExpense(fields({ name: "Leaving plan" })), {
    ...submitted({ editing: storedPlan, mode: "fixed" }),
    name: "Leaving plan",
  });
  check("db-6.8 submit: leaving a plan clears it in the DB", leftRow, cleared);
  check("db-6.8 submit: leaving a plan: merged state === DB row", leftMerged, leftStored);
  // The locked payload (amount and end undefined) is only ever saved through updateExpense: see p2-db below.

  // p2-db (A74, A47): every plan writer through the context harness over the real db/expenseWrites, state === DB row.
  const expenseWrites = await import("../db/expenseWrites.ts");
  const expenseMonthsDb = await import("../db/expenseMonths.ts");
  const accountTransactionsDb = await import("../db/accountTransactions.ts");
  const accountsDb = await import("../db/accounts.ts");
  const dbWrites = {
    setPlanState: expenseWrites.setPlanState,
    setMonthState: expenseWrites.setMonthState,
    insertExpense: expenseWrites.insertExpense,
    editExpense: expenseWrites.editExpense,
  };
  const loadState = async () => ({
    expenses: await getAll(),
    ...monthMaps(await expenseMonthsDb.getAll()),
    rows: await accountTransactionsDb.getAll(),
  });
  const h = contextOf({ state: await loadState(), accounts: await accountsDb.getAll(), now: WRITE_AT, writes: dbWrites });
  const accountRow = (r) => [r.id, r.kind, r.accountId, r.amount, r.reversesId ?? null, r.expenseId, r.cycleYear, r.cycleMonth, r.note ?? null, r.createdAt];
  const planIds = new Set();
  const planSlice = ({ expenses, monthStatuses, monthAmounts, monthPaidAts, rows }) => {
    const months = Object.keys(monthStatuses)
      .filter((key) => planIds.has(key.split("|")[0]))
      .sort()
      .map((key) => [key, monthStatuses[key], monthAmounts[key] ?? null, monthPaidAts[key] ?? null]);
    return {
      expenses: byId(expenses.filter((e) => planIds.has(e.id))),
      months,
      rows: rows
        .filter((r) => planIds.has(r.expenseId))
        .map(accountRow)
        .sort((x, y) => x[0].localeCompare(y[0])),
    };
  };
  const stateMatchesDb = async (writer) => {
    check(`p2-db ${writer}: state === DB (expense rows, months, card rows)`, planSlice(h.sim()), planSlice(await loadState()));
  };
  const added = async (name) => {
    await h.addExpense(fields({ name }));
    const expense = h.store.expense.expenses.find((e) => e.name === name);
    planIds.add(expense.id);
    return expense.id;
  };
  const markPaid = async (id, month) => {
    const expense = h.expenseOf(id);
    const amount = billProgressOf(expense, 2027, month, h.ledger()).left;
    const paidAt = iso(2027, month, 25);
    await h.commitMonth(id, 2027, month, { status: "paid", amount, paidAt }, {
      payments: { expenseId: id, cycleYear: 2027, cycleMonth: month, inputs: [{ accountId: "c", amount, note: null, createdAt: paidAt }] },
    });
  };
  const dbColumns = async (id) => columnsOf(row(await rowsNow(), id));

  const paidOffId = await added("Payoff plan");
  await stateMatchesDb("addExpense");
  for (const month of [0, 1, 2, 3]) {
    await markPaid(paidOffId, month);
  }
  await stateMatchesDb("mark paid ×4 (commitMonth)");
  await h.payOffInstallment(paidOffId, { amount: installmentProgress(h.expenseOf(paidOffId), h.ledger()).remainingAmount, paidAt: PAID_AT });
  await stateMatchesDb("payOffInstallment");
  check("p2-db payoff: DB columns capped at May, months kept", await dbColumns(paidOffId), [2027, 4, 12, 50000, 4166.66]);
  const paidOffRow = row(await rowsNow(), paidOffId);
  check("p2-db payoff: the DB row has no cycle after May", [hasCycleIn(paidOffRow, 2027, 5), installmentCycles(paidOffRow).length], [false, 5]);
  h.store.now = at(2027, 4, 20, 13);
  const undoDbReopen = await h.unpayMonth(paidOffId, 2027, 4);
  await stateMatchesDb("unpayMonth → reopen");
  check("p2-db reopen: DB columns back to the scheduled end", await dbColumns(paidOffId), [2027, 11, 12, 50000, 4166.66]);
  await undoDbReopen();
  await stateMatchesDb("undo of the reopen");
  check("p2-db undo of the reopen: DB columns capped again", await dbColumns(paidOffId), [2027, 4, 12, 50000, 4166.66]);
  h.store.now = WRITE_AT;

  const undoneId = await added("Undone payoff plan");
  for (const month of [0, 1, 2, 3]) {
    await markPaid(undoneId, month);
  }
  const undoDbPayoff = await h.payOffInstallment(undoneId, { amount: 33333.28, paidAt: PAID_AT });
  await stateMatchesDb("payOffInstallment (second plan)");
  await undoDbPayoff();
  await stateMatchesDb("undo of the payoff");
  check("p2-db undo of the payoff: DB columns back, payoff row gone", [await dbColumns(undoneId), h.accounts.getPayments(undoneId, 2027, 4)], [[2027, 11, 12, 50000, 4166.66], []]);

  const endedId = await added("Ended plan");
  await markPaid(endedId, 0);
  await h.endInstallmentPlan(endedId);
  await stateMatchesDb("endInstallmentPlan at month 1");
  check("p2-db end at month 1: DB row is a plain finished bill", await dbColumns(endedId), [2027, 0, null, null, 4166.74]);

  const editInput = (id, extra) => {
    const { id: storedId, createdAt, ...rest } = h.expenseOf(id);
    return { ...rest, ...extra };
  };
  await h.updateExpense(paidOffId, editInput(paidOffId, { installmentTotal: 60000, installmentMonths: 12 }));
  await stateMatchesDb("updateExpense of a locked plan");
  check("p2-db updateExpense of a paid-off plan keeps its DB columns", await dbColumns(paidOffId), [2027, 4, 12, 50000, 4166.66]);
  // The form's locked payload (db-6.8 submit) through the same writer: the context fills in the stored plan columns.
  const lockedStored = h.expenseOf(paidOffId);
  await h.updateExpense(paidOffId, {
    ...submitted({ editing: lockedStored, mode: "installment", locked: true }),
    name: lockedStored.name,
    accountId: lockedStored.accountId,
  });
  await stateMatchesDb("updateExpense with the form's locked payload");
  check("db-6.8 submit: a locked plan's payload keeps 12 / 50000 / (2027, 4) and its amount in the DB", await dbColumns(paidOffId), [2027, 4, 12, 50000, 4166.66]);
  check("db-6.8 submit: a locked plan's payload keeps its stored start", [h.expenseOf(paidOffId).startYear, h.expenseOf(paidOffId).startMonth], [lockedStored.startYear, lockedStored.startMonth]);
  await h.updateExpense(undoneId, editInput(undoneId, { installmentTotal: 60000, installmentMonths: 12 }));
  await stateMatchesDb("updateExpense with a revision");
  check("p2-db updateExpense revises a running plan's DB total", (await dbColumns(undoneId))[3], 60000);

  // Backup round trip of the paid-off and the month-1-ended plans, payoff row included.
  const kept = new Set([paidOffId, endedId]);
  const keptSlice = (snapshot) => {
    const all = planSlice(snapshot);
    return {
      expenses: all.expenses.filter((e) => kept.has(e.id)),
      months: all.months.filter(([key]) => kept.has(key.split("|")[0])),
      rows: all.rows.filter((r) => kept.has(r[5])),
    };
  };
  const beforeBackup = keptSlice(await loadState());
  check("p2-db the round trip covers the payoff row", beforeBackup.rows.some((r) => r[1] === "payment" && r[8] === "Early payoff" && r[7] === 4), true);
  await exportBackup();
  const backupUri = [...globalThis.__recurFiles.keys()].filter((uri) => uri.startsWith("file:///recur-cache/recur-backup-")).at(-1);
  const planBackup = JSON.parse(globalThis.__recurFiles.get(backupUri));
  check("p2-db backup version 13", planBackup.version, 13);
  const keptIds = [...kept];
  const placeholders = keptIds.map(() => "?").join(", ");
  await db.runAsync(`DELETE FROM account_transactions WHERE kind = 'reversal' AND expense_id IN (${placeholders})`, keptIds);
  await db.runAsync(`DELETE FROM account_transactions WHERE expense_id IN (${placeholders})`, keptIds);
  await db.runAsync(`DELETE FROM expense_months WHERE expense_id IN (${placeholders})`, keptIds);
  await db.runAsync(`DELETE FROM expenses WHERE id IN (${placeholders})`, keptIds);
  check("p2-db the plans are gone before the import", keptSlice(await loadState()), { expenses: [], months: [], rows: [] });
  await importFrom(planBackup);
  check("p2-db backup round trip: the paid-off and ended plans, months and card rows come back as exported", keptSlice(await loadState()), beforeBackup);
}

console.log(`card-installments-check: ${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.log(`failed: ${failures.join(", ")}`);
  process.exit(1);
}
