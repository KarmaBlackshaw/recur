import { toCents } from "@/utils/accounts/toCents";

// Splits a plan total into per-month amounts in whole centavos; the first month absorbs the remainder
// so the amounts always sum to the total exactly. [] when months isn't a positive integer or total isn't finite.
export function installmentAmounts(total: number, months: number): number[] {
  if (!Number.isInteger(months) || months < 1 || !Number.isFinite(total)) {
    return [];
  }
  const totalCents = toCents(total);
  const baseCents = Math.floor(totalCents / months);
  const remainderCents = totalCents - baseCents * months;
  return Array.from({ length: months }, (_, i) => (i === 0 ? baseCents + remainderCents : baseCents) / 100);
}
