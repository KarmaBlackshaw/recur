import type { Expense } from "@/types";
import type { MonthLedger } from "@/utils/expenses/displayAmountOf";
import { installmentSplit } from "@/utils/expenses/installments/installmentSplit";
import { isPlanMonths, MAX_PLAN_MONTHS, MIN_PLAN_MONTHS } from "@/utils/expenses/installments/planMonthBounds";
import { formatAmount } from "@/utils/formatAmount";
import { round } from "@/utils/round";

export interface InstallmentEditCheck {
  alreadyCharged: number;
  frozenCount: number;
  lastChargedIndex: number;
  remainingCount: number;
  remainingTotal: number;
  totalError?: string;
  monthsError?: string;
}

const MIN_SHARE = 0.01;

// `plan` null = a new plan (charged 0).
export function validateInstallmentEdit(
  plan: Expense | null,
  ledger: MonthLedger,
  next: { total: number; months: number }
): InstallmentEditCheck {
  const frozen = plan === null ? [] : installmentSplit(plan, ledger).filter((cycle) => cycle.isFrozen);
  const alreadyCharged = round(
    frozen.reduce((sum, cycle) => sum + cycle.amount, 0),
    2
  );
  const frozenCount = frozen.length;
  const lastChargedIndex = frozen.reduce((highest, cycle) => Math.max(highest, cycle.index), -1);
  const remainingCount = next.months - frozenCount;
  const remainingTotal = round(next.total - alreadyCharged, 2);

  let monthsError: string | undefined;
  if (!isPlanMonths(next.months)) {
    monthsError = `Between ${MIN_PLAN_MONTHS} and ${MAX_PLAN_MONTHS} months`;
  } else if (next.months < lastChargedIndex + 1) {
    monthsError = `At least ${lastChargedIndex + 1} months: ${frozenCount} are already billed`;
  }

  // Without a valid month count there is no remaining count to bound the total by.
  let totalError: string | undefined;
  if (monthsError === undefined) {
    const total = round(next.total, 2);
    if (remainingCount > 0) {
      const minTotal = round(alreadyCharged + MIN_SHARE * remainingCount, 2);
      if (!(total >= minTotal)) {
        totalError = `At least ${formatAmount(minTotal)}: ${formatAmount(MIN_SHARE)} a month`;
      }
    } else if (total !== alreadyCharged) {
      totalError = `Must equal ${formatAmount(alreadyCharged)} already billed`;
    }
  }

  return { alreadyCharged, frozenCount, lastChargedIndex, remainingCount, remainingTotal, totalError, monthsError };
}
