import type { TPinnable, TSplitError, TSplitIssue, TSplitOptions, TSplitPersonDraft } from "@/types";
import { allocateShares } from "@/utils/splits/allocateShares";
import { pinnedBalance } from "@/utils/splits/pinnedBalance";
import { toSplitIssues } from "@/utils/splits/splitErrorMessage";
import { toCents } from "@/utils/splits/toCents";

export function validateSplit({
  total,
  owner,
  people,
  options,
}: {
  total: number | null;
  owner: TPinnable;
  people: TSplitPersonDraft[];
  options?: TSplitOptions;
}): TSplitIssue[] {
  const allowZeroOwnerShare = options?.allowZeroOwnerShare ?? true;
  const errors: TSplitError[] = [];

  if (total === null || !Number.isFinite(total) || total <= 0) {
    errors.push({ kind: "totalMissing" });
    return toSplitIssues(errors);
  }

  const isInvalidPin = (pinned: number | null): boolean => pinned !== null && (!Number.isFinite(pinned) || pinned < 0);
  let hasInvalidShare = false;
  if (isInvalidPin(owner.pinned)) {
    hasInvalidShare = true;
    errors.push({ kind: "shareInvalid", participant: { role: "owner" } });
  }
  people.forEach((person, index) => {
    if (isInvalidPin(person.pinned)) {
      hasInvalidShare = true;
      errors.push({ kind: "shareInvalid", participant: { role: "person", index } });
    }
  });

  // Amount checks need every pin to be a usable number.
  if (!hasInvalidShare) {
    const { differenceCents, hasUnpinned, isOver } = pinnedBalance([owner, ...people], total);

    if (isOver) {
      errors.push({ kind: "pinnedOverTotal", over: differenceCents / 100 });
    } else if (!hasUnpinned && differenceCents !== 0) {
      errors.push({ kind: "pinnedMismatch", difference: differenceCents / 100 });
    }

    // Past an over-pin, unpinned parts get 0 only as a side effect — the over error already covers them.
    const shares = allocateShares({ total, owner, people });
    if (shares.owner < 0) {
      errors.push({ kind: "ownerShareNegative" });
    } else if (!allowZeroOwnerShare && toCents(shares.owner) < 1 && !(isOver && owner.pinned === null)) {
      errors.push({ kind: "ownerShareZero" });
    }
    shares.people.forEach((share, index) => {
      if (toCents(share) < 1 && !(isOver && people[index].pinned === null)) {
        errors.push({ kind: "personShareTooSmall", index });
      }
    });
  }

  const seenNames = new Set<string>();
  people.forEach((person, index) => {
    const borrower = person.borrower.trim();
    if (borrower === "") {
      errors.push({ kind: "borrowerBlank", index });
      return;
    }
    const key = borrower.toLowerCase();
    if (seenNames.has(key)) {
      errors.push({ kind: "borrowerDuplicate", index, borrower });
      return;
    }
    seenNames.add(key);
  });

  return toSplitIssues(errors);
}
