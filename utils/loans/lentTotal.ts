import type { Loan } from "@/types";
import { sumBy } from "@/utils/collections";
import type { TLoanSummary } from "@/utils/loans/summarizeLoan";
import { roundMoney } from "@/utils/netWorth/roundMoney";

// What people still owe you: the open loan balances. A missing or settled summary adds nothing.
export function lentTotal(
  loans: readonly Pick<Loan, "id">[],
  summaries: Readonly<Record<string, Pick<TLoanSummary, "balance" | "isSettled"> | undefined>>
): number {
  return roundMoney(
    sumBy(loans, ({ id }) => {
      const summary = summaries[id];
      return summary == null || summary.isSettled ? 0 : summary.balance;
    })
  );
}
