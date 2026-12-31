import type { AccountTransaction, Expense, Status } from "@/types";
import { isPaidOffEarly } from "@/utils/expenses/installments/isPaidOffEarly";

// The payoff charge is the card payment row of the plan's capped end cycle (stored +amount on the card).
// Matched structurally by cycle, never by the note text.
export function isPayoffCharge(txn: AccountTransaction, plan: Expense | undefined, monthStatuses: Record<string, Status>): boolean {
  return (
    txn.kind === "payment" &&
    plan !== undefined &&
    plan.id === txn.expenseId &&
    isPaidOffEarly(plan, monthStatuses) &&
    txn.cycleYear === plan.endYear &&
    txn.cycleMonth === plan.endMonth
  );
}
