import { paymentLeavesClause, type TPaymentRemoval } from "@/utils/loans/paymentLeavesClause";
import { paymentRemovalSubject } from "@/utils/loans/paymentRemovalSubject";
import { removedIncomeCount } from "@/utils/loans/removedIncomeCount";
import { staysInHistory } from "@/utils/loans/staysInHistory";

export function revertPaymentMessage(removal: TPaymentRemoval): string {
  const { subject, plural } = paymentRemovalSubject(removedIncomeCount(removal));
  return `${paymentLeavesClause(removal)}. ${staysInHistory(subject, plural)}`;
}
