import { sumBy, uniqBy } from "@/utils/collections";
import { planPaymentRemoval } from "@/utils/loans/planPaymentRemoval";
import { round } from "@/utils/round";
import type { AccountTransaction, TRepayment, TSplitGroup } from "@/types";

export interface TSplitBorrowerRepayment {
  loanId: string;
  borrower: string;
  // Σ loan_in amount on this loan; Overpayment income is not included.
  repaidAmount: number;
  paymentCount: number;
}

export interface TSplitImpact {
  expenseCount: number;
  loanCount: number;
  photoCount: number;
  payments: AccountTransaction[];
  loanOuts: AccountTransaction[];
  repayments: AccountTransaction[];
  // Unique by id: the group's direct income first, then each touched repayment's own Overpayment income.
  excessIncome: AccountTransaction[];
  // Unique by id: other repayments' income that the removal stops being settled, minus what excessIncome already holds.
  otherExcessIncome: AccountTransaction[];
  // Unique by id, in order: payments, loanOuts, repayments, excessIncome, otherExcessIncome.
  rows: AccountTransaction[];
  transactionIds: string[];
  // Income rows in excessIncome / otherExcessIncome that sit outside the group's own loans.
  extraTransactionIds: string[];
  borrowerRepayments: TSplitBorrowerRepayment[];
}

/** Which in-effect rows a delete / revert / edit of a split group touches. */
export function splitImpact({
  group,
  transactions,
  repayments: allRepayments,
  paymentsOf,
  today,
}: {
  group: TSplitGroup;
  transactions: AccountTransaction[];
  repayments: TRepayment[];
  paymentsOf: (loanId: string) => AccountTransaction[];
  today: string;
}): TSplitImpact {
  const expenseIds = new Set(group.expenses.map((expense) => expense.id));
  const loanIds = new Set(group.loans.map((loan) => loan.id));
  const isGroupLoan = (loanId: string | null) => loanId !== null && loanIds.has(loanId);

  const payments: AccountTransaction[] = [];
  const loanOuts: AccountTransaction[] = [];
  const repayments: AccountTransaction[] = [];
  const directIncome: AccountTransaction[] = [];

  for (const txn of transactions) {
    if (txn.kind === "payment" && txn.expenseId !== null && expenseIds.has(txn.expenseId)) {
      payments.push(txn);
    } else if (isGroupLoan(txn.loanId)) {
      if (txn.kind === "loan_out") {
        loanOuts.push(txn);
      } else if (txn.kind === "loan_in") {
        repayments.push(txn);
      } else if (txn.kind === "income") {
        directIncome.push(txn);
      }
    }
  }

  // A repayment can pay loans outside the group too; only its group-loan payments go, but its own income and the
  // income it un-settles go with them.
  const plans = allRepayments
    .filter(({ payments: parts }) => parts.some(({ txn }) => isGroupLoan(txn.loanId)))
    .map((repayment) =>
      planPaymentRemoval({
        repayment,
        paymentIds: repayment.payments.filter(({ txn }) => isGroupLoan(txn.loanId)).map(({ txn }) => txn.id),
        repayments: allRepayments,
        paymentsOf,
        today,
      })
    );

  const excessIncome = uniqBy([...directIncome, ...plans.flatMap(({ excess }) => (excess ? [excess] : []))], "id");
  const excessIds = new Set(excessIncome.map(({ id }) => id));
  const otherExcessIncome = uniqBy(
    plans.flatMap(({ others }) => others).filter(({ id }) => !excessIds.has(id)),
    "id"
  );
  const rows = uniqBy([...payments, ...loanOuts, ...repayments, ...excessIncome, ...otherExcessIncome], "id");

  const borrowerRepayments = group.loans.flatMap((loan): TSplitBorrowerRepayment[] => {
    const own = repayments.filter(({ loanId }) => loanId === loan.id);
    if (own.length === 0) {
      return [];
    }
    return [
      { loanId: loan.id, borrower: loan.borrower, repaidAmount: round(sumBy(own, "amount"), 2), paymentCount: own.length },
    ];
  });

  return {
    expenseCount: group.expenses.length,
    loanCount: group.loans.length,
    photoCount: sumBy(group.loans, (loan) => loan.photos.length),
    payments,
    loanOuts,
    repayments,
    excessIncome,
    otherExcessIncome,
    rows,
    transactionIds: rows.map(({ id }) => id),
    extraTransactionIds: [...excessIncome, ...otherExcessIncome]
      .filter(({ loanId }) => !isGroupLoan(loanId))
      .map(({ id }) => id),
    borrowerRepayments,
  };
}
