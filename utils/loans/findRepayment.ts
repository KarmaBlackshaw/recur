import type { TRepayment } from "@/types";

// The repayment (Record payment) this payment was saved by.
export function findRepayment(repayments: TRepayment[], paymentId: string): TRepayment | undefined {
  return repayments.find(({ payments }) => payments.some(({ txn }) => txn.id === paymentId));
}
