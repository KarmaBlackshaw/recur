import { isValidAmount } from "@/utils/expenses/isValidAmount";
import { variableMonthEdit } from "@/utils/expenses/variableMonthEdit";

export function variableAmountFieldError({
  value,
  isPaid,
  payments,
}: {
  value: string;
  isPaid: boolean;
  payments: number[];
}): string | undefined {
  const hasRows = payments.length > 0;
  if (isPaid && !hasRows) {
    const amount = parseFloat(value);
    return value === "" || amount === 0 || amount >= 0.01 ? undefined : "Must be 0 or ≥ 0.01";
  }
  if (!isPaid && value === "") {
    return undefined;
  }
  if (!isPaid && !isValidAmount(value)) {
    return "Must be ≥ 0.01";
  }
  const edit = variableMonthEdit({ isPaid, payments, amount: isValidAmount(value) ? parseFloat(value) : null });
  return edit.kind === "reject" ? edit.message : undefined;
}
