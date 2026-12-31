import { emptyTxnFields, insertReversalRows, insertRow, newId, removeInTxn, writeLedgerChange } from "@/db/accountTransactions";
import { insert, markRevertedByGroup, newExpense, remove, removeByGroup, update } from "@/db/expenses";
import {
  groupLoanPhotosInTxn, insertLoanInTxn, loanPhotosInTxn, removeGroupLoansInTxn, removeLoanInTxn, markGroupLoansRevertedInTxn,
  updateLoanInTxn, type TWriteDb,
} from "@/db/loans";
import { getDB } from "@/db/schema";
import { withWriteTransaction } from "@/db/withWriteTransaction";
import type { AccountTransaction, TSplitExpenseRow, TSplitLoanRow, TSplitPlan } from "@/types";

function paymentRow(expenseId: string, row: TSplitExpenseRow): Omit<AccountTransaction, "id"> {
  return { ...emptyTxnFields(), kind: "payment", expenseId, ...row.payment };
}

async function insertExpenseRow(txn: TWriteDb, row: TSplitExpenseRow): Promise<void> {
  const expense = newExpense(row.fields);
  await insert(txn, expense);
  await insertRow(txn, paymentRow(expense.id, row));
}

// insertLoanInTxn writes the loan_out too, signed per the account type, so no second loan_out here.
async function insertLoanRow(txn: TWriteDb, row: TSplitLoanRow, now: string): Promise<void> {
  await insertLoanInTxn(txn, { ...row.input, id: newId(), createdAt: now, revertedAt: null, photos: [] });
}

export async function insertSplit(plan: TSplitPlan): Promise<void> {
  const now = new Date().toISOString();
  await withWriteTransaction(await getDB(), async (txn) => {
    for (const row of plan.expenses) {
      await insertExpenseRow(txn, row);
    }
    for (const row of plan.loans) {
      await insertLoanRow(txn, row, now);
    }
  });
}

// Returns the photo file names of the removed loans, for the caller to delete from disk.
export async function updateSplit(plan: TSplitPlan): Promise<string[]> {
  const now = new Date().toISOString();
  const removedPhotos: string[] = [];
  await withWriteTransaction(await getDB(), async (txn) => {
    for (const row of plan.expenses) {
      if (row.id === null) {
        await insertExpenseRow(txn, row);
        continue;
      }
      await update(txn, row.id, row.fields);
      await writeLedgerChange(txn, {
        payments: { expenseId: row.id, cycleYear: null, cycleMonth: null, rows: [paymentRow(row.id, row)] },
      });
    }
    for (const expenseId of plan.removedExpenseIds) {
      await writeLedgerChange(txn, { deletedPayments: { expenseId, cycleYear: null, cycleMonth: null } });
      await remove(txn, expenseId);
    }
    for (const row of plan.loans) {
      if (row.id === null) {
        await insertLoanRow(txn, row, now);
        continue;
      }
      await updateLoanInTxn(txn, row.id, row.input);
    }
    for (const loanId of plan.removedLoanIds) {
      removedPhotos.push(...(await loanPhotosInTxn(txn, loanId)));
      await removeLoanInTxn(txn, loanId);
    }
  });
  return removedPhotos;
}

// Hard delete of the group with every account row of it, plus `extraTransactionIds` (rows saved outside the group,
// e.g. Overpayment income; their reversals cascade). A group matching nothing returns [].
export async function removeSplit(splitGroupId: string, extraTransactionIds: readonly string[] = []): Promise<string[]> {
  let removedPhotos: string[] = [];
  await withWriteTransaction(await getDB(), async (txn) => {
    removedPhotos = await groupLoanPhotosInTxn(txn, splitGroupId);
    await removeByGroup(txn, splitGroupId);
    await removeGroupLoansInTxn(txn, splitGroupId);
    if (extraTransactionIds.length > 0) {
      await removeInTxn(txn, extraTransactionIds);
    }
  });
  return removedPhotos;
}

export async function revertSplit(
  splitGroupId: string,
  reversals: Omit<AccountTransaction, "id">[],
  revertedAt: string
): Promise<void> {
  await withWriteTransaction(await getDB(), async (txn) => {
    await insertReversalRows(txn, reversals);
    const revertedExpenses = await markRevertedByGroup(txn, splitGroupId, revertedAt);
    const revertedLoans = await markGroupLoansRevertedInTxn(txn, splitGroupId, revertedAt);
    if (revertedExpenses === 0 && revertedLoans === 0) {
      throw new Error("Already reverted");
    }
  });
}
