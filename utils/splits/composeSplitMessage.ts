import { sumBy } from "@/utils/collections";
import { countsLabel } from "@/utils/countLabel";
import { formatAmount } from "@/utils/formatAmount";
import { joinNames } from "@/utils/joinNames";
import { otherIncomeClause } from "@/utils/loans/otherIncomeClause";
import { overpaymentOutClause } from "@/utils/loans/overpaymentOutClause";
import type { TSplitImpact } from "@/utils/splits/splitImpact";

export type TSplitMessageImpact = Pick<
  TSplitImpact,
  "expenseCount" | "loanCount" | "photoCount" | "borrowerRepayments" | "excessIncome" | "otherExcessIncome"
>;

// The shared skeleton of a split's confirm message: lead, repaid amounts, own income, other income, closing.
// Each sentence is present only when it applies; the caller supplies the wording that differs per action.
export function composeSplitMessage({
  impact,
  accountNameOf,
  lead,
  repaid,
  closing,
}: {
  impact: TSplitMessageImpact;
  accountNameOf: (id: string) => string;
  // `parts` is "1 expense and 2 loans"; a group always has at least one row, so "rows" is only a fallback.
  lead: (parts: string) => string;
  // `isPlural` is true when more than one repayment payment goes.
  repaid: (isPlural: boolean) => string;
  closing: string | undefined;
}): string {
  const { expenseCount, loanCount, borrowerRepayments, excessIncome, otherExcessIncome } = impact;

  const parts =
    countsLabel([
      { count: expenseCount, singular: "expense", plural: "expenses" },
      { count: loanCount, singular: "loan", plural: "loans" },
    ]) ?? "rows";

  const sentences: string[] = [lead(parts)];

  if (borrowerRepayments.length > 0) {
    const isPlural = sumBy(borrowerRepayments, "paymentCount") > 1;
    const names = joinNames(
      borrowerRepayments.map(({ repaidAmount, borrower }) => `${formatAmount(repaidAmount)} from ${borrower}`)
    );
    sentences.push(`${repaid(isPlural)}: ${names}.`);
  }

  const ownIncome = overpaymentOutClause({ removed: excessIncome, accountNameOf });
  if (ownIncome !== undefined) {
    sentences.push(`${ownIncome}.`);
  }

  const otherIncome = otherIncomeClause({ others: otherExcessIncome, accountNameOf });
  if (otherIncome !== undefined) {
    sentences.push(`${otherIncome}.`);
  }

  if (closing !== undefined) {
    sentences.push(closing);
  }

  return sentences.join(" ");
}
