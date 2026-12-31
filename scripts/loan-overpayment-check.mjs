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
const { planPaymentEdit } = await import("../utils/loans/planPaymentEdit.ts");
const { paymentEditNotices } = await import("../utils/loans/paymentEditNotices.ts");
const { excessesBrokenBy } = await import("../utils/loans/excessesBrokenBy.ts");
const { loanIncomeRoute } = await import("../utils/loans/loanIncomeRoute.ts");
const { isExcessFolded } = await import("../utils/loans/isExcessFolded.ts");
const { findRepayment } = await import("../utils/loans/findRepayment.ts");
const { groupRepayments } = await import("../utils/loans/groupRepayments.ts");
const { summarizeLoan } = await import("../utils/loans/summarizeLoan.ts");
const { findOverdraft } = await import("../utils/accounts/findOverdraft.ts");
const { planPaymentRemoval } = await import("../utils/loans/planPaymentRemoval.ts");
const { buildReversal } = await import("../utils/reversals/buildReversal.ts");
const { deletePaymentMessage } = await import("../utils/loans/deletePaymentMessage.ts");
const { revertPaymentMessage } = await import("../utils/loans/revertPaymentMessage.ts");
const { revertRepaymentMessage } = await import("../utils/loans/revertRepaymentMessage.ts");
const { deleteLoanMessage } = await import("../utils/loans/deleteLoanMessage.ts");
const { revertLoanMessage } = await import("../utils/loans/revertLoanMessage.ts");

// Zone-less local timestamps, so the day buckets never depend on the machine's timezone.
const T = "2026-12-05";
const txn = (id, over = {}) => ({
  id,
  accountId: "bpi",
  kind: "loan_in",
  amount: 100,
  expenseId: null,
  cycleYear: null,
  cycleMonth: null,
  transferId: null,
  note: null,
  category: null,
  loanId: "S1",
  reversesId: null,
  repaymentId: null,
  createdAt: "2026-11-04T10:00:00",
  ...over,
});
const loanRow = (id, over = {}) => ({
  id,
  borrower: "Ana",
  principal: 500,
  accountId: "bpi",
  lentAt: "2026-10-05",
  interest: { type: "monthly_balance", rate: 2 },
  note: null,
  createdAt: "2026-10-05T00:00:00",
  revertedAt: null,
  ...over,
});
const S1 = loanRow("S1");
// A repayment over two loans: M2 was lent first, so M1 is the last loan and carries the Overpayment income.
const M1 = loanRow("M1", { interest: { type: "none" } });
const M2 = loanRow("M2", { principal: 300, lentAt: "2026-09-01", interest: { type: "none" } });

const group = (rows, loans) => groupRepayments({ transactions: rows, loans, summaries: {} });
const planFor = ({ rows, loans, paymentId, next }) => {
  const repayments = group(rows, loans);
  return planPaymentEdit({
    repayment: findRepayment(repayments, paymentId),
    repayments,
    paymentId,
    next,
    paymentsOf: (loanId) => rows.filter((t) => t.loanId === loanId && t.kind === "loan_in"),
    today: T,
  });
};
// What the form saves: the edited payment, the income when the plan moves it, and the incomes it deletes.
const applyPlan = (rows, paymentId, next, plan) =>
  rows
    .filter((t) => !plan.alsoDeleted.some(({ id }) => id === t.id))
    .map((t) => {
      if (t.id === paymentId) {
        return { ...t, ...next };
      }
      if (plan.excess.kind === "update" && t.id === plan.excess.excess.id) {
        return { ...t, accountId: plan.excess.accountId, createdAt: plan.excess.createdAt };
      }
      return t;
    });
const foldedIn = (rows, loans) => {
  const [repayment] = group(rows, loans);
  return isExcessFolded({ excessAt: repayment.excess.createdAt, paidAt: repayment.paidAt });
};
const settledOn = (loan, payments) => summarizeLoan({ loan, payments, today: T }).isSettled;

// ── Single loan: S1 settles with ₱500 on 11-04 and ₱50 of the payment is overpayment income.
const pay = txn("p1", { repaymentId: "R1", amount: 500 });
const income = txn("e1", { kind: "income", repaymentId: "R1", amount: 50, createdAt: "2026-11-04T10:00:01" });
const single = [pay, income];
const nextOf = (over = {}) => ({ accountId: pay.accountId, amount: pay.amount, createdAt: pay.createdAt, ...over });

// 1. Lowering the payment below the balance → the borrower owes again, so the income goes.
assert.equal(settledOn(S1, [pay]), true, "fixture: the ₱500 payment settles S1 on its day");
const lowered = planFor({ rows: single, loans: [S1], paymentId: "p1", next: nextOf({ amount: 100 }) });
assert.equal(lowered.excess.kind, "delete", "single loan: lowering the payment deletes the Overpayment income");
assert.equal(lowered.excess.excess, income);
assert.deepEqual(lowered.replacedIds, ["p1", "e1"], "single loan: both rows leave their accounts");
assert.deepEqual(lowered.changes, [{ accountId: "bpi", amount: 100 }], "single loan: only the lowered payment goes back in");

// 2. Moving the payment to the interest anniversary → the day's interest is charged first, so it no longer settles.
const movedForward = nextOf({ createdAt: "2026-11-05T10:00:00" });
assert.equal(settledOn(S1, [{ ...pay, ...movedForward }]), false, "fixture: ₱500 on 11-05 falls ₱10 short of the interest");
const forward = planFor({ rows: single, loans: [S1], paymentId: "p1", next: movedForward });
assert.equal(forward.excess.kind, "delete", "date moved past the interest: the income is deleted");
assert.deepEqual(forward.replacedIds, ["p1", "e1"]);

// 3. An earlier payment already settled S1, so lowering the later flagged payment keeps the income.
const p0 = txn("p0", { amount: 500, createdAt: "2026-10-20T10:00:00" });
const later = txn("p1", { repaymentId: "R1", amount: 50 });
const backdated = [p0, later, income];
assert.equal(summarizeLoan({ loan: S1, payments: [p0, later], today: T }).settledBy, p0, "fixture: P0 settles S1");
const keptEarlier = planFor({ rows: backdated, loans: [S1], paymentId: "p1", next: nextOf({ amount: 10 }) });
assert.equal(keptEarlier.excess.kind, "keep", "backdated earlier payoff: lowering the later payment keeps the income");
assert.deepEqual(keptEarlier.replacedIds, ["p1"]);

// 4–5. Several loans: the income is linked to the last loan (M1).
const pM2 = txn("p2", { repaymentId: "R2", loanId: "M2", amount: 300, accountId: "cash", createdAt: "2026-11-04T10:00:00" });
const pM1 = txn("p1", { repaymentId: "R2", loanId: "M1", amount: 500, createdAt: "2026-11-04T10:00:01" });
const incomeM = txn("e1", {
  kind: "income",
  repaymentId: "R2",
  loanId: "M1",
  amount: 50,
  createdAt: "2026-11-04T10:00:02",
});
const multi = [pM2, pM1, incomeM];
const [multiRepayment] = group(multi, [M1, M2]);
assert.equal(multiRepayment.excess, incomeM, "fixture: the income belongs to the repayment");
assert.deepEqual(
  multiRepayment.payments.map(({ txn: t }) => t.id),
  ["p2", "p1"],
  "fixture: M2 (lent first) sorts before M1"
);
assert.equal(foldedIn(multi, [M1, M2]), true, "fixture: the income is folded into the repayment before any edit");

// 4. Lowering the earlier loan's payment reopens that loan.
const earlierLowered = planFor({
  rows: multi,
  loans: [M1, M2],
  paymentId: "p2",
  next: { accountId: "cash", amount: 100, createdAt: pM2.createdAt },
});
assert.equal(earlierLowered.excess.kind, "delete", "multi loan: lowering the earlier loan's payment deletes the income of the last loan");
assert.deepEqual(earlierLowered.replacedIds, ["p2", "e1"]);

// 5a. Date and account of the last loan's payment: the income follows both and stays folded.
const lastNext = { accountId: "gcash", amount: 500, createdAt: "2026-11-06T10:00:00" };
const followed = planFor({ rows: multi, loans: [M1, M2], paymentId: "p1", next: lastNext });
assert.equal(followed.excess.kind, "update", "multi loan: re-dating and re-accounting the last payment updates the income");
assert.equal(followed.excess.accountId, "gcash");
assert.equal(followed.excess.createdAt, "2026-11-06T10:00:00");
assert.deepEqual(followed.replacedIds, ["p1", "e1"]);
assert.deepEqual(followed.changes, [
  { accountId: "gcash", amount: 500 },
  { accountId: "gcash", amount: 50 },
]);
const followedRows = applyPlan(multi, "p1", lastNext, followed);
assert.equal(foldedIn(followedRows, [M1, M2]), true, "folding parity: Activity still folds the moved income into its repayment");
const [followedRepayment] = group(followedRows, [M1, M2]);
assert.equal(
  followedRepayment.excess.accountId,
  followedRepayment.payments.find(({ txn: t }) => t.loanId === followedRepayment.excess.loanId).txn.accountId,
  "the income sits on the account of the payment on its own loan"
);

// 5b. Parity negative: re-dating the last payment without the plan's update strands the income (the bug).
const unplanned = applyPlan(multi, "p1", lastNext, { excess: { kind: "keep" }, alsoDeleted: [] });
assert.equal(foldedIn(unplanned, [M1, M2]), false, "parity negative: without the update the income leaves the repayment's day");

// 5c. An earlier loan's account change leaves the income's account alone.
const earlierAccount = planFor({
  rows: multi,
  loans: [M1, M2],
  paymentId: "p2",
  next: { accountId: "gcash", amount: 300, createdAt: pM2.createdAt },
});
assert.equal(earlierAccount.excess.kind, "keep", "an earlier loan's account change keeps the income where it is");
assert.equal(earlierAccount.excess.excess.accountId, "bpi");

// 5d. An earlier loan's payment moved past the last one drags the repayment's day, and the income, with it.
const earlierLaterDay = { accountId: "cash", amount: 300, createdAt: "2026-11-07T10:00:00" };
const draggedDay = planFor({ rows: multi, loans: [M1, M2], paymentId: "p2", next: earlierLaterDay });
assert.equal(draggedDay.excess.kind, "update", "the repayment's day is its latest payment, so the income follows it");
assert.equal(draggedDay.excess.createdAt, "2026-11-07T10:00:00");
assert.equal(draggedDay.excess.accountId, "bpi", "an earlier loan's date change leaves the income's account alone");
assert.equal(foldedIn(applyPlan(multi, "p2", earlierLaterDay, draggedDay), [M1, M2]), true);

// 5e. An earlier loan's payment moved to another day before the last one changes nothing.
const earlierSooner = planFor({
  rows: multi,
  loans: [M1, M2],
  paymentId: "p2",
  next: { accountId: "cash", amount: 300, createdAt: "2026-11-03T10:00:00" },
});
assert.equal(earlierSooner.excess.kind, "keep", "the latest payment still sets the day, so the income stays");

// 6. Amount-only edits keep the income, even when it had already drifted from its payment.
const amountOnly = planFor({ rows: single, loans: [S1], paymentId: "p1", next: nextOf({ amount: 510 }) });
assert.equal(amountOnly.excess.kind, "keep", "amount-only edit on the same day keeps the income");
assert.deepEqual(amountOnly.replacedIds, ["p1"]);
assert.deepEqual(amountOnly.changes, [{ accountId: "bpi", amount: 510 }]);
const drifted = txn("e1", {
  kind: "income",
  repaymentId: "R1",
  amount: 50,
  accountId: "gcash",
  createdAt: "2026-11-09T10:00:00",
});
const driftedPlan = planFor({ rows: [pay, drifted], loans: [S1], paymentId: "p1", next: nextOf({ amount: 510 }) });
assert.equal(driftedPlan.excess.kind, "keep", "an already-drifted income isn't repaired by an amount-only edit");
assert.deepEqual(
  paymentEditNotices({ plan: driftedPlan, borrower: "Ana", accountNameOf: String }),
  [],
  "no notice for a kept income"
);

// 6b. Already-unsettled loan (e.g. principal raised after payoff): editing the payment doesn't spuriously delete drift.
const raisedLoan = loanRow("U1", { principal: 600, interest: { type: "none" } });
const uPay = txn("up1", { loanId: "U1", repaymentId: "RU1", amount: 500 });
const uIncome = txn("ue1", { kind: "income", loanId: "U1", repaymentId: "RU1", amount: 50, createdAt: "2026-11-04T10:00:01" });
const alreadyUnsettled = planFor({
  rows: [uPay, uIncome],
  loans: [raisedLoan],
  paymentId: "up1",
  next: nextOf({ amount: 510 }),
});
assert.equal(alreadyUnsettled.excess.kind, "keep", "already-unsettled loan: raising payment keeps pre-existing excess");
assert.deepEqual(alreadyUnsettled.replacedIds, ["up1"]);
assert.deepEqual(paymentEditNotices({ plan: alreadyUnsettled, borrower: "Ana", accountNameOf: String }), []);

// 7. Nothing to decide without an income or a repayment.
const bare = txn("p1", { repaymentId: "R3", amount: 500 });
const noExcess = planFor({ rows: [bare], loans: [S1], paymentId: "p1", next: nextOf({ amount: 100 }) });
assert.deepEqual(noExcess.excess, { kind: "none" }, "a repayment without income has nothing to change");
assert.deepEqual(noExcess.replacedIds, ["p1"]);
assert.deepEqual(noExcess.changes, [{ accountId: "bpi", amount: 100 }]);
const unknown = planFor({ rows: single, loans: [S1], paymentId: "missing", next: nextOf() });
assert.deepEqual(unknown.excess, { kind: "none" }, "a payment outside every repayment has nothing to change");
assert.deepEqual(unknown.replacedIds, ["missing"]);

// ── Overdraft: findOverdraft over the plan's changes and replacedIds.
const accounts = [
  { id: "bpi", name: "BPI", type: "debit" },
  { id: "cash", name: "Cash", type: "cash" },
  { id: "gcash", name: "GCash", type: "debit" },
];
const spend = (id, accountId, amount) => ({ id, accountId, amount, kind: "expense" });
const overdraftOf = (rows, plan) =>
  findOverdraft({
    accounts,
    transactions: rows,
    changes: plan.changes,
    isReplaced: (t) => plan.replacedIds.includes(t.id),
  });

// Deleted income: the payment is on BPI, the income on Cash, and Cash has spent it.
const split = [txn("p1", { repaymentId: "R1", amount: 500 }), { ...income, accountId: "cash" }];
const spentCash = [...split, spend("x1", "bpi", 100), spend("x2", "cash", -80), spend("x3", "bpi", 1000)];
const deletePlan = planFor({ rows: split, loans: [S1], paymentId: "p1", next: nextOf({ amount: 100 }) });
assert.equal(deletePlan.excess.kind, "delete");
const deleteBlocked = overdraftOf(spentCash, deletePlan);
assert.equal(deleteBlocked.account.id, "cash", "deleting the income is blocked when its account has spent it");
assert.equal(deleteBlocked.shortfall, 80);
assert.equal(
  overdraftOf([...split, spend("x1", "bpi", 1000), spend("x2", "cash", 500)], deletePlan),
  undefined,
  "deleting the income passes when its account can cover it"
);

// Account move: the payment and its income both leave BPI for Cash.
const onBpi = [pay, income];
const movePlan = planFor({ rows: onBpi, loans: [S1], paymentId: "p1", next: nextOf({ accountId: "cash" }) });
assert.equal(movePlan.excess.kind, "update");
assert.equal(movePlan.excess.accountId, "cash");
assert.deepEqual(movePlan.changes, [
  { accountId: "cash", amount: 500 },
  { accountId: "cash", amount: 50 },
]);
const oldShort = overdraftOf([...onBpi, spend("x1", "bpi", -550), spend("x2", "cash", -80)], movePlan);
assert.equal(oldShort.account.id, "bpi", "moving the account is blocked when the old account has spent the income");
assert.equal(oldShort.shortfall, 550);
assert.equal(
  overdraftOf([...onBpi, spend("x1", "bpi", 1000), spend("x2", "cash", -80)], movePlan),
  undefined,
  "the new account only receives money, so it is never checked"
);

// Keep and amount-only: nothing leaves an account that wasn't already short.
const keepPlan = planFor({ rows: onBpi, loans: [S1], paymentId: "p1", next: nextOf({ amount: 510 }) });
assert.equal(keepPlan.excess.kind, "keep");
assert.equal(overdraftOf([...onBpi, spend("x1", "bpi", -550)], keepPlan), undefined, "a kept income is never checked");

// ── Notices: exact copy.
const accountNameOf = (id) => accounts.find((a) => a.id === id).name;
const excessOnGcash = { ...incomeM, accountId: "gcash", amount: 200, createdAt: "2026-11-04T10:00:02" };
const noticesOf = (excess, borrower, alsoDeleted = []) =>
  paymentEditNotices({ plan: { excess, alsoDeleted, replacedIds: [], changes: [] }, borrower, accountNameOf });
const notice = (edit) => noticesOf(edit, "Ana");
assert.deepEqual(notice({ kind: "delete", excess: excessOnGcash }), [
  {
    tone: "negative",
    title: "Removes ₱200.00 Overpayment income",
    subtitle: "Ana will owe again, so it comes out of GCash",
  },
]);
assert.equal(
  noticesOf({ kind: "delete", excess: excessOnGcash }, undefined)[0].subtitle,
  "They will owe again, so it comes out of GCash",
  "no borrower falls back to They"
);
const updated = (over) =>
  notice({ kind: "update", excess: excessOnGcash, accountId: "gcash", createdAt: excessOnGcash.createdAt, ...over });
assert.deepEqual(updated({ accountId: "bpi" }), [
  { tone: "accent", title: "Moves ₱200.00 Overpayment income", subtitle: "Into BPI" },
]);
assert.equal(updated({ createdAt: "2026-11-06T09:00:00" })[0].subtitle, "Dated Nov 6, 2026");
assert.equal(updated({ accountId: "bpi", createdAt: "2026-11-06T09:00:00" })[0].subtitle, "Into BPI · Dated Nov 6, 2026");
assert.equal(
  updated({ createdAt: "2026-11-04T18:30:00" })[0].subtitle,
  "",
  "a time-only change on the same day isn't a date change"
);
assert.deepEqual(notice({ kind: "none" }), []);
assert.deepEqual(notice({ kind: "keep", excess: excessOnGcash }), []);

// ── Later repayments on the same loan: editing a payment also deletes the income of another repayment it stops settling.
// N1 owes ₱500 with no interest. Q1 pays ₱400 on 11-01; Q2 pays ₱150 on 11-04 and carries ₱50 of Overpayment income.
const N1 = loanRow("N1", { interest: { type: "none" } });
const N2 = loanRow("N2", { principal: 200, lentAt: "2026-10-10", interest: { type: "none" } });
const q1 = txn("q1", { loanId: "N1", repaymentId: "Q1", amount: 400, createdAt: "2026-11-01T10:00:00" });
const q2 = txn("q2", { loanId: "N1", repaymentId: "Q2", amount: 150, createdAt: "2026-11-04T10:00:00" });
const q2Income = txn("e2", {
  kind: "income",
  loanId: "N1",
  repaymentId: "Q2",
  amount: 50,
  accountId: "gcash",
  createdAt: "2026-11-04T10:00:01",
});
const later2 = [q1, q2, q2Income];
const q1Next = (over = {}) => ({ accountId: "bpi", amount: 400, createdAt: q1.createdAt, ...over });
const editQ1 = (rows, loans, over) => planFor({ rows, loans, paymentId: "q1", next: q1Next(over) });
const ids = (rows) => rows.map(({ id }) => id);

// R3.1 Lowering an earlier payment (Q1) leaves ₱250 owed, so Q2's income goes with it.
const probe = editQ1(later2, [N1], { amount: 100 });
assert.deepEqual(probe.excess, { kind: "none" }, "R3.1: the edited repayment has no income of its own");
assert.deepEqual(probe.alsoDeleted, [q2Income], "R3.1: the later repayment's income is deleted");
assert.deepEqual(probe.replacedIds, ["q1", "e2"], "R3.1: the deleted income leaves its account in the overdraft check");
assert.deepEqual(probe.changes, [{ accountId: "bpi", amount: 100 }], "R3.1: only the lowered payment goes back in");
assert.deepEqual(
  paymentEditNotices({ plan: probe, borrower: "Ana", accountNameOf }),
  [
    {
      tone: "negative",
      title: "Removes ₱50.00 Overpayment income",
      subtitle: "Ana will owe again, so income from another payment comes out of GCash",
    },
  ],
  "R3.1: the notice names the other payment's income"
);
const afterProbe = applyPlan(later2, "q1", q1Next({ amount: 100 }), probe);
assert.equal(
  group(afterProbe, [N1]).every(({ excess }) => excess == null),
  true,
  "R3.1: no income is left once the plan is applied"
);

// R3.2 Still settles: Q1 at ₱360 plus Q2's ₱150 still pays off the loan.
const stillSettles = editQ1(later2, [N1], { amount: 360 });
assert.deepEqual(stillSettles.alsoDeleted, [], "R3.2: a lowered payment that still settles deletes nothing");
assert.deepEqual(paymentEditNotices({ plan: stillSettles, borrower: "Ana", accountNameOf }), []);
assert.deepEqual(stillSettles.replacedIds, ["q1"]);

// R3.3 Re-dating Q1: with no interest the loan stays settled; with monthly interest, crossing an anniversary reopens it.
const redatedNoInterest = editQ1(later2, [N1], { createdAt: "2026-11-06T10:00:00" });
assert.deepEqual(redatedNoInterest.alsoDeleted, [], "R3.3a: without interest, moving Q1 past Q2 keeps N1 settled");
assert.deepEqual(redatedNoInterest.excess, { kind: "none" });
// S1 (2% monthly_balance on the 5th): ₱400 on 11-01 leaves ₱100 -> ₱2 interest on 11-05 -> ₱102 on 11-06 settles S1.
const iq1 = txn("iq1", { loanId: "S1", repaymentId: "IQ1", amount: 400, createdAt: "2026-11-01T10:00:00" });
const iq2 = txn("iq2", { loanId: "S1", repaymentId: "IQ2", amount: 102, createdAt: "2026-11-06T10:00:00" });
const iq2Income = txn("ie2", {
  kind: "income",
  loanId: "S1",
  repaymentId: "IQ2",
  amount: 50,
  accountId: "gcash",
  createdAt: "2026-11-06T10:00:01",
});
assert.equal(settledOn(S1, [iq1, iq2]), true, "fixture: IQ1 + IQ2 settle S1 when IQ1 precedes the 11-05 interest");
const redatedInterest = planFor({
  rows: [iq1, iq2, iq2Income],
  loans: [S1],
  paymentId: "iq1",
  next: { accountId: "bpi", amount: 400, createdAt: "2026-11-06T10:00:00" },
});
assert.deepEqual(
  redatedInterest.alsoDeleted,
  [iq2Income],
  "R3.3b: moving IQ1 past the interest anniversary leaves ₱8 unpaid and deletes IQ2's income"
);
assert.deepEqual(redatedInterest.excess, { kind: "none" });

// R3.4 Raising Q1 or moving it earlier can only help Q2 settle.
assert.deepEqual(editQ1(later2, [N1], { amount: 450 }).alsoDeleted, [], "R3.4: a raised payment deletes nothing");
assert.deepEqual(
  editQ1(later2, [N1], { createdAt: "2026-10-30T10:00:00" }).alsoDeleted,
  [],
  "R3.4: an earlier date deletes nothing"
);

// R3.5 Drift left alone: Q2 already failed to settle before the edit, so the edit didn't cause it.
const driftedLater = [q1, { ...q2, amount: 50 }, q2Income];
const leftAlone = editQ1(driftedLater, [N1], { amount: 300 });
assert.deepEqual(leftAlone.alsoDeleted, [], "R3.5: income that already failed before the edit is left alone");
assert.deepEqual(leftAlone.replacedIds, ["q1"]);
assert.equal(
  overdraftOf([...driftedLater, spend("x1", "bpi", 1000), spend("x2", "gcash", -20)], leftAlone),
  undefined,
  "R3.5: an unrelated edit isn't blocked by an account the user didn't touch"
);

// R3.6 A later repayment over two loans: its income is linked to its last loan (N2), but breaks through N1.
const split2 = [
  txn("s1", { loanId: "N1", repaymentId: "Q3", amount: 150, createdAt: "2026-11-04T10:00:00" }),
  txn("s2", { loanId: "N2", repaymentId: "Q3", amount: 200, accountId: "cash", createdAt: "2026-11-04T10:00:01" }),
  txn("e3", {
    kind: "income",
    loanId: "N2",
    repaymentId: "Q3",
    amount: 50,
    accountId: "gcash",
    createdAt: "2026-11-04T10:00:02",
  }),
];
const splitRepayment = group([q1, ...split2], [N1, N2]).find(({ id }) => id === "Q3");
assert.equal(splitRepayment.payments.length, 2, "fixture: Q3 pays two loans");
assert.equal(splitRepayment.excess.loanId, "N2", "fixture: the income is linked to the last loan");
const splitPlan = editQ1([q1, ...split2], [N1, N2], { amount: 100 });
assert.deepEqual(ids(splitPlan.alsoDeleted), ["e3"], "R3.6: reopening N1 deletes the income linked to N2");
assert.deepEqual(splitPlan.replacedIds, ["q1", "e3"]);
assert.deepEqual(
  editQ1([q1, ...split2], [N1, N2], { amount: 360 }).alsoDeleted,
  [],
  "R3.6: it stays while N1 still settles through Q3"
);

// R3.7 Overdraft: the later income's account must cover its removal.
const short = [...later2, spend("x1", "bpi", 1000), spend("x2", "gcash", -20)];
const shortfall = overdraftOf(short, probe);
assert.equal(shortfall.account.id, "gcash", "R3.7: the later income's account is checked");
assert.equal(shortfall.shortfall, 20, "R3.7: ₱30 left on GCash can't give back ₱50");
assert.equal(
  overdraftOf([...later2, spend("x1", "bpi", 1000), spend("x2", "gcash", 500)], probe),
  undefined,
  "R3.7: it passes when the account can cover it"
);

// R3.8 Notices combine: removal first, then the move; amounts add up and account names are unique.
const onBpiIncome = { ...q2Income, id: "e4", amount: 30, accountId: "bpi" };
const onCashIncome = { ...q2Income, id: "e5", amount: 10.5, accountId: "cash" };
const moveEdit = { kind: "update", excess: excessOnGcash, accountId: "bpi", createdAt: excessOnGcash.createdAt };
assert.deepEqual(
  noticesOf(moveEdit, "Ana", [onBpiIncome]).map(({ tone, title, subtitle }) => [tone, title, subtitle]),
  [
    ["negative", "Removes ₱30.00 Overpayment income", "Ana will owe again, so income from another payment comes out of BPI"],
    ["accent", "Moves ₱200.00 Overpayment income", "Into BPI"],
  ],
  "R3.8: removal first, then the move"
);
assert.deepEqual(
  noticesOf({ kind: "delete", excess: excessOnGcash }, "Ana", [onBpiIncome]),
  [
    {
      tone: "negative",
      title: "Removes ₱230.00 Overpayment income",
      subtitle: "Ana will owe again, so it comes out of GCash and BPI",
    },
  ],
  "R3.8: own and other income are one removal, and an own delete says 'it'"
);
assert.equal(
  noticesOf({ kind: "none" }, "Ana", [excessOnGcash, onBpiIncome, onCashIncome])[0].subtitle,
  "Ana will owe again, so income from another payment comes out of GCash, BPI and Cash",
  "R3.8: three accounts read 'A, B and C'"
);
assert.equal(
  noticesOf({ kind: "keep", excess: excessOnGcash }, "Ana", [onBpiIncome, { ...onBpiIncome, id: "e6" }])[0].subtitle,
  "Ana will owe again, so income from another payment comes out of BPI",
  "R3.8: a repeated account is named once"
);

// R3.9 Backdated repayment before a later partial payment (maxPaymentOn settles across both):
// N1 owes ₱500; laterPart pays ₱400 on 11-10; backdated R_back pays ₱100 + ₱200 excess on 11-04.
const laterPart = txn("lp1", { loanId: "N1", repaymentId: "RL", amount: 400, createdAt: "2026-11-10T10:00:00" });
const backPay = txn("bp1", { loanId: "N1", repaymentId: "RB", amount: 100, createdAt: "2026-11-04T10:00:00" });
const backExcess = txn("be1", {
  kind: "income",
  loanId: "N1",
  repaymentId: "RB",
  amount: 200,
  accountId: "bpi",
  createdAt: "2026-11-04T10:00:01",
});
const backRows = [laterPart, backPay, backExcess];
assert.equal(settledOn(N1, [laterPart, backPay]), true, "fixture: backdated ₱100 + later ₱400 settle N1");
const backMoved = planFor({
  rows: backRows,
  loans: [N1],
  paymentId: "bp1",
  next: { accountId: "gcash", amount: 100, createdAt: "2026-11-03T10:00:00" },
});
assert.equal(backMoved.excess.kind, "update", "R3.9a: editing date/account of backdated payoff moves excess instead of deleting");
assert.equal(backMoved.excess.accountId, "gcash");
assert.equal(backMoved.excess.createdAt, "2026-11-03T10:00:00");
assert.deepEqual(backMoved.alsoDeleted, []);
const backLowered = planFor({
  rows: backRows,
  loans: [N1],
  paymentId: "bp1",
  next: { accountId: "bpi", amount: 50, createdAt: backPay.createdAt },
});
assert.equal(backLowered.excess.kind, "delete", "R3.9b: lowering backdated payoff below ₱100 reopens N1 and deletes excess");
const laterLowered = planFor({
  rows: backRows,
  loans: [N1],
  paymentId: "lp1",
  next: { accountId: "bpi", amount: 200, createdAt: laterPart.createdAt },
});
assert.deepEqual(
  laterLowered.alsoDeleted,
  [backExcess],
  "R3.9c: lowering the later partial payment reopens N1 and deletes the backdated repayment's excess"
);
// Multi-loan backdated repayment: M2 (₱300) + M1 (₱500 with ₱400 on 11-10); R_back pays M2 ₱300, M1 ₱100 + ₱200 excess on 11-04.
const mLaterPart = txn("mlp", { loanId: "M1", repaymentId: "RML", amount: 400, createdAt: "2026-11-10T10:00:00" });
const mBackM2 = txn("mb2", { loanId: "M2", repaymentId: "RMB", amount: 300, accountId: "cash", createdAt: "2026-11-04T10:00:00" });
const mBackM1 = txn("mb1", { loanId: "M1", repaymentId: "RMB", amount: 100, accountId: "bpi", createdAt: "2026-11-04T10:00:01" });
const mBackExcess = txn("mbe", {
  kind: "income",
  loanId: "M1",
  repaymentId: "RMB",
  amount: 200,
  accountId: "bpi",
  createdAt: "2026-11-04T10:00:02",
});
const mBackMoved = planFor({
  rows: [mLaterPart, mBackM2, mBackM1, mBackExcess],
  loans: [M1, M2],
  paymentId: "mb1",
  next: { accountId: "gcash", amount: 100, createdAt: "2026-11-03T10:00:00" },
});
assert.equal(mBackMoved.excess.kind, "update", "R3.9d: multi-loan backdated payoff keeps excess and moves it on account/date edit");
assert.equal(mBackMoved.excess.accountId, "gcash");
assert.equal(
  mBackMoved.excess.createdAt,
  mBackExcess.createdAt,
  "latest payment of RMB is still M2 on 11-04, so excess keeps its 11-04 timestamp"
);

// R3.10 excessesBrokenBy called directly.
const brokenArgs = {
  repayments: group(later2, [N1]),
  loan: N1,
  before: [q1, q2],
  after: [{ ...q1, amount: 100 }, q2],
  today: T,
};
assert.deepEqual(excessesBrokenBy({ ...brokenArgs, skipRepaymentId: undefined }), [q2Income]);
assert.deepEqual(excessesBrokenBy({ ...brokenArgs, skipRepaymentId: "Q2" }), [], "the edited payment's own repayment is skipped");

// ── Removal: planPaymentRemoval for delete / revert of a payment or a whole repayment.
// World A: N1 ₱500. Q1 pays ₱400 on 11-01; Q2 pays ₱100 on 11-04 with ₱50 income (the stored shape: owed amount + separate income).
const rmQ2 = { ...q2, amount: 100, accountId: "gcash" };
const rmA = { loans: [N1], rows: [q1, rmQ2, q2Income] };
// World B: M2 ₱300, M1 ₱500. RX (Cash, 11-01) pays M2 ₱200 + M1 ₱200; RY (BPI, 11-04) pays M2 ₱100 + M1 ₱300 with ₱50 income on M1.
const rmB = {
  loans: [M1, M2],
  rows: [
    txn("x2", { loanId: "M2", repaymentId: "RX", amount: 200, accountId: "cash", createdAt: "2026-11-01T10:00:00" }),
    txn("x1", { loanId: "M1", repaymentId: "RX", amount: 200, accountId: "cash", createdAt: "2026-11-01T10:00:01" }),
    txn("y2", { loanId: "M2", repaymentId: "RY", amount: 100, createdAt: "2026-11-04T10:00:00" }),
    txn("y1", { loanId: "M1", repaymentId: "RY", amount: 300, createdAt: "2026-11-04T10:00:01" }),
    txn("ey", { kind: "income", loanId: "M1", repaymentId: "RY", amount: 50, createdAt: "2026-11-04T10:00:02" }),
  ],
};
// World C: loan P1 principal was raised to ₱600 after payoff. RP0 (GCash, 11-01) pays ₱500 + ₱20 income; RP1 (BPI, 11-04) pays ₱100 + ₱30 income.
const rmP1Loan = loanRow("P1", { principal: 600, interest: { type: "none" } });
const rmC = {
  loans: [rmP1Loan],
  rows: [
    txn("r0", { loanId: "P1", repaymentId: "RP0", amount: 500, accountId: "gcash", createdAt: "2026-11-01T10:00:00" }),
    txn("e0", { kind: "income", loanId: "P1", repaymentId: "RP0", amount: 20, accountId: "gcash", createdAt: "2026-11-01T10:00:01" }),
    txn("r1", { loanId: "P1", repaymentId: "RP1", amount: 100, createdAt: "2026-11-04T10:00:00" }),
    txn("e1", { kind: "income", loanId: "P1", repaymentId: "RP1", amount: 30, createdAt: "2026-11-04T10:00:01" }),
  ],
};
// World I: S1 (2% monthly on the 5th). iq1 ₱400 on 11-01; iq2 ₱102 on 11-06 settles it, with ₱50 income; i3 ₱20 on 11-20 is flagged later.
const rmI3 = txn("i3", { loanId: "S1", repaymentId: "IQ3", amount: 20, createdAt: "2026-11-20T10:00:00" });
const rmI = { loans: [S1], rows: [iq1, iq2, iq2Income, rmI3] };
// World K (backdated payoff): lp1 ₱400 on 11-10; bp1 ₱100 on 11-04 with be1 ₱200 income.
const rmK = { loans: [N1], rows: backRows };

const rmPlan = ({ rows, loans }, paymentIds) => {
  const repayments = group(rows, loans);
  return planPaymentRemoval({
    repayment: findRepayment(repayments, paymentIds[0]),
    paymentIds,
    repayments,
    paymentsOf: (loanId) => rows.filter((t) => t.loanId === loanId && t.kind === "loan_in"),
    today: T,
  });
};
const rmWholePlan = (world, repaymentId) => {
  const repayment = group(world.rows, world.loans).find(({ id }) => id === repaymentId);
  return rmPlan(world, repayment.payments.map(({ txn: t }) => t.id));
};
const rmOwed = ({ rows }, loan, plan) =>
  summarizeLoan({
    loan,
    payments: rows.filter((t) => t.kind === "loan_in" && t.loanId === loan.id && !plan.ids.includes(t.id)),
    today: T,
  }).balance;

// P1 / P2 Deleting or reverting Q1 un-settles N1, so Q2's income goes too (it has none of its own to take).
const rmQ1Plan = rmPlan(rmA, ["q1"]);
assert.equal(rmQ1Plan.excess, undefined, "P1: Q1 has no income of its own");
assert.deepEqual(rmQ1Plan.others, [q2Income], "P1: Q2's income goes with Q1");
assert.deepEqual(rmQ1Plan.ids, ["q1", "e2"], "P1: the payment and the other repayment's income");
assert.equal(rmOwed(rmA, N1, rmQ1Plan), 400, "P1: N1 owes ₱400 again");
assert.deepEqual(rmPlan(rmA, ["q1"]), rmQ1Plan, "P2: reverting plans the same rows as deleting");

// P3 Q2's own income goes; Q1 has none to take along.
const rmQ2Plan = rmPlan(rmA, ["q2"]);
assert.equal(rmQ2Plan.excess, q2Income, "P3: Q2's own income");
assert.deepEqual(rmQ2Plan.others, [], "P3: no other repayment has income");
assert.deepEqual(rmQ2Plan.ids, ["q2", "e2"]);

// P4 A whole repayment over one loan plans like its only payment.
assert.deepEqual(rmWholePlan(rmA, "Q1").ids, ["q1", "e2"], "P4: reverting Q1 takes Q2's income");

// P5 One payment of a multi-loan repayment: RY's income goes because M1 stops being settled.
const rmX1Plan = rmPlan(rmB, ["x1"]);
assert.deepEqual(rmX1Plan.others, [rmB.rows[4]], "P5: RY's income goes");
assert.deepEqual(rmX1Plan.ids, ["x1", "ey"]);

// P6 RY's own income; RX has none.
const rmRYPlan = rmWholePlan(rmB, "RY");
assert.equal(rmRYPlan.excess, rmB.rows[4], "P6: RY's own income");
assert.deepEqual(rmRYPlan.others, [], "P6: RX has no income");
assert.deepEqual(rmRYPlan.ids, ["y2", "y1", "ey"]);

// P7 Reverting RX un-settles both loans, and each one reports RY's income: one row, one reversal.
const rmRepaymentsB = group(rmB.rows, rmB.loans);
const rmRawBroken = [M2, M1].flatMap((loan) => {
  const removed = ["x2", "x1"];
  const loanRows = rmB.rows.filter((t) => t.kind === "loan_in" && t.loanId === loan.id);
  return excessesBrokenBy({
    repayments: rmRepaymentsB,
    loan,
    before: loanRows,
    after: loanRows.filter(({ id }) => !removed.includes(id)),
    skipRepaymentId: "RX",
    today: T,
  });
});
assert.deepEqual(ids(rmRawBroken), ["ey", "ey"], "P7: fixture: each loan reports RY's income");
const rmRXPlan = rmWholePlan(rmB, "RX");
assert.deepEqual(ids(rmRXPlan.others), ["ey"], "P7: others are unique");
assert.deepEqual(rmRXPlan.ids, ["x2", "x1", "ey"], "P7: ids are unique");
assert.equal(new Set(rmRXPlan.ids).size, rmRXPlan.ids.length);

// P8 Own and other income: removing r1 takes e1 and e0, removing r0 takes e0 and e1.
const rmR1Plan = rmPlan(rmC, ["r1"]);
assert.equal(rmR1Plan.excess.id, "e1");
assert.deepEqual(ids(rmR1Plan.others), ["e0"], "P8: RP0's income goes with r1");
assert.deepEqual(rmR1Plan.ids, ["r1", "e1", "e0"]);
assert.equal(rmOwed(rmC, rmP1Loan, rmR1Plan), 100, "P8: P1 owes ₱100");
const rmR0Plan = rmPlan(rmC, ["r0"]);
assert.equal(rmR0Plan.excess.id, "e0");
assert.deepEqual(ids(rmR0Plan.others), ["e1"], "P8: symmetric: RP1's income goes with r0");
assert.deepEqual(rmR0Plan.ids, ["r0", "e0", "e1"]);

// P9 Reverting RP1 whole.
assert.deepEqual(rmWholePlan(rmC, "RP1").ids, ["r1", "e1", "e0"], "P9: own income, then the other's");

// P10 Removing i1 moves iq2 past the Nov 5 interest, so S1 no longer settles and ie2 goes.
const rmI1Plan = rmPlan(rmI, ["iq1"]);
assert.deepEqual(ids(rmI1Plan.others), ["ie2"], "P10: the interest anniversary un-settles S1");
assert.deepEqual(rmI1Plan.ids, ["iq1", "ie2"]);
assert.equal(rmOwed(rmI, S1, rmI1Plan), 395.76, "P10: S1 owes ₱395.76");

// P11 A flagged later payment: S1 stays settled, so nothing else goes.
const rmI3Plan = rmPlan(rmI, ["i3"]);
assert.equal(settledOn(S1, [iq1, iq2]), true, "P11: fixture: S1 stays settled without i3");
assert.deepEqual(rmI3Plan.others, [], "P11: nothing else goes");
assert.deepEqual(rmI3Plan.ids, ["i3"]);

// P12 Backdated payoff: removing the later payment takes the backdated income; removing the backdated one takes its own.
const rmLp1Plan = rmPlan(rmK, ["lp1"]);
assert.deepEqual(ids(rmLp1Plan.others), ["be1"], "P12: lp1 un-settles N1");
assert.deepEqual(rmLp1Plan.ids, ["lp1", "be1"]);
const rmBp1Plan = rmPlan(rmK, ["bp1"]);
assert.equal(rmBp1Plan.excess, backExcess, "P12: bp1's own income");
assert.deepEqual(rmBp1Plan.others, []);
assert.deepEqual(rmBp1Plan.ids, ["bp1", "be1"]);

// P13 Drift left alone: N1 was raised to ₱600 after payoff, so it wasn't settled before the removal.
const rmDrift = { loans: [loanRow("N1", { principal: 600, interest: { type: "none" } })], rows: rmA.rows };
const rmDriftPlan = rmPlan(rmDrift, ["q1"]);
assert.deepEqual(rmDriftPlan.others, [], "P13: drift the removal didn't cause stays");
assert.deepEqual(rmDriftPlan.ids, ["q1"]);

// P14 A payment outside every repayment changes nothing else.
assert.deepEqual(
  planPaymentRemoval({
    repayment: undefined,
    paymentIds: ["zz"],
    repayments: group(rmA.rows, rmA.loans),
    paymentsOf: () => [],
    today: T,
  }),
  { excess: undefined, others: [], ids: ["zz"] },
  "P14: unknown payment"
);

// O1 / O2 Overdraft: GCash holds q2 ₱100 + e2 ₱50 and spent ₱120, so e2 can't come out.
const rmNow = "2026-12-05T12:00:00";
const rmSpent = [...rmA.rows, spend("sp1", "bpi", 1000), spend("sp2", "gcash", -120)];
const rmReversalChanges = (rows, planIds) =>
  planIds.map((id) => {
    const { accountId, amount } = buildReversal(rows.find((t) => t.id === id), rmNow);
    return { accountId, amount };
  });
const rmDeleteBlocked = findOverdraft({
  accounts,
  transactions: rmSpent,
  changes: [],
  isReplaced: (t) => rmQ1Plan.ids.includes(t.id),
});
assert.equal(rmDeleteBlocked.account.id, "gcash", "O1: the other income's account is checked on delete");
assert.equal(rmDeleteBlocked.shortfall, 20);
assert.equal(
  findOverdraft({ accounts, transactions: rmSpent, changes: [], isReplaced: (t) => ["q1"].includes(t.id) }),
  undefined,
  "O1: fixture: without the other income the delete passes (the bug)"
);
const rmRevertBlocked = findOverdraft({
  accounts,
  transactions: rmSpent,
  changes: rmReversalChanges(rmSpent, rmQ1Plan.ids),
});
assert.equal(rmRevertBlocked.account.id, "gcash", "O2: the other income's account is checked on revert");
assert.equal(rmRevertBlocked.shortfall, 20);

// O3 Dedup protects the overdraft: BPI holds RY's ₱450 less ₱380 spent, so ey can only be reversed once.
const rmSpentB = [...rmB.rows, spend("sp1", "bpi", -380), spend("sp2", "cash", 1000)];
assert.equal(
  findOverdraft({ accounts, transactions: rmSpentB, changes: rmReversalChanges(rmSpentB, rmRXPlan.ids) }),
  undefined,
  "O3: reversing RX with ey once passes"
);
const rmDoubled = findOverdraft({
  accounts,
  transactions: rmSpentB,
  changes: rmReversalChanges(rmSpentB, ["x2", "x1", "ey", "ey"]),
});
assert.equal(rmDoubled.account.id, "bpi", "O3: fixture: reversing ey twice would overdraw BPI");
assert.equal(rmDoubled.shortfall, 30);

// ── Removal copy: the delete / revert confirm strings (accounts BPI, GCash, Cash; borrower Ana).
const cmPayment = txn("cmp", { loanId: "N1", amount: 100 });
const cmIncome = (id, accountId, amount) => txn(id, { kind: "income", loanId: "N1", accountId, amount });
const cmBase = { payment: cmPayment, borrower: "Ana", accountNameOf };
const cmLeaves = "The money leaves BPI and Ana owes it again";
const cmOwn = (accountId) => cmIncome("cme", accountId, 200);
const cmMixed = [
  cmIncome("cm1", "gcash", 20),
  cmIncome("cm2", "bpi", 30),
  cmIncome("cm3", "cash", 10.5),
  cmIncome("cm4", "bpi", 5),
];
const cmPair = [cmIncome("cm5", "gcash", 0.1), cmIncome("cm6", "bpi", 0.2)];
const cmOther = " overpayment income from another payment comes out of";
const cmFourEntries = ". The 1 payment and 4 income entries";
const cmRevertedTail = "stay in the account history, marked as reverted.";
const cmRevertedBoth = "Both stay in the account history, marked as reverted.";

// M1 No income: just the payment.
assert.equal(deletePaymentMessage({ ...cmBase, excess: undefined, others: [] }), `${cmLeaves}.`, "M1");
// M2 / M3 Own income only, on the payment's account or another one.
assert.equal(
  deletePaymentMessage({ ...cmBase, excess: cmOwn("bpi"), others: [] }),
  `${cmLeaves}, so the ₱200.00 overpayment income leaves too. Both are deleted.`,
  "M2"
);
assert.equal(
  deletePaymentMessage({ ...cmBase, excess: cmOwn("gcash"), others: [] }),
  `${cmLeaves}, so the ₱200.00 overpayment income leaves GCash. Both are deleted.`,
  "M3"
);
// M4 Other repayment's income only (World A, delete q1): two entries, so "Both".
assert.equal(
  deletePaymentMessage({ ...cmBase, payment: q1, excess: rmQ1Plan.excess, others: rmQ1Plan.others }),
  `${cmLeaves}, so ₱50.00${cmOther} GCash. Both are deleted.`,
  "M4"
);
// M5 Own and other income (World C, delete r1): three entries, so the count.
const cmR1 = rmC.rows[2];
assert.equal(
  deletePaymentMessage({ ...cmBase, payment: cmR1, excess: rmR1Plan.excess, others: rmR1Plan.others }),
  `${cmLeaves}, so the ₱30.00 overpayment income leaves too and ₱20.00${cmOther} GCash. The 1 payment and 2 income entries are deleted.`,
  "M5"
);
// M6 / M7 Several accounts: the total is summed once and the names are unique.
assert.equal(
  deletePaymentMessage({ ...cmBase, excess: undefined, others: cmMixed }),
  `${cmLeaves}, so ₱65.50${cmOther} GCash, BPI and Cash${cmFourEntries} are deleted.`,
  "M6"
);
assert.equal(
  deletePaymentMessage({ ...cmBase, excess: undefined, others: cmPair }),
  `${cmLeaves}, so ₱0.30${cmOther} GCash and BPI. The 1 payment and 2 income entries are deleted.`,
  "M7: 0.1 + 0.2 shows as ₱0.30"
);

// M8 Revert, no income.
assert.equal(
  revertPaymentMessage({ ...cmBase, excess: undefined, others: [] }),
  `${cmLeaves}. The payment stays in the account history, marked as reverted.`,
  "M8"
);
// M9 Revert, own income only.
assert.equal(
  revertPaymentMessage({ ...cmBase, excess: cmOwn("bpi"), others: [] }),
  `${cmLeaves}, so the ₱200.00 overpayment income leaves too. ${cmRevertedBoth}`,
  "M9: same account"
);
assert.equal(
  revertPaymentMessage({ ...cmBase, excess: cmOwn("gcash"), others: [] }),
  `${cmLeaves}, so the ₱200.00 overpayment income leaves GCash. ${cmRevertedBoth}`,
  "M9: other account"
);
// M10 / M11 / M12 Revert with another repayment's income.
assert.equal(
  revertPaymentMessage({ ...cmBase, payment: q1, excess: rmQ1Plan.excess, others: rmQ1Plan.others }),
  `${cmLeaves}, so ₱50.00${cmOther} GCash. ${cmRevertedBoth}`,
  "M10"
);
assert.equal(
  revertPaymentMessage({ ...cmBase, payment: cmR1, excess: rmR1Plan.excess, others: rmR1Plan.others }),
  `${cmLeaves}, so the ₱30.00 overpayment income leaves too and ₱20.00${cmOther} GCash. The 1 payment and 2 income entries ${cmRevertedTail}`,
  "M11"
);
assert.equal(
  revertPaymentMessage({ ...cmBase, excess: undefined, others: cmMixed }),
  `${cmLeaves}, so ₱65.50${cmOther} GCash, BPI and Cash${cmFourEntries} ${cmRevertedTail}`,
  "M12"
);

// M13 is covered by scripts/loan-check.mjs (the repayment confirm with no income). M14-M17: reverting a whole repayment.
const cmRepayment = (world, id) => group(world.rows, world.loans).find((r) => r.id === id);
const cmRevert = (repayment, accountLabel, owesAgain, others) =>
  revertRepaymentMessage({ repayment, borrower: "Ana", accountLabel, owesAgain, others, accountNameOf });
// M14 Single loan, other income only (World A, Q1): the one income is another repayment's.
const cmQ1Revert = cmRevert(cmRepayment(rmA, "Q1"), "BPI", rmOwed(rmA, N1, rmQ1Plan), rmWholePlan(rmA, "Q1").others);
assert.equal(cmQ1Revert.title, "Revert Ana's ₱400.00 repayment?", "M14: title");
assert.equal(
  cmQ1Revert.message,
  `₱400.00 leaves BPI and Ana owes ₱400.00 again, so ₱50.00${cmOther} GCash. The 1 payment and 1 income entry ${cmRevertedTail}`,
  "M14"
);
// M15 Multi-loan, the overlap is deduplicated (World B, RX): one income entry, not two.
assert.equal(
  cmRevert(cmRepayment(rmB, "RX"), "Cash", 400, rmRXPlan.others).message,
  `₱400.00 leaves Cash and Ana owes ₱400.00 again, so ₱50.00${cmOther} BPI. The 2 payments and 1 income entry ${cmRevertedTail}`,
  "M15"
);
// M16 Own and other income (World C, RP1).
const cmRP1Revert = cmRevert(cmRepayment(rmC, "RP1"), "BPI", rmOwed(rmC, rmP1Loan, rmR1Plan), rmWholePlan(rmC, "RP1").others);
assert.equal(cmRP1Revert.title, "Revert Ana's ₱130.00 repayment?", "M16: title");
assert.equal(
  cmRP1Revert.message,
  `₱130.00 leaves BPI and Ana owes ₱100.00 again, so ₱20.00${cmOther} GCash. The 1 payment and 2 income entries ${cmRevertedTail}`,
  "M16"
);
// M17 Own income only keeps its format (World B, RY).
assert.equal(
  cmRevert(cmRepayment(rmB, "RY"), "BPI", 400, rmRYPlan.others).message,
  `₱450.00 leaves BPI and Ana owes ₱400.00 again. The 2 payments and 1 income entry ${cmRevertedTail}`,
  "M17"
);
// M18 The edit notices keep their wording: every paymentEditNotices assert above is unchanged and passed.

// L1-L3 deleteLoan / revertLoan only touch rows with loan_id = L (db/loans.ts), so no other loan un-settles.
const cmWithout = (loanId) => rmB.rows.filter((t) => t.loanId !== loanId);
const cmLoanPayments = (rows, loanId) => rows.filter((t) => t.kind === "loan_in" && t.loanId === loanId);
const cmOf = (repayments, id) => repayments.find((r) => r.id === id);

// L1 Deleting M2: M1 stays settled and its rows (the income included) stay in their repayments.
const cmAfterM2 = cmWithout("M2");
assert.equal(settledOn(M1, cmLoanPayments(rmB.rows, "M1")), true, "L1: fixture: M1 is settled before");
assert.equal(settledOn(M1, cmLoanPayments(cmAfterM2, "M1")), true, "L1: M1 is settled after");
const cmL1 = group(cmAfterM2, [M1]);
assert.deepEqual(ids(cmOf(cmL1, "RY").payments.map(({ txn: t }) => t)), ["y1"], "L1: RY keeps y1");
assert.equal(cmOf(cmL1, "RY").excess.id, "ey", "L1: RY keeps its income");
assert.deepEqual(ids(cmOf(cmL1, "RX").payments.map(({ txn: t }) => t)), ["x1"], "L1: RX keeps x1");
assert.deepEqual(
  excessesBrokenBy({
    repayments: cmL1,
    loan: M1,
    before: cmLoanPayments(rmB.rows, "M1"),
    after: cmLoanPayments(cmAfterM2, "M1"),
    skipRepaymentId: undefined,
    today: T,
  }),
  [],
  "L1: no income is broken"
);

// L2 / L3 Deleting or reverting M1, the loan that carries the income: M2 stays settled and the income goes with M1.
const cmAfterM1 = cmWithout("M1");
assert.equal(settledOn(M2, cmLoanPayments(cmAfterM1, "M2")), true, "L2: M2 is settled after");
const cmL2 = group(cmAfterM1, [M2]);
assert.deepEqual(ids(cmOf(cmL2, "RY").payments.map(({ txn: t }) => t)), ["y2"], "L2: RY keeps y2");
assert.equal(cmOf(cmL2, "RY").excess, undefined, "L2: ey went with M1");
const cmM1Counts = { loan: M1, paymentCount: 2, incomeCount: 1, accountNameOf };
assert.equal(
  deleteLoanMessage(cmM1Counts),
  "This loan and its 2 payments and 1 income entry are removed, and account balances go back.",
  "L2"
);
assert.equal(
  revertLoanMessage(cmM1Counts),
  "Account balances go back. This loan and its 2 payments and 1 income entry stay in the account history, marked as reverted.",
  "L3"
);

// ── Routes: where the Overpayment income opens.
const repayments = group([...multi, ...single, txn("o1", { repaymentId: "R9", loanId: "S1" })], [M1, M2, S1]);
const incomeRow = (over = {}) => txn("inc", { kind: "income", loanId: "S1", repaymentId: "R1", ...over });
assert.deepEqual(
  loanIncomeRoute({ transaction: incomeRow(), repayments }),
  { pathname: "/loan/[id]", params: { id: "S1" } },
  "single-loan repayment opens its loan"
);
assert.deepEqual(
  loanIncomeRoute({ transaction: incomeRow({ loanId: "M1", repaymentId: "R2" }), repayments }),
  { pathname: "/loan/borrower", params: { name: "Ana", tab: "payments" } },
  "multi-loan repayment opens the borrower's Payments tab"
);
assert.deepEqual(
  loanIncomeRoute({ transaction: incomeRow({ loanId: "M1", repaymentId: "gone" }), repayments }),
  { pathname: "/loan/[id]", params: { id: "M1" } },
  "no live repayment falls back to the income's loan"
);
assert.equal(loanIncomeRoute({ transaction: incomeRow({ loanId: null, repaymentId: null }), repayments }), null, "plain income keeps its edit screen");
assert.equal(
  loanIncomeRoute({ transaction: incomeRow({ transferId: "tr1" }), repayments }),
  null,
  "transfer income keeps its edit screen"
);
assert.equal(loanIncomeRoute({ transaction: txn("p1", { repaymentId: "R2" }), repayments }), null, "a loan payment is not income");

console.log("loan-overpayment-check: all passed");
