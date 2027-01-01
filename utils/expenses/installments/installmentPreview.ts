import type { Expense } from "@/types";
import type { MonthLedger } from "@/utils/expenses/displayAmountOf";
import { installmentAmounts } from "@/utils/expenses/installments/installmentAmounts";
import { installmentEndMonth } from "@/utils/expenses/installments/installmentEndMonth";
import { installmentProgress } from "@/utils/expenses/installments/installmentProgress";
import { installmentSplit } from "@/utils/expenses/installments/installmentSplit";
import { isPlanMonths } from "@/utils/expenses/installments/planMonthBounds";
import { round } from "@/utils/round";

type PreviewMonth = { year: number; month: number };
type PreviewLine = InstallmentPreview["lines"][number];

export interface InstallmentPreview {
  billed?: { count: number; amount: number }; // mid-plan only
  lines: { from: { year: number; month: number }; to?: { year: number; month: number }; amount: number; isEach: boolean }[];
  total: number;
  holdChange: number; // hold after the edit − hold now, both the sum of each cycle's left (new plan: +total)
}

// The first cycle gets its own line when its amount differs (it absorbs the centavo remainder); every other
// cycle shares one "each" line. `to` is left off when a line covers a single month. The split gives every
// cycle after the first the same amount, so the rest never need more than one line.
function previewLines(cycles: (PreviewMonth & { amount: number })[]): PreviewLine[] {
  if (cycles.length === 0) {
    return [];
  }
  const [first, ...rest] = cycles;
  const last = cycles[cycles.length - 1];
  if (rest.length === 0 || rest.every((cycle) => cycle.amount === first.amount)) {
    return [{ from: { year: first.year, month: first.month }, ...(rest.length > 0 && { to: { year: last.year, month: last.month } }), amount: first.amount, isEach: true }];
  }
  const second = rest[0];
  return [
    { from: { year: first.year, month: first.month }, amount: first.amount, isEach: false },
    { from: { year: second.year, month: second.month }, ...(rest.length > 1 && { to: { year: last.year, month: last.month } }), amount: second.amount, isEach: true },
  ];
}

// Live schedule for the form. A new plan splits the total over `months` from the start month; a running plan keeps
// its billed (frozen) cycles as they are and re-splits what's left, so the lines cover only the unbilled cycles.
// null while the total or months can't make a plan.
export function installmentPreview(a: {
  plan: Expense | null;
  ledger: MonthLedger;
  total: number;
  months: number;
  startYear: number;
  startMonth: number;
  currentHold: number;
}): InstallmentPreview | null {
  const { plan, ledger, total, months, startYear, startMonth, currentHold } = a;
  if (!Number.isFinite(total) || total <= 0 || !isPlanMonths(months)) {
    return null;
  }

  if (plan === null) {
    const amounts = installmentAmounts(total, months);
    if (amounts.length === 0 || !amounts.every(Number.isFinite)) {
      return null;
    }
    const cycles = amounts.map((amount, index) => {
      const { endYear, endMonth } = installmentEndMonth(startYear, startMonth, index + 1);
      return { year: endYear, month: endMonth, amount };
    });
    return { lines: previewLines(cycles), total, holdChange: total };
  }

  const revised = {
    ...plan,
    installmentMonths: months,
    installmentTotal: total,
    startYear,
    startMonth,
    ...installmentEndMonth(startYear, startMonth, months),
  };
  const split = installmentSplit(revised, ledger);
  const frozen = split.filter((cycle) => cycle.isFrozen);
  const unbilled = split.filter((cycle) => !cycle.isFrozen);
  const billedAmount = round(frozen.reduce((sum, cycle) => sum + cycle.amount, 0), 2);
  // The card holds each cycle's `left`, so a part-paid month's unpaid part counts on both sides of the change.
  const newHold = installmentProgress(revised, ledger).remainingAmount;
  if (!Number.isFinite(billedAmount) || !Number.isFinite(newHold)) {
    return null;
  }
  return {
    billed: { count: frozen.length, amount: billedAmount },
    lines: previewLines(unbilled),
    total,
    holdChange: round(newHold - currentHold, 2),
  };
}
