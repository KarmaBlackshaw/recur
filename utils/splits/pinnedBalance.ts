import type { TPinnable } from "@/types";
import { toCents } from "@/utils/splits/toCents";

// How far the pinned parts sit from `total`, in cents (+ over, − under), plus whether an unpinned part remains.
// `isOver` = pins exceed the total while an unpinned part is left to absorb the rest.
export function pinnedBalance(
  parts: TPinnable[],
  total: number,
): { differenceCents: number; hasUnpinned: boolean; isOver: boolean } {
  const pinnedCents = parts.reduce((sum, part) => sum + (part.pinned === null ? 0 : toCents(part.pinned)), 0);
  const hasUnpinned = parts.some((part) => part.pinned === null);
  const differenceCents = pinnedCents - toCents(total);
  return { differenceCents, hasUnpinned, isOver: hasUnpinned && differenceCents > 0 };
}
