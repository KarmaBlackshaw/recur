import { round } from "@/utils/round";

function toCentavos(amount: number): number {
  return Math.round(round(amount, 2) * 100);
}

/** Whole percent of income kept: (income − spending) / income, both rounded to 2 dp first. null when income ≤ 0. */
export function savingsRate(totals: { income: number; spending: number }): number | null {
  const incomeCentavos = toCentavos(totals.income);
  const spendingCentavos = toCentavos(totals.spending);
  if (!Number.isFinite(incomeCentavos) || !Number.isFinite(spendingCentavos) || incomeCentavos <= 0) {
    return null;
  }
  const percent = round(((incomeCentavos - spendingCentavos) * 100) / incomeCentavos);
  return percent === 0 ? 0 : percent;
}

export function formatSavingsRate(percent: number): string {
  return `${percent < 0 ? "\u2212" : ""}${Math.abs(percent)}%`;
}
