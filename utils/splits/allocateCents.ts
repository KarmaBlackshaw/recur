import type { TPinnable } from "@/types";
import { toCents } from "@/utils/splits/toCents";

export function allocateCents({ total, parts }: { total: number; parts: TPinnable[] }): number[] {
  const pinnedCents = parts.map((part) => (part.pinned === null ? null : toCents(part.pinned)));
  const pinnedSum = pinnedCents.reduce<number>((sum, cents) => sum + (cents ?? 0), 0);
  const unpinnedCount = pinnedCents.filter((cents) => cents === null).length;
  const remainderCents = toCents(total) - pinnedSum;

  const base = unpinnedCount > 0 && remainderCents > 0 ? Math.floor(remainderCents / unpinnedCount) : 0;
  const firstUnpinnedShare = unpinnedCount > 0 && remainderCents > 0 ? remainderCents - base * (unpinnedCount - 1) : 0;

  let firstUnpinnedSeen = false;
  return pinnedCents.map((cents) => {
    if (cents !== null) {
      return cents / 100;
    }
    if (!firstUnpinnedSeen) {
      firstUnpinnedSeen = true;
      return firstUnpinnedShare / 100;
    }
    return base / 100;
  });
}
