import dayjs from "dayjs";
import { isBillTbd } from "@/utils/cardBills";
import { orderBy } from "@/utils/collections";
import { dueBillFor } from "@/utils/accounts/dueBillFor";
import type { Account, CardBill } from "@/types";

// A TBD due bill has amount 0, so it never shows up as open (remaining > 0); it is added as a candidate on its own
// so the statement amount gets entered before paying. The earliest-due unpaid candidate wins: a TBD Nov bill beats an
// unpaid Dec bill, and a paid real due bill falls through to the other unpaid bill (or undefined → Transfer).
export function payBillTarget(a: {
  account: Account;
  getCardBills: (year: number, month: number) => CardBill[];
  today: Date;
}): CardBill | undefined {
  const { account, getCardBills, today } = a;
  if (account.type !== "credit") {
    return undefined;
  }
  const now = dayjs(today);
  const next = now.add(1, "month");
  const candidates = [...getCardBills(now.year(), now.month()), ...getCardBills(next.year(), next.month())].filter(
    (b) => b.account.id === account.id && !b.isPaid && b.remaining > 0
  );
  const due = dueBillFor({ account, getCardBills, today });
  if (due != null && isBillTbd(due)) {
    candidates.push(due);
  }
  return orderBy(candidates, "dueDate", "asc")[0];
}
