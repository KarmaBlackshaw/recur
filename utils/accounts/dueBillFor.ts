import dayjs from "dayjs";
import { nextOccurrence } from "@/utils/dateHelpers";
import { isBillOverdue } from "@/utils/accounts/isBillOverdue";
import { openCardBillsFor } from "@/utils/accounts/openCardBillsFor";
import type { Account, CardBill } from "@/types";

// The oldest overdue bill Home lists for the card, else the bill due next (which may be paid or TBD).
export function dueBillFor(a: {
  account: Account;
  getCardBills: (year: number, month: number) => CardBill[];
  today: Date;
}): CardBill | undefined {
  const { account, getCardBills, today } = a;
  const overdue = openCardBillsFor(a).find((b) => isBillOverdue(b, today));
  if (overdue != null) {
    return overdue;
  }
  if (account.type !== "credit" || account.archivedAt != null || account.dueDay == null) {
    return undefined;
  }
  const due = dayjs(nextOccurrence(account.dueDay, today));
  return getCardBills(due.year(), due.month()).find((b) => b.account.id === account.id);
}
