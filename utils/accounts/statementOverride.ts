import { round } from "@/utils/round";
import type { CardBill } from "@/types";

export function statementOverride(value: string, bill: Pick<CardBill, "amount">): number | undefined {
  const typed = round(parseFloat(value), 2);
  if (typed !== round(bill.amount, 2)) {
    return typed;
  }
  return undefined;
}
