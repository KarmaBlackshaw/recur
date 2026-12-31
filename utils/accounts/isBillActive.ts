import dayjs from "dayjs";
import type { Account } from "@/types";

// A bill belongs to a card only from the month it was created in, and an archived card has no bills after it was archived.
export function isBillActive(
  account: Pick<Account, "createdAt" | "archivedAt">,
  bill: { cutoff: Date; dueDate: Date }
): boolean {
  if (dayjs(bill.cutoff).isBefore(dayjs(account.createdAt).startOf("month"))) {
    return false;
  }
  if (account.archivedAt && dayjs(bill.dueDate).isAfter(dayjs(account.archivedAt), "day")) {
    return false;
  }
  return true;
}
