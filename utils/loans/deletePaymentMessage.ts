import { paymentLeavesClause, type TPaymentRemoval } from "@/utils/loans/paymentLeavesClause";
import { paymentRemovalSubject } from "@/utils/loans/paymentRemovalSubject";
import { removedIncomeCount } from "@/utils/loans/removedIncomeCount";

export function deletePaymentMessage(removal: TPaymentRemoval): string {
  const clause = paymentLeavesClause(removal);
  const incomeCount = removedIncomeCount(removal);
  if (incomeCount === 0) {
    return `${clause}.`;
  }
  return `${clause}. ${paymentRemovalSubject(incomeCount).subject} are deleted.`;
}
