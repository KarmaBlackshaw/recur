import dayjs from "dayjs";
import { nextOccurrence } from "@/utils/dateHelpers";
import type { Account, CardBill } from "@/types";

export function dueBillFor(a: {
  account: Account;
  getCardBills: (year: number, month: number) => CardBill[];
  today: Date;
}): CardBill | undefined {
  const { account, getCardBills, today } = a;
  if (account.type !== "credit" || account.archivedAt != null || account.dueDay == null) {
    return undefined;
  }
  const due = dayjs(nextOccurrence(account.dueDay, today));
  return getCardBills(due.year(), due.month()).find((b) => b.account.id === account.id);
}
