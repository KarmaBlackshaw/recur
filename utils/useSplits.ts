// Runs each split operation end to end. It reloads the account, loan and expense contexts instead of dispatching,
// because one split write touches rows in all three — a deliberate exception to "ExpenseContext is the single source of truth".
import { useCallback, useMemo } from "react";
import dayjs from "dayjs";
import { useAccounts } from "@/context/AccountContext";
import { useLoans } from "@/context/LoanContext";
import { useExpenses } from "@/context/ExpenseContext";
import { newId } from "@/db/accountTransactions";
import {
  insertSplit,
  updateSplit as updateSplitRows,
  removeSplit as removeSplitRows,
  revertSplit as revertSplitRows,
} from "@/db/splitWrites";
import { deleteLoanPhotos } from "@/utils/loanPhotos/deleteLoanPhotos";
import { buildReversal } from "@/utils/reversals/buildReversal";
import { allocateShares } from "@/utils/splits/allocateShares";
import { buildSplitPlan } from "@/utils/splits/buildSplitPlan";
import { checkSplitEdit } from "@/utils/splits/checkSplitEdit";
import { splitImpact, type TSplitImpact } from "@/utils/splits/splitImpact";
import { splitReplacedIds } from "@/utils/splits/splitReplacedIds";
import { SplitValidationError } from "@/utils/splits/SplitValidationError";
import { validateCategories } from "@/utils/splits/validateCategories";
import { validateSplit } from "@/utils/splits/validateSplit";
import { useMemoizedFn } from "@/utils/useMemoizedFn";
import { useToday } from "@/utils/useToday";
import type { TSplitDraft, TSplitGroup, TSplitIssue, TSplitOptions } from "@/types";

export interface TSplits {
  getSplitGroup: (splitGroupId: string) => TSplitGroup | undefined;
  impactOf: (splitGroupId: string) => TSplitImpact | undefined;
  addSplit: (draft: TSplitDraft, options?: TSplitOptions) => Promise<void>;
  updateSplit: (draft: TSplitDraft, options?: TSplitOptions) => Promise<void>;
  deleteSplit: (splitGroupId: string) => Promise<void>;
  revertSplit: (splitGroupId: string) => Promise<void>;
}

const ARCHIVED_ACCOUNT_MESSAGE = "Splits can't use an archived account";

function draftIssues(draft: TSplitDraft, options: TSplitOptions | undefined): TSplitIssue[] {
  const { total, owner, people, categories } = draft;
  const ownerShare = allocateShares({ total, owner, people }).owner;
  return [...validateSplit({ total, owner, people, options }), ...validateCategories({ ownerShare, categories })];
}

export function useSplits(): TSplits {
  const accounts = useAccounts();
  const loans = useLoans();
  const expenses = useExpenses();
  const today = dayjs(useToday()).format("YYYY-MM-DD");

  const { transactions } = accounts;

  const getSplitGroup = useCallback(
    (splitGroupId: string): TSplitGroup | undefined => {
      const groupExpenses = expenses.expenses.filter((expense) => expense.splitGroupId === splitGroupId);
      const groupLoans = loans.loans.filter((loan) => loan.splitGroupId === splitGroupId);
      if (groupExpenses.length === 0 && groupLoans.length === 0) {
        return undefined;
      }
      return { splitGroupId, expenses: groupExpenses, loans: groupLoans };
    },
    [expenses.expenses, loans.loans]
  );

  const impactOf = useCallback(
    (splitGroupId: string): TSplitImpact | undefined => {
      const group = getSplitGroup(splitGroupId);
      if (!group) {
        return undefined;
      }
      return splitImpact({
        group,
        transactions,
        repayments: loans.repayments,
        paymentsOf: loans.paymentsOf,
        today,
      });
    },
    [getSplitGroup, transactions, loans.repayments, loans.paymentsOf, today]
  );

  const reload = async () => {
    await Promise.all([accounts.reload(), loans.reload(), expenses.reloadAll()]);
  };

  const accountOf = (accountId: string) => {
    const account = accounts.accounts.find(({ id }) => id === accountId);
    if (!account) {
      throw new Error("Account not found");
    }
    return account;
  };

  const addSplit = useMemoizedFn(async (draft: TSplitDraft, options?: TSplitOptions) => {
    const issues = draftIssues(draft, options);
    if (issues.length > 0) {
      throw new SplitValidationError(issues);
    }
    const account = accountOf(draft.accountId);
    if (account.archivedAt) {
      throw new Error(ARCHIVED_ACCOUNT_MESSAGE);
    }
    const plan = buildSplitPlan({ draft, accountType: account.type, existing: undefined, splitGroupId: newId() });
    const error = accounts.overdraftError(plan.changes);
    if (error) {
      throw error;
    }
    await insertSplit(plan);
    await reload();
  });

  const updateSplit = useMemoizedFn(async (draft: TSplitDraft, options?: TSplitOptions) => {
    const group = draft.splitGroupId == null ? undefined : getSplitGroup(draft.splitGroupId);
    if (!group) {
      throw new Error("Split not found");
    }
    const issues = [
      ...draftIssues(draft, options),
      ...checkSplitEdit({ group, draft, paymentsOf: loans.paymentsOf, today }),
    ];
    if (issues.length > 0) {
      throw new SplitValidationError(issues);
    }
    const account = accountOf(draft.accountId);
    const currentAccountId = group.expenses[0]?.accountId ?? group.loans[0]?.accountId;
    if (account.archivedAt && draft.accountId !== currentAccountId) {
      throw new Error(ARCHIVED_ACCOUNT_MESSAGE);
    }
    const plan = buildSplitPlan({ draft, accountType: account.type, existing: group, splitGroupId: group.splitGroupId });
    const replaced = splitReplacedIds({ group, removedLoanIds: plan.removedLoanIds, transactions });
    const error = accounts.overdraftError(plan.changes, (t) => replaced.has(t.id));
    if (error) {
      throw error;
    }
    const photos = await updateSplitRows(plan);
    await reload();
    await deleteLoanPhotos(photos);
  });

  const deleteSplit = useMemoizedFn(async (splitGroupId: string) => {
    const impact = impactOf(splitGroupId);
    if (!impact) {
      throw new Error("Split not found");
    }
    const ids = new Set(impact.transactionIds);
    const error = accounts.overdraftError([], (t) => ids.has(t.id));
    if (error) {
      throw error;
    }
    const photos = await removeSplitRows(splitGroupId, impact.extraTransactionIds);
    await reload();
    await deleteLoanPhotos(photos);
  });

  const revertSplit = useMemoizedFn(async (splitGroupId: string) => {
    const impact = impactOf(splitGroupId);
    if (!impact) {
      throw new Error("Split not found");
    }
    const now = new Date().toISOString();
    const reversals = impact.rows.map((txn) => buildReversal(txn, now));
    const error = accounts.overdraftError(reversals);
    if (error) {
      throw error;
    }
    await revertSplitRows(splitGroupId, reversals, now);
    await reload();
  });

  return useMemo(
    () => ({ getSplitGroup, impactOf, addSplit, updateSplit, deleteSplit, revertSplit }),
    [getSplitGroup, impactOf, addSplit, updateSplit, deleteSplit, revertSplit]
  );
}
