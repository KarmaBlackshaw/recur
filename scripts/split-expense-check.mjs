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
const { toCents } = await import("../utils/splits/toCents.ts");
const { allocateShares } = await import("../utils/splits/allocateShares.ts");
const { allocateCategories } = await import("../utils/splits/allocateCategories.ts");
const { validateSplit } = await import("../utils/splits/validateSplit.ts");
const { validateCategories } = await import("../utils/splits/validateCategories.ts");
const { splitErrorMessage } = await import("../utils/splits/splitErrorMessage.ts");
const { SplitValidationError } = await import("../utils/splits/SplitValidationError.ts");
const { minLoanShare } = await import("../utils/splits/minLoanShare.ts");
const { splitLoanStates } = await import("../utils/splits/splitLoanStates.ts");
const { checkSplitEdit } = await import("../utils/splits/checkSplitEdit.ts");
const { splitImpact } = await import("../utils/splits/splitImpact.ts");
const { deleteSplitMessage } = await import("../utils/splits/deleteSplitMessage.ts");
const { revertSplitMessage } = await import("../utils/splits/revertSplitMessage.ts");
const { joinNames } = await import("../utils/joinNames.ts");
const { countsLabel } = await import("../utils/countLabel.ts");
const { overpaymentOutClause } = await import("../utils/loans/overpaymentOutClause.ts");
const { otherIncomeClause } = await import("../utils/loans/otherIncomeClause.ts");
const { OTHER_PAYMENT_INCOME } = await import("../constants/loans.ts");
const { formatAmount } = await import("../utils/formatAmount.ts");
const { groupRepayments } = await import("../utils/loans/groupRepayments.ts");
const { planPaymentRemoval } = await import("../utils/loans/planPaymentRemoval.ts");
const { splitReplacedIds } = await import("../utils/splits/splitReplacedIds.ts");
const { reconstructSplit } = await import("../utils/splits/reconstructSplit.ts");
const { buildSplitPlan } = await import("../utils/splits/buildSplitPlan.ts");
const { hasValidSplitFields } = await import("../utils/splits/hasValidSplitFields.ts");
const { withSplitDefaults } = await import("../utils/splits/withSplitDefaults.ts");
const { signedSpend } = await import("../utils/accounts/signedSpend.ts");
const { loanOutChanges } = await import("../utils/loans/loanOutChanges.ts");
const { canChangeLoan } = await import("../utils/loans/canChangeLoan.ts");
const { summarizeLoan } = await import("../utils/loans/summarizeLoan.ts");
const { computeBill, unsettledDebitIds } = await import("../utils/cardBills.ts");
const { findOverdraft } = await import("../utils/accounts/findOverdraft.ts");
const { buildReversal } = await import("../utils/reversals/buildReversal.ts");
const { inEffectTransactions } = await import("../utils/reversals/inEffectTransactions.ts");
const { categoryLine } = await import("../utils/activity/categoryLine.ts");
const { netFlow } = await import("../utils/activity/netFlow.ts");
const { hasCycleIn } = await import("../utils/dateHelpers.ts");
const { round } = await import("../utils/round.ts");

const free = { pinned: null };
const pin = (pinned) => ({ pinned });
const centsOf = (amounts) => amounts.reduce((sum, amount) => sum + toCents(amount), 0);
assert.equal(toCents(1.005), 101, "toCents rounds the amount to 2 places first: 1.005 * 100 alone gives 100.49999999999999, i.e. 100");
assert.equal(toCents(333.34), 33334);
assert.equal(toCents(0.01), 1);

// ---------------------------------------------------------------- Allocation (A1, A2, A4)
const equal = allocateShares({ total: 1000, owner: free, people: [free, free] });
assert.deepEqual(equal, { owner: 333.34, people: [333.33, 333.33] }, "the leftover centavo goes to the owner");
assert.equal(centsOf([equal.owner, ...equal.people]), 100000);

const pinnedPerson = allocateShares({ total: 1000, owner: free, people: [pin(500), free] });
assert.deepEqual(pinnedPerson, { owner: 250, people: [500, 250] }, "a pinned share is kept; the rest splits evenly");
assert.deepEqual(
  allocateShares({ total: 1000, owner: free, people: [free, free] }),
  { owner: 333.34, people: [333.33, 333.33] },
  "unpinning goes back to the equal split"
);
assert.deepEqual(allocateShares({ total: 1000, owner: free, people: [free] }), { owner: 500, people: [500] }, "remove a person");
assert.deepEqual(
  allocateShares({ total: 1000, owner: free, people: [free, free, free] }),
  { owner: 250, people: [250, 250, 250] },
  "add a person: 4-way equal"
);
assert.deepEqual(
  allocateShares({ total: 1200, owner: free, people: [pin(500), free] }),
  { owner: 350, people: [500, 350] },
  "total change keeps the pin and re-splits the rest"
);
assert.deepEqual(allocateShares({ total: null, owner: free, people: [free] }), { owner: 0, people: [0] }, "no total yet allocates 0");
for (const total of [Number.NaN, Infinity, -Infinity]) {
  assert.deepEqual(allocateShares({ total, owner: free, people: [free] }), { owner: 0, people: [0] }, `a ${total} total allocates 0 like an empty one`);
}

for (let index = 0; index < 200; index++) {
  const total = ((index * 7919) % 100000 + 1) / 100;
  const peopleCount = (index % 5) + 1;
  const people = Array.from({ length: peopleCount }, () => free);
  const shares = allocateShares({ total, owner: free, people });
  assert.equal(centsOf([shares.owner, ...shares.people]), toCents(total), `shares add up to ${total} across ${peopleCount} people`);
  assert.ok(shares.owner >= 0 && shares.people.every((share) => share >= 0), `no negative share at ${total}`);
  assert.ok(
    shares.people.every((share) => shares.owner >= share),
    `owner share is never below a person's at ${total}`
  );
}

assert.deepEqual(allocateCategories({ ownerShare: 600, categories: [free, free, free] }), [200, 200, 200]);
assert.deepEqual(
  allocateCategories({ ownerShare: 900, categories: [pin(100), free, free] }),
  [100, 400, 400],
  "ownerShare change keeps the pinned Food 100"
);
assert.deepEqual(allocateCategories({ ownerShare: 0, categories: [free, free] }), [], "owner share 0 has no categories");
assert.deepEqual(allocateCategories({ ownerShare: 100, categories: [free, free, free] }), [33.34, 33.33, 33.33]);

// ---------------------------------------------------------------- Validation (A3, A4)
const withMessages = (issues) => {
  for (const { error, message } of issues) {
    assert.ok(message.length > 0, `${error.kind} has a message`);
    assert.equal(message, splitErrorMessage(error), `${error.kind} message comes from splitErrorMessage`);
  }
  return issues;
};
const errorsOf = (issues) => withMessages(issues).map(({ error }) => error);
const person = (borrower, pinned = null, loanId = null) => ({ borrower, pinned, loanId });
const cat = (category, pinned = null, expenseId = null) => ({ category, pinned, expenseId });

assert.deepEqual(errorsOf(validateSplit({ total: null, owner: free, people: [person("Ana")] })), [{ kind: "totalMissing" }]);
assert.deepEqual(errorsOf(validateSplit({ total: 0, owner: free, people: [person("Ana")] })), [{ kind: "totalMissing" }]);
assert.deepEqual(errorsOf(validateSplit({ total: 1000, owner: free, people: [person("Ana"), person("Ben")] })), []);

assert.deepEqual(
  errorsOf(validateSplit({ total: 1000, owner: pin(-1), people: [person("Ana", Number.NaN)] })),
  [
    { kind: "shareInvalid", participant: { role: "owner" } },
    { kind: "shareInvalid", participant: { role: "person", index: 0 } },
  ],
  "a negative or NaN pin is shareInvalid"
);

const over = errorsOf(validateSplit({ total: 1000, owner: pin(600), people: [person("Ana", 600), person("Ben")] }));
assert.deepEqual(over, [{ kind: "pinnedOverTotal", over: 200 }], "pins 200 over the total; the zeroed unpinned share is not reported again");

const under = withMessages(validateSplit({ total: 1000, owner: pin(400), people: [person("Ana", 300), person("Ben", 200)] }));
assert.deepEqual(under.map(({ error }) => error), [{ kind: "pinnedMismatch", difference: -100 }]);
assert.ok(under[0].message.includes("under"), `message says under: ${under[0].message}`);
const overAll = withMessages(validateSplit({ total: 1000, owner: pin(400), people: [person("Ana", 400), person("Ben", 300)] }));
assert.deepEqual(overAll.map(({ error }) => error), [{ kind: "pinnedMismatch", difference: 100 }]);
assert.ok(overAll[0].message.includes("over"), `message says over: ${overAll[0].message}`);

// A negative owner pin is caught earlier as shareInvalid, so validateSplit never emits ownerShareNegative;
// the kind still has its message.
assert.equal(splitErrorMessage({ kind: "ownerShareNegative" }), "Your share can't be negative.");

const zeroOwner = { total: 1000, owner: pin(0), people: [person("Ana", 1000)] };
assert.deepEqual(errorsOf(validateSplit(zeroOwner)), [], "owner share 0 is allowed by default");
assert.deepEqual(errorsOf(validateSplit({ ...zeroOwner, options: { allowZeroOwnerShare: true } })), []);
assert.deepEqual(
  errorsOf(validateSplit({ ...zeroOwner, options: { allowZeroOwnerShare: false } })),
  [{ kind: "ownerShareZero" }]
);

assert.deepEqual(
  errorsOf(validateSplit({ total: 1000, owner: free, people: [person("Ana", 0), person("Ben")] })),
  [{ kind: "personShareTooSmall", index: 0 }]
);
assert.deepEqual(
  errorsOf(validateSplit({ total: 0.01, owner: free, people: [person("Ana"), person("Ben")] })),
  [
    { kind: "personShareTooSmall", index: 0 },
    { kind: "personShareTooSmall", index: 1 },
  ]
);
assert.deepEqual(
  errorsOf(validateSplit({ total: 1000, owner: free, people: [person("  "), person("Ben")] })),
  [{ kind: "borrowerBlank", index: 0 }]
);
assert.deepEqual(
  errorsOf(validateSplit({ total: 1000, owner: free, people: [person("Ana"), person(" ana ")] })),
  [{ kind: "borrowerDuplicate", index: 1, borrower: "ana" }],
  "duplicates ignore case and surrounding spaces"
);

assert.deepEqual(errorsOf(validateCategories({ ownerShare: 0, categories: [] })), [], "no owner share, no category needed");
assert.deepEqual(errorsOf(validateCategories({ ownerShare: 600, categories: [] })), [{ kind: "categoriesMissing" }]);
assert.deepEqual(errorsOf(validateCategories({ ownerShare: 600, categories: [cat("Food"), cat("Gas")] })), []);
assert.deepEqual(errorsOf(validateCategories({ ownerShare: 600, categories: [cat(" "), cat("Gas")] })), [{ kind: "categoryBlank", index: 0 }]);
assert.deepEqual(
  errorsOf(validateCategories({ ownerShare: 600, categories: [cat("Food"), cat(" food ")] })),
  [{ kind: "categoryDuplicate", index: 1, category: "food" }]
);
assert.deepEqual(
  errorsOf(validateCategories({ ownerShare: 600, categories: [cat("Food", -5), cat("Gas")] })),
  [{ kind: "categoryInvalid", index: 0 }]
);
assert.deepEqual(
  errorsOf(validateCategories({ ownerShare: 0.02, categories: [cat("Food"), cat("Gas"), cat("Rent")] })),
  [
    { kind: "categoryTooSmall", index: 1 },
    { kind: "categoryTooSmall", index: 2 },
  ]
);
assert.deepEqual(
  errorsOf(validateCategories({ ownerShare: 600, categories: [cat("Food", 500), cat("Gas", 400), cat("Rent")] })),
  [{ kind: "categoryPinnedOverShare", over: 300 }]
);
const categoryUnder = withMessages(validateCategories({ ownerShare: 600, categories: [cat("Food", 500), cat("Gas", 50)] }));
assert.deepEqual(categoryUnder.map(({ error }) => error), [{ kind: "categoryMismatch", difference: -50 }]);
assert.ok(categoryUnder[0].message.includes("under"));
assert.deepEqual(
  errorsOf(validateCategories({ ownerShare: 600, categories: [cat("Food", 400), cat("Gas", 300)] })),
  [{ kind: "categoryMismatch", difference: 100 }]
);

const sampleIssues = [{ error: { kind: "totalMissing" }, message: "Enter the total amount." }];
const validationError = new SplitValidationError(sampleIssues);
assert.ok(validationError instanceof Error);
assert.equal(validationError.name, "SplitValidationError");
assert.deepEqual(validationError.issues, sampleIssues);

// ---------------------------------------------------------------- Edit rules (A5)
const loanOf = (id, borrower, principal, extra = {}) => ({
  id,
  borrower,
  principal,
  accountId: "cash",
  lentAt: "2026-01-15",
  interest: { type: "none" },
  note: null,
  createdAt: "2026-01-15T04:00:00.000Z",
  revertedAt: null,
  photos: [],
  splitGroupId: "g1",
  ...extra,
});
const repaymentOf = (id, loanId, amount, createdAt) => ({
  id,
  accountId: "cash",
  kind: "loan_in",
  amount,
  expenseId: null,
  cycleYear: null,
  cycleMonth: null,
  transferId: null,
  note: null,
  category: null,
  loanId,
  reversesId: null,
  repaymentId: null,
  createdAt,
});

const plainLoan = { principal: 500, lentAt: "2026-01-01", interest: { type: "none" } };
assert.equal(minLoanShare({ loan: plainLoan, payments: [{ amount: 300, createdAt: "2026-02-01" }], lentAt: "2026-01-01", today: "2026-03-01" }), 300);
assert.equal(minLoanShare({ loan: plainLoan, payments: [], lentAt: "2026-01-01", today: "2026-03-01" }), 0.01, "unrepaid: any cent");
assert.equal(
  minLoanShare({ loan: plainLoan, payments: [{ amount: 500, createdAt: "2026-02-01" }], lentAt: "2026-01-01", today: "2026-03-01" }),
  500,
  "fully repaid"
);

// The floor comes from canChangeLoan, so a fixed-interest loan's floor sits below what was paid (paid − interest).
const fixedLoan = { principal: 500, lentAt: "2026-01-01", interest: { type: "fixed", amount: 50 } };
const fixedPayments = [{ amount: 300, createdAt: "2026-02-01" }];
const fixedFloor = minLoanShare({ loan: fixedLoan, payments: fixedPayments, lentAt: "2026-01-01", today: "2026-03-01" });
assert.equal(fixedFloor, 250, "300 paid against 50 fixed interest: the principal can drop to 250");

// Floor above the principal (F2).
const f2Loan = { principal: 1000, lentAt: "2026-01-01", interest: { type: "monthly_principal", rate: 5 } };
const f2Payments = [{ amount: 1100, createdAt: "2026-03-15T10:00:00.000Z" }];
const f2Today = "2026-04-01";
const f2Floor = minLoanShare({ loan: f2Loan, payments: f2Payments, lentAt: "2026-01-20", today: f2Today });
const f2Accepts = (cents) =>
  canChangeLoan({
    current: { loan: f2Loan, payments: f2Payments },
    next: { loan: { ...f2Loan, principal: cents / 100, lentAt: "2026-01-20" }, payments: f2Payments },
    today: f2Today,
  });
assert.equal(f2Accepts(100000), false, "today's principal no longer fits once lentAt moves later");
let bruteCents = 1;
while (!f2Accepts(bruteCents)) {
  bruteCents++;
}
assert.ok(f2Floor > 1000, `floor ${f2Floor} is above the 1000 principal`);
assert.equal(toCents(f2Floor), bruteCents, "floor is the smallest cent canChangeLoan accepts");
assert.equal(f2Accepts(toCents(f2Floor) - 1), false, "one cent below the floor fails");

const l1Payments = [repaymentOf("r1", "l1", 100, "2026-02-01T12:00:00.000Z"), repaymentOf("r2", "l1", 50, "2026-02-10T12:00:00.000Z")];
const l1 = loanOf("l1", "Ana", 200);
const l2 = loanOf("l2", "Ben", 200);
const paymentsOf = (loanId) => (loanId === "l1" ? l1Payments : []);
const states = splitLoanStates({ loans: [l1, l2], paymentsOf, lentAt: "2026-01-15", today: "2026-03-01" });
assert.equal(states[0].repaidTotal, 150);
assert.equal(states[0].earliestRepaymentAt, "2026-02-01T12:00:00.000Z");
assert.equal(states[0].minShare, 150);
assert.deepEqual(
  { repayments: states[1].repayments, repaidTotal: states[1].repaidTotal, earliestRepaymentAt: states[1].earliestRepaymentAt, minShare: states[1].minShare },
  { repayments: [], repaidTotal: 0, earliestRepaymentAt: null, minShare: 0.01 }
);

const expense1 = (id, category, amount, extra = {}) => ({
  id,
  name: "",
  category,
  amount,
  dueDay: 1,
  recurrence: "one-off",
  status: "paid",
  isVariable: false,
  createdAt: "2026-01-15T04:00:00.000Z",
  paidDate: "2026-01-15",
  accountId: "cash",
  splitGroupId: "g1",
  revertedAt: null,
  ...extra,
});
const editGroup = { splitGroupId: "g1", expenses: [expense1("e1", "Food", 200)], loans: [l1, l2] };
const editDraft = (people, extra = {}) => ({
  splitGroupId: "g1",
  total: 600,
  accountId: "cash",
  paidDate: "2026-01-15",
  note: "",
  owner: free,
  people,
  categories: [cat("Food", null, "e1")],
  ...extra,
});
const editIssues = (draft, options) =>
  errorsOf(checkSplitEdit({ group: editGroup, draft, paymentsOf, today: "2026-03-01", options }));

assert.deepEqual(
  editIssues(editDraft([person("Ana", 100, "l1"), person("Ben", null, "l2")])),
  [{ kind: "shareBelowRepaid", index: 0, loanId: "l1", minShare: 150 }]
);
assert.deepEqual(editIssues(editDraft([person("Ana", 150, "l1"), person("Ben", null, "l2")])), [], "a share exactly at the repaid amount passes");
assert.deepEqual(
  editIssues(editDraft([person("Ana", 149.99, "l1"), person("Ben", null, "l2")])),
  [{ kind: "shareBelowRepaid", index: 0, loanId: "l1", minShare: 150 }],
  "one cent less fails"
);
assert.deepEqual(editIssues(editDraft([person("Ana", null, "l1"), person("Ben", null, "l2")])), [], "an equal split of 600 leaves 200 each, above 150");
assert.deepEqual(
  editIssues(editDraft([person("Ana", 100, "l1"), person("Ben", null, "l2")], { paidDate: "2026-02-05" })),
  [{ kind: "paidDateAfterRepayment", index: 0, loanId: "l1", repaidAt: "2026-02-01T12:00:00.000Z" }],
  "a paid date after a repayment reports only that, even with the share also low (F5)"
);
assert.deepEqual(
  editIssues(editDraft([person("Ben", null, "l2")])),
  [{ kind: "repaidBorrowerRemoved", loanId: "l1", borrower: "Ana" }]
);
assert.deepEqual(
  editIssues(editDraft([person("Ben", null, "l2")]), { allowRemovingRepaidBorrower: true }),
  [{ kind: "repaidBorrowerRemoved", loanId: "l1", borrower: "Ana" }],
  "still blocked even when a JS caller passes the old key (D12)"
);
assert.deepEqual(editIssues(editDraft([person("Ana", null, "l1"), person("Ben", null, "l2"), person("Cy")])), [], "a new person never raises an edit issue");

// F2 through checkSplitEdit: the interest loan kept as the only person.
const f2Loan1 = loanOf("f1", "Ana", 1000, { lentAt: "2026-01-01", interest: { type: "monthly_principal", rate: 5 } });
const f2Group = { splitGroupId: "g1", expenses: [], loans: [f2Loan1] };
const f2PaymentsOf = () => [repaymentOf("fr", "f1", 1100, "2026-03-15T10:00:00.000Z")];
const f2Draft = (share, paidDate) => ({
  splitGroupId: "g1",
  total: share,
  accountId: "cash",
  paidDate,
  note: "",
  owner: pin(0),
  people: [person("Ana", share, "f1")],
  categories: [],
});
const f2Issues = (share, paidDate) => errorsOf(checkSplitEdit({ group: f2Group, draft: f2Draft(share, paidDate), paymentsOf: f2PaymentsOf, today: f2Today }));
assert.deepEqual(f2Issues(1000, "2026-01-20"), [{ kind: "shareBelowRepaid", index: 0, loanId: "f1", minShare: f2Floor }]);
assert.deepEqual(f2Issues(f2Floor, "2026-01-20"), [], "a share equal to the floor above the principal passes");
assert.equal(f2Issues(round(f2Floor - 0.01, 2), "2026-01-20")[0].kind, "shareBelowRepaid", "one cent below the floor fails");
assert.deepEqual(
  f2Issues(1000, "2026-03-20"),
  [{ kind: "paidDateAfterRepayment", index: 0, loanId: "f1", repaidAt: "2026-03-15T10:00:00.000Z" }],
  "a date after the repayment: no shareBelowRepaid beside it (F5)"
);

// ---------------------------------------------------------------- Impact (A6)
const txn = (id, kind, extra = {}) => ({
  id,
  accountId: "cash",
  kind,
  amount: 0,
  expenseId: null,
  cycleYear: null,
  cycleMonth: null,
  transferId: null,
  note: null,
  category: null,
  loanId: null,
  reversesId: null,
  repaymentId: null,
  createdAt: "2026-02-01T12:00:00.000Z",
  ...extra,
});
const impactGroup = {
  splitGroupId: "g1",
  expenses: [expense1("e1", "Food", 200), expense1("e2", "Gas", 100)],
  loans: [loanOf("l1", "Ana", 300), loanOf("l2", "Ben", 300)],
};
const impactTxns = [
  txn("p1", "payment", { expenseId: "e1", amount: -200 }),
  txn("p2", "payment", { expenseId: "e2", amount: -100 }),
  txn("lo1", "loan_out", { loanId: "l1", amount: -300 }),
  txn("lo2", "loan_out", { loanId: "l2", amount: -300 }),
  txn("li1", "loan_in", { loanId: "l1", amount: 300 }),
  txn("inc1", "income", { loanId: "l1", amount: 20 }),
  txn("other-pay", "payment", { expenseId: "x9", amount: -50 }),
  txn("other-out", "loan_out", { loanId: "l9", amount: -50 }),
  txn("plain-income", "income", { amount: 80 }),
];
const keptReplaced = splitReplacedIds({ group: impactGroup, removedLoanIds: [], transactions: impactTxns });
assert.deepEqual([...keptReplaced].sort(), ["lo1", "lo2", "p1", "p2"], "payments and loan_outs; a retained loan's loan_in and income stay");
const removedReplaced = splitReplacedIds({ group: impactGroup, removedLoanIds: ["l1"], transactions: impactTxns });
assert.deepEqual([...removedReplaced].sort(), ["inc1", "li1", "lo1", "lo2", "p1", "p2"], "a removed loan's loan_in and income go too");

// Every impact scenario below registers its fixture in impactCases; the sweep at the end of the A6 blocks re-checks the
// invariants on each of them, over three `today` windows and both transaction orders.
const impactCases = [];
const impactWindows = ["2026-02-15", "2026-03-01", "2027-01-01"];
const idsOf = (list) => list.map(({ id }) => id);
const impactOf = ({ group, loans, rows }, today) => {
  const paymentsOf = (loanId) => rows.filter((t) => t.loanId === loanId && t.kind === "loan_in");
  const repayments = groupRepayments({ transactions: rows, loans, summaries: {} });
  return { repayments, paymentsOf, impact: splitImpact({ group, transactions: rows, repayments, paymentsOf, today }) };
};
// An unrelated income (loanId null) and a bystander repayment (loan_in + Overpayment income on a standalone loan) that
// no scenario's group touches; listed FIRST in a scenario's rows so "any sibling" can't pass for the touched leg.
const bystanderLoan = loanOf("lb", "Bea", 100, { splitGroupId: null });
const bystanderRows = () => [
  txn("by-free", "income", { loanId: null, amount: 80 }),
  txn("by-in", "loan_in", { loanId: "lb", amount: 100, repaymentId: "BY" }),
  txn("by-ex", "income", { loanId: "lb", amount: 5, repaymentId: "BY" }),
];
const bystanderIds = ["by-free", "by-in", "by-ex"];

// I1: a repayment on the split loan l1 with its own Overpayment income. inc1 sits in the direct bucket AND in plan.excess,
// and must come out once.
{
  const i1Rows = [...bystanderRows(), ...impactTxns.map((t) => (t.id === "li1" || t.id === "inc1" ? { ...t, repaymentId: "R1" } : t))];
  const i1Case = { name: "I1", group: impactGroup, loans: [...impactGroup.loans, bystanderLoan], rows: i1Rows, outside: [...bystanderIds, "other-pay", "other-out", "plain-income"] };
  impactCases.push(i1Case);
  const { impact: i1Impact } = impactOf(i1Case, "2026-03-01");
  assert.equal(i1Impact.expenseCount, 2);
  assert.equal(i1Impact.loanCount, 2);
  assert.equal(i1Impact.photoCount, 0);
  assert.deepEqual(idsOf(i1Impact.payments), ["p1", "p2"]);
  assert.deepEqual(idsOf(i1Impact.loanOuts), ["lo1", "lo2"]);
  assert.deepEqual(idsOf(i1Impact.repayments), ["li1"]);
  assert.deepEqual(idsOf(i1Impact.excessIncome), ["inc1"], "inc1 once, though it is both a direct row and R1's excess");
  assert.deepEqual(i1Impact.otherExcessIncome, []);
  assert.deepEqual(i1Impact.extraTransactionIds, [], "inc1 sits on l1, a group loan");
  assert.deepEqual(idsOf(i1Impact.rows), ["p1", "p2", "lo1", "lo2", "li1", "inc1"]);
  assert.deepEqual(i1Impact.transactionIds, idsOf(i1Impact.rows), "each id once, none from outside the group");
  assert.deepEqual(
    i1Impact.borrowerRepayments,
    [{ loanId: "l1", borrower: "Ana", repaidAmount: 300, paymentCount: 1 }],
    "Overpayment income is not in repaidAmount; l2 has no repayment"
  );
}

// I2: one repayment Y pays split loan s1 and standalone l2b, and its Overpayment income ey sits on l2b (the last
// payment's loan). A bystander repayment Z and an unrelated income come first.
const i2S1 = loanOf("s1", "Ana", 300, { photos: ["s1-a.jpg", "s1-b.jpg"] });
const i2L2b = loanOf("l2b", "Ana", 200, { splitGroupId: null, lentAt: "2026-01-20" });
const i2L3 = loanOf("l3", "Cy", 150, { splitGroupId: null });
const i2Group = { splitGroupId: "g1", expenses: [expense1("e1", "Food", 300)], loans: [i2S1] };
const i2Txns = (() => {
  const yAt = { createdAt: "2026-02-10T12:00:00.000Z" };
  return [
    txn("inc-free", "income", { loanId: null, amount: 80 }),
    txn("z", "loan_in", { loanId: "l3", amount: 150, repaymentId: "Z" }),
    txn("ez", "income", { loanId: "l3", amount: 10, repaymentId: "Z" }),
    txn("p1", "payment", { expenseId: "e1", amount: -300 }),
    txn("lo-s1", "loan_out", { loanId: "s1", amount: -300 }),
    txn("lo-l2b", "loan_out", { loanId: "l2b", amount: -200 }),
    txn("y1", "loan_in", { loanId: "s1", amount: 300, repaymentId: "Y", ...yAt }),
    txn("y2", "loan_in", { loanId: "l2b", amount: 200, repaymentId: "Y", ...yAt }),
    txn("ey", "income", { loanId: "l2b", amount: 20, repaymentId: "Y", ...yAt }),
  ];
})();
{
  const i2Case = { name: "I2", group: i2Group, loans: [i2S1, i2L2b, i2L3], rows: i2Txns, outside: ["y2", "z", "ez", "inc-free", "lo-l2b"] };
  impactCases.push(i2Case);
  const { impact: i2Impact } = impactOf(i2Case, "2026-03-01");
  assert.equal(i2Impact.expenseCount, 1);
  assert.equal(i2Impact.loanCount, 1);
  assert.equal(i2Impact.photoCount, 2, "the loan's two photos");
  assert.deepEqual(idsOf(i2Impact.payments), ["p1"]);
  assert.deepEqual(idsOf(i2Impact.loanOuts), ["lo-s1"]);
  assert.deepEqual(idsOf(i2Impact.repayments), ["y1"]);
  assert.deepEqual(idsOf(i2Impact.excessIncome), ["ey"], "ey: ₱20 Overpayment income on l2b");
  assert.deepEqual(i2Impact.otherExcessIncome, []);
  assert.deepEqual(i2Impact.extraTransactionIds, ["ey"]);
  assert.deepEqual(idsOf(i2Impact.rows), ["p1", "lo-s1", "y1", "ey"], "payments, loanOuts, repayments, excessIncome");
  assert.deepEqual(i2Impact.transactionIds, ["p1", "lo-s1", "y1", "ey"]);
  assert.equal(i2Impact.transactionIds.filter((id) => id === "ey").length, 1, "ey once");
  for (const id of i2Case.outside) {
    assert.ok(!i2Impact.transactionIds.includes(id), `${id} stays out of the split's rows`);
  }
  assert.deepEqual(i2Impact.borrowerRepayments, [{ loanId: "s1", borrower: "Ana", repaidAmount: 300, paymentCount: 1 }]);
}

// I3: S1 ₱100 is paid by R1 (₱60) and R2 (₱40, with R2's own ₱10 Overpayment income e2 on the standalone L2). Removing
// R1's payment alone would un-settle S1 and so break R2's income: the raw plan reports e2 under `others`. The split's
// impact touches BOTH repayments and takes e2 once, as R2's own excess; otherExcessIncome stays empty.
{
  const s3 = loanOf("s3", "Ana", 100);
  const l2c = loanOf("l2c", "Ben", 50, { splitGroupId: null, lentAt: "2026-01-20" });
  const i3Group = { splitGroupId: "g1", expenses: [expense1("e3", "Food", 100)], loans: [s3] };
  const at = (createdAt) => ({ createdAt });
  const i3Rows = [
    ...bystanderRows(),
    txn("p3", "payment", { expenseId: "e3", amount: -100 }),
    txn("lo-s3", "loan_out", { loanId: "s3", amount: -100 }),
    txn("r1", "loan_in", { loanId: "s3", amount: 60, repaymentId: "R1", ...at("2026-02-10T12:00:00.000Z") }),
    txn("r2-s3", "loan_in", { loanId: "s3", amount: 40, repaymentId: "R2", ...at("2026-02-12T12:00:00.000Z") }),
    txn("r2-l2", "loan_in", { loanId: "l2c", amount: 50, repaymentId: "R2", ...at("2026-02-12T12:00:00.000Z") }),
    txn("e2", "income", { loanId: "l2c", amount: 10, repaymentId: "R2", ...at("2026-02-12T12:00:00.000Z") }),
  ];
  const i3Case = { name: "I3", group: i3Group, loans: [s3, l2c, bystanderLoan], rows: i3Rows, outside: [...bystanderIds, "r2-l2"] };
  impactCases.push(i3Case);
  for (const today of impactWindows) {
    const { impact: i3Impact, repayments: i3Repayments, paymentsOf: i3PaymentsOf } = impactOf(i3Case, today);
    const r1 = i3Repayments.find(({ id }) => id === "R1");
    const rawPlan = planPaymentRemoval({ repayment: r1, paymentIds: ["r1"], repayments: i3Repayments, paymentsOf: i3PaymentsOf, today });
    assert.deepEqual(idsOf(rawPlan.others), ["e2"], `${today}: removing R1's payment alone breaks R2's income (the cross-repayment path fires)`);
    assert.equal(rawPlan.excess, undefined, "R1 has no Overpayment income of its own");
    assert.deepEqual(rawPlan.ids, ["r1", "e2"]);
    assert.deepEqual(idsOf(i3Impact.excessIncome), ["e2"], `${today}: e2 once, as R2's own excess`);
    assert.deepEqual(i3Impact.otherExcessIncome, [], `${today}: e2 is not counted a second time as another repayment's income`);
    assert.deepEqual(i3Impact.extraTransactionIds, ["e2"], "e2 sits on L2, outside the group");
    assert.equal(i3Impact.transactionIds.filter((id) => id === "e2").length, 1);
    assert.deepEqual(idsOf(i3Impact.repayments), ["r1", "r2-s3"], "R2's payment on L2 is not the split's");
    assert.deepEqual(idsOf(i3Impact.rows), ["p3", "lo-s3", "r1", "r2-s3", "e2"]);
    assert.deepEqual(i3Impact.borrowerRepayments, [{ loanId: "s3", borrower: "Ana", repaidAmount: 100, paymentCount: 2 }]);
  }
}

// I4: the overdraft check on ey's account. useSplits runs this before Delete / Revert, but the hook can't load in node,
// so the same findOverdraft calls are mirrored here from impact.transactionIds / impact.rows (like the A14 comment
// below, no edit to the hook). The group's rows sit on BPI (funded); ey (+20, on Cash) is the only row that can trip it:
// Cash holds 130 − 140 + 20 = 10, so removing ey's 20 leaves Cash ₱10 short.
{
  const accountOf = (id, name, type) => ({ id, name, type, creditLimit: null, statementDay: null, dueDay: null, archivedAt: null });
  const i4Accounts = [accountOf("cash", "Cash", "cash"), accountOf("bpi", "BPI", "debit")];
  const i4Now = "2026-03-01T04:00:00.000Z";
  const ledgerOf = (cashTopUp) => [
    txn("bpi-in", "adjust", { accountId: "bpi", amount: 2000 }),
    txn("cash-in", "adjust", { amount: 130 }),
    txn("cash-out", "payment", { expenseId: "x9", amount: -140 }),
    ...(cashTopUp > 0 ? [txn("cash-topup", "adjust", { amount: cashTopUp })] : []),
    ...i2Txns.map((t) => ({ ...t, accountId: t.id === "ey" ? "cash" : "bpi" })),
  ];
  const refusals = (ledger) => {
    const { impact: i4Impact } = impactOf({ group: i2Group, loans: [i2S1, i2L2b, i2L3], rows: ledger }, "2026-03-01");
    const withoutEy = (rows) => rows.filter(({ id }) => id !== "ey");
    const deleteWith = (ids) => findOverdraft({ accounts: i4Accounts, transactions: ledger, changes: [], isReplaced: ({ id }) => ids.has(id) });
    const revertWith = (rows) => findOverdraft({ accounts: i4Accounts, transactions: ledger, changes: rows.map((row) => buildReversal(row, i4Now)) });
    assert.ok(i4Impact.transactionIds.includes("ey"), "ey is in the impact");
    return {
      delete: deleteWith(new Set(i4Impact.transactionIds)),
      revert: revertWith(i4Impact.rows),
      deleteWithoutEy: deleteWith(new Set(withoutEy(i4Impact.rows).map(({ id }) => id))),
      revertWithoutEy: revertWith(withoutEy(i4Impact.rows)),
    };
  };
  const tight = refusals(ledgerOf(0));
  assert.equal(tight.delete?.account.id, "cash", "Delete is refused on Cash");
  assert.equal(tight.delete?.shortfall, 10, "Cash 10 − ey 20");
  assert.equal(tight.revert?.account.id, "cash", "Revert is refused on Cash");
  assert.equal(tight.revert?.shortfall, 10);
  assert.equal(tight.deleteWithoutEy, undefined, "without ey (the pre-fix rows) Delete sails through: BPI nets +300");
  assert.equal(tight.revertWithoutEy, undefined, "without ey Revert sails through");
  const funded = refusals(ledgerOf(500));
  assert.deepEqual(funded, { delete: undefined, revert: undefined, deleteWithoutEy: undefined, revertWithoutEy: undefined }, "Cash + 500 covers ey's 20");
}

// I5: a group with no expense rows (loans only) and one with no loans (category only).
{
  const z1 = loanOf("z1", "Ana", 200);
  const zeroExpense = { splitGroupId: "g1", expenses: [], loans: [z1] };
  const zeroExpenseRows = [
    ...bystanderRows(),
    txn("lo-z1", "loan_out", { loanId: "z1", amount: -200 }),
    txn("zi", "loan_in", { loanId: "z1", amount: 200, repaymentId: "ZR" }),
    txn("zx", "income", { loanId: "z1", amount: 15 }),
  ];
  const zeroExpenseCase = { name: "I5 zero expenses", group: zeroExpense, loans: [z1, bystanderLoan], rows: zeroExpenseRows, outside: bystanderIds };
  impactCases.push(zeroExpenseCase);
  const { impact: noExpenses } = impactOf(zeroExpenseCase, "2026-03-01");
  assert.equal(noExpenses.expenseCount, 0);
  assert.equal(noExpenses.loanCount, 1);
  assert.deepEqual(noExpenses.payments, []);
  assert.deepEqual(idsOf(noExpenses.loanOuts), ["lo-z1"]);
  assert.deepEqual(idsOf(noExpenses.repayments), ["zi"]);
  assert.deepEqual(idsOf(noExpenses.excessIncome), ["zx"]);
  assert.deepEqual(idsOf(noExpenses.rows), ["lo-z1", "zi", "zx"], "rows are non-empty without any expense row");
  assert.deepEqual(noExpenses.borrowerRepayments, [{ loanId: "z1", borrower: "Ana", repaidAmount: 200, paymentCount: 1 }]);

  const zeroLoan = { splitGroupId: "g1", expenses: [expense1("c1", "Food", 90)], loans: [] };
  const zeroLoanCase = {
    name: "I5 zero loans",
    group: zeroLoan,
    loans: [bystanderLoan],
    rows: [...bystanderRows(), txn("pc1", "payment", { expenseId: "c1", amount: -90 })],
    outside: bystanderIds,
  };
  impactCases.push(zeroLoanCase);
  const { impact: noLoans } = impactOf(zeroLoanCase, "2026-03-01");
  assert.equal(noLoans.expenseCount, 1);
  assert.equal(noLoans.loanCount, 0);
  assert.equal(noLoans.photoCount, 0);
  assert.deepEqual(idsOf(noLoans.payments), ["pc1"]);
  assert.deepEqual(noLoans.loanOuts, []);
  assert.deepEqual(noLoans.repayments, []);
  assert.deepEqual(noLoans.excessIncome, []);
  assert.deepEqual(noLoans.otherExcessIncome, []);
  assert.deepEqual(noLoans.extraTransactionIds, []);
  assert.deepEqual(noLoans.borrowerRepayments, []);
  assert.deepEqual(noLoans.transactionIds, ["pc1"]);
}

// Invariant sweep: I1, I2, I3 and I5 under every `today` window and in both transaction orders.
const sweepImpact = ({ name, group, loans, rows, outside }, today, isReversed) => {
  const label = `${name} @ ${today}${isReversed ? " (reversed)" : ""}`;
  const ordered = isReversed ? [...rows].reverse() : rows;
  const { impact, repayments, paymentsOf: sweepPaymentsOf } = impactOf({ group, loans, rows: ordered }, today);
  const groupLoanIds = new Set(group.loans.map(({ id }) => id));
  const isGroupLoan = (loanId) => loanId !== null && groupLoanIds.has(loanId);

  assert.deepEqual(impact.transactionIds, idsOf(impact.rows), `${label}: transactionIds are the rows' ids`);
  assert.equal(new Set(impact.transactionIds).size, impact.transactionIds.length, `${label}: every id once`);
  const inputIds = new Set(idsOf(rows));
  assert.ok(impact.transactionIds.every((id) => inputIds.has(id)), `${label}: no invented rows`);
  for (const id of outside) {
    assert.ok(!impact.transactionIds.includes(id), `${label}: ${id} is not the split's`);
  }

  for (const repayment of repayments.filter(({ payments }) => payments.some(({ txn: payment }) => isGroupLoan(payment.loanId)))) {
    const plan = planPaymentRemoval({
      repayment,
      paymentIds: repayment.payments.filter(({ txn: payment }) => isGroupLoan(payment.loanId)).map(({ txn: payment }) => payment.id),
      repayments,
      paymentsOf: sweepPaymentsOf,
      today,
    });
    assert.ok(plan.ids.every((id) => impact.transactionIds.includes(id)), `${label}: repayment ${repayment.id}'s whole removal plan is in the impact`);
  }

  assert.deepEqual(impact.otherExcessIncome, [], `${label}: ledger D3: a real impact never has other-excess income`);
  const excessIds = new Set(idsOf(impact.excessIncome));
  assert.ok(impact.otherExcessIncome.every(({ id }) => !excessIds.has(id)), `${label}: excess and other excess are disjoint`);
  assert.equal(new Set(idsOf(impact.excessIncome)).size, impact.excessIncome.length, `${label}: excessIncome is unique`);

  const expectedExtras = [...impact.excessIncome, ...impact.otherExcessIncome].filter(({ loanId }) => !isGroupLoan(loanId)).map(({ id }) => id);
  assert.deepEqual([...impact.extraTransactionIds].sort(), [...expectedExtras].sort(), `${label}: extras are exactly the excess rows off the group's loans`);
  const extraIds = new Set(impact.extraTransactionIds);
  assert.ok(
    impact.rows.every(({ loanId, id }) => loanId === null || isGroupLoan(loanId) || extraIds.has(id)),
    `${label}: no row on a loan outside the group except the extras`
  );

  // Delete's confirm and the Edit block both read "repaid" — they must agree per loan.
  const states = splitLoanStates({ loans: group.loans, paymentsOf: sweepPaymentsOf, lentAt: "2026-01-15", today });
  for (const state of states) {
    const repaid = impact.borrowerRepayments.find(({ loanId }) => loanId === state.loanId);
    assert.equal(repaid?.repaidAmount ?? 0, state.repaidTotal, `${label}: ${state.loanId} repaid agrees with splitLoanStates`);
  }
  assert.ok(impact.borrowerRepayments.every(({ loanId }) => states.some((state) => state.loanId === loanId)), `${label}: no repaid loan outside the group`);
};
for (const impactCase of impactCases) {
  for (const today of impactWindows) {
    sweepImpact(impactCase, today, false);
    sweepImpact(impactCase, today, true);
  }
}
assert.equal(impactCases.length, 5, "I1, I2, I3 and the two I5 groups all went through the sweep");

// ---------------------------------------------------------------- Confirm copy (A8, A9, A10): M1-M5 and the extractions
const EM_DASH = "\u2014";
const accountNameOf = (id) => ({ cash: "Cash", bpi: "BPI Savings" })[id];
const messagesOf = (impact) => ({
  delete: deleteSplitMessage({ impact, accountNameOf }),
  revert: revertSplitMessage({ impact, accountNameOf }),
});
const noEmDash = (message, label) => assert.ok(!message.includes(EM_DASH), `${label}: no em-dash in "${message}"`);
const msgImpact = (extra = {}) => ({
  expenseCount: 0,
  loanCount: 0,
  photoCount: 0,
  borrowerRepayments: [],
  excessIncome: [],
  otherExcessIncome: [],
  ...extra,
});
const repaid = (loanId, borrower, repaidAmount, paymentCount) => ({ loanId, borrower, repaidAmount, paymentCount });
const cashIncome = (id, amount, accountId = "cash") => txn(id, "income", { accountId, amount });
const HISTORY = "Everything stays in the account history, marked as reverted.";

// M1-M5, whole strings (design § Exact copy), Delete then Revert.
const copyCases = [
  {
    name: "M1 category only (0 people)",
    impact: msgImpact({ expenseCount: 2 }),
    delete: "This split and its 2 expenses are removed, and account balances go back.",
    revert: `This split and its 2 expenses are reverted, and account balances go back. ${HISTORY}`,
  },
  {
    name: "M2 no repayments",
    impact: msgImpact({ expenseCount: 1, loanCount: 2 }),
    delete: "This split and its 1 expense and 2 loans are removed, and account balances go back.",
    revert: `This split and its 1 expense and 2 loans are reverted, and account balances go back. ${HISTORY}`,
  },
  {
    name: "M3 loans only (0 expenses), one repayment, own income, 1 photo",
    impact: msgImpact({
      loanCount: 2,
      borrowerRepayments: [repaid("l1", "Ana", 300, 1)],
      excessIncome: [cashIncome("inc", 20)],
      photoCount: 1,
    }),
    delete:
      "This split and its 2 loans are removed, and account balances go back. The repayment goes with it: ₱300.00 from Ana. " +
      "₱20.00 overpayment income comes out of Cash. 1 loan photo is deleted.",
    revert:
      "This split and its 2 loans are reverted, and account balances go back. The repayment is reverted too: ₱300.00 from Ana. " +
      `₱20.00 overpayment income comes out of Cash. ${HISTORY}`,
  },
  {
    name: "M4 everything (own income on two accounts, income from another payment, 2 photos)",
    impact: msgImpact({
      expenseCount: 1,
      loanCount: 2,
      borrowerRepayments: [repaid("l1", "Ana", 1500, 2), repaid("l2", "Ben", 150, 1)],
      excessIncome: [cashIncome("inc-a", 20), cashIncome("inc-b", 30, "bpi")],
      otherExcessIncome: [cashIncome("inc-o", 10)],
      photoCount: 2,
    }),
    delete:
      "This split and its 1 expense and 2 loans are removed, and account balances go back. " +
      "The repayments go with it: ₱1,500.00 from Ana and ₱150.00 from Ben. " +
      "₱50.00 overpayment income comes out of Cash and BPI Savings. " +
      "₱10.00 overpayment income from another payment comes out of Cash. 2 loan photos are deleted.",
    revert:
      "This split and its 1 expense and 2 loans are reverted, and account balances go back. " +
      "The repayments are reverted too: ₱1,500.00 from Ana and ₱150.00 from Ben. " +
      "₱50.00 overpayment income comes out of Cash and BPI Savings. " +
      `₱10.00 overpayment income from another payment comes out of Cash. ${HISTORY}`,
  },
  {
    name: "M5 one borrower, two payments",
    impact: msgImpact({ expenseCount: 1, loanCount: 1, borrowerRepayments: [repaid("l1", "Ana", 300, 2)] }),
    delete:
      "This split and its 1 expense and 1 loan are removed, and account balances go back. The repayments go with it: ₱300.00 from Ana.",
    revert:
      "This split and its 1 expense and 1 loan are reverted, and account balances go back. " +
      `The repayments are reverted too: ₱300.00 from Ana. ${HISTORY}`,
  },
];
for (const { name, impact, delete: expectedDelete, revert: expectedRevert } of copyCases) {
  const messages = messagesOf(impact);
  assert.equal(messages.delete, expectedDelete, `${name}: Delete`);
  assert.equal(messages.revert, expectedRevert, `${name}: Revert`);
  noEmDash(messages.delete, `${name}: Delete`);
  noEmDash(messages.revert, `${name}: Revert`);
}
assert.equal(copyCases.length, 5, "M1 to M5, both helpers");

// Only M4 carries income from another payment; M3 has no expense rows, M1 has no people.
assert.deepEqual(
  copyCases.filter(({ impact }) => impact.otherExcessIncome.length > 0).map(({ name }) => name.slice(0, 2)),
  ["M4"]
);
assert.equal(copyCases[2].impact.expenseCount, 0, "M3 is loans only");
assert.equal(copyCases[0].impact.loanCount, 0, "M1 has no loans, so no people");

// Edge shapes the table doesn't list. A group is never empty; the "rows" lead is only a fallback.
assert.equal(
  deleteSplitMessage({ impact: msgImpact(), accountNameOf }),
  "This split and its rows are removed, and account balances go back.",
  "no rows at all falls back to 'rows' rather than printing a blank"
);
assert.equal(
  deleteSplitMessage({ impact: msgImpact({ loanCount: 1, photoCount: 1 }), accountNameOf }),
  "This split and its 1 loan are removed, and account balances go back. 1 loan photo is deleted.",
  "a single photo reads 'is deleted'"
);
assert.equal(
  deleteSplitMessage({ impact: msgImpact({ loanCount: 1, photoCount: 3 }), accountNameOf }),
  "This split and its 1 loan are removed, and account balances go back. 3 loan photos are deleted.",
  "several photos read 'are deleted'"
);
assert.equal(
  revertSplitMessage({ impact: msgImpact({ loanCount: 1, photoCount: 3 }), accountNameOf }),
  `This split and its 1 loan are reverted, and account balances go back. ${HISTORY}`,
  "Revert never mentions photos: they stay"
);
assert.equal(
  deleteSplitMessage({
    impact: msgImpact({ expenseCount: 1, otherExcessIncome: [cashIncome("o1", 10), cashIncome("o2", 5.5, "bpi")] }),
    accountNameOf,
  }),
  "This split and its 1 expense are removed, and account balances go back. " +
    "₱15.50 overpayment income from another payment comes out of Cash and BPI Savings.",
  "income from another payment alone (no own income, no repayments)"
);
assert.equal(
  deleteSplitMessage({
    impact: msgImpact({
      expenseCount: 1,
      borrowerRepayments: [repaid("l1", "Ana", 100, 1), repaid("l2", "Ben", 50, 1), repaid("l3", "Cy", 25, 1)],
    }),
    accountNameOf,
  }),
  "This split and its 1 expense are removed, and account balances go back. " +
    "The repayments go with it: ₱100.00 from Ana, ₱50.00 from Ben and ₱25.00 from Cy.",
  "two borrowers with one payment each are plural; three names are comma-joined"
);

// Invariants over every combination of the impact's parts, against an expected message composed from literal pieces
// (so a clause dropped, duplicated or reordered fails here even when no M row lists that combination).
const leadParts = { "1,0": "1 expense", "2,0": "2 expenses", "0,1": "1 loan", "0,2": "2 loans", "1,1": "1 expense and 1 loan", "2,2": "2 expenses and 2 loans", "1,2": "1 expense and 2 loans", "2,1": "2 expenses and 1 loan" };
const repaidVariants = [
  { repayments: [], text: null, plural: false },
  { repayments: [repaid("l1", "Ana", 300, 1)], text: "₱300.00 from Ana", plural: false },
  { repayments: [repaid("l1", "Ana", 300, 2)], text: "₱300.00 from Ana", plural: true },
  { repayments: [repaid("l1", "Ana", 300, 1), repaid("l2", "Ben", 1150.5, 1)], text: "₱300.00 from Ana and ₱1,150.50 from Ben", plural: true },
];
const ownVariants = [
  { rows: [], text: null },
  { rows: [cashIncome("o1", 20)], text: "₱20.00 overpayment income comes out of Cash." },
  { rows: [cashIncome("o1", 20), cashIncome("o2", 30, "bpi"), cashIncome("o3", 0.5)], text: "₱50.50 overpayment income comes out of Cash and BPI Savings." },
];
const otherVariants = [
  { rows: [], text: null },
  { rows: [cashIncome("x1", 10)], text: "₱10.00 overpayment income from another payment comes out of Cash." },
];
let copySweepCount = 0;
for (const [counts, parts] of Object.entries(leadParts)) {
  const [expenseCount, loanCount] = counts.split(",").map(Number);
  for (const { repayments, text, plural } of repaidVariants) {
    for (const own of ownVariants) {
      for (const other of otherVariants) {
        for (const photoCount of [0, 1, 2]) {
          const impact = msgImpact({
            expenseCount,
            loanCount,
            borrowerRepayments: repayments,
            excessIncome: own.rows,
            otherExcessIncome: other.rows,
            photoCount,
          });
          const label = `copy sweep ${counts} / ${text} / ${own.text} / ${other.text} / ${photoCount} photos`;
          const income = [own.text, other.text].filter((sentence) => sentence !== null);
          const expectedFor = ({ verb, repaidLead, closing }) =>
            [
              `This split and its ${parts} are ${verb}, and account balances go back.`,
              ...(text === null ? [] : [`${repaidLead}: ${text}.`]),
              ...income,
              ...(closing === null ? [] : [closing]),
            ].join(" ");
          const photoClosing = photoCount === 0 ? null : `${photoCount} loan ${photoCount === 1 ? "photo is" : "photos are"} deleted.`;
          const messages = messagesOf(impact);
          assert.equal(
            messages.delete,
            expectedFor({ verb: "removed", repaidLead: plural ? "The repayments go with it" : "The repayment goes with it", closing: photoClosing }),
            `${label}: Delete`
          );
          assert.equal(
            messages.revert,
            expectedFor({ verb: "reverted", repaidLead: plural ? "The repayments are reverted too" : "The repayment is reverted too", closing: HISTORY }),
            `${label}: Revert`
          );
          noEmDash(messages.delete, `${label}: Delete`);
          noEmDash(messages.revert, `${label}: Revert`);
          assert.ok(!messages.revert.toLowerCase().includes("photo"), `${label}: Revert never mentions photos`);
          assert.ok(!/ {2}|\.\./.test(messages.delete + messages.revert), `${label}: no doubled space or full stop`);
          copySweepCount += 1;
        }
      }
    }
  }
}
assert.equal(copySweepCount, 8 * 4 * 3 * 2 * 3, "every combination ran");

// Real impacts (I1-I5, every window and order) read through the same helpers: counts in the lead, every repaid amount
// and borrower named, never "from another payment" (ledger D3), no em-dash.
for (const impactCase of impactCases) {
  for (const today of impactWindows) {
    const { impact } = impactOf(impactCase, today);
    const label = `${impactCase.name} @ ${today}`;
    const messages = messagesOf(impact);
    const parts = countsLabel([
      { count: impact.expenseCount, singular: "expense", plural: "expenses" },
      { count: impact.loanCount, singular: "loan", plural: "loans" },
    ]);
    assert.ok(messages.delete.startsWith(`This split and its ${parts} are removed, and account balances go back.`), `${label}: Delete lead`);
    assert.ok(messages.revert.startsWith(`This split and its ${parts} are reverted, and account balances go back.`), `${label}: Revert lead`);
    assert.ok(messages.revert.endsWith(HISTORY), `${label}: Revert ends with the history sentence`);
    for (const { repaidAmount, borrower } of impact.borrowerRepayments) {
      const named = `${formatAmount(repaidAmount)} from ${borrower}`;
      assert.ok(messages.delete.includes(named) && messages.revert.includes(named), `${label}: names ${named}`);
    }
    assert.equal(messages.delete.includes("overpayment income comes out of"), impact.excessIncome.length > 0, `${label}: own income clause`);
    assert.ok(!messages.delete.includes(OTHER_PAYMENT_INCOME) && !messages.revert.includes(OTHER_PAYMENT_INCOME), `${label}: no other-payment income`);
    noEmDash(messages.delete, `${label}: Delete`);
    noEmDash(messages.revert, `${label}: Revert`);
  }
}

// The extractions, pinned directly. The loan wording that consumes them stays pinned by scripts/loan-check.mjs.
assert.equal(joinNames([]), "");
assert.equal(joinNames(["A"]), "A");
assert.equal(joinNames(["A", "B"]), "A and B");
assert.equal(joinNames(["A", "B", "C"]), "A, B and C");
assert.equal(joinNames(["A", "B", "C", "D"]), "A, B, C and D");

const countParts = (expenses, loans) => [
  { count: expenses, singular: "expense", plural: "expenses" },
  { count: loans, singular: "loan", plural: "loans" },
];
assert.equal(countsLabel(countParts(1, 0)), "1 expense", "a zero part is dropped");
assert.equal(countsLabel(countParts(0, 2)), "2 loans", "a zero first part is dropped too");
assert.equal(countsLabel(countParts(2, 1)), "2 expenses and 1 loan", "two parts, in order, singular and plural");
assert.equal(countsLabel(countParts(0, 0)), null, "all zero is null");
assert.equal(countsLabel([]), null, "no parts is null");

const bothAccounts = [cashIncome("c1", 20), cashIncome("b1", 30, "bpi")];
assert.equal(overpaymentOutClause({ removed: bothAccounts, accountNameOf }), "₱50.00 overpayment income comes out of Cash and BPI Savings");
assert.equal(
  overpaymentOutClause({ removed: bothAccounts, accountNameOf, income: OTHER_PAYMENT_INCOME }),
  "₱50.00 overpayment income from another payment comes out of Cash and BPI Savings"
);
assert.equal(overpaymentOutClause({ removed: [], accountNameOf }), undefined);
assert.equal(overpaymentOutClause({ removed: [], accountNameOf, income: OTHER_PAYMENT_INCOME }), undefined);
assert.equal(
  overpaymentOutClause({ removed: [cashIncome("c1", 0.1), cashIncome("c2", 0.2)], accountNameOf }),
  "₱0.30 overpayment income comes out of Cash",
  "the total is rounded to 2 places and an account is named once"
);

assert.equal(otherIncomeClause({ others: [], accountNameOf }), undefined);
assert.equal(otherIncomeClause({ accountNameOf }), undefined, "no `others` (pre-A3 loan fixtures) is still undefined");
assert.equal(
  otherIncomeClause({ others: bothAccounts, accountNameOf }),
  overpaymentOutClause({ removed: bothAccounts, accountNameOf, income: OTHER_PAYMENT_INCOME }),
  "otherIncomeClause is overpaymentOutClause with the other-payment wording"
);
assert.equal(otherIncomeClause({ others: bothAccounts, accountNameOf }), "₱50.00 overpayment income from another payment comes out of Cash and BPI Savings");

// ---------------------------------------------------------------- Reconstruct (A7)
const reconstructed = (expenses, loans) => reconstructSplit({ splitGroupId: "g1", expenses, loans });
const roundTrip = (draft) => {
  const shares = allocateShares({ total: draft.total, owner: draft.owner, people: draft.people });
  const amounts = allocateCategories({ ownerShare: shares.owner, categories: draft.categories });
  return { shares, amounts };
};

const equalDraft = reconstructed([expense1("e1", "Food", 333.34)], [loanOf("l2", "Ben", 333.33), loanOf("l1", "Ana", 333.33)]);
assert.equal(equalDraft.total, 1000);
assert.deepEqual(equalDraft.people.map(({ borrower }) => borrower), ["Ana", "Ben"], "people sorted by borrower");
assert.ok(equalDraft.people.every(({ pinned }) => pinned === null));
assert.deepEqual(equalDraft.owner, { pinned: null });
assert.ok(equalDraft.categories.every(({ pinned }) => pinned === null));
assert.deepEqual(roundTrip(equalDraft).shares, { owner: 333.34, people: [333.33, 333.33] });

const customDraft = reconstructed([expense1("e1", "Food", 400)], [loanOf("l1", "Ana", 300), loanOf("l2", "Ben", 300)]);
assert.deepEqual(customDraft.people.map(({ pinned }) => pinned), [300, 300]);
assert.deepEqual(customDraft.owner, { pinned: null });
assert.deepEqual(roundTrip(customDraft).shares, { owner: 400, people: [300, 300] });

const gasDraft = reconstructed(
  [expense1("e3", "Rent", 300), expense1("e2", "Gas", 100), expense1("e1", "Food", 200)],
  [loanOf("l1", "Ana", 400)]
);
assert.deepEqual(gasDraft.categories.map(({ category }) => category), ["Food", "Gas", "Rent"]);
assert.deepEqual(gasDraft.categories.map(({ pinned }) => pinned), [null, 100, 300]);
assert.deepEqual(roundTrip(gasDraft).amounts, [200, 100, 300]);
const evenCategories = reconstructed(
  [expense1("e1", "Food", 200), expense1("e2", "Gas", 200), expense1("e3", "Rent", 200)],
  [loanOf("l1", "Ana", 600)]
);
assert.deepEqual(evenCategories.categories.map(({ pinned }) => pinned), [null, null, null]);
assert.deepEqual(roundTrip(evenCategories).amounts, [200, 200, 200]);

const loansOnly = reconstructed([], [loanOf("l1", "Ana", 300), loanOf("l2", "Ben", 300)]);
assert.equal(loansOnly.total, 600);
assert.deepEqual(loansOnly.categories, []);
assert.deepEqual(roundTrip(loansOnly).shares, { owner: 0, people: [300, 300] }, "owner share 0 survives the round trip");

// ---------------------------------------------------------------- Plan (A1, A2, A4 consumed; A19-A22 inputs)
const planDraft = (extra = {}) => ({
  splitGroupId: null,
  total: 1000,
  accountId: "cash",
  paidDate: "2026-02-10",
  note: " dinner ",
  owner: free,
  people: [person("Ana"), person("Ben")],
  categories: [cat("Food")],
  ...extra,
});
const cashPlan = buildSplitPlan({ draft: planDraft(), accountType: "cash", existing: undefined, splitGroupId: "g1" });
assert.equal(cashPlan.splitGroupId, "g1");
assert.equal(cashPlan.expenses.length, 1);
assert.equal(cashPlan.expenses[0].id, null);
assert.equal(cashPlan.expenses[0].fields.amount, 333.34);
assert.equal(cashPlan.expenses[0].fields.notes, "dinner");
assert.equal(cashPlan.expenses[0].fields.recurrence, "one-off");
assert.equal(cashPlan.expenses[0].fields.status, "paid");
assert.equal(cashPlan.expenses[0].fields.splitGroupId, "g1");
assert.equal(cashPlan.expenses[0].fields.revertedAt, null);
assert.equal(cashPlan.expenses[0].payment.amount, -333.34);
assert.equal(cashPlan.expenses[0].payment.note, "Food");
assert.equal(cashPlan.loans.length, 2);
assert.deepEqual(cashPlan.loans.map(({ input }) => [input.borrower, input.principal]), [["Ana", 333.33], ["Ben", 333.33]]);
assert.ok(cashPlan.loans.every(({ id, input }) => id === null && input.interest.type === "none" && input.splitGroupId === "g1"));
assert.deepEqual(cashPlan.removedExpenseIds, []);
assert.deepEqual(cashPlan.removedLoanIds, []);
assert.deepEqual(cashPlan.changes.map(({ amount }) => amount), [-333.34, -333.33, -333.33]);
assert.ok(cashPlan.changes.every(({ accountId }) => accountId === "cash"));
assert.equal(centsOf(cashPlan.changes.map(({ amount }) => Math.abs(amount))), 100000);

const cardPlan = buildSplitPlan({ draft: planDraft({ accountId: "card" }), accountType: "credit", existing: undefined, splitGroupId: "g1" });
assert.deepEqual(cardPlan.changes.map(({ amount }) => amount), [333.34, 333.33, 333.33], "card: every row is positive");
assert.equal(cardPlan.expenses[0].payment.amount, 333.34);

const stamped = cashPlan;
assert.equal(stamped.expenses[0].fields.paidDate, "2026-02-10");
assert.equal(stamped.expenses[0].payment.createdAt, "2026-02-10");
assert.ok(stamped.loans.every(({ input }) => input.lentAt === "2026-02-10"), "one date, stamped in all three places");
assert.equal(stamped.expenses[0].fields.cycleYear, undefined, "a split payment has no cycle");

const loansOnlyPlan = buildSplitPlan({
  draft: planDraft({ owner: pin(0), people: [person("Ana", 1000)] }),
  accountType: "cash",
  existing: undefined,
  splitGroupId: "g1",
});
assert.deepEqual(loansOnlyPlan.expenses, [], "owner share 0 writes no expense row");
assert.deepEqual(loansOnlyPlan.loans.map(({ input }) => input.principal), [1000]);
assert.deepEqual(loansOnlyPlan.changes, [{ accountId: "cash", amount: -1000 }]);
const noZeroRows = buildSplitPlan({
  draft: planDraft({ total: 0.01, people: [person("Ana"), person("Ben")] }),
  accountType: "cash",
  existing: undefined,
  splitGroupId: "g1",
});
assert.deepEqual(noZeroRows.loans, [], "a ₱0 loan row is never written");
assert.equal(noZeroRows.expenses.length, 1);

const fixedInterest = { type: "fixed", amount: 50 };
const planExisting = {
  splitGroupId: "g1",
  expenses: [expense1("e1", "Food", 333.34)],
  loans: [loanOf("l1", "Ana", 333.33, { interest: fixedInterest }), loanOf("l2", "Ben", 333.33)],
};
const editPlan = buildSplitPlan({
  draft: planDraft({
    splitGroupId: "g1",
    categories: [cat("Food", null, "e1")],
    people: [person("Ana", null, "l1"), person("Cy")],
  }),
  accountType: "cash",
  existing: planExisting,
  splitGroupId: "g1",
});
assert.equal(editPlan.expenses[0].id, "e1");
assert.equal(editPlan.loans[0].id, "l1");
assert.deepEqual(editPlan.loans[0].input.interest, fixedInterest, "a retained loan keeps its interest");
assert.equal(editPlan.loans[1].id, null, "a new person gets a new loan");
assert.deepEqual(editPlan.loans[1].input.interest, { type: "none" });
assert.deepEqual(editPlan.removedLoanIds, ["l2"]);
assert.deepEqual(editPlan.removedExpenseIds, []);

assert.throws(
  () =>
    buildSplitPlan({
      draft: planDraft({ splitGroupId: "g1", people: [person("Zed", null, "zzz")] }),
      accountType: "cash",
      existing: planExisting,
      splitGroupId: "g1",
    }),
  /This split changed/,
  "a stale loan id throws"
);
assert.throws(
  () =>
    buildSplitPlan({
      draft: planDraft({ categories: [cat("Food", null, "e1")] }),
      accountType: "cash",
      existing: undefined,
      splitGroupId: "g1",
    }),
  /This split changed/,
  "an id with no existing group throws"
);

// A repeated id is as stale as an unknown one (utils/splits/buildSplitPlan.ts: a Set size check on the non-null ids).
// Both ids exist in `planExisting`, so only the repeat can trigger the throw.
const STALE_MESSAGE = "This split changed. Reopen it and try again.";
assert.throws(
  () =>
    buildSplitPlan({
      draft: planDraft({ splitGroupId: "g1", people: [person("Ana", null, "l1"), person("Ana again", null, "l1")] }),
      accountType: "cash",
      existing: planExisting,
      splitGroupId: "g1",
    }),
  { message: STALE_MESSAGE },
  "a loanId repeated on two people throws"
);
assert.throws(
  () =>
    buildSplitPlan({
      draft: planDraft({
        splitGroupId: "g1",
        categories: [cat("Food", null, "e1"), cat("Gas", null, "e1")],
        people: [person("Ana", null, "l1")],
      }),
      accountType: "cash",
      existing: planExisting,
      splitGroupId: "g1",
    }),
  { message: STALE_MESSAGE },
  "an expenseId repeated on two categories throws"
);
const newPeoplePlan = buildSplitPlan({
  draft: planDraft({ people: [person("Ana"), person("Ben")], categories: [cat("Food"), cat("Gas")] }),
  accountType: "cash",
  existing: undefined,
  splitGroupId: "g1",
});
assert.deepEqual(newPeoplePlan.loans.map(({ id }) => id), [null, null], "several new people with null ids still build");
assert.deepEqual(newPeoplePlan.expenses.map(({ id }) => id), [null, null], "several new categories with null ids still build");

// ---------------------------------------------------------------- Backup helpers (A24)
assert.equal(hasValidSplitFields({}), true, "a backup from before splits");
assert.equal(hasValidSplitFields({ splitGroupId: "g1", revertedAt: null }), true);
assert.equal(hasValidSplitFields({ splitGroupId: null, revertedAt: "2026-02-01T00:00:00.000Z" }), true);
assert.equal(hasValidSplitFields({ splitGroupId: 5 }), false);
assert.equal(hasValidSplitFields({ revertedAt: 7 }), false);
assert.deepEqual(withSplitDefaults({}), { splitGroupId: null, revertedAt: null });
const withFields = { splitGroupId: "g1", revertedAt: "2026-02-01T00:00:00.000Z" };
assert.deepEqual(withSplitDefaults(withFields), withFields, "stored fields are kept");
assert.deepEqual(withSplitDefaults({ splitGroupId: "g1" }), { splitGroupId: "g1", revertedAt: null });

// ---------------------------------------------------------------- A8 sign + A13 card sign half
assert.deepEqual(loanOutChanges({ accountId: "a", principal: 500 }, "credit"), [{ accountId: "a", amount: 500 }], "a card loan_out is +principal");
for (const type of ["debit", "cash", undefined]) {
  assert.deepEqual(loanOutChanges({ accountId: "a", principal: 500 }, type), [{ accountId: "a", amount: -500 }], `${type} loan_out is -principal`);
}
assert.deepEqual(loanOutChanges({ accountId: null, principal: 500 }, "credit"), [], "a loan lent before Recur has no loan_out");
assert.ok(Object.is(signedSpend(0, "cash"), 0), "a zero cash spend is +0, never -0");
assert.ok(Object.is(signedSpend(0, "credit"), 0));
assert.equal(signedSpend(333.335, "cash"), -333.34);

// ---------------------------------------------------------------- A9 card balance + available limit
// context/AccountContext.tsx:270-276 sums every signed amount per account; utils/accounts/suggestCard.ts:28 is limit − balance;
// components/accounts/AccountCard.tsx:77 shows the same `limit - balance`. Mirrored here, no edit.
const card = { id: "card", name: "Card", type: "credit", creditLimit: 5000, statementDay: 20, dueDay: 5, archivedAt: null };
const cash = { id: "cash", name: "Cash", type: "cash", creditLimit: null, statementDay: null, dueDay: null, archivedAt: null };
const cardLoanOut = txn("c-lo", "loan_out", { accountId: "card", loanId: "l1", amount: 500, createdAt: new Date(2026, 1, 10, 12).toISOString() });
const cardPayment = txn("c-pay", "payment", { accountId: "card", expenseId: "e1", amount: 500, createdAt: new Date(2026, 1, 12, 12).toISOString() });
const cardBalance = [cardLoanOut, cardPayment].reduce((sum, { amount }) => sum + amount, 0);
assert.equal(cardBalance, 1000, "a card owes the loan_out and the owner's payment");
assert.equal(round(card.creditLimit - cardBalance, 2), 4000, "available limit");

// ---------------------------------------------------------------- A10 statement
const cardTxns = [cardLoanOut, cardPayment].map(({ id, amount, createdAt, kind }) => ({ id, amount, createdAt, kind }));
const bill = (txns, month) =>
  computeBill({ txns, statementDay: 20, dueDay: 5, year: 2026, month, override: null, now: new Date(2026, 3, 1) });
assert.equal(bill(cardTxns, 2).estimate, 1000, "statement 1000: the loan_out and the payment, both before the Feb 20 cut-off");
assert.equal(bill(cardTxns, 2).amount, 1000);
assert.deepEqual([...unsettledDebitIds(cardTxns)].sort(), ["c-lo", "c-pay"], "both are unsettled until a payment comes in");
assert.deepEqual(
  [...unsettledDebitIds([...cardTxns, { id: "settle", amount: -500, createdAt: new Date(2026, 1, 15, 12).toISOString(), kind: "transfer" }])],
  ["c-pay"],
  "a 500 settlement clears the older debit first"
);
const lateLoanOut = { id: "late", amount: 500, createdAt: new Date(2026, 1, 25, 12).toISOString(), kind: "loan_out" };
assert.equal(bill([...cardTxns, lateLoanOut], 2).estimate, 1000, "a loan_out after the cut-off isn't on this statement");
assert.equal(bill([...cardTxns, lateLoanOut], 3).estimate, 1500, "it lands on the next bill");

// ---------------------------------------------------------------- A11 overdraft
const accounts = [card, cash];
const cashLedger = [txn("cash-in", "adjust", { amount: 600 })];
assert.equal(
  findOverdraft({
    accounts,
    transactions: [txn("card-spent", "payment", { accountId: "card", amount: 4500 })],
    changes: [{ accountId: "card", amount: 1000 }],
  }),
  undefined,
  "a card charge past its limit is never an overdraft"
);
const combined = findOverdraft({
  accounts,
  transactions: cashLedger,
  changes: [-333.34, -333.33, -333.33].map((amount) => ({ accountId: "cash", amount })),
});
assert.equal(combined?.account.id, "cash", "three split rows are checked together");
assert.equal(combined?.shortfall, 400, "600 balance, 1000 spent");
assert.equal(
  findOverdraft({ accounts, transactions: cashLedger, changes: [{ accountId: "cash", amount: -333.34 }] }),
  undefined,
  "one 333.34 row alone fits under 600, so only the combined check catches the split"
);

// Editing a split that is already paid: the balance 600 already has the group's old -1000 rows, and isReplaced adds them back.
const oldGroup = {
  splitGroupId: "g1",
  expenses: [expense1("e1", "Food", 333.34)],
  loans: [loanOf("l1", "Ana", 333.33), loanOf("l2", "Ben", 333.33)],
};
const oldLedger = [
  txn("cash-in", "adjust", { amount: 1600 }),
  txn("old-pay", "payment", { expenseId: "e1", amount: -333.34 }),
  txn("old-out1", "loan_out", { loanId: "l1", amount: -333.33 }),
  txn("old-out2", "loan_out", { loanId: "l2", amount: -333.33 }),
];
const sameChanges = [-333.34, -333.33, -333.33].map((amount) => ({ accountId: "cash", amount }));
const replacedIds = splitReplacedIds({ group: oldGroup, removedLoanIds: [], transactions: oldLedger });
assert.equal(
  findOverdraft({ accounts, transactions: oldLedger, changes: sameChanges, isReplaced: (t) => replacedIds.has(t.id) }),
  undefined,
  "the rewrite replaces the old rows, so 600 + 1000 − 1000 stays above 0"
);
assert.equal(
  findOverdraft({ accounts, transactions: oldLedger, changes: sameChanges })?.shortfall,
  400,
  "without isReplaced the old rows are counted twice"
);

// ---------------------------------------------------------------- A12 reversal
const loanOutOriginal = txn("lo-orig", "loan_out", { loanId: "l1", amount: 500, accountId: "card", createdAt: "2026-02-10T04:00:00.000Z" });
const reversal = buildReversal(loanOutOriginal, "2026-02-11T04:00:00.000Z");
assert.equal(reversal.kind, "reversal");
assert.equal(reversal.amount, -500, "reverting +500 gives -500");
assert.equal(reversal.reversesId, "lo-orig");
assert.equal(reversal.loanId, "l1");
assert.equal(reversal.createdAt, "2026-02-11T04:00:00.000Z");

// ---------------------------------------------------------------- A14 net worth identity
// Mirrors context/AccountContext.tsx:287-299 (credit balance is owed, the rest is assets) and utils/useNetWorth.ts:28-31
// (lent = open balances of un-reverted loans; net = assets − owed + lent). The hook can't load in node.
const netWorthOf = ({ ledger, loans }) => {
  const balanceOf = (accountId) => ledger.filter((t) => t.accountId === accountId).reduce((sum, t) => sum + t.amount, 0);
  const assets = round(balanceOf("cash"), 2);
  const owed = round(balanceOf("card"), 2);
  const lent = round(
    loans
      .filter((loan) => loan.revertedAt == null)
      .reduce((sum, loan) => {
        const summary = summarizeLoan({ loan, payments: [], today: "2026-02-20" });
        return sum + (summary.isSettled ? 0 : summary.balance);
      }, 0),
    2
  );
  return { assets, owed, lent, net: round(assets - owed + lent, 2) };
};
const dinnerLoan = loanOf("l1", "Ana", 500, { accountId: "card" });
const dinner = [
  txn("d-pay", "payment", { accountId: "card", expenseId: "e1", amount: 500 }),
  txn("d-out", "loan_out", { accountId: "card", loanId: "l1", amount: 500 }),
];
const beforeRevert = netWorthOf({ ledger: dinner, loans: [dinnerLoan] });
assert.deepEqual(beforeRevert, { assets: 0, owed: 1000, lent: 500, net: -500 }, "₱1,000 card dinner split 50/50: owe 1000, lent 500");

const reversals = dinner.map((original) => ({ ...buildReversal(original, "2026-02-12T04:00:00.000Z"), id: `rev-${original.id}` }));
const afterLedger = [...dinner, ...reversals];
assert.deepEqual(inEffectTransactions(afterLedger), [], "a reversed pair drops the original and the reversal");
assert.deepEqual(
  netWorthOf({ ledger: afterLedger, loans: [{ ...dinnerLoan, revertedAt: "2026-02-12T04:00:00.000Z" }] }),
  { assets: 0, owed: 0, lent: 0, net: 0 },
  "reverting the whole group puts owed, lent and net back to 0"
);

// ---------------------------------------------------------------- A15 Activity / Stats
// A card loan_out surfaces as a "loan" entry (utils/useLoanActivity.ts:39-47, amount = Math.abs) that neither the category
// breakdown nor Net this month counts; only the owner's payment entry does. app/account/[id].tsx:288 routes loan rows to the
// loan, and no reader labels a loan_out as money in.
const loanEntry = { kind: "loan", key: "c-lo", loanTxn: { kind: "loan_out", amount: 500 }, loan: undefined, amount: 500 };
assert.equal(categoryLine(loanEntry, "expenses"), null, "a loan adds to no expense category");
assert.equal(categoryLine(loanEntry, "income"), null, "a loan is never money in");
assert.equal(netFlow(loanEntry), 0, "a loan adds nothing to Net this month");
const ownerEntry = (isCard) => ({ kind: "expense", expense: { category: "Food" }, amount: 500, isCard });
assert.equal(categoryLine(ownerEntry(false), "expenses").category, "Food");
assert.equal(categoryLine(ownerEntry(false), "expenses").amount, 500, "only the owner's share counts");
assert.equal(netFlow(ownerEntry(false)), -500, "a cash payment is spending");
assert.equal(netFlow(ownerEntry(true)), 0, "a card charge counts once its bill is paid");

// ---------------------------------------------------------------- R7 widget
// utils/widget/refreshUpcomingBillsWidget.ts:25 reads every expense, but hasCycleIn is false for a one-off, so a split row
// (reverted or not) never reaches the widget; that is why the widget is out of scope.
assert.equal(hasCycleIn({ recurrence: "one-off", startYear: null, startMonth: null, endYear: null, endMonth: null }, 2026, 1), false);
assert.equal(hasCycleIn({ recurrence: "monthly", startYear: null, startMonth: null, endYear: null, endMonth: null }, 2026, 1), true);

console.log("split-expense-check passed");
