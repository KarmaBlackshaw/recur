import { round } from "@/utils/round";

// How paying a plan off now moves the card's available credit: the card is charged `amount` but stops holding
// `remaining`, so the credit drops by the surplus or rises by the shortfall.
export function payoffCreditImpact(a: {
  available: number | null;
  remaining: number;
  amount: number;
}): { kind: "same"; available: number | null } | { kind: "drops" | "rises"; by: number } {
  const diff = round(a.amount - a.remaining, 2);
  if (diff === 0) {
    return { kind: "same", available: a.available };
  }
  if (diff > 0) {
    return { kind: "drops", by: diff };
  }
  return { kind: "rises", by: -diff };
}
