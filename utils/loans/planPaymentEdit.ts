import dayjs from "dayjs";
import { maxBy } from "@/utils/collections";
import { excessesBrokenBy } from "@/utils/loans/excessesBrokenBy";
import { summarizeLoan } from "@/utils/loans/summarizeLoan";
import type { TBalanceChange } from "@/utils/accounts/findOverdraft";
import type { AccountTransaction, TRepayment } from "@/types";

export type TExcessEdit =
  | { kind: "none" }
  | { kind: "keep"; excess: AccountTransaction }
  | { kind: "delete"; excess: AccountTransaction }
  | { kind: "update"; excess: AccountTransaction; accountId: string; createdAt: string };

// The edited payment's new values: amount already rounded to cents, createdAt already stamped (stampPickedDay).
export interface TPaymentEditNext {
  accountId: string;
  amount: number;
  createdAt: string;
}

export interface TPaymentEditPlan {
  // The edited payment's own repayment.
  excess: TExcessEdit;
  // Overpayment income of other repayments on the edited loan that this edit stops settling. Deleted in the same write.
  alsoDeleted: AccountTransaction[];
  // Rows whose current amounts come out of their accounts for the overdraft check.
  replacedIds: string[];
  // What goes back in.
  changes: TBalanceChange[];
}

// What editing one payment of a repayment does to Overpayment income. Its own repayment's income is deleted when this
// edit stops the edited loan being settled; otherwise it stays and moves only for what this edit changes (the day, or
// the account of the payment on the income's loan), never to repair earlier drift. Another repayment's income on the
// edited loan goes when this edit stops the loan being settled.
export function planPaymentEdit({ repayment, repayments, paymentId, next, paymentsOf, today }: {
  repayment: TRepayment | undefined;
  repayments: TRepayment[];
  paymentId: string;
  next: TPaymentEditNext;
  paymentsOf: (loanId: string) => AccountTransaction[];
  today: string;
}): TPaymentEditPlan {
  const withEdit = (txn: AccountTransaction): AccountTransaction => (txn.id === paymentId ? { ...txn, ...next } : txn);
  const edited = repayment?.payments.find(({ txn }) => txn.id === paymentId);
  const editedLoan = edited?.loan;
  const alsoDeleted =
    editedLoan == null
      ? []
      : excessesBrokenBy({
          repayments,
          loan: editedLoan,
          before: paymentsOf(editedLoan.id),
          after: paymentsOf(editedLoan.id).map(withEdit),
          skipRepaymentId: repayment?.id,
          today,
        });
  const planOf = (edit: TExcessEdit): TPaymentEditPlan => ({
    excess: edit,
    alsoDeleted,
    replacedIds: [
      paymentId,
      ...(edit.kind === "delete" || edit.kind === "update" ? [edit.excess.id] : []),
      ...alsoDeleted.map(({ id }) => id),
    ],
    changes: [
      { accountId: next.accountId, amount: next.amount },
      ...(edit.kind === "update" ? [{ accountId: edit.accountId, amount: edit.excess.amount }] : []),
    ],
  });

  const excess = repayment?.excess;
  const before = edited?.txn;
  if (repayment == null || excess == null || before == null || editedLoan == null) {
    return planOf({ kind: "none" });
  }
  const currentPayments = paymentsOf(editedLoan.id);
  const wasSettled = summarizeLoan({ loan: editedLoan, payments: currentPayments, today }).isSettled;
  const isSettled = summarizeLoan({ loan: editedLoan, payments: currentPayments.map(withEdit), today }).isSettled;
  if (wasSettled && !isSettled) {
    return planOf({ kind: "delete", excess });
  }

  const nextPayments = repayment.payments.map(({ txn }) => withEdit(txn));
  const latest = maxBy(nextPayments, ({ createdAt }) => dayjs(createdAt).valueOf()) ?? withEdit(before);
  const dayEdited = !dayjs(before.createdAt).isSame(next.createdAt, "day");
  const createdAt =
    dayEdited && !dayjs(excess.createdAt).isSame(latest.createdAt, "day") ? latest.createdAt : excess.createdAt;
  const accountId =
    before.loanId === excess.loanId && before.accountId !== next.accountId ? next.accountId : excess.accountId;
  if (createdAt === excess.createdAt && accountId === excess.accountId) {
    return planOf({ kind: "keep", excess });
  }
  return planOf({ kind: "update", excess, accountId, createdAt });
}
