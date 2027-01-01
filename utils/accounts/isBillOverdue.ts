import dayjs from "dayjs";
import type { CardBill } from "@/types";

// Day granularity: a bill due today is not overdue yet, whatever the time of day.
export function isBillOverdue(bill: Pick<CardBill, "isPaid" | "dueDate">, today: Date): boolean {
  return !bill.isPaid && dayjs(bill.dueDate).isBefore(today, "day");
}
