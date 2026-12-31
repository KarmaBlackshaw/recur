import dayjs from "dayjs";
import type { RowTone } from "@/components/ui/AppListRow";
import type { Account, CardBill, FeatherIconName } from "@/types";
import { billForPurchase } from "@/utils/cardBills";
import type { InstallmentCycle } from "@/utils/expenses/installments/installmentSchedule";

export interface BilledCycleState {
  icon: FeatherIconName;
  tone: RowTone;
  meta: string;
  caption: string | null;
}

type Look = Pick<BilledCycleState, "icon" | "tone">;

const PAID: Look = { icon: "check-circle", tone: "positive" };
const OVERDUE: Look = { icon: "alert-triangle", tone: "negative" };
const OPEN: Look = { icon: "credit-card", tone: "accent" };

const formatDay = (d: Date | string) => dayjs(d).format("MMM D");

// The card statement a charge stamped at `chargeAt` lands in, and that statement's due date. Null for a card with no
// billing days or a month with no charge yet; `statement` is undefined when the card has no bill for that month.
export function statementOfCharge(
  card: Account | undefined,
  chargeAt: string | null,
  getCardBills: (y: number, m: number) => CardBill[]
): { dueDate: Date; statement: CardBill | undefined } | null {
  if (card?.statementDay == null || card.dueDay == null || chargeAt == null) {
    return null;
  }
  const { dueDate } = billForPurchase(card.statementDay, card.dueDay, dayjs(chargeAt).toDate());
  const statement = getCardBills(dueDate.getFullYear(), dueDate.getMonth()).find((b) => b.account.id === card.id);
  return { dueDate, statement };
}

// Icon and tone come from the statement's state; a payoff row only swaps the meta's state text.
export function billedCycleState(a: {
  cycle: InstallmentCycle;
  card: Account | undefined;
  chargeAt: string | null; // latest live payment row's createdAt
  getCardBills: (y: number, m: number) => CardBill[];
  paidOn: Date | null; // billPaidOn of that statement
  isPayoff: boolean;
  today: Date;
}): BilledCycleState {
  const { cycle, card, chargeAt, getCardBills, paidOn, isPayoff, today } = a;

  const position = isPayoff
    ? `${cycle.number} to ${cycle.totalMonths} of ${cycle.totalMonths}`
    : `${cycle.number} of ${cycle.totalMonths}`;
  const caption =
    chargeAt == null ? null : `${dayjs(chargeAt).isAfter(today, "day") ? "Charges" : "Charged"} ${formatDay(chargeAt)}`;
  const withState = (look: Look, state: string): BilledCycleState => ({
    ...look,
    meta: `${position} · ${isPayoff ? "paid off early" : state}`,
    caption,
  });
  const paidState = (on: Date | string | null) => (on == null ? "paid" : `paid ${formatDay(on)}`);

  const charged = statementOfCharge(card, chargeAt, getCardBills);
  if (charged == null) {
    return withState(PAID, paidState(paidOn ?? cycle.paidAt));
  }

  const { dueDate, statement } = charged;
  if (statement == null || statement.isPaid) {
    return withState(PAID, paidState(paidOn));
  }
  if (dayjs(dueDate).isBefore(today, "day")) {
    const daysLate = dayjs(today).startOf("day").diff(dayjs(dueDate).startOf("day"), "day");
    return withState(OVERDUE, `${daysLate} ${daysLate === 1 ? "day" : "days"} late`);
  }
  return withState(OPEN, `due ${formatDay(dueDate)}`);
}
