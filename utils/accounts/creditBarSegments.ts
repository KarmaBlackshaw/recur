import { availableCreditFor } from "@/utils/accounts/availableCreditFor";

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

// Share of the limit an amount takes. A zero limit has no scale: any positive amount fills the bar.
const shareOf = (amount: number, limit: number) => (limit > 0 ? amount / limit : amount > 0 ? 1 : 0);

export function creditBarSegments({
  balance,
  hold,
  limit,
}: {
  balance: number;
  hold: number;
  limit: number | null;
}): {
  owed: number; // 0..1 width
  held: number; // 0..1 width, owed + held ≤ 1
  usedRatio: number;
  available: number | null;
  isOverLimit: boolean;
} {
  const available = availableCreditFor(limit, balance, hold);
  if (limit == null) {
    return { owed: 0, held: 0, usedRatio: 0, available, isOverLimit: false };
  }
  const owed = clamp(shareOf(Math.max(0, balance), limit), 0, 1);
  const held = clamp(shareOf(hold, limit), 0, 1 - owed);
  return {
    owed,
    held,
    usedRatio: clamp(shareOf(balance + hold, limit), 0, 1),
    available,
    isOverLimit: available !== null && available < 0,
  };
}
