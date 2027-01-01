import { formatAmount } from "@/utils/formatAmount";
import { toCents } from "@/utils/accounts/toCents";

export type TShortfallSurface = "transfer" | "spend" | "receive" | "confirm";
export type TShortfallTitle = { lead: string; amount: string; tail: string };

// Whole cents back to a peso number; keeps a rounded-away sub-cent from printing as "-0.00".
function fromCents(cents: number): number {
  return cents === 0 ? 0 : cents / 100;
}

export function shortfallTitle(name: string, shortfall: number): TShortfallTitle {
  return { lead: `${name} is `, amount: formatAmount(shortfall), tail: " short" };
}

export function shortfallBalanceLine(input: { name: string; available: number; shortfall: number; current: number }): string {
  const { name, available, shortfall, current } = input;
  const availableCents = toCents(available);
  if (availableCents > 0) {
    const needed = fromCents(availableCents + toCents(shortfall));
    return `${name} has ${formatAmount(fromCents(availableCents))} of ${formatAmount(needed)}.`;
  }
  const currentCents = toCents(current);
  if (currentCents > 0) {
    return `${name} has ${formatAmount(fromCents(currentCents))}.`;
  }
  if (currentCents === 0) {
    return `${name} is at ${formatAmount(0)}.`;
  }
  return `${name} is already ${formatAmount(fromCents(-currentCents))} below zero.`;
}

export function shortfallWayOut(input: {
  surface: TShortfallSurface;
  name: string;
  available: number;
  shortfall: number;
  current: number;
}): string {
  const { surface, name, available, shortfall, current } = input;
  switch (surface) {
    case "transfer":
      return "Lower the amount or pick a From account with enough.";
    case "spend":
      return "Lower the amount or pick an account with enough.";
    case "receive":
      return `Raise the amount or keep it in ${name}.`;
    case "confirm":
      return `${shortfallBalanceLine({ name, available, shortfall, current })} No other account has enough to cover it.`;
  }
}

export function transferInLabel(shortfall: number, sourceName: string): string {
  return `Transfer ${formatAmount(shortfall)} from ${sourceName}`;
}

export function transferInReceiptText(input: { amount: number; fromName: string; toName: string; toBalance: number }): string {
  const { amount, fromName, toName, toBalance } = input;
  const moved = `${formatAmount(amount)} moved in from ${fromName}.`;
  const balanceCents = toCents(toBalance);
  if (balanceCents < 0) {
    return moved;
  }
  return `${moved} ${toName} has ${formatAmount(fromCents(balanceCents))}.`;
}
