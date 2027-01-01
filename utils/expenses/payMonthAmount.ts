import type { BillProgress } from "@/utils/expenses/billProgress";

// What paying a month charges by default: the amount given (an explicit null is TBD), else what is left of a
// part-paid bill, else the month's bill.
export function payMonthAmount(progress: BillProgress, amount?: number | null): number | null {
  if (amount !== undefined) {
    return amount;
  }
  return progress.paid > 0 && progress.left != null ? progress.left : progress.bill;
}
