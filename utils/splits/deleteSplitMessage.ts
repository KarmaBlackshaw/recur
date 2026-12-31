import { countLabel } from "@/utils/countLabel";
import { composeSplitMessage, type TSplitMessageImpact } from "@/utils/splits/composeSplitMessage";

// The Delete confirm text for a split: what goes with it, the repaid amounts, the income taken out and the photos deleted.
export function deleteSplitMessage({ impact, accountNameOf }: {
  impact: TSplitMessageImpact;
  accountNameOf: (id: string) => string;
}): string {
  const { photoCount } = impact;

  return composeSplitMessage({
    impact,
    accountNameOf,
    lead: (parts) => `This split and its ${parts} are removed, and account balances go back.`,
    repaid: (isPlural) => (isPlural ? "The repayments go with it" : "The repayment goes with it"),
    closing:
      photoCount > 0
        ? `${countLabel(photoCount, "loan photo", "loan photos")} ${photoCount === 1 ? "is" : "are"} deleted.`
        : undefined,
  });
}
