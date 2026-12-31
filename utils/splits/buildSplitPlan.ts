import type { AccountType, TSplitDraft, TSplitExpenseRow, TSplitGroup, TSplitLoanRow, TSplitPlan } from "@/types";
import { signedSpend } from "@/utils/accounts/signedSpend";
import { allocateCategories } from "@/utils/splits/allocateCategories";
import { allocateShares } from "@/utils/splits/allocateShares";

const STALE_DRAFT_MESSAGE = "This split changed. Reopen it and try again.";

/**
 * A valid draft plus the stored group → the rows to write, keep and remove.
 * Pure: `db/splitWrites.ts` executes the plan. Preconditions: the draft already passed
 * `validateSplit`, `validateCategories` and `checkSplitEdit`.
 */
export function buildSplitPlan({
  draft,
  accountType,
  existing,
  splitGroupId,
}: {
  draft: TSplitDraft;
  accountType: AccountType | undefined;
  existing: TSplitGroup | undefined;
  splitGroupId: string;
}): TSplitPlan {
  const shares = allocateShares({ total: draft.total, owner: draft.owner, people: draft.people });
  const amounts = allocateCategories({ ownerShare: shares.owner, categories: draft.categories });

  const existingExpenseIds = new Set((existing?.expenses ?? []).map((expense) => expense.id));
  const existingLoans = new Map((existing?.loans ?? []).map((loan) => [loan.id, loan]));

  const draftExpenseIds = draft.categories.flatMap((category) => category.expenseId ?? []);
  const draftLoanIds = draft.people.flatMap((person) => person.loanId ?? []);
  const hasStaleExpense =
    new Set(draftExpenseIds).size !== draftExpenseIds.length ||
    draftExpenseIds.some((id) => !existingExpenseIds.has(id));
  const hasStaleLoan =
    new Set(draftLoanIds).size !== draftLoanIds.length ||
    draftLoanIds.some((id) => !existingLoans.has(id));
  if (hasStaleExpense || hasStaleLoan) {
    throw new Error(STALE_DRAFT_MESSAGE);
  }

  const note = draft.note.trim();
  const { accountId, paidDate } = draft;

  // A split payment is a one-off: no cycle, dated by when it was paid.
  const expenses: TSplitExpenseRow[] = [];
  draft.categories.forEach((category, index) => {
    const amount = amounts[index] ?? 0;
    if (amount < 0.01) {
      return;
    }
    const categoryName = category.category.trim();
    expenses.push({
      id: category.expenseId,
      fields: {
        name: "",
        category: categoryName,
        amount,
        dueDay: 1,
        recurrence: "one-off",
        status: "paid",
        isVariable: false,
        reminderDaysBefore: null,
        notes: note || undefined,
        paidDate,
        accountId,
        splitGroupId,
        revertedAt: null,
      },
      // One-off rule `name || category`; the split expense has `name: ""`.
      payment: { accountId, amount: signedSpend(amount, accountType), note: categoryName, createdAt: paidDate },
    });
  });

  const loans: TSplitLoanRow[] = [];
  draft.people.forEach((person, index) => {
    const principal = shares.people[index] ?? 0;
    if (principal < 0.01) {
      return;
    }
    const retained = person.loanId === null ? undefined : existingLoans.get(person.loanId);
    loans.push({
      id: person.loanId,
      input: {
        borrower: person.borrower.trim(),
        principal,
        accountId,
        lentAt: paidDate,
        interest: retained?.interest ?? { type: "none" },
        note: note || null,
        splitGroupId,
      },
    });
  });

  const keptExpenseIds = new Set(expenses.map((row) => row.id));
  const keptLoanIds = new Set(loans.map((row) => row.id));
  const removedExpenseIds = [...existingExpenseIds].filter((id) => !keptExpenseIds.has(id));
  const removedLoanIds = [...existingLoans.keys()].filter((id) => !keptLoanIds.has(id));

  const changes = [
    ...expenses.map((row) => ({ accountId: row.payment.accountId, amount: row.payment.amount })),
    ...loans.map((row) => ({ accountId, amount: signedSpend(row.input.principal, accountType) })),
  ];

  return { splitGroupId, expenses, loans, removedExpenseIds, removedLoanIds, changes };
}
