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
assert.deepEqual(editIssues(editDraft([person("Ben", null, "l2")]), { allowRemovingRepaidBorrower: true }), []);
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
const impact = splitImpact({ group: impactGroup, transactions: impactTxns });
assert.equal(impact.expenseCount, 2);
assert.equal(impact.loanCount, 2);
assert.deepEqual(impact.payments.map(({ id }) => id), ["p1", "p2"]);
assert.deepEqual(impact.loanOuts.map(({ id }) => id), ["lo1", "lo2"]);
assert.deepEqual(impact.repayments.map(({ id }) => id), ["li1"]);
assert.deepEqual(impact.excessIncome.map(({ id }) => id), ["inc1"]);
assert.deepEqual([...impact.transactionIds].sort(), ["inc1", "li1", "lo1", "lo2", "p1", "p2"], "each id once, none from outside the group");

const keptReplaced = splitReplacedIds({ group: impactGroup, removedLoanIds: [], transactions: impactTxns });
assert.deepEqual([...keptReplaced].sort(), ["lo1", "lo2", "p1", "p2"], "payments and loan_outs; a retained loan's loan_in and income stay");
const removedReplaced = splitReplacedIds({ group: impactGroup, removedLoanIds: ["l1"], transactions: impactTxns });
assert.deepEqual([...removedReplaced].sort(), ["inc1", "li1", "lo1", "lo2", "p1", "p2"], "a removed loan's loan_in and income go too");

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
