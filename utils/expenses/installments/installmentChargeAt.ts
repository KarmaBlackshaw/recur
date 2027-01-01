import dayjs from "dayjs";
import type { Account } from "@/types";
import { stampPickedDay } from "@/utils/dates/stampPickedDay";
import { installmentChargeDate } from "@/utils/expenses/installments/installmentChargeDate";

// When a plan month's charge is stamped: now, unless the statement's cut-off already passed, then the end of the
// cut-off day so a late mark lands inside the statement it belongs to. Never later than now.
export function installmentChargeAt(
  card: Pick<Account, "statementDay" | "dueDay"> | undefined,
  year: number,
  month: number,
  now: Date
): string {
  const cutoff = installmentChargeDate(card, year, month);
  if (cutoff == null || !dayjs(now).isAfter(dayjs(cutoff).endOf("day"))) {
    return now.toISOString();
  }
  return stampPickedDay(cutoff.toISOString());
}
