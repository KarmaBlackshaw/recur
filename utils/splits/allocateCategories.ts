import type { TPinnable } from "@/types";
import { allocateCents } from "@/utils/splits/allocateCents";

export function allocateCategories({
  ownerShare,
  categories,
}: {
  ownerShare: number;
  categories: TPinnable[];
}): number[] {
  if (ownerShare === 0) {
    return [];
  }
  return allocateCents({ total: ownerShare, parts: categories });
}
