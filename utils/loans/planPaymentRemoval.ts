import { uniq, uniqBy } from "@/utils/collections";
import { excessesBrokenBy } from "@/utils/loans/excessesBrokenBy";
import type { AccountTransaction, TRepayment } from "@/types";

export interface TPaymentRemovalPlan {
  // The repayment's own Overpayment income: it always goes with its payments.
  excess: AccountTransaction | undefined;
  // Other repayments' Overpayment income on a loan this removal stops being settled (excessesBrokenBy per unique loan
  // of the removed payments). Unique by id; never `excess`; empty for drift the removal didn't cause.
  others: AccountTransaction[];
  // Every row deleted or reversed, unique, in order: the payments (paymentIds order), `excess`, then `others`.
  ids: string[];
}

// What deleting or reverting payments takes with them: the repayment's own Overpayment income, and the income of other
// repayments on every loan this stops being settled.
export function planPaymentRemoval({ repayment, paymentIds, repayments, paymentsOf, today }: {
  repayment: TRepayment | undefined;
  paymentIds: readonly string[];
  repayments: TRepayment[];
  paymentsOf: (loanId: string) => AccountTransaction[];
  today: string;
}): TPaymentRemovalPlan {
  const removed = new Set(paymentIds);
  const loans = uniqBy(
    (repayment?.payments ?? []).flatMap(({ txn, loan }) => (removed.has(txn.id) && loan != null ? [loan] : [])),
    "id"
  );
  // A multi-loan removal can un-settle several loans that one other repayment paid: its income is one row, not one per loan.
  const others = uniqBy(
    loans.flatMap((loan) =>
      excessesBrokenBy({
        repayments,
        loan,
        before: paymentsOf(loan.id),
        after: paymentsOf(loan.id).filter(({ id }) => !removed.has(id)),
        skipRepaymentId: repayment?.id,
        today,
      })
    ),
    "id"
  );
  const excess = repayment?.excess;
  return { excess, others, ids: uniq([...paymentIds, ...(excess ? [excess.id] : []), ...others.map(({ id }) => id)]) };
}
