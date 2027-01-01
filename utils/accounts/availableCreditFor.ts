import { round } from "@/utils/round";

// Credit left on a card: the limit minus what it owes and what its installment plans still have to bill.
// Null when the card has no limit.
export function availableCreditFor(creditLimit: number | null, balance: number, unbilledHold = 0): number | null {
  return creditLimit == null ? null : round(creditLimit - balance - unbilledHold, 2);
}
