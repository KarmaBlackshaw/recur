import { openCardBills } from "@/utils/cardBills";
import { OVERDUE_LOOKBACK_MONTHS } from "@/utils/computeDueBills";
import { isBillCard } from "@/utils/accounts/isBillCard";
import type { Account, CardBill } from "@/types";

// The card's bills as Home lists them, oldest due first.
export function openCardBillsFor(a: {
  account: Account;
  getCardBills: (year: number, month: number) => CardBill[];
  today: Date;
}): CardBill[] {
  const { account, getCardBills, today } = a;
  if (!isBillCard(account) || account.archivedAt != null) {
    return [];
  }
  return openCardBills(getCardBills, today, OVERDUE_LOOKBACK_MONTHS).filter((b) => b.account.id === account.id);
}
