import { round } from "@/utils/round";
import { formatAmount } from "@/utils/formatAmount";
import { sumBy } from "@/utils/collections";

export const MARK_UNPAID_FIRST = "Mark this month unpaid first to clear its amount";

export type TVariableMonthEdit =
  | { kind: "keep" }
  | { kind: "settle"; settlingAmount: number }
  | { kind: "reject"; message: string };

export function variableMonthEdit({
  isPaid,
  payments,
  amount,
}: {
  isPaid: boolean;
  payments: number[];
  amount: number | null;
}): TVariableMonthEdit {
  if (payments.length === 0) {
    return { kind: "keep" };
  }
  if (!isPaid) {
    const paid = round(sumBy(payments, (p) => p), 2);
    if (amount != null && amount < paid) {
      return { kind: "reject", message: `Already paid ${formatAmount(paid)} this month` };
    }
    return { kind: "keep" };
  }
  if (amount == null || round(amount, 2) <= 0) {
    return { kind: "reject", message: MARK_UNPAID_FIRST };
  }
  const othersPaid = round(sumBy(payments.slice(0, -1), (p) => p), 2);
  const settlingAmount = round(amount - othersPaid, 2);
  if (payments.length > 1 && settlingAmount <= 0) {
    return { kind: "reject", message: `Already paid ${formatAmount(othersPaid)} this month` };
  }
  return { kind: "settle", settlingAmount };
}
