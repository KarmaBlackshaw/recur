import type { MonthLedger } from "@/utils/expenses/displayAmountOf";
import type { InstallmentCycle } from "@/utils/expenses/installments/installmentSchedule";
import { isFrozenMonth } from "@/utils/expenses/isFrozenMonth";
import { sumBy } from "@/utils/collections";
import { round } from "@/utils/round";

export type PayoffTarget =
  | { kind: "ready"; cycle: InstallmentCycle; left: number }
  | { kind: "blocked"; cycle: InstallmentCycle; reason: "skipped" | "partPaid" }
  | null;

// Payoff bills everything left on the first non-paid cycle, so the plan must be a paid prefix followed by untouched
// cycles. A part payment on that cycle, or a frozen cycle after it (it was skipped), blocks the payoff on it.
export function payoffTargetCycle(schedule: InstallmentCycle[], ledger: MonthLedger, expenseId: string): PayoffTarget {
  const firstOpen = schedule.findIndex(({ status }) => status !== "paid");
  if (firstOpen === -1) {
    return null;
  }
  const rest = schedule.slice(firstOpen);
  const left = round(sumBy(rest, (cycle) => cycle.left ?? 0), 2);
  if (left <= 0) {
    return null;
  }
  const [cycle, ...later] = rest;
  if (ledger.getPayments(expenseId, cycle.year, cycle.month).length > 0) {
    return { kind: "blocked", cycle, reason: "partPaid" };
  }
  if (later.some(({ year, month }) => isFrozenMonth(expenseId, year, month, ledger))) {
    return { kind: "blocked", cycle, reason: "skipped" };
  }
  return { kind: "ready", cycle, left };
}
