import { formatAmount } from "@/utils/formatAmount";
import type { TSplitError, TSplitIssue } from "@/types";

export function splitErrorMessage(error: TSplitError): string {
  switch (error.kind) {
    case "totalMissing":
      return "Enter the total amount.";
    case "shareInvalid":
      return "A share isn't a valid amount.";
    case "pinnedOverTotal":
      return `Pinned shares are ${formatAmount(error.over)} over the total.`;
    case "pinnedMismatch":
      return `The shares add up to ${formatAmount(Math.abs(error.difference))} ${error.difference > 0 ? "over" : "under"} the total.`;
    case "ownerShareNegative":
      return "Your share can't be negative.";
    case "ownerShareZero":
      return `Your share must be at least ${formatAmount(0.01)}.`;
    case "personShareTooSmall":
      return `Each person's share must be at least ${formatAmount(0.01)}.`;
    case "borrowerBlank":
      return "Enter a name for each person.";
    case "borrowerDuplicate":
      return `${error.borrower} is listed twice.`;
    case "categoriesMissing":
      return "Add a category for your share.";
    case "categoryBlank":
      return "Pick a category for each row.";
    case "categoryDuplicate":
      return `${error.category} is listed twice.`;
    case "categoryInvalid":
      return "A category amount isn't valid.";
    case "categoryTooSmall":
      return `Each category amount must be at least ${formatAmount(0.01)}.`;
    case "categoryPinnedOverShare":
      return `Pinned amounts are ${formatAmount(error.over)} over your share.`;
    case "categoryMismatch":
      return `The categories add up to ${formatAmount(Math.abs(error.difference))} ${error.difference > 0 ? "over" : "under"} your share.`;
    case "shareBelowRepaid":
      return `${formatAmount(error.minShare)} is the least this share can be, since part is already repaid.`;
    case "paidDateAfterRepayment":
      return "The paid date can't be after a repayment already recorded.";
    case "repaidBorrowerRemoved":
      return `${error.borrower} has repayments, so they can't be removed.`;
  }
}

export function toSplitIssues(errors: TSplitError[]): TSplitIssue[] {
  return errors.map((error) => ({ error, message: splitErrorMessage(error) }));
}
