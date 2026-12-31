import type { TPinnable, TSplitShares } from "@/types";
import { allocateCents } from "@/utils/splits/allocateCents";

export function allocateShares({
  total,
  owner,
  people,
}: {
  total: number | null;
  owner: TPinnable;
  people: TPinnable[];
}): TSplitShares {
  const safeTotal = total === null || !Number.isFinite(total) ? 0 : total;
  const [ownerShare, ...peopleShares] = allocateCents({ total: safeTotal, parts: [owner, ...people] });
  return { owner: ownerShare, people: peopleShares };
}
