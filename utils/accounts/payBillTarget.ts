import { isBillTbd } from "@/utils/cardBills";
import { orderBy } from "@/utils/collections";
import { dueBillFor } from "@/utils/accounts/dueBillFor";
import { openCardBillsFor } from "@/utils/accounts/openCardBillsFor";
import type { Account, CardBill } from "@/types";

// A TBD due bill has amount 0, so it never shows up as unpaid; it is added as a candidate on its own
// so the statement amount gets entered before paying. The earliest-due unpaid candidate wins: an overdue bill
// beats everything, a TBD Nov bill beats an unpaid Dec bill, and a paid due bill falls through to the next
// unpaid one (or undefined → Transfer).
export function payBillTarget(a: {
  account: Account;
  getCardBills: (year: number, month: number) => CardBill[];
  today: Date;
}): CardBill | undefined {
  const due = dueBillFor(a);
  const unpaid = openCardBillsFor(a).filter((b) => !b.isPaid && b.remaining > 0);
  return orderBy([...unpaid, ...(due != null && isBillTbd(due) ? [due] : [])], "dueDate", "asc")[0];
}
