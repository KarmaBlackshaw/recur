import type { CardBill } from "@/types";
import { round } from "@/utils/round";

export function cardBillOwed(statement: number | null, bill: Pick<CardBill, "remaining" | "paid">): number {
  if (statement == null) {
    return bill.remaining;
  }
  return Math.max(0, round(statement - bill.paid, 2));
}
