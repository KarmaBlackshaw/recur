import { loanEntriesLabel } from "@/utils/loans/loanEntriesLabel";

// Who a removal confirm's closing sentence talks about: the payment alone, both entries, or the whole group.
export function paymentRemovalSubject(incomeCount: number): { subject: string; plural: boolean } {
  if (incomeCount === 0) {
    return { subject: "The payment", plural: false };
  }

  if (incomeCount === 1) {
    return { subject: "Both", plural: true };
  }

  return { subject: `The ${loanEntriesLabel({ paymentCount: 1, incomeCount })}`, plural: true };
}
