import dayjs from "dayjs";
import { billDates } from "@/utils/cardBills";

// The days a statement due in (year, month) covers: from the day after the previous cut-off through its own cut-off.
export function statementWindow(
  statementDay: number,
  dueDay: number,
  year: number,
  month: number
): { startDate: Date; cutoff: Date; dueDate: Date } {
  const { cutoff, dueDate } = billDates(statementDay, dueDay, year, month);
  const prev = dayjs(new Date(year, month, 1)).subtract(1, "month");
  const prevCutoff = billDates(statementDay, dueDay, prev.year(), prev.month()).cutoff;
  const startDate = dayjs(prevCutoff).add(1, "day").startOf("day").toDate();
  return { startDate, cutoff, dueDate };
}
