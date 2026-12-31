import type { TSplitCategoryDraft, TSplitError, TSplitIssue } from "@/types";
import { allocateCategories } from "@/utils/splits/allocateCategories";
import { pinnedBalance } from "@/utils/splits/pinnedBalance";
import { toSplitIssues } from "@/utils/splits/splitErrorMessage";
import { toCents } from "@/utils/splits/toCents";

export function validateCategories({
  ownerShare,
  categories,
}: {
  ownerShare: number;
  categories: TSplitCategoryDraft[];
}): TSplitIssue[] {
  const errors: TSplitError[] = [];

  if (ownerShare === 0) {
    return [];
  }
  if (categories.length === 0) {
    errors.push({ kind: "categoriesMissing" });
    return toSplitIssues(errors);
  }

  const seenNames = new Set<string>();
  let hasInvalidPin = false;
  categories.forEach((row, index) => {
    const category = row.category.trim();
    if (category === "") {
      errors.push({ kind: "categoryBlank", index });
    } else {
      const key = category.toLowerCase();
      if (seenNames.has(key)) {
        errors.push({ kind: "categoryDuplicate", index, category });
      } else {
        seenNames.add(key);
      }
    }
    if (row.pinned !== null && (!Number.isFinite(row.pinned) || row.pinned < 0)) {
      hasInvalidPin = true;
      errors.push({ kind: "categoryInvalid", index });
    }
  });

  // Amount checks need every pin to be a usable number.
  if (!hasInvalidPin) {
    const { differenceCents, hasUnpinned, isOver } = pinnedBalance(categories, ownerShare);

    if (isOver) {
      errors.push({ kind: "categoryPinnedOverShare", over: differenceCents / 100 });
    } else if (!hasUnpinned && differenceCents !== 0) {
      errors.push({ kind: "categoryMismatch", difference: differenceCents / 100 });
    }

    // Past an over-pin, unpinned rows get 0 only as a side effect — the over error already covers them.
    allocateCategories({ ownerShare, categories }).forEach((amount, index) => {
      if (toCents(amount) < 1 && !(isOver && categories[index].pinned === null)) {
        errors.push({ kind: "categoryTooSmall", index });
      }
    });
  }

  return toSplitIssues(errors);
}
