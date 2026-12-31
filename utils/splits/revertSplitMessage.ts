import { staysInHistory } from "@/utils/loans/staysInHistory";
import { composeSplitMessage, type TSplitMessageImpact } from "@/utils/splits/composeSplitMessage";

// The Revert confirm text for a split: what is reverted, the repaid amounts, the income taken out and that the rows stay in history.
export function revertSplitMessage({ impact, accountNameOf }: {
  impact: TSplitMessageImpact;
  accountNameOf: (id: string) => string;
}): string {
  return composeSplitMessage({
    impact,
    accountNameOf,
    lead: (parts) => `This split and its ${parts} are reverted, and account balances go back.`,
    repaid: (isPlural) => (isPlural ? "The repayments are reverted too" : "The repayment is reverted too"),
    closing: staysInHistory("Everything"),
  });
}
