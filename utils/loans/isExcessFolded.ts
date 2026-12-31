import dayjs from "dayjs";

// Activity folds a repayment's Overpayment income into its row when both fall on the same day.
export function isExcessFolded({ excessAt, paidAt }: { excessAt: Date | string; paidAt: string }): boolean {
  return dayjs(excessAt).isSame(dayjs(paidAt), "day");
}
