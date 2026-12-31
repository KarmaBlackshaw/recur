import type { TPinnable, TSplitCategoryDraft, TSplitDraft, TSplitGroup, TSplitPersonDraft } from "@/types";
import { sortBy, sumBy } from "@/utils/collections";
import { round } from "@/utils/round";
import { allocateCategories } from "@/utils/splits/allocateCategories";
import { allocateShares } from "@/utils/splits/allocateShares";
import { toCents } from "@/utils/splits/toCents";

function sameCents(left: number[], right: number[]): boolean {
  return left.length === right.length && left.every((amount, index) => toCents(amount) === toCents(right[index]));
}

function unpinned(count: number): TPinnable[] {
  return Array.from({ length: count }, () => ({ pinned: null }));
}

export function reconstructSplit(group: TSplitGroup): TSplitDraft {
  const expenses = sortBy(group.expenses, "category");
  const loans = sortBy(group.loans, "borrower");

  const ownerShare = round(sumBy(expenses, (expense) => expense.amount ?? 0), 2);
  const total = round(ownerShare + sumBy(loans, "principal"), 2);

  const equalShares = allocateShares({ total, owner: { pinned: null }, people: unpinned(loans.length) });
  const storedPeople = loans.map((loan) => loan.principal);
  const sharesAreEqual = sameCents([equalShares.owner, ...equalShares.people], [ownerShare, ...storedPeople]);

  const people: TSplitPersonDraft[] = loans.map((loan) => ({
    borrower: loan.borrower,
    loanId: loan.id,
    pinned: sharesAreEqual ? null : loan.principal,
  }));

  const storedCategories = expenses.map((expense) => expense.amount ?? 0);
  const equalCategories = allocateCategories({ ownerShare, categories: unpinned(expenses.length) });
  const categoriesAreEqual = sameCents(equalCategories, storedCategories);

  const categories: TSplitCategoryDraft[] =
    ownerShare === 0
      ? []
      : expenses.map((expense, index) => ({
          category: expense.category,
          expenseId: expense.id,
          pinned: categoriesAreEqual || index === 0 ? null : (expense.amount ?? 0),
        }));

  return {
    splitGroupId: group.splitGroupId,
    total,
    accountId: expenses[0]?.accountId ?? loans[0]?.accountId ?? "",
    paidDate: expenses[0]?.paidDate ?? loans[0]?.lentAt ?? "",
    note: expenses[0]?.notes ?? loans[0]?.note ?? "",
    owner: { pinned: null },
    people,
    categories,
  };
}
