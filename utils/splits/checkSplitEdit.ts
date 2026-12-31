import dayjs from "dayjs";
import { canChangeLoan } from "@/utils/loans/canChangeLoan";
import { allocateShares } from "@/utils/splits/allocateShares";
import { toSplitIssues } from "@/utils/splits/splitErrorMessage";
import { splitLoanStates } from "@/utils/splits/splitLoanStates";
import type { AccountTransaction, TSplitDraft, TSplitError, TSplitGroup, TSplitIssue, TSplitOptions } from "@/types";

const day = (value: string) => dayjs(value).format("YYYY-MM-DD");

// Reports the edits that would break repayments already recorded on the group's loans.
export function checkSplitEdit({
  group,
  draft,
  paymentsOf,
  today,
  options,
}: {
  group: TSplitGroup;
  draft: TSplitDraft;
  paymentsOf: (loanId: string) => AccountTransaction[];
  today: string;
  options?: TSplitOptions;
}): TSplitIssue[] {
  const states = splitLoanStates({ loans: group.loans, paymentsOf, lentAt: draft.paidDate, today });
  const shares = allocateShares({ total: draft.total, owner: draft.owner, people: draft.people });
  const errors: TSplitError[] = [];

  draft.people.forEach((person, index) => {
    const state = states.find((candidate) => candidate.loanId === person.loanId);
    const loan = group.loans.find((candidate) => candidate.id === person.loanId);
    if (!state || !loan || state.earliestRepaymentAt === null) {
      return;
    }
    if (day(draft.paidDate) > day(state.earliestRepaymentAt)) {
      errors.push({
        kind: "paidDateAfterRepayment",
        index,
        loanId: state.loanId,
        repaidAt: state.earliestRepaymentAt,
      });
      return;
    }
    const isChangeAllowed = canChangeLoan({
      current: { loan, payments: state.repayments },
      next: { loan: { ...loan, principal: shares.people[index], lentAt: draft.paidDate }, payments: state.repayments },
      today,
    });
    if (!isChangeAllowed) {
      errors.push({ kind: "shareBelowRepaid", index, loanId: state.loanId, minShare: state.minShare });
    }
  });

  if (options?.allowRemovingRepaidBorrower !== true) {
    for (const state of states) {
      const isKept = draft.people.some((person) => person.loanId === state.loanId);
      if (state.repayments.length > 0 && !isKept) {
        errors.push({ kind: "repaidBorrowerRemoved", loanId: state.loanId, borrower: state.borrower });
      }
    }
  }

  return toSplitIssues(errors);
}
